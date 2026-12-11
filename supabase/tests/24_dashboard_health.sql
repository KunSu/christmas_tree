-- dashboard_health: the health group's reading function. Only service_role
-- may call it. For a given LA day and the Internal account ids it answers the
-- sign-in success rate (grouped by first click, success within 30 minutes on
-- the same Visitor ID, young clicks in progress, failures counted), the daily
-- job's last run judged in two parts (red after 26 hours without a successful
-- wake-up, yellow when its clean-up failed), Wish list opens and results,
-- photo upload failures per file by stage and error, and server errors per
-- route template plus "other", with their 365-day series.
--
-- Today is fixed at 2026-11-20, a day already over, so "now" for the
-- function is the end of that day (2026-11-21 00:00 LA); recording starts
-- 11-10.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_health',
  $$select christmas_tree.dashboard_health(date '2026-11-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_health',
  $$select christmas_tree.dashboard_health(date '2026-11-20', '{}')$$, 'permission denied');

:as_admin
delete from christmas_tree.events;

-- Visitor n is 33333333-…-n; user n is 33333333-…-b…-n. `at` is LA wall-clock time.
create function tests.vid(n int) returns uuid language sql as $$
  select ('33333333-0000-4000-a000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.uid(n int) returns uuid language sql as $$
  select ('33333333-0000-4000-b000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.at(t text) returns timestamptz language sql as $$
  select t::timestamp at time zone 'America/Los_Angeles' $$;
create function tests.ev(name text, at text, props jsonb default '{}', vid int default null, source text default 'browser',
                         uid int default null, env text default 'production', test boolean default false,
                         bot boolean default false, internal boolean default false)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, user_id, props, env, domain_kind, device, is_test, is_bot, is_internal)
  values (name, tests.at(at), source, case when vid is null then null else tests.vid(vid) end,
          case when uid is null then null else tests.uid(uid) end, props, env,
          case when source = 'browser' then 'main' end, case when source = 'browser' then 'desktop' end, test, bot, internal)
$$;
create function tests.click(n int, at text, test boolean default false) returns void language sql as $$
  select tests.ev('click_sign_in', at, '{"placement": "hero"}', n, test => test) $$;
create function tests.auth(n int, at text, result text, test boolean default false) returns void language sql as $$
  select tests.ev('auth_result', at, jsonb_build_object('result', result, 'is_new_user', false), n, 'server', test => test) $$;

-- Sign-in. 1: ok 10 minutes after the first click; its second click is not a second person.
select tests.click(1, '2026-11-20 10:00');
select tests.auth(1, '2026-11-20 10:10', 'ok');
select tests.click(1, '2026-11-20 10:20');
-- 2: ok only 45 minutes after the click, and a failure before it.
select tests.click(2, '2026-11-20 10:00');
select tests.auth(2, '2026-11-20 10:05', 'failed');
select tests.auth(2, '2026-11-20 10:45', 'ok');
-- 3: clicked 15 minutes before the end of the day, nothing yet: in progress.
select tests.click(3, '2026-11-20 23:45');
-- 4: clicked 10 minutes before the end and already signed in: a success, not in progress.
select tests.click(4, '2026-11-20 23:50');
select tests.auth(4, '2026-11-20 23:55', 'ok');
-- 5: signed in on 11-17; clicked again today without signing in.
select tests.click(5, '2026-11-17 10:00');
select tests.auth(5, '2026-11-17 10:05', 'ok');
select tests.click(5, '2026-11-20 09:00');
-- 6: on the first recorded day, failed.
select tests.click(6, '2026-11-10 10:00');
select tests.auth(6, '2026-11-10 10:02', 'failed');
-- 9 clicked; somebody else (10) signed in right after: not 9's success.
select tests.click(9, '2026-11-20 12:00');
select tests.auth(10, '2026-11-20 12:05', 'ok');
-- 11 signed in, then clicked: an ok before the click is not its success.
select tests.auth(11, '2026-11-20 13:00', 'ok');
select tests.click(11, '2026-11-20 13:05');
-- Not counted: a test run (before 11-10: it does not move the recording start),
-- a bot's click, tomorrow's click.
select tests.click(7, '2026-11-05 10:00', test => true);
select tests.auth(7, '2026-11-05 10:01', 'ok', test => true);
select tests.ev('click_sign_in', '2026-11-20 14:00', '{"placement": "hero"}', 8, bot => true);
select tests.click(12, '2026-11-21 08:00');

-- The daily job: wakes and cleans on 11-18; on 11-19 its clean-up fails; on
-- 11-20 it cannot wake the database. Not counted: a Preview run, a test run.
select tests.ev('cron_run', '2026-11-18 22:00', '{"awake_ok": true, "purged": 2, "purge_failed": 0}', source => 'server');
select tests.ev('cron_run', '2026-11-19 22:00', '{"awake_ok": true, "purged": 0, "purge_failed": 1}', source => 'server');
select tests.ev('cron_run', '2026-11-20 22:00', '{"awake_ok": false, "purged": 1, "purge_failed": 0}', source => 'server');
select tests.ev('cron_run', '2026-11-20 23:00', '{"awake_ok": true, "purged": 0, "purge_failed": 0}', source => 'server', env => 'preview');
select tests.ev('cron_run', '2026-11-20 23:10', '{"awake_ok": true, "purged": 0, "purge_failed": 0}', source => 'server', test => true);

-- Wish list: today 2 opens (and a bot's), one result of each kind and a second busy;
-- 11-15 an open and an ok; 11-11 a full; 11-10 an internal browser's failure.
select tests.ev('wishlist_open', '2026-11-20 09:00', vid => 20);
select tests.ev('wishlist_open', '2026-11-20 09:10', vid => 21);
select tests.ev('wishlist_open', '2026-11-20 09:20', vid => 22, bot => true);
select tests.ev('wishlist_result', '2026-11-20 09:01', '{"result": "ok"}', 20);
select tests.ev('wishlist_result', '2026-11-20 09:11', '{"result": "busy"}', 21);
select tests.ev('wishlist_result', '2026-11-20 09:12', '{"result": "busy"}', 21);
select tests.ev('wishlist_result', '2026-11-20 09:13', '{"result": "full"}', 21);
select tests.ev('wishlist_result', '2026-11-20 09:14', '{"result": "failed"}', 21);
select tests.ev('wishlist_open', '2026-11-15 09:00', vid => 23);
select tests.ev('wishlist_result', '2026-11-15 09:01', '{"result": "ok"}', 23);
select tests.ev('wishlist_result', '2026-11-11 09:01', '{"result": "full"}', 24);
select tests.ev('wishlist_result', '2026-11-10 09:01', '{"result": "failed"}', 25, internal => true);

-- Photo uploads by Owner 30, one per file: today 3 ok, 2 failed preparing
-- (unsupported), 1 refused by the database (tree_photo_limit), 1 failed
-- uploading without a code; 11-16 1 ok and 1 network failure. An Internal
-- account's (31) failure counts only when its id is not passed.
select tests.ev('photo_upload', '2026-11-20 15:00', '{"result": "ok"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:01', '{"result": "ok"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:02', '{"result": "ok"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:03', '{"result": "failed", "stage": "prepare", "error_code": "unsupported"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:04', '{"result": "failed", "stage": "prepare", "error_code": "unsupported"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:05', '{"result": "failed", "stage": "insert", "error_code": "tree_photo_limit"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 15:06', '{"result": "failed", "stage": "upload"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-16 15:00', '{"result": "ok"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-16 15:01', '{"result": "failed", "stage": "upload", "error_code": "network"}', 30, uid => 30);
select tests.ev('photo_upload', '2026-11-20 16:00', '{"result": "failed", "stage": "prepare", "error_code": "unreadable"}', 31, uid => 31);

-- Server errors: today one on /, two on /t/[slug], one on any other route
-- ("other"), one stored without a route (only a malformed write; in "all", in
-- no route's row) and a Preview one; 11-15 one on /auth/callback; 11-10 one on /start.
select tests.ev('server_error', '2026-11-20 08:00', '{"route": "/", "error_type": "TypeError"}', source => 'server');
select tests.ev('server_error', '2026-11-20 08:01', '{"route": "/t/[slug]", "error_type": "Error"}', source => 'server');
select tests.ev('server_error', '2026-11-20 08:02', '{"route": "/t/[slug]", "error_type": "Error"}', source => 'server');
select tests.ev('server_error', '2026-11-20 08:03', '{"route": "other", "error_type": "RangeError"}', source => 'server');
select tests.ev('server_error', '2026-11-20 08:05', '{"error_type": "Error"}', source => 'server');
select tests.ev('server_error', '2026-11-20 08:04', '{"route": "/start", "error_type": "Error"}', source => 'server', env => 'preview');
select tests.ev('server_error', '2026-11-15 08:00', '{"route": "/auth/callback", "error_type": "Error"}', source => 'server');
select tests.ev('server_error', '2026-11-10 08:00', '{"route": "/start", "error_type": "Error"}', source => 'server');

:as_service
select christmas_tree.dashboard_health(date '2026-11-20', array[tests.uid(31)]) as doc \gset

select tests.ok('the document has exactly its seven keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['daily_job', 'photo_uploads', 'recording_start', 'server_errors', 'server_errors_daily', 'sign_in', 'wishlist'],
  (select string_agg(k, ',') from jsonb_object_keys(:'doc'::jsonb) k));
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['sign_in', 'wishlist', 'photo_uploads', 'server_errors']) m));
select tests.ok('recording starts on the first recorded day, not the earlier test run',
  :'doc'::jsonb ->> 'recording_start' = '2026-11-10');

