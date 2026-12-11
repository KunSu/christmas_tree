-- dashboard_funnel, last touch (Kun, 2026-12-11): the funnel's two paths are
-- now told apart by where the deciding landing view came from, not by any
-- "Make your own tree" click before the sign-in click (which had no lower
-- bound, so a Demo tree visit weeks before still made a later visit "through
-- the Demo tree"). Same signature, document and privileges as
-- 20261210060000_christmas_tree_dashboard_funnel.sql, whose header describes
-- everything else; only via_demo changes:
--
-- Recording is unchanged: a landing view carries no source, it is inferred.
-- A landing view (signed out, main domain, as for arrivals) comes from the
-- Demo tree when the same visitor clicked "Make your own tree" on the Demo
-- tree (not the not-found or deleted page) earlier on the same LA day, and it
-- is their first landing view after that click. A visitor who clicks sign in
-- within their 7 days takes the source of their last landing view at or
-- before that click; everyone else the source of their arriving view.
-- Residual: several tabs (the view after the click is not the one signed in
-- from), or a Demo tree click that day that did not lead to that view.
create or replace function christmas_tree.dashboard_funnel(p_today date, p_internal_ids uuid[])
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
    select e.name, e.ts, e.visitor_id, e.user_id, e.tree_id, e.props, e.day, e.domain_kind
      from christmas_tree._dashboard_events(p_internal_ids,
             array['page_view', 'click_make_own', 'click_sign_in', 'auth_result', 'tree_created', 'photo_added', 'copy_link'],
             '-infinity'::date) e
     where e.day <= p_today
       -- Of the page views, only the landing page's are ever used: keep the rest out of the scan's result.
       and (e.name <> 'page_view' or e.props ->> 'page' = 'landing')
  ),
  delivered as materialized (
    select d.tree_id, d.delivered_at from christmas_tree._dashboard_delivered_trees(p_internal_ids, p_today) d
  ),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start)),
  -- The signed-out landing views on the main domain, each with the visitor's landing view before it.
  landings as materialized (
    select v.visitor_id, v.ts, v.day, lag(v.ts) over (partition by v.visitor_id order by v.ts) as prev_at
      from ev v
     where v.name = 'page_view' and v.props ->> 'page' = 'landing' and v.props -> 'signed_in' = 'false'::jsonb
       and v.domain_kind = 'main' and v.visitor_id is not null
  ),
  arrivals as (
    select w.key, l.visitor_id, min(l.ts) as at
      from windows w
      join landings l on l.day between w.from_day and p_today
     group by w.key, l.visitor_id
  ),
  -- Every step's Events once, keyed for joins (never a scan per visitor).
  demo_clicks as (
    select m.visitor_id, m.ts, m.day from ev m
     where m.name = 'click_make_own' and m.props ->> 'page' = 'demo' and m.visitor_id is not null
  ),
  -- Each landing view's source: from the Demo tree when it is the first landing view after a
  -- "Make your own tree" there earlier the same LA day.
  sources as (
    select l.visitor_id, l.ts,
           exists (select 1 from demo_clicks m
                    where m.visitor_id = l.visitor_id and m.day = l.day and m.ts < l.ts
                      and (l.prev_at is null or m.ts > l.prev_at)) as via_demo
      from landings l
  ),
  clicks as (select c.visitor_id, c.ts from ev c where c.name = 'click_sign_in' and c.visitor_id is not null),
  sign_ups as (
    select s.visitor_id, s.user_id, s.ts from ev s
     where s.name = 'auth_result' and s.visitor_id is not null and s.user_id is not null
       and s.props ->> 'result' = 'ok' and s.props -> 'is_new_user' = 'true'::jsonb
  ),
  first_trees as (
    select distinct on (x.user_id) x.user_id, x.tree_id, x.ts as at from ev x
     where x.name = 'tree_created' and x.user_id is not null and x.tree_id is not null
     order by x.user_id, x.ts
  ),
  first_photos as (
    select x.tree_id, min(x.ts) as at from ev x where x.name = 'photo_added' and x.tree_id is not null group by x.tree_id
  ),
  copies as (select k.tree_id, k.ts from ev k where k.name = 'copy_link' and k.tree_id is not null),
  -- Each arrival, step by step: every step after the one before and within 7 days of arriving.
  clicked as (
    select a.key, a.visitor_id, a.at as arrived_at, a.at + interval '7 days' as until, min(c.ts) as clicked_at
      from arrivals a
      left join clicks c on c.visitor_id = a.visitor_id and c.ts >= a.at and c.ts <= a.at + interval '7 days'
     group by a.key, a.visitor_id, a.at
  ),
  signed_up as (
    select distinct on (k.key, k.visitor_id) k.*, s.user_id, s.ts as signed_up_at
      from clicked k
      left join sign_ups s on s.visitor_id = k.visitor_id and s.ts >= k.clicked_at and s.ts <= k.until
     order by k.key, k.visitor_id, s.ts nulls last
  ),
  journeys as (
    select j.key, j.visitor_id, j.arrived_at, j.until, (j.arrived_at at time zone 'America/Los_Angeles')::date as day,
           coalesce(m.via_demo, false) as via_demo,
           j.clicked_at, j.signed_up_at, t.tree_id, t.at as tree_at, p.at as photo_at, d.delivered_at
      from signed_up j
      -- The deciding landing view: the last at or before the sign-in click, or the arriving one.
      left join lateral (
        select s.via_demo from sources s
         where s.visitor_id = j.visitor_id and s.ts <= coalesce(j.clicked_at, j.arrived_at)
         order by s.ts desc, s.via_demo desc limit 1
      ) m on true
      left join first_trees t on t.user_id = j.user_id and t.at >= j.signed_up_at and t.at <= j.until
      left join first_photos p on p.tree_id = t.tree_id and p.at >= t.at and p.at <= j.until
      left join delivered d on d.tree_id = p.tree_id and d.delivered_at >= date_trunc('hour', p.at) and d.delivered_at <= j.until
  ),
  copied as (
    select distinct j.key, j.visitor_id
      from journeys j join copies k on k.tree_id = j.tree_id and k.ts >= j.tree_at and k.ts <= j.until
  ),
  -- Each step reached, with the seconds since the step before (never below 0).
  reached as (
    select j.key, j.day, j.via_demo, (c.visitor_id is not null) as copied,
           j.clicked_at is not null as clicked, j.signed_up_at is not null as signed_up, j.tree_at is not null as made_tree,
           j.photo_at is not null as added_photo, j.photo_at is not null and j.delivered_at is not null as was_delivered,
           christmas_tree._dashboard_seconds(j.arrived_at, j.clicked_at) as s_clicked,
           christmas_tree._dashboard_seconds(j.clicked_at, j.signed_up_at) as s_signed_up,
           christmas_tree._dashboard_seconds(j.signed_up_at, j.tree_at) as s_tree,
           christmas_tree._dashboard_seconds(j.tree_at, j.photo_at) as s_photo,
           case when j.photo_at is not null then christmas_tree._dashboard_seconds(j.photo_at, j.delivered_at) end as s_delivered
      from journeys j
      left join copied c on c.key = j.key and c.visitor_id = j.visitor_id
  ),
  paths as (select * from (values ('all'), ('straight'), ('via_demo')) p(path))
  select jsonb_build_object(
    'recording_start', v_start,
    'steps', (
      select jsonb_object_agg(w.key, (
               select jsonb_object_agg(p.path, (
                        select jsonb_build_object(
                          'arrived', count(*),
                          'clicked_sign_in', jsonb_build_object('people', count(*) filter (where r.clicked),
                                               'median_seconds', percentile_cont(0.5) within group (order by r.s_clicked)),
                          'signed_up', jsonb_build_object('people', count(*) filter (where r.signed_up),
                                         'median_seconds', percentile_cont(0.5) within group (order by r.s_signed_up)),
                          'first_tree', jsonb_build_object('people', count(*) filter (where r.made_tree),
                                          'median_seconds', percentile_cont(0.5) within group (order by r.s_tree)),
                          'first_photo', jsonb_build_object('people', count(*) filter (where r.added_photo),
                                           'median_seconds', percentile_cont(0.5) within group (order by r.s_photo)),
                          'delivered', jsonb_build_object('people', count(*) filter (where r.was_delivered),
                                         'median_seconds', percentile_cont(0.5) within group (order by r.s_delivered)))
                          from reached r
                         where r.key = w.key and (p.path = 'all' or (p.path = 'via_demo') = r.via_demo)))
                 from paths p))
        from windows w),
    'cohorts', (
      select jsonb_object_agg(w.key, coalesce((
               select jsonb_agg(jsonb_build_object(
                        'day', g.day, 'arrived', g.arrived, 'clicked_sign_in', g.clicked, 'signed_up', g.signed_up,
                        'first_tree', g.made_tree, 'first_photo', g.added_photo, 'delivered', g.was_delivered,
                        'in_progress', g.day > p_today - 8) order by g.day)
                 from (select r.day, count(*) as arrived, count(*) filter (where r.clicked) as clicked,
                              count(*) filter (where r.signed_up) as signed_up, count(*) filter (where r.made_tree) as made_tree,
                              count(*) filter (where r.added_photo) as added_photo,
                              count(*) filter (where r.was_delivered) as was_delivered
                         from reached r where r.key = w.key group by r.day) g), '[]'::jsonb))
        from windows w),
    'copied_link', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object('first_trees', count(*) filter (where r.made_tree),
                                         'copied', count(*) filter (where r.copied))
                 from reached r where r.key = w.key))
        from windows w)
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_funnel(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_funnel(date, uuid[]) to service_role;
