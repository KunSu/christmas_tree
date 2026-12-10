-- dashboard_demo: the Dashboard's Demo tree group ("示例树"). Security
-- definer, callable by service_role only (the Dashboard's server-side
-- loader). Takes the LA day the server considers today and the Internal
-- account ids, applies the shared rules
-- (20261210000000_christmas_tree_dashboard_counted.sql), and answers one
-- jsonb document; its TypeScript twin is `DemoResult` in src/dashboard/types.ts:
--   recording_start       the first recorded LA day ('launch' starts there)
--   visitors              per window: distinct Visitor IDs with a Demo tree
--                         page view; from_landing = those with at least one
--                         view in the window that came through the landing
--                         page's link (from=landing), other = the rest, all =
--                         both
--   make_own_clicks       per window: {demo, not_found, deleted} x {people,
--                         clicks} of "Make your own tree"; only demo is the
--                         Demo tree's, the same button on the not-found and
--                         deleted pages is counted apart
--   make_own_rate         per window: visitors = all Demo tree visitors (the
--                         button shows to everyone, signed in or not);
--                         clicked = those of them who clicked it on the Demo
--                         tree in the same window
--   landing_to_demo_rate  per window: visitors = signed-out landing visitors
--                         (as dashboard_landing counts them); clicked = those
--                         of them who clicked "Open the demo tree" signed out
--                         in the same window
--   visitors_daily        Demo tree visitors per LA day, 365 days ending
--                         today, null before recording started
-- Page Events count on the main domain only, as on the landing group.
create function christmas_tree.dashboard_demo(p_today date, p_internal_ids uuid[])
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
    select e.name, e.day, e.visitor_id, e.props
      from christmas_tree._dashboard_events(p_internal_ids, array['page_view', 'click_make_own', 'click_open_demo'],
                                            least(v_start, p_today - 364)) e
     where e.day <= p_today and e.domain_kind = 'main'
       and (e.name <> 'page_view' or e.props ->> 'page' in ('demo', 'landing'))
  ),
  demo_views as (select day, visitor_id, coalesce(props ->> 'from' = 'landing', false) as from_landing
                   from ev where name = 'page_view' and props ->> 'page' = 'demo'),
  make_own as (select day, visitor_id, props ->> 'page' as page from ev where name = 'click_make_own'),
  landing_views as (select day, visitor_id from ev
                     where name = 'page_view' and props ->> 'page' = 'landing' and props -> 'signed_in' = 'false'::jsonb),
  open_demo as (select day, visitor_id from ev
                 where name = 'click_open_demo' and props -> 'signed_in' = 'false'::jsonb),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start))
  select jsonb_build_object(
    'recording_start', v_start,
    'visitors', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object(
                 'from_landing', count(*) filter (where p.from_landing),
                 'other', count(*) filter (where not p.from_landing),
                 'all', count(*))
                 from (select v.visitor_id, bool_or(v.from_landing) as from_landing
                         from demo_views v where v.visitor_id is not null and v.day between w.from_day and p_today
                        group by v.visitor_id) p))
        from windows w),
    'make_own_clicks', (
      select jsonb_object_agg(w.key, (
               select jsonb_object_agg(pg.page, jsonb_build_object(
                        'people', (select count(distinct c.visitor_id) from make_own c
                                    where c.page = pg.page and c.day between w.from_day and p_today),
                        'clicks', (select count(*) from make_own c
                                    where c.page = pg.page and c.day between w.from_day and p_today)))
                 from unnest(array['demo', 'not_found', 'deleted']) pg(page)))
        from windows w),
    'make_own_rate', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'clicked', (select count(*) from (
                             select v.visitor_id from demo_views v where v.visitor_id is not null and v.day between w.from_day and p_today
                             intersect
                             select c.visitor_id from make_own c where c.page = 'demo' and c.day between w.from_day and p_today) x),
               'visitors', (select count(distinct v.visitor_id) from demo_views v where v.day between w.from_day and p_today)))
        from windows w),
    'landing_to_demo_rate', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'clicked', (select count(*) from (
                             select l.visitor_id from landing_views l where l.visitor_id is not null and l.day between w.from_day and p_today
                             intersect
                             select o.visitor_id from open_demo o where o.day between w.from_day and p_today) x),
               'visitors', (select count(distinct l.visitor_id) from landing_views l where l.day between w.from_day and p_today)))
        from windows w),
    'visitors_daily', christmas_tree._dashboard_series(p_today, v_start, (
      select coalesce(jsonb_object_agg(d.day, d.n), '{}'::jsonb)
        from (select v.day, count(distinct v.visitor_id) as n from demo_views v group by v.day) d))
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_demo(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_demo(date, uuid[]) to service_role;