select tests.ok('sign-in: one per visitor by first click, ok within 30 minutes on the same Visitor ID, young clicks in progress, failures counted',
  :'doc'::jsonb -> 'sign_in' = '{
    "today":  {"clicked": 7, "succeeded": 2, "in_progress": 1, "failed": 1},
    "7d":     {"clicked": 7, "succeeded": 3, "in_progress": 1, "failed": 1},
    "launch": {"clicked": 8, "succeeded": 3, "in_progress": 1, "failed": 2}}'::jsonb,
  :'doc'::jsonb ->> 'sign_in');

select tests.ok('the daily job: its last run, the last wake-up, red after 26 hours without one, its clean-up judged apart',
  (:'doc'::jsonb -> 'daily_job' ->> 'last_run_at')::timestamptz = tests.at('2026-11-20 22:00')
  and (:'doc'::jsonb -> 'daily_job' ->> 'last_awake_at')::timestamptz = tests.at('2026-11-19 22:00')
  and (:'doc'::jsonb -> 'daily_job') - 'last_run_at'::text - 'last_awake_at'::text
      = '{"last_purged": 1, "last_purge_failed": 0, "awake_late": false, "purge_failing": false}'::jsonb,
  :'doc'::jsonb ->> 'daily_job');

select tests.ok('wish list: opens and results by ok, busy, full and failed',
  :'doc'::jsonb -> 'wishlist' = '{
    "today":  {"opens": 2, "ok": 1, "busy": 2, "full": 1, "failed": 1},
    "7d":     {"opens": 3, "ok": 2, "busy": 2, "full": 1, "failed": 1},
    "launch": {"opens": 3, "ok": 2, "busy": 2, "full": 2, "failed": 1}}'::jsonb,
  :'doc'::jsonb ->> 'wishlist');

