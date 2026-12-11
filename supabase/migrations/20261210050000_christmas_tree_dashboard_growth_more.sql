-- dashboard_growth_more: the rest of the Dashboard's growth group ("增长"),
-- beside its Delivered trees function. Security definer, callable by
-- service_role only (the Dashboard's server-side loader). Takes the LA day the
-- server considers today and the Internal account ids, applies the shared
-- rules (20261210000000_christmas_tree_dashboard_counted.sql), and answers one
-- jsonb document; its TypeScript twin is `GrowthMoreResult` in
-- src/dashboard/types.ts. Every windowed value is {today, 7d, launch}:
--   recording_start   the first recorded LA day ('launch' starts there)
--   scene             the 3D scene's attempts: {all, by_page: {landing, demo,
--                     tree, owner} x {mobile, desktop}}, each {starts,
--                     unsupported (no WebGL), not_ready (not shown within 15
--                     seconds), no_result, p50_ms, p90_ms}. An attempt is a
--                     scene_start, counted on its own day, page and device; its
--                     result is the scene_load with the same attempt id
--                     (whenever it came); a start without one stays in
--                     starts, as no_result. The percentiles are of the shown
--                     ones' ms, null when none. Main domain only (a Dedicated
--                     domain shows an imported Tree); a start without a
--                     device is in no row.
--   pin               PIN friction per visitor and Tree (the per-Tree stand-in;
--                     never the Owner's): shown = pairs that saw the PIN page,
--                     ok = those of them that got it right in the window, at
--                     or after first seeing it (both are cut to the hour),
--                     locked = pairs whose try locked the Tree
--   pin_locked_now    counted Trees, not deleted, locked right now (the table)
--   deletions         Delete (soft), Delete permanently (permanent), the 30-day
--                     clean-up (purge), Restore (restored); a Tree gone with
--                     its account is none of these
--   returning_owners  eligible = Owners whose first Tree (from tree_created or
--                     the Trees table, the earlier) is at least 7 LA days old
--                     today; returned = those of them with an Owner-side Event
--                     (photo_added, copy_link, a view of their own pages) in
--                     the window, on an LA day after that first Tree's
create function christmas_tree.dashboard_growth_more(p_today date, p_internal_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start date := christmas_tree._dashboard_recording_start();
  v_doc   jsonb;
begin
  with ev as materialized (
    select e.name, e.ts, e.day, e.user_id, e.tree_id, e.tree_visitor, e.by_owner, e.props, e.domain_kind, e.device
      from christmas_tree._dashboard_events(p_internal_ids,
             array['scene_start', 'scene_load', 'pin_result', 'tree_deleted', 'tree_restored',
                   'tree_created', 'photo_added', 'copy_link', 'page_view'],
             least(v_start, p_today - 6)) e
     where e.day <= p_today
       and (e.name <> 'page_view' or e.props ->> 'page' in ('owner', 'trees'))
  ),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start)),
  pages (page) as (values ('landing'), ('demo'), ('tree'), ('owner')),
  devices (device) as (values ('mobile'), ('desktop')),

  -- The 3D scene: each start with the first result of the same attempt.
  loads as (
    select distinct on (e.props ->> 'attempt_id') e.props ->> 'attempt_id' as attempt,
           e.props ->> 'result' as result, (e.props ->> 'ms')::int as ms
      from ev e
     where e.name = 'scene_load' and e.props ? 'attempt_id'
     order by e.props ->> 'attempt_id', e.ts
  ),
  attempts as (
    select s.day, s.props ->> 'page' as page, s.device, l.result, l.ms
      from ev s
      left join loads l on l.attempt = s.props ->> 'attempt_id'
     where s.name = 'scene_start' and s.domain_kind = 'main'
  ),
  scene as (
    select w.key, p.page, d.device, grouping(p.page, d.device) <> 0 as is_all,
           jsonb_build_object(
             'starts', count(a.day),
             'unsupported', count(a.day) filter (where a.result = 'unsupported'),
             'not_ready', count(a.day) filter (where a.result = 'not_ready_15s'),
             'no_result', count(a.day) filter (where a.result is null),
             'p50_ms', round(percentile_cont(0.5) within group (order by a.ms) filter (where a.result = 'ok'))::int,
             'p90_ms', round(percentile_cont(0.9) within group (order by a.ms) filter (where a.result = 'ok'))::int
           ) as row
      from windows w
     cross join pages p
     cross join devices d
      left join attempts a on a.page = p.page and a.device = d.device and a.day between w.from_day and p_today
     group by grouping sets ((w.key), (w.key, p.page, d.device))
  ),

  -- PIN friction: one pair per Tree and per-Tree visitor stand-in.
  pins as (
    select e.day, e.ts, e.tree_id, e.tree_visitor, e.props ->> 'result' as result
      from ev e
     where e.name = 'pin_result' and e.tree_visitor is not null and e.by_owner is not true
  ),
  pin_pairs as (
    select w.key, bool_or(p.result = 'shown') as shown,
           coalesce(max(p.ts) filter (where p.result = 'ok') >= min(p.ts) filter (where p.result = 'shown'), false) as ok,
           bool_or(p.result = 'locked') as locked
      from windows w
      join pins p on p.day between w.from_day and p_today
     group by w.key, p.tree_id, p.tree_visitor
  ),

  -- Returning Owners.
  first_trees as (
    select f.owner, min(f.day) as first_day
      from (
        select e.user_id as owner, e.day from ev e where e.name = 'tree_created' and e.user_id is not null
        union all
        select t.owner_id, (t.created_at at time zone 'America/Los_Angeles')::date
          from christmas_tree.trees t
         where not exists (select 1 from christmas_tree._dashboard_excluded_accounts(p_internal_ids) x where x = t.owner_id)
      ) f
     group by f.owner
  ),
  eligible as (select owner, first_day from first_trees where first_day <= p_today - 7),
  owner_days as (
    select distinct e.user_id as owner, e.day
      from ev e
     where e.user_id is not null and e.name in ('photo_added', 'copy_link', 'page_view')
  )

  select jsonb_build_object(
    'recording_start', v_start,
    'scene', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'all', (select s.row from scene s where s.key = w.key and s.is_all),
               'by_page', (
                 select jsonb_object_agg(p.page, (
                          select jsonb_object_agg(s.device, s.row)
                            from scene s where s.key = w.key and not s.is_all and s.page = p.page))
                   from pages p)))
        from windows w),
    'pin', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'shown', (select count(*) from pin_pairs x where x.key = w.key and x.shown),
               'ok', (select count(*) from pin_pairs x where x.key = w.key and x.shown and x.ok),
               'locked', (select count(*) from pin_pairs x where x.key = w.key and x.locked)))
        from windows w),
    'pin_locked_now', (
      select count(*)
        from christmas_tree.trees t
       where t.pin_locked_until > now() and t.deleted_at is null
         and not exists (select 1 from christmas_tree._dashboard_excluded_trees(p_internal_ids) x where x = t.id)),
    'deletions', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object(
                 'soft', count(*) filter (where e.name = 'tree_deleted' and e.props ->> 'mode' = 'soft'),
                 'permanent', count(*) filter (where e.name = 'tree_deleted' and e.props ->> 'mode' = 'permanent'),
                 'purge', count(*) filter (where e.name = 'tree_deleted' and e.props ->> 'mode' = 'purge'),
                 'restored', count(*) filter (where e.name = 'tree_restored'))
                 from ev e
                where e.name in ('tree_deleted', 'tree_restored') and e.day between w.from_day and p_today))
        from windows w),
    'returning_owners', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'eligible', (select count(*) from eligible),
               'returned', (select count(*) from eligible o
                             where exists (select 1 from owner_days d
                                            where d.owner = o.owner and d.day > o.first_day
                                              and d.day between w.from_day and p_today))))
        from windows w)
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_growth_more(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_growth_more(date, uuid[]) to service_role;
