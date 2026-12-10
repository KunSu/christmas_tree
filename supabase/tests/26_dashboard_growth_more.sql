-- dashboard_growth_more: the growth group's second reading function (the
-- first is the Delivered trees one). Only service_role may call it. For a
-- given LA day and the Internal account ids it answers, for all three windows:
-- the 3D scene's attempts per page and device (a start matched to its result
-- by attempt id; a start without a result stays in the denominator) with the
-- time to show it at p50 and p90; PIN friction per visitor and Tree; Delete,
-- Delete permanently, clean-up and Restore counts; returning Owners. Plus the
-- Trees locked right now, from the table. Today is fixed at 2027-01-20 and
-- recording starts 01-10, except in the last part, which runs the real
-- delete flows today.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_growth_more',
  $$select christmas_tree.dashboard_growth_more(date '2027-01-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_growth_more',
  $$select christmas_tree.dashboard_growth_more(date '2027-01-20', '{}')$$, 'permission denied');

:as_admin
\set internal '''26262626-0000-4000-a000-0000000000a1'''
\set tester   '''26262626-0000-4000-a000-0000000000a2'''
\set user_c   '''26262626-0000-4000-a000-0000000000a3'''
\set as_c 'reset role; set local role authenticated; set local request.jwt.claims = ''{"role":"authenticated","sub":"26262626-0000-4000-a000-0000000000a3"}'';'
insert into auth.users (id, email, aud, role) values
  (:internal, 'growth-internal@example.test', 'authenticated', 'authenticated'),
  (:tester, 'e2e-growth-tester@example.com', 'authenticated', 'authenticated'),
  (:user_c, 'growth-c@example.test', 'authenticated', 'authenticated');

-- Only the Events seeded below. The live project's Trees stay (rolled back
-- anyway, but left alone): the numbers read from the Trees table are checked
-- as what these seeds add to a baseline taken before them.
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_growth_more(date '2027-01-20', '{26262626-0000-4000-a000-0000000000a1}') as base \gset
:as_admin

-- Trees, with 10-character slugs as create_tree makes them. Random: never a real one.
-- t1, t2: A's (first made 01-05); t3: B's, deleted; ti: the Internal account's; tt: the test account's.
create table tests.trees (label text primary key, id uuid not null);
grant select on tests.trees to service_role;
with t as (
  insert into christmas_tree.trees (owner_id, slug, name, created_at, deleted_at, pin_locked_until)
  select o, substr(md5(random()::text), 1, 10), l, c, d, p
    from (values
      (:user_a::uuid, 't1', timestamptz '2027-01-05 10:00 America/Los_Angeles', null::timestamptz, now() + interval '1 hour'),
      (:user_a::uuid, 't2', timestamptz '2027-01-06 10:00 America/Los_Angeles', null, now() - interval '1 hour'),
      (:user_b::uuid, 't3', timestamptz '2027-01-05 10:00 America/Los_Angeles', now() - interval '1 day', now() + interval '1 hour'),
      (:internal::uuid, 'ti', timestamptz '2027-01-05 10:00 America/Los_Angeles', null, now() + interval '1 hour'),
      (:tester::uuid, 'tt', timestamptz '2027-01-05 10:00 America/Los_Angeles', null, now() + interval '1 hour')
    ) v(o, l, c, d, p)
  returning id, name
)
insert into tests.trees select name, id from t;
select id as t1 from tests.trees where label = 't1' \gset
select id as t2 from tests.trees where label = 't2' \gset
select id as ti from tests.trees where label = 'ti' \gset
select id as tt from tests.trees where label = 'tt' \gset
-- Their own tree_created rows go: the seeds below say when things happened.
delete from christmas_tree.events;

-- ---------------------------------------------------------------- 3D scene

-- Attempt n: a scene_start at 10:00 LA on `day`, and (unless result is null)
-- its scene_load with the same attempt id at `load_day` 10:01.
create function tests.scene(n int, day date, page text, device text, result text default null, ms int default null,
                            load_day date default null, domain text default 'main',
                            test boolean default false, internal boolean default false)
returns void language plpgsql as $$
declare
  v_attempt text := '26262626-0000-4000-c000-' || lpad(n::text, 12, '0');
  v_visitor uuid := case when page = 'tree' then null else ('26262626-0000-4000-d000-' || lpad(n::text, 12, '0'))::uuid end;
