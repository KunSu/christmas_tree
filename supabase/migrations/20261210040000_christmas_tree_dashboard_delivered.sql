-- dashboard_delivered: the north star (被送达的树), the first part of the
-- Dashboard's growth group, and the delivery rule it shares with the funnel.
--
-- The delivery rule (`_dashboard_delivered_trees`): a Tree is Delivered by
-- its first tree_view that is not by the Owner (by_owner false, which the
-- sign-in backfill turns true for the Owner's own earlier views) and comes
-- from a browser that ran the page (source browser: link-preview bots never
-- send one), on a counted Tree, on either domain; everything else that counts
-- is the shared rules' (20261210000000_christmas_tree_dashboard_counted.sql).
-- One row per Delivered tree, as of the end of p_today: its id, the time of
-- that first view (cut to the hour, as tree views are stored), its LA day,
-- and its non-Owner visitors (distinct per-Tree stand-ins) up to then.
-- Known residual: an Owner opening their own link on a browser that never
-- signs in, or on a Dedicated domain, still counts. Like the shared rules,
-- only the reading functions may call it.
--
-- dashboard_delivered(p_today, p_internal_ids): security definer, callable by
-- service_role only; one jsonb document, whose TypeScript twin is
-- `DeliveredResult` in src/dashboard/types.ts:
--   recording_start    the first recorded LA day ('launch' starts there)
--   delivered          per window: Trees first Delivered in it (each once)
--   within_72h         per window: trees = Trees made in it (their tree_created)
--                      at least 72 hours before now; delivered =
--                      those of them Delivered within 72 hours of being made
--                      (a subset). A Tree made before recording started has no
--                      tree_created and is in neither.
--   visitors_per_tree  per window: trees = Trees first Delivered in it;
--                      median = the median of their non-Owner visitors up to
--                      today, null without any
--   unseen_after_copy  now (not windowed): copied = live Trees whose link was
--                      first copied at least 48 hours before now;
--                      unseen = those of them still not Delivered
--   delivered_daily    newly Delivered trees per LA day, 365 days ending today,
--                      null before recording started
-- "Now" is the end of p_today, or now() while p_today is not over (as in
-- dashboard_health), so a test can fix time with p_today alone: a Tree joins
-- the 72-hour group the moment it is 72 hours old, and one still in its 72
-- hours is never counted as not delivered.

create function christmas_tree._dashboard_delivered_trees(p_internal_ids uuid[], p_today date)
returns table (tree_id uuid, delivered_at timestamptz, day date, visitors bigint)
language sql
stable
set search_path = ''
as $$
  select e.tree_id, min(e.ts), min(e.day), count(distinct e.tree_visitor)
    from christmas_tree._dashboard_events(p_internal_ids, array['tree_view'], '-infinity'::date) e
   where e.source = 'browser' and e.by_owner is false and e.tree_id is not null and e.day <= p_today
   group by e.tree_id;
$$;

revoke all on function christmas_tree._dashboard_delivered_trees(uuid[], date) from public, anon, authenticated, service_role;

create function christmas_tree.dashboard_delivered(p_today date, p_internal_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start date := christmas_tree._dashboard_recording_start();
  -- "At least 72 / 48 hours" is counted to here.
  v_now   timestamptz := least(now(), (p_today + 1)::timestamp at time zone 'America/Los_Angeles');
  v_doc jsonb;
begin
  with delivered as materialized (
    select d.tree_id, d.delivered_at, d.day, d.visitors
      from christmas_tree._dashboard_delivered_trees(p_internal_ids, p_today) d
  ),
  ev as materialized (
    select e.name, e.ts, e.day, e.tree_id
      from christmas_tree._dashboard_events(p_internal_ids, array['tree_created', 'copy_link'], '-infinity'::date) e
     where e.day <= p_today and e.tree_id is not null
  ),
  made as (
    select m.tree_id, min(m.ts) as made_at, min(m.day) as day from ev m where m.name = 'tree_created' group by m.tree_id
  ),
  cohort as (
    select m.day, (d.delivered_at is not null and d.delivered_at <= m.made_at + interval '72 hours') as in_time
      from made m left join delivered d on d.tree_id = m.tree_id
     where m.made_at + interval '72 hours' <= v_now
  ),
  copied as (
    select c.tree_id from ev c
     where c.name = 'copy_link'
     group by c.tree_id
    having min(c.ts) + interval '48 hours' <= v_now
  ),
  waiting as (
    select c.tree_id, d.tree_id is not null as seen
      from copied c
      join christmas_tree.trees t on t.id = c.tree_id and t.deleted_at is null
      left join delivered d on d.tree_id = c.tree_id
  ),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start))
  select jsonb_build_object(
    'recording_start', v_start,
    'delivered', (
      select jsonb_object_agg(w.key, (select count(*) from delivered d where d.day between w.from_day and p_today))
        from windows w),
    'within_72h', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object('trees', count(*), 'delivered', count(*) filter (where c.in_time))
                 from cohort c where c.day between w.from_day and p_today))
        from windows w),
    'visitors_per_tree', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object('trees', count(*),
                                         'median', percentile_cont(0.5) within group (order by d.visitors))
                 from delivered d where d.day between w.from_day and p_today))
        from windows w),
    'unseen_after_copy', (
      select jsonb_build_object('copied', count(*), 'unseen', count(*) filter (where not x.seen)) from waiting x),
    'delivered_daily', christmas_tree._dashboard_series(p_today, v_start, (
      select coalesce(jsonb_object_agg(g.day, g.n), '{}'::jsonb)
        from (select d.day, count(*) as n from delivered d group by d.day) g))
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_delivered(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_delivered(date, uuid[]) to service_role;