select tests.ok('photo uploads: attempts and failures per file, failures by stage and error, most first',
  :'doc'::jsonb -> 'photo_uploads' = '{
    "today":  {"attempts": 7, "failed": 4, "failures": [
                {"stage": "prepare", "error": "unsupported", "count": 2},
                {"stage": "insert", "error": "tree_photo_limit", "count": 1},
                {"stage": "upload", "error": null, "count": 1}]},
    "7d":     {"attempts": 9, "failed": 5, "failures": [
                {"stage": "prepare", "error": "unsupported", "count": 2},
                {"stage": "insert", "error": "tree_photo_limit", "count": 1},
                {"stage": "upload", "error": "network", "count": 1},
                {"stage": "upload", "error": null, "count": 1}]},
    "launch": {"attempts": 9, "failed": 5, "failures": [
                {"stage": "prepare", "error": "unsupported", "count": 2},
                {"stage": "insert", "error": "tree_photo_limit", "count": 1},
                {"stage": "upload", "error": "network", "count": 1},
                {"stage": "upload", "error": null, "count": 1}]}}'::jsonb,
  :'doc'::jsonb ->> 'photo_uploads');

select tests.ok('server errors: per route template, route "other", and all (a routeless one only in all)',
  :'doc'::jsonb -> 'server_errors' = '{
    "today":  {"/": 1, "/auth/callback": 0, "/start": 0, "/t/[slug]": 2, "other": 1, "all": 5},
    "7d":     {"/": 1, "/auth/callback": 1, "/start": 0, "/t/[slug]": 2, "other": 1, "all": 6},
    "launch": {"/": 1, "/auth/callback": 1, "/start": 1, "/t/[slug]": 2, "other": 1, "all": 7}}'::jsonb,
  :'doc'::jsonb ->> 'server_errors');