begin
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_test, is_internal)
  values ('scene_start', (day::timestamp + interval '10 hours') at time zone 'America/Los_Angeles', 'browser', v_visitor,
          jsonb_build_object('page', page, 'attempt_id', v_attempt), 'production', domain, device, test, internal);
  if result is not null then
    insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_test, is_internal)
    values ('scene_load', (coalesce(load_day, day)::timestamp + interval '10 hours 1 minute') at time zone 'America/Los_Angeles',
            'browser', v_visitor, jsonb_build_object('page', page, 'attempt_id', v_attempt, 'result', result, 'ms', ms),
            'production', domain, device, test, internal);
  end if;
end $$;

-- Landing, desktop, today: two shown, one without WebGL, one with no result yet.
select tests.scene(1, date '2027-01-20', 'landing', 'desktop', 'ok', 800);
select tests.scene(2, date '2027-01-20', 'landing', 'desktop', 'ok', 1200);
select tests.scene(3, date '2027-01-20', 'landing', 'desktop', 'unsupported', 40);
select tests.scene(4, date '2027-01-20', 'landing', 'desktop');
-- Landing, mobile, today: not shown within 15 seconds.
select tests.scene(5, date '2027-01-20', 'landing', 'mobile', 'not_ready_15s', 15000);
-- A Tree page on a phone, 01-15; a start on 01-19 whose result came the next day.
select tests.scene(6, date '2027-01-15', 'tree', 'mobile', 'ok', 3000);
select tests.scene(7, date '2027-01-15', 'tree', 'mobile', 'not_ready_15s', 15000);
select tests.scene(10, date '2027-01-19', 'landing', 'desktop', 'ok', 2000, load_day => date '2027-01-20');
-- The Demo tree, desktop, on the first recorded day.
select tests.scene(8, date '2027-01-10', 'demo', 'desktop', 'ok', 500);
-- Not counted: a test run (before 01-10: it does not move the recording
-- start), an internal browser, a Dedicated domain's Tree.
select tests.scene(11, date '2027-01-05', 'landing', 'desktop', 'ok', 100, test => true);
select tests.scene(12, date '2027-01-20', 'landing', 'desktop', 'unsupported', 10, internal => true);
select tests.scene(13, date '2027-01-20', 'tree', 'mobile', 'not_ready_15s', 15000, domain => 'dedicated');
-- A result without its start is in no denominator and no percentile.
insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device)
values ('scene_load', (date '2027-01-20' + interval '11 hours') at time zone 'America/Los_Angeles', 'browser', gen_random_uuid(),
        '{"page": "landing", "attempt_id": "26262626-0000-4000-c000-000000000099", "result": "ok", "ms": 1}', 'production', 'main', 'desktop');

-- ---------------------------------------------------------------- PIN

-- One pin_result at 10:00 LA (or the given hour) on `day` for visitor `v` on Tree `tree`.
create function tests.pin(tree uuid, v text, day date, result text, by_owner boolean default false, test boolean default false,
                          hour int default 10)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, tree_visitor, by_owner, props, env, domain_kind, device, is_test)
  values ('pin_result', (day + make_interval(hours => hour)) at time zone 'America/Los_Angeles', 'browser', tree,
          'visitor-' || v, by_owner, jsonb_build_object('result', result), 'production', 'main', 'mobile', test)
$$;
-- Today on t1: v1 got it right after a wrong try, v2 got locked, v5 saw it twice and left.
select tests.pin(:'t1', '1', date '2027-01-20', 'shown');
select tests.pin(:'t1', '1', date '2027-01-20', 'wrong');
select tests.pin(:'t1', '1', date '2027-01-20', 'ok');
select tests.pin(:'t1', '2', date '2027-01-20', 'shown');
select tests.pin(:'t1', '2', date '2027-01-20', 'wrong');
select tests.pin(:'t1', '2', date '2027-01-20', 'locked');
select tests.pin(:'t1', '5', date '2027-01-20', 'shown');
select tests.pin(:'t1', '5', date '2027-01-20', 'shown');
-- v8's ok came an hour before the PIN page showed: shown, not got right after seeing it.
select tests.pin(:'t1', '8', date '2027-01-20', 'ok', hour => 9);
select tests.pin(:'t1', '8', date '2027-01-20', 'shown');
-- 01-16 on t1: v3 right, v4 gave up. 01-12 on t2: the same visitor as v1, another pair.
select tests.pin(:'t1', '3', date '2027-01-16', 'shown');
select tests.pin(:'t1', '3', date '2027-01-16', 'ok');
select tests.pin(:'t1', '4', date '2027-01-16', 'shown');
select tests.pin(:'t2', '1', date '2027-01-12', 'shown');
select tests.pin(:'t2', '1', date '2027-01-12', 'ok');
-- Not counted: the Owner, the Internal account's Tree, a test run.
select tests.pin(:'t1', 'owner', date '2027-01-20', 'shown', by_owner => true);
select tests.pin(:'t1', 'owner', date '2027-01-20', 'locked', by_owner => true);
select tests.pin(:'ti', '6', date '2027-01-20', 'shown');
select tests.pin(:'ti', '6', date '2027-01-20', 'locked');
select tests.pin(:'t1', '7', date '2027-01-20', 'shown', test => true);

