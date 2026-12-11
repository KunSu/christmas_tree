-- The Dashboard's shared counting rules: what every reading function (one per
-- Dashboard group: `dashboard_landing()`, and the ones after it) counts, so
-- the rules live in one place, in the database, next to the Events.
--
-- What counts (`_dashboard_events`):
--   - no Event tagged is_test or is_bot;
--   - browser and server Events only from Production (env 'production') and
--     not tagged is_internal; the database writes neither, so its own Events
--     (tree_created, photo_added, tree_deleted, tree_restored) pass these two;
--   - no Event whose user is an excluded account (`_dashboard_excluded_accounts`):
--     an Internal account (the Dashboard's allowlist, passed in by the
--     server), a test account (the automated tests' e-mail shape), or the
--     account that owns the imported Trees (the Demo, family and Rose trees);
--     this covers the database-written Events, which carry the Owner's id but
--     no internal tag;
--   - no Event on an excluded Tree (`_dashboard_excluded_trees`): one an
--     excluded account owns, read from the Tree or, once the Tree is
--     hard-deleted, from its tree_created or tree_deleted Event (both carry
--     the Owner; a Tree made before recording started has only the second);
--     one of them tagged is_test excludes its Tree too, for a test account
--     that is gone.
-- The imported Trees' Owner is told apart without naming any Tree: create_tree
-- always makes a 10-character slug, and only the import script writes others.
--
-- Recording start (`_dashboard_recording_start`): the first Los Angeles day
-- with any Event that is not a test run's, or 2026-12-10 (the day recording
-- started in Production) while there is none. "Since recording started"
-- begins there, and a series marks the days before it as not recorded.
--
-- Windows (`_dashboard_windows`) and series (`_dashboard_series`) give every
-- reading function the same shape: the three windows keyed as the Dashboard
-- keys them ('today', '7d', 'launch' = since recording started), and 365 LA
-- days ending today as [{day, count}], count null before recording started.
--
-- How to add a reading function: supabase/README.md, "Dashboard reading functions".
--
-- All of these run inside the reading functions (security definer, as their
-- owner); nobody else may call them, service_role included.

create function christmas_tree._dashboard_excluded_accounts(p_internal_ids uuid[])
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select i from unnest(coalesce(p_internal_ids, '{}'::uuid[])) i where i is not null
  union
  -- The tests' e-mail shape, as in _event_owner_is_test and src/dashboard/metrics.ts.
  select u.id from auth.users u where u.email ~* '^e2e-.*@example\.com$'
  union
  select t.owner_id from christmas_tree.trees t where char_length(t.slug) <> 10;
$$;

create function christmas_tree._dashboard_excluded_trees(p_internal_ids uuid[])
returns setof uuid
language sql
stable
set search_path = ''
as $$
  with excluded as (select a from christmas_tree._dashboard_excluded_accounts(p_internal_ids) a)
  select t.id from christmas_tree.trees t where t.owner_id in (select a from excluded)
  union
  select e.tree_id from christmas_tree.events e
   where e.source = 'db' and e.name in ('tree_created', 'tree_deleted') and e.tree_id is not null
     and (e.is_test or e.user_id in (select a from excluded));
$$;

-- The counted Events of the given names from LA day p_since on, each with its LA day.
create function christmas_tree._dashboard_events(p_internal_ids uuid[], p_names text[], p_since date)
returns table (
  name text, ts timestamptz, day date, source text, visitor_id uuid, user_id uuid, tree_id uuid,
  tree_visitor text, by_owner boolean, props jsonb, domain_kind text, device text
)
language sql
stable
set search_path = ''
as $$
  with accounts as materialized (select a from christmas_tree._dashboard_excluded_accounts(p_internal_ids) a),
       trees as materialized (select t from christmas_tree._dashboard_excluded_trees(p_internal_ids) t)
  select e.name, e.ts, (e.ts at time zone 'America/Los_Angeles')::date, e.source, e.visitor_id, e.user_id,
         e.tree_id, e.tree_visitor, e.by_owner, e.props, e.domain_kind, e.device
    from christmas_tree.events e
   where e.name = any (p_names)
     and e.ts >= p_since::timestamp at time zone 'America/Los_Angeles'
     and not e.is_test and not e.is_bot
     and (e.source = 'db' or (e.env = 'production' and not e.is_internal))
     and (e.user_id is null or not exists (select 1 from accounts x where x.a = e.user_id))
     and (e.tree_id is null or not exists (select 1 from trees x where x.t = e.tree_id));
$$;

create function christmas_tree._dashboard_recording_start()
returns date
language sql
stable
set search_path = ''
as $$
  -- Per name, so each reads the (name, ts) index from its oldest end.
  select coalesce((min(f.first_at) at time zone 'America/Los_Angeles')::date, date '2026-12-10')
    from (values
      ('page_view'), ('click_sign_in'), ('click_open_demo'), ('click_make_own'), ('wishlist_open'),
      ('wishlist_result'), ('photo_upload'), ('copy_link'), ('scene_start'), ('scene_load'), ('tree_view'),
      ('pin_result'), ('auth_result'), ('cron_run'), ('server_error'), ('tree_created'), ('photo_added'),
      ('tree_deleted'), ('tree_restored')
    ) as n(name)
    cross join lateral (
      select min(e.ts) as first_at from christmas_tree.events e where e.name = n.name and not e.is_test
    ) f;
$$;

-- The three windows' first LA days (each ends today), keyed as the Dashboard keys them.
create function christmas_tree._dashboard_windows(p_today date, p_start date)
returns table (key text, from_day date)
language sql
immutable
set search_path = ''
as $$
  values ('today', p_today), ('7d', p_today - 6), ('launch', p_start);
$$;

-- 365 LA days ending today, oldest first: [{day, count}], from a {day: count}
-- object; count is 0 on a recorded day without one and null before p_start.
create function christmas_tree._dashboard_series(p_today date, p_start date, p_counts jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_agg(jsonb_build_object(
           'day', d.day,
           'count', case when d.day < p_start then null else coalesce((p_counts ->> d.day::text)::bigint, 0) end
         ) order by d.day)
    from (select (p_today - i) as day from generate_series(0, 364) i) d;
$$;

revoke all on function christmas_tree._dashboard_excluded_accounts(uuid[]) from public, anon, authenticated, service_role;
revoke all on function christmas_tree._dashboard_excluded_trees(uuid[]) from public, anon, authenticated, service_role;
revoke all on function christmas_tree._dashboard_events(uuid[], text[], date) from public, anon, authenticated, service_role;
revoke all on function christmas_tree._dashboard_recording_start() from public, anon, authenticated, service_role;
revoke all on function christmas_tree._dashboard_windows(date, date) from public, anon, authenticated, service_role;
revoke all on function christmas_tree._dashboard_series(date, date, jsonb) from public, anon, authenticated, service_role;
