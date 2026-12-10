-- events_summary: only service_role may call it; it answers all 19 Event
-- names, the last 30 Los Angeles days of turned-away counts, and the Events
-- table's size, leaving is_test and is_bot Events out of the counts.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call events_summary',
  $$select christmas_tree.events_summary()$$, 'permission denied');

:as_a
select tests.throws('authenticated cannot call events_summary',
  $$select christmas_tree.events_summary()$$, 'permission denied');

-- A few rows, as the admin role: inside the window and a real visitor,
-- outside the window, the site owner's own test runs, and a bot.
:as_admin
delete from christmas_tree.events;
delete from christmas_tree.events_turned_away;
insert into christmas_tree.events (name, ts, source, is_test, is_bot) values
  ('page_view', now() - interval '1 day', 'browser', false, false),
  ('page_view', now() - interval '2 days', 'browser', false, false),
  ('page_view', now() - interval '10 days', 'browser', false, false),
  ('page_view', now() - interval '1 hour', 'browser', true, false),
  ('click_sign_in', now() - interval '3 days', 'browser', false, true),
  -- Only older than 7 days: counted 0, but its last time still shows.
  ('wishlist_open', now() - interval '8 days', 'browser', false, false),
  ('wishlist_open', now() - interval '20 days', 'browser', false, false),
  ('wishlist_open', now() - interval '2 days', 'browser', true, false),
  ('tree_restored', now() - interval '30 days', 'db', false, true);
insert into christmas_tree.events_turned_away (day, reason, count) values
  ((now() at time zone 'America/Los_Angeles')::date, 'server_busy', 5),
  ((now() at time zone 'America/Los_Angeles')::date - 1, 'too_frequent', 2),
  ((now() at time zone 'America/Los_Angeles')::date - 40, 'server_busy', 99);
select max(ts) as admin_last_pv from christmas_tree.events where name = 'page_view' and not is_test \gset

:as_service
select christmas_tree.events_summary() as summary \gset

select tests.ok('by_name lists all 19 Event names',
  jsonb_array_length(:'summary'::jsonb -> 'by_name') = 19);
select tests.ok('page_view counts only the real Events inside the last 7 days',
  (select (e ->> 'count_7d')::int from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e
    where e ->> 'name' = 'page_view') = 2);
select tests.ok('click_sign_in is 0: its only Event looked like a bot',
  (select (e ->> 'count_7d')::int from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e
    where e ->> 'name' = 'click_sign_in') = 0);
select tests.ok('a name with no rows is 0 with no last_at',
  (select e ->> 'count_7d' from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e
    where e ->> 'name' = 'tree_created') = '0'
  and (select e -> 'last_at' from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e
    where e ->> 'name' = 'tree_created') = 'null'::jsonb);
select tests.ok('last_at is the newest counted page_view, not the test one',
  (select (e ->> 'last_at')::timestamptz from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e
    where e ->> 'name' = 'page_view')
  = :'admin_last_pv'::timestamptz);
select tests.ok('an Event last seen 8 days ago: count 0, last_at its time (test and bot ones still left out)',
  (select e ->> 'count_7d' = '0' and (e ->> 'last_at')::timestamptz = now() - interval '8 days'
     from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e where e ->> 'name' = 'wishlist_open')
  and (select e -> 'last_at' = 'null'::jsonb
     from jsonb_array_elements(:'summary'::jsonb -> 'by_name') e where e ->> 'name' = 'tree_restored'));

select tests.ok('turned_away keeps only the last 30 days, 2 rows',
  jsonb_array_length(:'summary'::jsonb -> 'turned_away') = 2);
select tests.ok('turned_away carries day, reason and count',
  (select bool_and((e ->> 'count')::int > 0 and (e ->> 'reason') in ('server_busy', 'too_frequent'))
     from jsonb_array_elements(:'summary'::jsonb -> 'turned_away') e));
select tests.ok('the 40-day-old turned-away row is left out',
  not exists (select 1 from jsonb_array_elements(:'summary'::jsonb -> 'turned_away') e where (e ->> 'count')::int = 99));

select tests.ok('events_bytes is a non-negative number', (:'summary'::jsonb ->> 'events_bytes')::bigint >= 0);

\ir _report.psql