select tests.ok('the series: 365 days ending today',
  jsonb_array_length(:'doc'::jsonb -> 'server_errors_daily') = 365
  and :'doc'::jsonb -> 'server_errors_daily' -> 0 ->> 'day' = '2025-11-21'
  and :'doc'::jsonb -> 'server_errors_daily' -> 364 ->> 'day' = '2026-11-20');
select tests.ok('the series: days before recording started are not recorded (null)',
  (select bool_and(d -> 'count' = 'null'::jsonb) from jsonb_array_elements(:'doc'::jsonb -> 'server_errors_daily') d
    where d ->> 'day' < '2026-11-10'));
select tests.ok('the series: server errors per recorded day',
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'server_errors_daily') d
    where d ->> 'day' >= '2026-11-10')
  = '[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 5]'::jsonb);

select tests.ok('an Internal account''s upload counts without its id, not with it',
  (christmas_tree.dashboard_health(date '2026-11-20', '{}') -> 'photo_uploads' -> 'today' ->> 'attempts')::int = 8);

-- Seen from the end of 11-19: the 11-20 runs have not happened yet. The last
-- wake-up was 2 hours ago, and the last run's clean-up failed: yellow only.
select christmas_tree.dashboard_health(date '2026-11-19', '{}') -> 'daily_job' as job19 \gset
select tests.ok('the daily job: nothing after "now" counts; a failed clean-up is yellow, a recent wake-up not red',
  (:'job19'::jsonb ->> 'last_run_at')::timestamptz = tests.at('2026-11-19 22:00')
  and :'job19'::jsonb - 'last_run_at'::text - 'last_awake_at'::text
      = '{"last_purged": 0, "last_purge_failed": 1, "awake_late": false, "purge_failing": true}'::jsonb,
  :'job19'::jsonb::text);

-- From the end of 11-20 the last wake-up (11-19 22:00) is exactly 26 hours
-- old: not yet late; from the end of 11-21 it is 50 hours old: red.
select tests.ok('the daily job: 26 hours without a wake-up is not yet red, more is',
  (christmas_tree.dashboard_health(date '2026-11-20', '{}') -> 'daily_job' -> 'awake_late') = 'false'::jsonb
  and (christmas_tree.dashboard_health(date '2026-11-21', '{}') -> 'daily_job' -> 'awake_late') = 'true'::jsonb);

-- Clicks in progress are judged against "now" when today is not over yet:
-- a click a minute ago is in progress, one an hour ago is not.
:as_admin
delete from christmas_tree.events;
insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device) values
  ('click_sign_in', now() - interval '1 minute', 'browser', tests.vid(40), '{"placement": "hero"}', 'production', 'main', 'desktop'),
  ('click_sign_in', now() - interval '61 minutes', 'browser', tests.vid(41), '{"placement": "hero"}', 'production', 'main', 'desktop');
:as_service
select tests.ok('today, in progress means less than 30 minutes before now',
  (select christmas_tree.dashboard_health((now() at time zone 'America/Los_Angeles')::date, '{}') -> 'sign_in' -> '7d')
  = '{"clicked": 2, "succeeded": 0, "in_progress": 1, "failed": 0}'::jsonb);

-- No Event at all: zeros, nulls for the daily job, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_health(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, every count is 0, the daily job has no run',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'sign_in' -> 'launch' = '{"clicked": 0, "succeeded": 0, "in_progress": 0, "failed": 0}'::jsonb
  and :'empty'::jsonb -> 'wishlist' -> '7d' = '{"opens": 0, "ok": 0, "busy": 0, "full": 0, "failed": 0}'::jsonb
  and :'empty'::jsonb -> 'photo_uploads' -> 'today' = '{"attempts": 0, "failed": 0, "failures": []}'::jsonb
  and :'empty'::jsonb -> 'server_errors' -> 'launch' -> 'all' = '0'::jsonb
  and :'empty'::jsonb -> 'daily_job' ->> 'last_run_at' is null
  and :'empty'::jsonb -> 'daily_job' -> 'last_run_at' = 'null'::jsonb
  and :'empty'::jsonb -> 'daily_job' -> 'purge_failing' = 'false'::jsonb
  and (select count(*) from jsonb_array_elements(:'empty'::jsonb -> 'server_errors_daily') d where d -> 'count' <> 'null'::jsonb) = 3,
  :'empty'::jsonb::text);

\ir _report.psql
