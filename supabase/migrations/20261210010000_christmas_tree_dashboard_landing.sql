-- dashboard_landing: the Dashboard's landing group ("首页"), the first of its
-- reading functions. Security definer, callable by service_role only (the
-- Dashboard's server-side loader). Takes the LA day the server considers
-- today and the Internal account ids, applies the shared rules
-- (20261210000000_christmas_tree_dashboard_counted.sql), and answers one
-- jsonb document; its TypeScript twin is `LandingResult` in
-- src/dashboard/types.ts:
--   recording_start  the first recorded LA day ('launch' starts there)
--   visitors         per window: signed_out (distinct Visitor IDs with a
--                    signed-out landing view), signed_in (the same, signed in),
--                    page_views (every landing view)
--   sign_in_clicks   per window: {hero, footer, all} x {people, clicks} of
--                    "Continue with Google" (hero = top, footer = bottom)
--   sign_in_rate     per window: visitors = signed_out above; clicked = those
--                    of them who clicked sign in in the same window (signed-in
--                    people see no sign-in button, so they are in neither)
--   visitors_daily   signed-out landing visitors per LA day, 365 days ending
--                    today, null before recording started
-- Landing views count on the main domain only: a Dedicated domain's root is
-- its Tree, not the landing page.
create function christmas_tree.dashboard_landing(p_today date, p_internal_ids uuid[])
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
      from christmas_tree._dashboard_events(p_internal_ids, array['page_view', 'click_sign_in'],
                                            least(v_start, p_today - 364)) e
     where e.day <= p_today and e.domain_kind = 'main'
       and (e.name = 'click_sign_in' or e.props ->> 'page' = 'landing')
  ),
  views as (select day, visitor_id, props -> 'signed_in' = 'false'::jsonb as signed_out,
                   props -> 'signed_in' = 'true'::jsonb as signed_in
              from ev where name = 'page_view'),
  clicks as (select day, visitor_id, props ->> 'placement' as placement from ev where name = 'click_sign_in'),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start))
  select jsonb_build_object(
    'recording_start', v_start,
    'visitors', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'signed_out', (select count(distinct v.visitor_id) from views v where v.signed_out and v.day between w.from_day and p_today),
               'signed_in', (select count(distinct v.visitor_id) from views v where v.signed_in and v.day between w.from_day and p_today),
               'page_views', (select count(*) from views v where v.day between w.from_day and p_today)))
        from windows w),
    'sign_in_clicks', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object(
                 'hero', jsonb_build_object('people', count(distinct c.visitor_id) filter (where c.placement = 'hero'),
                                            'clicks', count(*) filter (where c.placement = 'hero')),
                 'footer', jsonb_build_object('people', count(distinct c.visitor_id) filter (where c.placement = 'footer'),
                                              'clicks', count(*) filter (where c.placement = 'footer')),
                 'all', jsonb_build_object('people', count(distinct c.visitor_id), 'clicks', count(*)))
                 from clicks c where c.day between w.from_day and p_today))
        from windows w),
    'sign_in_rate', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'clicked', (select count(*) from (
                             select v.visitor_id from views v where v.signed_out and v.visitor_id is not null and v.day between w.from_day and p_today
                             intersect
                             select c.visitor_id from clicks c where c.day between w.from_day and p_today) x),
               'visitors', (select count(distinct v.visitor_id) from views v where v.signed_out and v.day between w.from_day and p_today)))
        from windows w),
    'visitors_daily', christmas_tree._dashboard_series(p_today, v_start, (
      select coalesce(jsonb_object_agg(d.day, d.n), '{}'::jsonb)
        from (select v.day, count(distinct v.visitor_id) as n from views v where v.signed_out group by v.day) d))
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_landing(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_landing(date, uuid[]) to service_role;
