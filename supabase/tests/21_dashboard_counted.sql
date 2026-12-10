-- The Dashboard's shared counting rules, used by every reading function:
-- which Events count (`_dashboard_events`), the recording start day
-- (`_dashboard_recording_start`), the three windows (`_dashboard_windows`)
-- and the 365-day series (`_dashboard_series`). Called here as the
-- functions' owner, the way the reading functions call them; nobody else may.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call the shared rules',
  $$select christmas_tree._dashboard_events('{}', array['page_view'], current_date)$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call the shared rules',
  $$select christmas_tree._dashboard_recording_start()$$, 'permission denied');
:as_service
select tests.throws('service_role cannot call the shared rules either (only the reading functions do)',
  $$select christmas_tree._dashboard_excluded_trees('{}')$$, 'permission denied');

:as_admin
\set internal '''21212121-0000-4000-a000-0000000000a1'''
\set tester   '''21212121-0000-4000-a000-0000000000a2'''
\set importer '''21212121-0000-4000-a000-0000000000a3'''
\set gone_internal '''21212121-0000-4000-b000-0000000000b1'''
\set gone_test     '''21212121-0000-4000-b000-0000000000b2'''
\set gone_real     '''21212121-0000-4000-b000-0000000000b3'''
\set gone_early    '''21212121-0000-4000-b000-0000000000b4'''

insert into auth.users (id, email, aud, role) values
  (:internal, 'counted-internal@example.test', 'authenticated', 'authenticated'),
  (:tester, 'e2e-counted-tester@example.com', 'authenticated', 'authenticated'),
  (:importer, 'counted-importer@example.test', 'authenticated', 'authenticated');

-- Trees made through the product have create_tree's 10-character slugs; the
-- imported ones (the Demo tree's Owner's) have shorter ones. Random: never a real one.
create table tests.trees (label text primary key, id uuid not null);
grant select on tests.trees to service_role;
with t as (
  insert into christmas_tree.trees (owner_id, slug, name)
  select o, s, l
    from (values
      (:user_a::uuid, substr(md5(random()::text), 1, 10), 'real'),
      (:internal::uuid, substr(md5(random()::text), 1, 10), 'internal'),
      (:tester::uuid, substr(md5(random()::text), 1, 10), 'test'),
      (:importer::uuid, substr(md5(random()::text), 1, 6), 'imported'),
      (:importer::uuid, substr(md5(random()::text), 1, 10), 'importers_other')
    ) v(o, s, l)
  returning id, name
)
insert into tests.trees select name, id from t;
select id as t_real from tests.trees where label = 'real' \gset
select id as t_internal from tests.trees where label = 'internal' \gset
select id as t_test from tests.trees where label = 'test' \gset
select id as t_imported from tests.trees where label = 'imported' \gset
select id as t_importers_other from tests.trees where label = 'importers_other' \gset

-- Only the Events seeded below (the trees' own tree_created rows go too).
delete from christmas_tree.events;

-- The hard-deleted Trees are known only from their tree_created Event, or, for one
-- made before recording started (an Internal account's), from its tree_deleted Event.
insert into christmas_tree.events (name, ts, source, tree_id, user_id, is_test, props) values
  ('tree_created', now() - interval '20 days', 'db', :gone_internal, :internal, false, '{}'),
  ('tree_created', now() - interval '20 days', 'db', :gone_test, '21212121-0000-4000-a000-0000000000ff', true, '{}'),
  ('tree_created', now() - interval '20 days', 'db', :gone_real, :user_b, false, '{}'),
  ('tree_deleted', now() - interval '10 days', 'db', :gone_early, :internal, false, '{"mode": "permanent"}');

-- One Event per rule; props.t names it.
insert into christmas_tree.events (name, ts, source, visitor_id, user_id, tree_id, props, env, domain_kind, is_test, is_bot, is_internal) values
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :'t_real',            '{"t":"real tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :gone_real,         '{"t":"hard-deleted real tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :'t_internal',        '{"t":"internal Owner tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :'t_test',            '{"t":"test Owner tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :'t_imported',        '{"t":"imported tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :'t_importers_other', '{"t":"Demo Owner other tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :gone_internal,     '{"t":"hard-deleted internal tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :gone_test,         '{"t":"hard-deleted test tree"}', 'production', 'main', false, false, false),
  ('tree_view',   now() - interval '1 day', 'browser', null, null, :gone_early,        '{"t":"hard-deleted internal tree made before recording"}', 'production', 'main', false, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), null, null,  '{"t":"real view"}', 'production', 'main', false, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), null, null,  '{"t":"test view"}', 'production', 'main', true, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), null, null,  '{"t":"bot view"}', 'production', 'main', false, true, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), null, null,  '{"t":"internal view"}', 'production', 'main', false, false, true),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), null, null,  '{"t":"not production"}', 'preview', 'main', false, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), :internal, null, '{"t":"internal user view"}', 'production', 'main', false, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), :tester, null, '{"t":"test user view"}', 'production', 'main', false, false, false),
  ('page_view',   now() - interval '1 day', 'browser', gen_random_uuid(), :user_a, null, '{"t":"real user view"}', 'production', 'main', false, false, false),
  ('auth_result', now() - interval '1 day', 'server',  gen_random_uuid(), :internal, null, '{"t":"internal sign-in"}', 'production', null, false, false, false),
  ('auth_result', now() - interval '1 day', 'server',  gen_random_uuid(), :user_a, null, '{"t":"real sign-in"}', 'production', null, false, false, false),
  ('page_view',   now() - interval '200 days', 'browser', gen_random_uuid(), null, null, '{"t":"too old"}', 'production', 'main', false, false, false),
  ('click_sign_in', now() - interval '1 day', 'browser', gen_random_uuid(), null, null, '{"t":"other name"}', 'production', 'main', false, false, false);