-- ---------------------------------------------------------------- deletes

-- One database-written Event at 09:00 LA on `day`, as the triggers write them.
create function tests.db_ev(name text, day date, tree uuid, owner uuid, mode text default null)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, user_id, props)
  values (name, (day::timestamp + interval '9 hours') at time zone 'America/Los_Angeles', 'db', tree, owner,
          case when mode is null then '{}'::jsonb else jsonb_build_object('mode', mode) end)
$$;
select tests.db_ev('tree_deleted', date '2027-01-20', :'t1', :user_a, 'soft');
select tests.db_ev('tree_deleted', date '2027-01-20', :'t2', :user_a, 'soft');
select tests.db_ev('tree_deleted', date '2027-01-20', gen_random_uuid(), :user_a, 'permanent');
select tests.db_ev('tree_restored', date '2027-01-20', :'t1', :user_a);
select tests.db_ev('tree_deleted', date '2027-01-16', gen_random_uuid(), :user_b, 'purge');
select tests.db_ev('tree_deleted', date '2027-01-16', :'t2', :user_a, 'soft');
select tests.db_ev('tree_deleted', date '2027-01-11', gen_random_uuid(), :user_b, 'permanent');
-- An account deleted with its Trees is none of the four.
select tests.db_ev('tree_deleted', date '2027-01-11', gen_random_uuid(), gen_random_uuid(), 'account');
-- Not counted: the Internal account's own delete and restore (the database
-- writes them with no internal tag), the test account's.
select tests.db_ev('tree_deleted', date '2027-01-20', :'ti', :internal, 'soft');
select tests.db_ev('tree_restored', date '2027-01-20', :'ti', :internal);
select tests.db_ev('tree_deleted', date '2027-01-20', :'tt', :tester, 'permanent');

-- ---------------------------------------------------------------- returning Owners

\set o1 '''26262626-0000-4000-e000-000000000001'''
\set o2 '''26262626-0000-4000-e000-000000000002'''
\set o3 '''26262626-0000-4000-e000-000000000003'''
\set o4 '''26262626-0000-4000-e000-000000000004'''
-- One Owner-side browser Event at 12:00 LA on `day`.
create function tests.owner_ev(name text, day date, owner uuid, page text default null)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, user_id, tree_id, props, env, domain_kind, device)
  values (name, (day::timestamp + interval '12 hours') at time zone 'America/Los_Angeles', 'browser', gen_random_uuid(), owner,
          case when name = 'copy_link' then gen_random_uuid() end,
          case when page is null then '{}'::jsonb else jsonb_build_object('page', page, 'signed_in', true) end,
          'production', 'main', 'desktop')
$$;
-- o1: first Tree 01-10, copied a link 01-18. o2: first Tree 01-11, back only that
-- same day, and on the Demo tree (not an Owner page) 01-15. o3: first Tree 01-12,
-- a photo today. o4: first Tree 01-15, too young, active today.
-- o5: on Your trees 01-10, first Tree only 01-12, never back: not returned.
-- A (Trees table only, first made 01-05): Your trees 01-19. B (t3): nothing.
select tests.db_ev('tree_created', date '2027-01-10', gen_random_uuid(), :o1);
select tests.owner_ev('copy_link', date '2027-01-18', :o1);
select tests.db_ev('tree_created', date '2027-01-11', gen_random_uuid(), :o2);
select tests.owner_ev('page_view', date '2027-01-11', :o2, 'owner');
select tests.db_ev('photo_added', date '2027-01-11', gen_random_uuid(), :o2);
select tests.owner_ev('page_view', date '2027-01-15', :o2, 'demo');
select tests.db_ev('tree_created', date '2027-01-12', gen_random_uuid(), :o3);
select tests.db_ev('photo_added', date '2027-01-20', gen_random_uuid(), :o3);
select tests.db_ev('tree_created', date '2027-01-15', gen_random_uuid(), :o4);
select tests.owner_ev('copy_link', date '2027-01-20', :o4);
select tests.owner_ev('page_view', date '2027-01-19', :user_a, 'trees');
\set o5 '''26262626-0000-4000-e000-000000000005'''
select tests.owner_ev('page_view', date '2027-01-10', :o5, 'trees');
select tests.db_ev('tree_created', date '2027-01-12', gen_random_uuid(), :o5);
-- Not counted: the Internal account, back today.
select tests.db_ev('tree_created', date '2027-01-10', :'ti', :internal);
select tests.owner_ev('copy_link', date '2027-01-20', :internal);

