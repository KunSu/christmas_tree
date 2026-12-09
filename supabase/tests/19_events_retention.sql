-- Events retention: purge_old_events is for service_role only and removes
-- only Events and turned-away counts older than 400 days, plus rate windows
-- log_event no longer counts.
begin;
\ir _helpers.psql
\ir _pending.psql

-- Privileges: only service_role calls it.
:as_anon
select tests.throws('anon cannot call purge_old_events',
  $$select christmas_tree.purge_old_events()$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call purge_old_events',
  $$select christmas_tree.purge_old_events()$$, 'permission denied');

-- Rows on both sides of 400 days.
:as_admin
create table tests.answer (a jsonb);
grant insert on tests.answer to service_role;
insert into christmas_tree.events (name, source, ts, props) values
  ('page_view', 'browser', now() - interval '401 days', '{"t":"old"}'),
  ('tree_created', 'db', now() - interval '500 days', '{"t":"old"}'),
  ('cron_run', 'server', now() - interval '400 days' - interval '1 minute', '{"t":"old"}'),
  ('page_view', 'browser', now() - interval '400 days' + interval '1 hour', '{"t":"kept"}'),
  ('tree_view', 'browser', now() - interval '30 days', '{"t":"kept"}'),
  ('server_error', 'server', now(), '{"t":"kept"}');
insert into christmas_tree.events_turned_away (day, reason, count) values
  ((now() at time zone 'America/Los_Angeles')::date - 401, 'server_busy', 3),
  ((now() at time zone 'America/Los_Angeles')::date - 400, 'server_busy', 4),
  ((now() at time zone 'America/Los_Angeles')::date - 1, 'too_frequent', 5),
  ((now() at time zone 'America/Los_Angeles')::date, 'server_busy', 6);
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*', date_trunc('minute', now()) - interval '10 minutes', 9),
  ('*', date_trunc('minute', now()) - interval '1 minute', 7),
  ('*', date_trunc('minute', now()), 8),
  ('*day', date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles', 11),
  ('*day', (date_trunc('day', now() at time zone 'America/Los_Angeles') - interval '3 days') at time zone 'America/Los_Angeles', 12);

:as_service
insert into tests.answer select christmas_tree.purge_old_events();
:as_admin
select tests.ok('service_role runs it and gets the counts',
  (select a from tests.answer) = '{"events": 3, "turned_away": 1, "rate": 2}',
  (select a::text from tests.answer));
select tests.ok('Events older than 400 days are gone, the rest are kept',
  (select count(*) from christmas_tree.events where props->>'t' = 'old') = 0
  and (select count(*) from christmas_tree.events where props->>'t' = 'kept') = 3);
select tests.ok('turned-away days older than 400 days are gone, day 400 and later are kept',
  (select array_agg(count order by count) from christmas_tree.events_turned_away) = array[4, 5, 6]::bigint[]);
select tests.ok('rate windows still counted are kept, and the daily counter of the last 2 days',
  (select array_agg(count order by count) from christmas_tree.events_rate) = array[7, 8, 11]);

-- A second run in the same day finds nothing more.
:as_service
select tests.ok('a second run removes nothing',
  christmas_tree.purge_old_events() = '{"events": 0, "turned_away": 0, "rate": 0}');

\ir _report.psql