-- Database-written Events carry no env, domain or internal tag.
insert into christmas_tree.events (name, ts, source, user_id, tree_id, props) values
  ('photo_added', now() - interval '1 day', 'db', :user_a, :'t_real', '{"t":"real photo"}'),
  ('photo_added', now() - interval '1 day', 'db', :internal, :'t_internal', '{"t":"internal photo"}');

create function tests.counted(p_internal uuid[]) returns text[] language sql as $$
  select array_agg(e.props ->> 't' order by e.props ->> 't')
    from christmas_tree._dashboard_events(p_internal, array['tree_view', 'page_view', 'auth_result', 'photo_added'],
                                          (now() at time zone 'America/Los_Angeles')::date - 100) e
$$;

select tests.ok('only real Events on counted Trees by counted accounts are counted',
  tests.counted(array[:internal::uuid]) = array['hard-deleted real tree', 'real photo', 'real sign-in', 'real tree', 'real user view', 'real view'],
  'counted ' || tests.counted(array[:internal::uuid])::text);
select tests.ok('without the Internal account ids, its Trees, photos and sign-ins count (bar the tagged views)',
  tests.counted('{}') @> array['internal Owner tree', 'hard-deleted internal tree', 'internal photo', 'internal sign-in', 'internal user view']
  and not tests.counted('{}') @> array['internal view']);
select tests.ok('a null in the ids changes nothing',
  tests.counted(array[:internal::uuid, null]) = tests.counted(array[:internal::uuid]));
select tests.ok('each counted Event carries its LA day',
  (select bool_and(e.day = (e.ts at time zone 'America/Los_Angeles')::date)
     from christmas_tree._dashboard_events('{}', array['page_view'], current_date - 300) e));

-- Recording start: the first LA day of any Event that is not a test run's.
select tests.ok('recording starts on the first LA day of a non-test Event',
  christmas_tree._dashboard_recording_start() = ((now() - interval '200 days') at time zone 'America/Los_Angeles')::date);
insert into christmas_tree.events (name, ts, source, is_test) values ('page_view', now() - interval '300 days', 'browser', true);
select tests.ok('a test run before that does not move it',
  christmas_tree._dashboard_recording_start() = ((now() - interval '200 days') at time zone 'America/Los_Angeles')::date);
insert into christmas_tree.events (name, ts, source, is_bot) values ('scene_load', now() - interval '250 days', 'browser', true);
select tests.ok('a bot Event is still recorded: it moves it',
  christmas_tree._dashboard_recording_start() = ((now() - interval '250 days') at time zone 'America/Los_Angeles')::date);
delete from christmas_tree.events where not is_test;
select tests.ok('with no Event yet, recording starts on 2026-12-10',
  christmas_tree._dashboard_recording_start() = date '2026-12-10');

-- Windows: today, the last 7 days and since recording started, each with its first day.
select tests.ok('the three windows',
  (select jsonb_object_agg(w.key, w.from_day) from christmas_tree._dashboard_windows(date '2027-01-20', date '2026-12-10') w)
  = '{"today": "2027-01-20", "7d": "2027-01-14", "launch": "2026-12-10"}'::jsonb);

-- Series: 365 days ending today; null before recording started, 0 on a recorded day without any.
select christmas_tree._dashboard_series(date '2027-01-20', date '2027-01-10', '{"2027-01-10": 4, "2027-01-20": 2, "2027-01-05": 9}') as series \gset
select tests.ok('the series has 365 days, oldest first, ending today',
  jsonb_array_length(:'series'::jsonb) = 365
  and :'series'::jsonb -> 0 ->> 'day' = '2026-01-21'
  and :'series'::jsonb -> 364 ->> 'day' = '2027-01-20');
select tests.ok('days before recording started are null (not recorded), even with a count',
  (select bool_and(d -> 'count' = 'null'::jsonb) from jsonb_array_elements(:'series'::jsonb) d where d ->> 'day' < '2027-01-10'));
select tests.ok('recorded days carry their count, or 0',
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'series'::jsonb) d where d ->> 'day' >= '2027-01-10')
  = '[4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2]'::jsonb);

\ir _report.psql