-- A scene row with nothing in it.
create function tests.zero_scene() returns jsonb language sql as $$
  select '{"starts": 0, "unsupported": 0, "not_ready": 0, "no_result": 0, "p50_ms": null, "p90_ms": null}'::jsonb
$$;
grant execute on function tests.zero_scene() to service_role;

:as_service
select christmas_tree.dashboard_growth_more(date '2027-01-20', '{26262626-0000-4000-a000-0000000000a1}') as doc \gset

select tests.ok('the document has exactly its six keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['deletions', 'pin', 'pin_locked_now', 'recording_start', 'returning_owners', 'scene']);
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['scene', 'pin', 'deletions', 'returning_owners']) m));
select tests.ok('recording starts on the first recorded day, not the earlier test run',
  :'doc'::jsonb ->> 'recording_start' = '2027-01-10');

-- The scene: four pages, two devices each, and all of them together.
select tests.ok('the scene has every page and device',
  (select bool_and(
     (select array_agg(p order by p) from jsonb_object_keys(:'doc'::jsonb -> 'scene' -> w -> 'by_page') p) = array['demo', 'landing', 'owner', 'tree']
     and (select bool_and((select array_agg(d order by d) from jsonb_object_keys(:'doc'::jsonb -> 'scene' -> w -> 'by_page' -> p) d) = array['desktop', 'mobile'])
            from jsonb_object_keys(:'doc'::jsonb -> 'scene' -> w -> 'by_page') p))
     from unnest(array['today', '7d', 'launch']) w));
select tests.ok('scene today: starts matched to results by attempt id, a start without one in the denominator',
  :'doc'::jsonb -> 'scene' -> 'today' -> 'by_page' -> 'landing' = '{
    "desktop": {"starts": 4, "unsupported": 1, "not_ready": 0, "no_result": 1, "p50_ms": 1000, "p90_ms": 1160},
    "mobile":  {"starts": 1, "unsupported": 0, "not_ready": 1, "no_result": 0, "p50_ms": null, "p90_ms": null}}'::jsonb
  and :'doc'::jsonb -> 'scene' -> 'today' -> 'by_page' -> 'tree' -> 'mobile' = tests.zero_scene()
  and :'doc'::jsonb -> 'scene' -> 'today' -> 'all'
      = '{"starts": 5, "unsupported": 1, "not_ready": 1, "no_result": 1, "p50_ms": 1000, "p90_ms": 1160}'::jsonb,
  :'doc'::jsonb ->> 'scene');
select tests.ok('scene last 7 days: a result the next day counts on its start''s day',
  :'doc'::jsonb -> 'scene' -> '7d' -> 'by_page' -> 'landing' -> 'desktop'
      = '{"starts": 5, "unsupported": 1, "not_ready": 0, "no_result": 1, "p50_ms": 1200, "p90_ms": 1840}'::jsonb
  and :'doc'::jsonb -> 'scene' -> '7d' -> 'by_page' -> 'tree' -> 'mobile'
      = '{"starts": 2, "unsupported": 0, "not_ready": 1, "no_result": 0, "p50_ms": 3000, "p90_ms": 3000}'::jsonb
  and :'doc'::jsonb -> 'scene' -> '7d' -> 'by_page' -> 'demo' -> 'desktop' = tests.zero_scene()
  and :'doc'::jsonb -> 'scene' -> '7d' -> 'all'
      = '{"starts": 8, "unsupported": 1, "not_ready": 2, "no_result": 1, "p50_ms": 1600, "p90_ms": 2700}'::jsonb,
  :'doc'::jsonb -> 'scene' ->> '7d');
select tests.ok('scene since recording started',
  :'doc'::jsonb -> 'scene' -> 'launch' -> 'by_page' -> 'demo' -> 'desktop'
      = '{"starts": 1, "unsupported": 0, "not_ready": 0, "no_result": 0, "p50_ms": 500, "p90_ms": 500}'::jsonb
  and :'doc'::jsonb -> 'scene' -> 'launch' -> 'by_page' -> 'owner' -> 'desktop' = tests.zero_scene()
  and :'doc'::jsonb -> 'scene' -> 'launch' -> 'all'
      = '{"starts": 9, "unsupported": 1, "not_ready": 2, "no_result": 1, "p50_ms": 1200, "p90_ms": 2600}'::jsonb,
  :'doc'::jsonb -> 'scene' ->> 'launch');

