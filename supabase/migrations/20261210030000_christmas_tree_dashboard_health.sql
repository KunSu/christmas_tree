-- dashboard_health: the Dashboard's health group ("健康"). Security definer,
-- callable by service_role only (the Dashboard's server-side loader). Takes
-- the LA day the server considers today and the Internal account ids, applies
-- the shared rules (20261210000000_christmas_tree_dashboard_counted.sql), and
-- answers one jsonb document; its TypeScript twin is `HealthResult` in
-- src/dashboard/types.ts:
--   recording_start      the first recorded LA day ('launch' starts there)
--   sign_in              per window, grouped by each Visitor ID's first sign-in
--                        click in the window: clicked (people), succeeded (an
--                        auth_result ok on the same Visitor ID within 30
--                        minutes after that click), in_progress (not yet
--                        succeeded and clicked less than 30 minutes before
--                        now), failed (auth_result failed Events, the
--                        callback's ?signin=failed branch)
--   daily_job            the current state: last_run_at, last_awake_at (the
--                        last run that woke the database), last_purged and
--                        last_purge_failed (the last run's clean-up),
--                        awake_late (red: more than 26 hours without a
--                        successful wake-up, counted from recording start when
--                        there was none), purge_failing (yellow: the last
--                        run's clean-up failed)
--   wishlist             per window: opens, and results ok / busy / full / failed
--   photo_uploads        per window, one attempt per file: attempts, failed,
--                        failures [{stage, error, count}] most first (error
--                        null when the browser sent no code)
--   server_errors        per window: per route template ('/', '/auth/callback',
--                        '/start', '/t/[slug]'), 'other' (route 'other': any
--                        other route, 20261210070000) and 'all' (every server
--                        error, also one stored without a route)
--   server_errors_daily  server errors per LA day, 365 days ending today, null
--                        before recording started
-- "Now" is the end of p_today, or now() while p_today is not over: nothing
-- after it counts, so a test can fix time with p_today alone. No domain
-- filter: these happen wherever the site runs.
create function christmas_tree.dashboard_health(p_today date, p_internal_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_start date := christmas_tree._dashboard_recording_start();
  v_now   timestamptz := least(now(), (p_today + 1)::timestamp at time zone 'America/Los_Angeles');
  v_doc   jsonb;
begin
  with ev as materialized (
    select e.name, e.ts, e.day, e.visitor_id, e.props
      from christmas_tree._dashboard_events(p_internal_ids,
             array['click_sign_in', 'auth_result', 'cron_run', 'wishlist_open', 'wishlist_result', 'photo_upload', 'server_error'],
             least(v_start, p_today - 364)) e
     where e.day <= p_today and e.ts <= v_now
  ),
  windows as (select * from christmas_tree._dashboard_windows(p_today, v_start)),
  -- Sign-in: each visitor once per window, at their first click in it.
  firsts as (
    select w.key, c.visitor_id, min(c.ts) as first_at
      from windows w
      join ev c on c.name = 'click_sign_in' and c.visitor_id is not null and c.day between w.from_day and p_today
     group by w.key, c.visitor_id
  ),
  oks as (select visitor_id, ts from ev where name = 'auth_result' and props ->> 'result' = 'ok' and visitor_id is not null),
  judged as (
    select f.key, f.visitor_id,
           bool_or(o.ts is not null) as succeeded,
           f.first_at > v_now - interval '30 minutes' as young
      from firsts f
      left join oks o on o.visitor_id = f.visitor_id and o.ts >= f.first_at and o.ts <= f.first_at + interval '30 minutes'
     group by f.key, f.visitor_id, f.first_at
  ),
  runs as (select ts, props from ev where name = 'cron_run'),
  last_run as (select ts, props from runs order by ts desc limit 1),
  last_awake as (select max(ts) as at from runs where props -> 'awake_ok' = 'true'::jsonb),
  uploads as (select day, props from ev where name = 'photo_upload'),
  errors as (select day, props ->> 'route' as route from ev where name = 'server_error')
  select jsonb_build_object(
    'recording_start', v_start,
    'sign_in', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'clicked', (select count(*) from judged j where j.key = w.key),
               'succeeded', (select count(*) from judged j where j.key = w.key and j.succeeded),
               'in_progress', (select count(*) from judged j where j.key = w.key and not j.succeeded and j.young),
               'failed', (select count(*) from ev a where a.name = 'auth_result' and a.props ->> 'result' = 'failed'
                            and a.day between w.from_day and p_today)))
        from windows w),
    'daily_job', jsonb_build_object(
      'last_run_at', (select ts from last_run),
      'last_awake_at', (select at from last_awake),
      'last_purged', (select (props ->> 'purged')::bigint from last_run),
      'last_purge_failed', (select (props ->> 'purge_failed')::bigint from last_run),
      'awake_late', v_now > greatest((select at from last_awake), v_start::timestamp at time zone 'America/Los_Angeles')
                              + interval '26 hours',
      'purge_failing', coalesce((select (props ->> 'purge_failed')::bigint > 0 from last_run), false)),
    'wishlist', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object(
                 'opens', count(*) filter (where x.name = 'wishlist_open'),
                 'ok', count(*) filter (where x.name = 'wishlist_result' and x.props ->> 'result' = 'ok'),
                 'busy', count(*) filter (where x.name = 'wishlist_result' and x.props ->> 'result' = 'busy'),
                 'full', count(*) filter (where x.name = 'wishlist_result' and x.props ->> 'result' = 'full'),
                 'failed', count(*) filter (where x.name = 'wishlist_result' and x.props ->> 'result' = 'failed'))
                 from ev x where x.name in ('wishlist_open', 'wishlist_result') and x.day between w.from_day and p_today))
        from windows w),
    'photo_uploads', (
      select jsonb_object_agg(w.key, jsonb_build_object(
               'attempts', (select count(*) from uploads u where u.day between w.from_day and p_today),
               'failed', (select count(*) from uploads u where u.props ->> 'result' = 'failed' and u.day between w.from_day and p_today),
               'failures', coalesce((
                 select jsonb_agg(jsonb_build_object('stage', f.stage, 'error', f.error, 'count', f.n)
                                  order by f.n desc, f.stage nulls last, f.error nulls last)
                   from (select u.props ->> 'stage' as stage, u.props ->> 'error_code' as error, count(*) as n
                           from uploads u where u.props ->> 'result' = 'failed' and u.day between w.from_day and p_today
                          group by 1, 2) f), '[]'::jsonb)))
        from windows w),
    'server_errors', (
      select jsonb_object_agg(w.key, (
               select jsonb_build_object(
                 '/', count(*) filter (where s.route = '/'),
                 '/auth/callback', count(*) filter (where s.route = '/auth/callback'),
                 '/start', count(*) filter (where s.route = '/start'),
                 '/t/[slug]', count(*) filter (where s.route = '/t/[slug]'),
                 'other', count(*) filter (where s.route = 'other'),
                 'all', count(*))
                 from errors s where s.day between w.from_day and p_today))
        from windows w),
    'server_errors_daily', christmas_tree._dashboard_series(p_today, v_start, (
      select coalesce(jsonb_object_agg(d.day, d.n), '{}'::jsonb)
        from (select s.day, count(*) as n from errors s group by s.day) d))
  ) into v_doc;
  return v_doc;
end;
$$;

revoke all on function christmas_tree.dashboard_health(date, uuid[]) from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_health(date, uuid[]) to service_role;
