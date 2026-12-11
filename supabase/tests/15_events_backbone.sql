-- Events backbone: log_event is the one way in, for service_role only; it
-- keeps only the known names and properties, applies both limits and counts
-- what it turns away.
begin;
\ir _helpers.psql
\ir _pending.psql

\set vid '''11111111-0000-4000-a000-000000000001'''
\set ctx_browser '''{"source":"browser","visitor_id":"11111111-0000-4000-a000-000000000001","user_id":"aaaaaaaa-0000-4000-a000-00000000000a","env":"production","domain_kind":"main","device":"desktop","is_bot":false,"is_internal":false,"is_test":true}'''::jsonb

-- Privileges: only service_role calls the functions; nobody reads the tables.
:as_anon
select tests.throws('anon cannot call log_event',
  $$select christmas_tree.log_event('[]', '{"source":"browser"}')$$, 'permission denied');
select tests.throws('anon cannot call _event_tree_fields',
  $$select * from christmas_tree._event_tree_fields('x', null, null)$$, 'permission denied');
select tests.throws('anon cannot call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in(null, null, false)$$, 'permission denied');
select tests.throws('anon cannot read events', $$select * from christmas_tree.events$$, 'permission denied');
select tests.throws('anon cannot read events_turned_away', $$select * from christmas_tree.events_turned_away$$, 'permission denied');
select tests.throws('anon cannot read events_rate', $$select * from christmas_tree.events_rate$$, 'permission denied');
select tests.throws('anon cannot insert an event',
  $$insert into christmas_tree.events (name, source) values ('page_view', 'browser')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call log_event',
  $$select christmas_tree.log_event('[]', '{"source":"browser"}')$$, 'permission denied');
select tests.throws('authenticated cannot call _event_tree_fields',
  $$select * from christmas_tree._event_tree_fields('x', null, null)$$, 'permission denied');
select tests.throws('authenticated cannot call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in(null, null, false)$$, 'permission denied');
select tests.throws('authenticated cannot read events', $$select * from christmas_tree.events$$, 'permission denied');
select tests.throws('authenticated cannot read events_turned_away', $$select * from christmas_tree.events_turned_away$$, 'permission denied');
select tests.throws('authenticated cannot read events_rate', $$select * from christmas_tree.events_rate$$, 'permission denied');
select tests.throws('authenticated cannot insert an event',
  $$insert into christmas_tree.events (name, source) values ('page_view', 'browser')$$, 'permission denied');

-- A landing page view goes in with the context's tags.
:as_service
select tests.ok('service_role logs a landing page view',
  christmas_tree.log_event('[{"name":"page_view","props":{"page":"landing","signed_in":false}}]', :ctx_browser)
  = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('the page view is stored with the tags and without a user id',
  (select count(*) = 1 from christmas_tree.events
    where name = 'page_view' and source = 'browser' and visitor_id = :vid and user_id is null
      and props = '{"page":"landing","signed_in":false}' and env = 'production' and domain_kind = 'main'
      and device = 'desktop' and not is_bot and is_test and not is_internal and ts = now()));

-- Test-only helpers: a context, a batch of n Events, the props of the one
-- stored Event, and a clean slate between sections.
-- The live project keeps recording while this runs, and what it commits after
-- a clean slate is seen here too (the automated tests' Owners' Tree Events
-- included, which are tagged is_test). The checks read `tests.events`: the
-- Events tagged is_test, as every context here is, that are not the
-- database's own, which log_event never writes.
create view tests.events as select * from christmas_tree.events where is_test and source <> 'db';
create function tests.ctx(source text, visitor uuid default '11111111-0000-4000-a000-000000000001',
                          usr uuid default 'aaaaaaaa-0000-4000-a000-00000000000a')
returns jsonb language sql as $$
  select jsonb_build_object('source', source, 'visitor_id', visitor, 'user_id', usr, 'env', 'production',
    'domain_kind', 'main', 'device', 'mobile', 'is_bot', false, 'is_internal', false, 'is_test', true)
$$;
create function tests.batch(n int, name text default 'page_view')
returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('name', name, 'props', '{"page":"landing"}'::jsonb)) from generate_series(1, n)
$$;
create function tests.props_of(event_name text)
returns jsonb language sql security definer set search_path = '' as $$
  select props from tests.events where name = event_name
$$;
create function tests.clean()
returns void language sql security definer set search_path = '' as $$
  delete from christmas_tree.events; delete from christmas_tree.events_rate; delete from christmas_tree.events_turned_away;
$$;
grant execute on all functions in schema tests to service_role;

-- Unknown names are dropped; the rest of the batch is kept.
select tests.clean();
:as_service
select tests.ok('an unknown name and a non-string name are dropped, the known one kept',
  christmas_tree.log_event('[{"name":"nope"},{"name":5},{},"x",{"name":"wishlist_open"}]', tests.ctx('browser'))
  = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('only the known Event is stored', (select array_agg(name) from tests.events) = array['wishlist_open']);

-- Unknown property keys and values that do not match are dropped, the Event is kept.
select tests.clean();
:as_service
select christmas_tree.log_event($$[
  {"name":"page_view","props":{"page":"landing","signed_in":"yes","from":"landing","email":"x@example.test","extra":1}},
  {"name":"click_sign_in","props":{"placement":"sidebar"}},
  {"name":"click_open_demo","props":"not an object"},
  {"name":"click_make_own","props":{"page":"demo","slug":"abc"}},
  {"name":"wishlist_result","props":{"result":"busy","first_name":"Ada"}},
  {"name":"photo_upload","props":{"result":"failed","stage":"insert","error_code":"23514"}},
  {"name":"copy_link","props":{"note":"x"}},
  {"name":"scene_start","props":{"page":"landing","attempt_id":"not-a-uuid"}},
  {"name":"scene_load","props":{"page":"demo","attempt_id":"22222222-0000-4000-a000-000000000002","result":"ok","ms":1500}}
]$$, tests.ctx('browser'));
select christmas_tree.log_event($$[
  {"name":"cron_run","props":{"awake_ok":true,"purged":3,"purge_failed":-1}},
  {"name":"server_error","props":{"route":"/t/abc123","error_type":"TypeError","message":"boom"}}
]$$, tests.ctx('server', null, null));
:as_admin
select tests.ok('page_view keeps page and from, drops a non-boolean signed_in and unknown keys',
  tests.props_of('page_view') = '{"page":"landing","from":"landing"}', tests.props_of('page_view')::text);
select tests.ok('click_sign_in drops an unknown placement', tests.props_of('click_sign_in') = '{}');
select tests.ok('props that are not an object become empty', tests.props_of('click_open_demo') = '{}');
select tests.ok('click_make_own keeps page, drops a slug', tests.props_of('click_make_own') = '{"page":"demo"}');
select tests.ok('wishlist_result keeps the result, drops form content', tests.props_of('wishlist_result') = '{"result":"busy"}');
select tests.ok('photo_upload keeps result, stage and a well-formed error code',
  tests.props_of('photo_upload') = '{"result":"failed","stage":"insert","error_code":"23514"}');
select tests.ok('copy_link has no properties', tests.props_of('copy_link') = '{}');
select tests.ok('scene_start drops an attempt id that is not a uuid', tests.props_of('scene_start') = '{"page":"landing"}');
select tests.ok('scene_load keeps page, attempt id, result and ms',
  tests.props_of('scene_load') = '{"page":"demo","attempt_id":"22222222-0000-4000-a000-000000000002","result":"ok","ms":1500}');
select tests.ok('cron_run keeps awake_ok and purged, drops a negative purge_failed',
  tests.props_of('cron_run') = '{"awake_ok":true,"purged":3}');
select tests.ok('server_error drops a route that is not a template and the message',
  tests.props_of('server_error') = '{"error_type":"TypeError"}');

-- Value edge cases, one property at a time.
select tests.clean();
:as_service
select christmas_tree.log_event($$[
  {"name":"scene_load","props":{"ms":1.5}}, {"name":"scene_load","props":{"ms":-1}},
  {"name":"scene_load","props":{"ms":600001}}, {"name":"scene_load","props":{"ms":"100"}},
  {"name":"scene_load","props":{"ms":0}}, {"name":"scene_load","props":{"ms":600000}},
  {"name":"photo_upload","props":{"error_code":"has space"}},
  {"name":"photo_upload","props":{"error_code":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}},
  {"name":"photo_upload","props":{"error_code":"PGRST:116.a-b_c"}},
  {"name":"photo_upload","props":{"stage":"done"}}
]$$, tests.ctx('browser'));
select christmas_tree.log_event($$[
  {"name":"server_error","props":{"route":"/t/[slug]","error_type":"1abc"}},
  {"name":"server_error","props":{"route":"/auth/callback","error_type":"Error_2"}},
  {"name":"server_error","props":{"route":"other","error_type":"RangeError"}},
  {"name":"server_error","props":{"route":"Other","error_type":"Error"}},
  {"name":"server_error","props":{"route":"/other","error_type":"Error"}},
  {"name":"server_error","props":{"route":"/trees","error_type":"Error"}},
  {"name":"cron_run","props":{"purged":2.5,"purge_failed":0,"awake_ok":"true"}}
]$$, tests.ctx('server', null, null));
:as_admin
select tests.ok('ms keeps only whole numbers from 0 to 600000',
  (select array_agg(props order by id) from tests.events where name = 'scene_load')
  = array['{}', '{}', '{}', '{}', '{"ms":0}', '{"ms":600000}']::jsonb[]);
select tests.ok('error_code must be 1 to 40 of the allowed characters',
  (select array_agg(props order by id) from tests.events where name = 'photo_upload')
  = array['{}', '{}', '{"error_code":"PGRST:116.a-b_c"}', '{}']::jsonb[]);
select tests.ok('server_error keeps a route template or "other" and a well-formed error type, drops any other route',
  (select array_agg(props order by id) from tests.events where name = 'server_error')
  = array['{"route":"/t/[slug]"}', '{"route":"/auth/callback","error_type":"Error_2"}',
          '{"route":"other","error_type":"RangeError"}', '{"error_type":"Error"}', '{"error_type":"Error"}',
          '{"error_type":"Error"}']::jsonb[],
  (select array_agg(props order by id) from tests.events where name = 'server_error')::text);
select tests.ok('cron_run drops a fraction and a string boolean, keeps zero',
  tests.props_of('cron_run') = '{"purge_failed":0}');

-- Who may write which names.
select tests.clean();
:as_service
select tests.ok('browser names are refused under source server',
  christmas_tree.log_event('[{"name":"page_view"},{"name":"click_sign_in"},{"name":"tree_view","slug":"x"}]',
    tests.ctx('server')) = '{"ok": true, "accepted": 0}');
select tests.ok('server names are refused under source browser',
  christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok"}},{"name":"cron_run"},{"name":"server_error"}]',
    tests.ctx('browser')) = '{"ok": true, "accepted": 0}');
select tests.ok('trigger names are refused from the browser',
  christmas_tree.log_event('[{"name":"tree_created"},{"name":"photo_added"},{"name":"tree_deleted","props":{"mode":"soft"}},{"name":"tree_restored"}]',
    tests.ctx('browser')) = '{"ok": true, "accepted": 0}');
select tests.ok('trigger names are refused from the server',
  christmas_tree.log_event('[{"name":"tree_created"},{"name":"photo_added"},{"name":"tree_deleted","props":{"mode":"soft"}},{"name":"tree_restored"}]',
    tests.ctx('server')) = '{"ok": true, "accepted": 0}');
select tests.throws('a source other than browser or server is refused',
  $$select christmas_tree.log_event('[{"name":"tree_created"}]', tests.ctx('db'))$$, '^invalid_source$');
select tests.throws('a missing source is refused',
  $$select christmas_tree.log_event('[{"name":"page_view"}]', '{}')$$, '^invalid_source$');
:as_admin
select tests.ok('none of the refused names was stored', (select count(*) from tests.events) = 0);

-- user_id is kept only on the Owner's own Events; visitor_id is dropped where a Tree is concerned.
select tests.clean();
:as_service
select christmas_tree.log_event($$[
  {"name":"page_view","props":{"page":"owner"}}, {"name":"page_view","props":{"page":"trees"}},
  {"name":"page_view","props":{"page":"demo"}}, {"name":"page_view","props":{"page":"bogus"}},
  {"name":"click_sign_in","props":{"placement":"hero"}}, {"name":"wishlist_result","props":{"result":"ok"}},
  {"name":"photo_upload","props":{"result":"ok"}},
  {"name":"copy_link","tree_id":"33333333-0000-4000-a000-000000000003"},
  {"name":"copy_link","tree_id":"not-a-uuid","props":{"mark":1}},
  {"name":"scene_start","props":{"page":"tree"}}, {"name":"scene_load","props":{"page":"tree","result":"ok"}},
  {"name":"scene_start","props":{"page":"demo"}}, {"name":"page_view","props":{"page":"tree","signed_in":false}}
]$$, tests.ctx('browser'));
select christmas_tree.log_event('[{"name":"server_error","props":{"route":"/"}},{"name":"cron_run"}]', tests.ctx('server'));
:as_admin
select tests.ok('page_view keeps user_id only on the owner and trees pages',
  (select array_agg(props->>'page' order by id) from tests.events where name = 'page_view' and user_id = :user_a)
  = array['owner', 'trees']
  and (select count(*) from tests.events where name = 'page_view' and user_id is null) = 3);
select tests.ok('click_sign_in and wishlist_result carry no user_id',
  (select bool_and(user_id is null) from tests.events where name in ('click_sign_in', 'wishlist_result')));
select tests.ok('photo_upload keeps user_id', (select user_id from tests.events where name = 'photo_upload') = :user_a);
select tests.ok('copy_link keeps user_id and a uuid tree_id, drops a malformed one',
  (select array_agg(tree_id::text order by id) from tests.events where name = 'copy_link' and user_id = :user_a)
  = array['33333333-0000-4000-a000-000000000003', null]);
select tests.ok('scene Events of the tree page have no visitor_id',
  (select bool_and(visitor_id is null) from tests.events where name like 'scene_%' and props->>'page' = 'tree')
  and (select count(*) from tests.events where name like 'scene_%' and props->>'page' = 'tree') = 2);
select tests.ok('scene Events of other pages keep the visitor_id',
  (select visitor_id from tests.events where name = 'scene_start' and props->>'page' = 'demo') = :vid);
select tests.ok('a tree page view has no visitor_id (it could be lined up with that Tree''s tree_view)',
  (select visitor_id is null and props = '{"page":"tree","signed_in":false}'
     from tests.events where name = 'page_view' and props->>'page' = 'tree'));
select tests.ok('other browser Events keep the visitor_id',
  (select bool_and(visitor_id = :vid) from christmas_tree.events
    where name in ('page_view', 'click_sign_in', 'copy_link') and props->>'page' is distinct from 'tree')
  and (select count(*) from tests.events where visitor_id = :vid) = 10);
select tests.ok('server_error and cron_run carry neither visitor_id nor user_id',
  (select count(*) from tests.events where name in ('server_error', 'cron_run') and visitor_id is null and user_id is null) = 2);

-- Context values that do not fit are dropped, the Event kept.
select tests.clean();
:as_service
select christmas_tree.log_event('[{"name":"wishlist_open"}]',
  '{"source":"browser","visitor_id":"nope","user_id":42,"env":"Production; drop","domain_kind":"other","device":"tv","is_bot":"true","is_internal":1,"is_test":null}');
:as_admin
select tests.ok('a malformed context is stored as nulls and false',
  (select count(*) = 1 from christmas_tree.events where name = 'wishlist_open' and visitor_id is null and user_id is null
     and env is null and domain_kind is null and device is null and not is_bot and not is_internal and not is_test));

-- Tree Events: in 01 every slug is answered like a stored one and nothing is stored.
select tests.clean();
:as_service
select tests.ok('a tree_view with a slug answers ok',
  christmas_tree.log_event('[{"name":"tree_view","slug":"abcdefghij"}]', tests.ctx('browser')) = '{"ok": true, "accepted": 1}');
select tests.ok('a tree_view and pin_result without a slug or with a long one answer ok',
  christmas_tree.log_event(jsonb_build_array('{"name":"tree_view"}'::jsonb, '{"name":"pin_result","props":{"result":"wrong"}}'::jsonb,
    jsonb_build_object('name', 'tree_view', 'slug', repeat('s', 500))), tests.ctx('browser')) = '{"ok": true, "accepted": 3}');
:as_admin
select tests.ok('no Tree Event is stored in 01', (select count(*) from tests.events) = 0);

-- The extension point's contract: once it knows the slug (ticket 05), the Tree
-- Event is stored with its fields, no visitor or user, the hour, and no slug.
create or replace function christmas_tree._event_tree_fields(
  p_slug text, p_visitor_id uuid, p_user_id uuid, out tree_id uuid, out tree_visitor text, out by_owner boolean)
language sql security definer set search_path = '' as $$
  select case when p_slug = 'known-slug' then '44444444-0000-4000-a000-000000000004'::uuid end,
         'stand-in-' || p_visitor_id::text, p_user_id is not null;
$$;
:as_service
select tests.ok('a known and an unknown slug get the same answer',
  christmas_tree.log_event('[{"name":"tree_view","slug":"known-slug"}]', tests.ctx('browser'))
  = christmas_tree.log_event('[{"name":"tree_view","slug":"unknown-slug"}]', tests.ctx('browser')));
select christmas_tree.log_event('[{"name":"pin_result","slug":"known-slug","props":{"result":"ok"}}]', tests.ctx('browser'));
:as_admin
select tests.ok('only the known slug''s Events are stored, with the extension''s fields',
  (select count(*) from tests.events) = 2
  and (select bool_and(tree_id = '44444444-0000-4000-a000-000000000004' and tree_visitor = 'stand-in-' || :vid and by_owner)
         from tests.events));
select tests.ok('Tree Events carry neither visitor_id nor user_id',
  (select bool_and(visitor_id is null and user_id is null) from tests.events));
select tests.ok('Tree Events have the time cut to the hour',
  (select bool_and(ts = date_trunc('hour', now())) from tests.events));
select tests.ok('the slug is stored nowhere',
  not exists (select 1 from tests.events e where to_jsonb(e)::text like '%known-slug%'));
select tests.ok('pin_result keeps its result', tests.props_of('pin_result') = '{"result":"ok"}');

-- Site-wide limit: 5 000 Events a minute, every source, the whole batch in or out.
select tests.clean();
insert into christmas_tree.events_rate (key, window_start, count) values ('*', date_trunc('minute', now()), 4990);
:as_service
select tests.ok('a batch that would pass 5 000 is turned away as server_busy with the seconds left in the minute',
  christmas_tree.log_event(tests.batch(11), tests.ctx('browser')) = jsonb_build_object('ok', false, 'reason', 'server_busy',
    'retry_after', greatest(1, ceil(60 - extract(epoch from now() - date_trunc('minute', now()))))::int));
select (christmas_tree.log_event(tests.batch(11), tests.ctx('browser'))->>'retry_after')::int as retry_after \gset
select tests.ok('retry_after is between 1 and 60', :retry_after between 1 and 60);
select tests.ok('a batch that reaches exactly 5 000 goes in',
  christmas_tree.log_event(tests.batch(10), tests.ctx('browser', '55555555-0000-4000-a000-000000000005')) = '{"ok": true, "accepted": 10}');
select tests.ok('server Events count towards the site-wide limit',
  christmas_tree.log_event('[{"name":"cron_run"}]', tests.ctx('server', null, null))->>'reason' = 'server_busy');
:as_admin
select tests.ok('only the batch that fitted was stored', (select count(*) from tests.events) = 10);
select tests.ok('the turned-away Events are counted for today in Los Angeles',
  (select count from christmas_tree.events_turned_away
    where day = (now() at time zone 'America/Los_Angeles')::date and reason = 'server_busy') = 23);

-- Per-visitor limit: 120 Events a minute per Visitor ID, browser only.
select tests.clean();
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*', date_trunc('minute', now()), 4993),
  ('66666666-0000-4000-a000-000000000006', date_trunc('minute', now()), 118);
:as_service
select tests.ok('a batch that would pass 120 for one visitor is turned away as too_frequent',
  christmas_tree.log_event(tests.batch(3), tests.ctx('browser', '66666666-0000-4000-a000-000000000006'))
  = jsonb_build_object('ok', false, 'reason', 'too_frequent',
    'retry_after', greatest(1, ceil(60 - extract(epoch from now() - date_trunc('minute', now()))))::int));
select tests.ok('another visitor still gets the room the refused batch did not use',
  christmas_tree.log_event(tests.batch(5), tests.ctx('browser', '77777777-0000-4000-a000-000000000007')) = '{"ok": true, "accepted": 5}');
select tests.ok('the first visitor can still reach exactly 120',
  christmas_tree.log_event(tests.batch(2), tests.ctx('browser', '66666666-0000-4000-a000-000000000006')) = '{"ok": true, "accepted": 2}');
:as_admin
select tests.ok('the too_frequent Events are counted for today',
  (select count from christmas_tree.events_turned_away
    where day = (now() at time zone 'America/Los_Angeles')::date and reason = 'too_frequent') = 3
  and not exists (select 1 from christmas_tree.events_turned_away where reason = 'server_busy'));

-- Site-wide daily cap: 200 000 Events a Los Angeles day, every source, checked
-- with the per-minute limit; its counter is the row '*day' at the day's start.
select tests.clean();
create function tests.la_day_start() returns timestamptz language sql as $$
  select date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
$$;
create function tests.rate_of(k text) returns integer language sql security definer set search_path = '' as $$
  select count from christmas_tree.events_rate where key = k
    and window_start = case when k = '*day' then tests.la_day_start() else date_trunc('minute', now()) end
$$;
grant execute on all functions in schema tests to service_role;
insert into christmas_tree.events_rate (key, window_start, count) values ('*day', tests.la_day_start(), 199990);
:as_service
select tests.ok('a batch that would pass 200 000 today is turned away as server_busy until the next Los Angeles midnight, at most an hour',
  christmas_tree.log_event(tests.batch(11), tests.ctx('browser')) = jsonb_build_object('ok', false, 'reason', 'server_busy',
    'retry_after', greatest(1, least(3600, ceil(extract(epoch from
      (date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles' - now()))))::int));
select tests.ok('a server Event at the daily cap is turned away too',
  christmas_tree.log_event('[{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"},{"name":"cron_run"}]',
    tests.ctx('server', null, null))->>'reason' = 'server_busy');
:as_admin
select tests.ok('a batch turned away by the daily cap gives its room back to this minute',
  tests.rate_of('*') = 0 and tests.rate_of('*day') = 199990, tests.rate_of('*') || ' ' || tests.rate_of('*day'));
:as_service
select tests.ok('a batch that reaches exactly 200 000 today goes in',
  christmas_tree.log_event(tests.batch(10), tests.ctx('browser')) = '{"ok": true, "accepted": 10}');
:as_admin
select tests.ok('the daily cap''s Events are counted as server_busy for today',
  (select count from christmas_tree.events_turned_away
    where day = (now() at time zone 'America/Los_Angeles')::date and reason = 'server_busy') = 22
  and tests.rate_of('*day') = 200000);

select tests.clean();
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*day', tests.la_day_start(), 100),
  ('66666666-0000-4000-a000-000000000006', date_trunc('minute', now()), 119);
:as_service
select christmas_tree.log_event(tests.batch(2), tests.ctx('browser', '66666666-0000-4000-a000-000000000006'));
:as_admin
select tests.ok('a too_frequent batch gives its room back to the minute and the day',
  tests.rate_of('*') = 0 and tests.rate_of('*day') = 100, tests.rate_of('*') || ' ' || tests.rate_of('*day'));

-- The daily counter outlives the minute windows' pruning; it goes after 2 days.
select tests.clean();
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*day', tests.la_day_start(), 500),
  ('*day', tests.la_day_start() - interval '1 day', 900),
  ('*day', tests.la_day_start() - interval '3 days', 700),
  ('*', date_trunc('minute', now()) - interval '10 minutes', 7);
:as_service
select tests.ok('the first call of a minute goes in', christmas_tree.log_event(tests.batch(1), tests.ctx('browser')) = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('pruning keeps today''s and yesterday''s daily counters and drops older ones and old minutes',
  (select array_agg(key || ':' || count order by window_start) from christmas_tree.events_rate where key in ('*', '*day'))
  = array['*day:900', '*day:501', '*:1'],
  (select array_agg(key || ':' || count order by window_start) from christmas_tree.events_rate where key in ('*', '*day'))::text);

select tests.clean();
insert into christmas_tree.events_rate (key, window_start, count) values
  ('66666666-0000-4000-a000-000000000006', date_trunc('minute', now()), 120),
  ('66666666-0000-4000-a000-000000000006', date_trunc('minute', now()) - interval '10 minutes', 7);
:as_service
select tests.ok('server Events skip the per-visitor limit',
  christmas_tree.log_event('[{"name":"auth_result","props":{"result":"failed"}}]',
    tests.ctx('server', '66666666-0000-4000-a000-000000000006')) = '{"ok": true, "accepted": 1}');
select tests.ok('a browser batch over 50 items keeps the first 50',
  christmas_tree.log_event(tests.batch(60), tests.ctx('browser', '88888888-0000-4000-a000-000000000008')) = '{"ok": true, "accepted": 50}');
select tests.ok('an empty batch is answered ok with nothing',
  christmas_tree.log_event('[]', tests.ctx('browser')) = '{"ok": true, "accepted": 0}');
:as_admin
select tests.ok('the first call of a minute drops the old windows',
  not exists (select 1 from christmas_tree.events_rate where key <> '*day' and window_start < date_trunc('minute', now())));

-- is_new_user: computed by the database, never taken from the caller.
select tests.clean();
\set u_new '''cccccccc-0000-4000-a000-00000000000c'''
\set u_old '''dddddddd-0000-4000-a000-00000000000d'''
\set v_click '''99999999-0000-4000-a000-000000000009'''
\set v_early '''99999999-0000-4000-a000-00000000000e'''
\set u_early '''eeeeeeee-0000-4000-a000-00000000000e'''
insert into auth.users (id, email, aud, role, created_at) values
  (:u_early, 'tree-test-early@example.test', 'authenticated', 'authenticated', now() - interval '1 day'),
  (:u_new, 'tree-test-new@example.test', 'authenticated', 'authenticated', now() + interval '1 minute'),
  (:u_old, 'tree-test-old@example.test', 'authenticated', 'authenticated', now() - interval '1 day');
-- The early visitor clicked two days ago (before recording in this test) and again now.
insert into christmas_tree.events (name, ts, source, visitor_id) values ('click_sign_in', now() - interval '2 days', 'browser', :v_early);
-- Record the extension point's calls instead of a no-op.
create table tests.sign_ins (visitor_id uuid, user_id uuid, is_internal boolean);
create or replace function christmas_tree._event_after_sign_in(p_visitor_id uuid, p_user_id uuid, p_is_internal boolean)
returns void language sql security definer set search_path = '' as $$
  insert into tests.sign_ins values (p_visitor_id, p_user_id, p_is_internal);
$$;
:as_service
select christmas_tree.log_event('[{"name":"click_sign_in","props":{"placement":"hero"}}]', tests.ctx('browser', :v_click, null));
select christmas_tree.log_event('[{"name":"click_sign_in","props":{"placement":"footer"}}]', tests.ctx('browser', :v_early, null));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok"}}]', tests.ctx('server', :v_click, :u_new));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok","is_new_user":true}}]', tests.ctx('server', :v_click, :u_old));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok"}}]', tests.ctx('server', '12121212-0000-4000-a000-000000000012', :u_new));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok"}}]', tests.ctx('server', null, :u_new));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"ok"}}]', tests.ctx('server', :v_early, :u_early));
select christmas_tree.log_event('[{"name":"auth_result","props":{"result":"failed"}}]', tests.ctx('server', :v_click, null));
:as_admin
select tests.ok('is_new_user: account created after the visitor''s first sign-in click',
  (select array_agg(props order by id) from tests.events where name = 'auth_result')
  = array['{"result":"ok","is_new_user":true}',
          '{"result":"ok","is_new_user":false}',
          '{"result":"ok","is_new_user":false}',
          '{"result":"ok","is_new_user":false}',
          '{"result":"ok","is_new_user":true}',
          '{"result":"failed","is_new_user":false}']::jsonb[],
  (select array_agg(props order by id) from tests.events where name = 'auth_result')::text);
select tests.ok('auth_result keeps visitor_id and user_id',
  (select visitor_id = :v_click and user_id = :u_new from tests.events where name = 'auth_result' order by id limit 1));
select tests.ok('the after-sign-in extension point runs once per stored ok sign-in, with its context',
  (select count(*) from tests.sign_ins) = 5
  and (select count(*) from tests.sign_ins where visitor_id = :v_click and user_id = :u_new and is_internal = false) = 1);

\ir _report.psql