select tests.ok('PIN pairs (visitor x Tree): saw it, then got it right; got locked',
  :'doc'::jsonb -> 'pin' = '{
    "today":  {"shown": 4, "ok": 1, "locked": 1},
    "7d":     {"shown": 6, "ok": 2, "locked": 1},
    "launch": {"shown": 7, "ok": 3, "locked": 1}}'::jsonb,
  :'doc'::jsonb ->> 'pin');
select tests.ok('Trees locked right now: a counted Tree that is not deleted, from the table',
  (:'doc'::jsonb ->> 'pin_locked_now')::int - (:'base'::jsonb ->> 'pin_locked_now')::int = 1);

select tests.ok('Delete, Delete permanently, clean-up and Restore per window',
  :'doc'::jsonb -> 'deletions' = '{
    "today":  {"soft": 2, "permanent": 1, "purge": 0, "restored": 1},
    "7d":     {"soft": 3, "permanent": 1, "purge": 1, "restored": 1},
    "launch": {"soft": 3, "permanent": 2, "purge": 1, "restored": 1}}'::jsonb,
  :'doc'::jsonb ->> 'deletions');

select tests.ok('returning Owners: first Tree at least 7 days old, an Owner-side Event on a later day in the window',
  (select jsonb_object_agg(w, jsonb_build_object(
            'eligible', (:'doc'::jsonb -> 'returning_owners' -> w ->> 'eligible')::int
                        - (:'base'::jsonb -> 'returning_owners' -> w ->> 'eligible')::int,
            'returned', (:'doc'::jsonb -> 'returning_owners' -> w ->> 'returned')::int))
     from unnest(array['today', '7d', 'launch']) w)
  = '{"today": {"eligible": 6, "returned": 1}, "7d": {"eligible": 6, "returned": 3}, "launch": {"eligible": 6, "returned": 3}}'::jsonb,
  :'doc'::jsonb ->> 'returning_owners');

select tests.ok('without its id, the Internal account''s Events and Tree count',
  (select (d -> 'deletions' -> 'today' ->> 'restored')::int = 2
          and (d -> 'pin' -> 'today' ->> 'locked')::int = 2
          and (d -> 'returning_owners' -> 'today' ->> 'returned')::int = 2
          and (d ->> 'pin_locked_now')::int - (:'base'::jsonb ->> 'pin_locked_now')::int = 2
     from christmas_tree.dashboard_growth_more(date '2027-01-20', '{}') as f(d)));

-- ---------------------------------------------------------------- the real delete flows, today

:as_admin
delete from christmas_tree.events;
-- Delete permanently straight away: claimed, then the row goes.
:as_c
select tests.lives('C creates a Tree', $$select christmas_tree.create_tree('Now')$$);
:as_admin
select id as now_id from christmas_tree.trees where name = 'Now' and owner_id = :user_c \gset
:as_c
select tests.ok('C claims it (Delete permanently)', christmas_tree.claim_own_tree(:'now_id') = :'now_id');
:as_admin
delete from christmas_tree.trees where id = :'now_id' and purge_claimed_at is not null;
-- From the deleted Trees: Delete first, Delete permanently later.
:as_c
select tests.lives('C creates another', $$select christmas_tree.create_tree('Later')$$);
:as_admin
select id as later_id from christmas_tree.trees where name = 'Later' and owner_id = :user_c \gset
:as_c
select tests.affects('C deletes it', $$update christmas_tree.trees set deleted_at = now() where name = 'Later'$$, 1);
select tests.ok('C deletes it permanently', christmas_tree.claim_own_tree(:'later_id') = :'later_id');
:as_admin
delete from christmas_tree.trees where id = :'later_id' and purge_claimed_at is not null;
:as_service
select tests.ok('a permanent delete counts once, as Delete permanently, never also as Delete',
  christmas_tree.dashboard_growth_more((now() at time zone 'America/Los_Angeles')::date, '{}') -> 'deletions' -> 'today'
  = '{"soft": 1, "permanent": 2, "purge": 0, "restored": 0}'::jsonb);

-- No Event at all: zeros, not nulls, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_growth_more(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, every count is 0, no percentile',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'scene' -> 'launch' -> 'all' = tests.zero_scene()
  and :'empty'::jsonb -> 'pin' -> '7d' = '{"shown": 0, "ok": 0, "locked": 0}'::jsonb
  and :'empty'::jsonb -> 'deletions' -> 'today' = '{"soft": 0, "permanent": 0, "purge": 0, "restored": 0}'::jsonb
  and (:'empty'::jsonb -> 'returning_owners' -> 'today' ->> 'returned')::int = 0);

\ir _report.psql
