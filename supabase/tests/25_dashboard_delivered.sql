-- dashboard_delivered: the north star (被送达的树), the growth group's first
-- reading function, and the delivery rule it shares with the funnel
-- (`_dashboard_delivered_trees`). Only service_role may call the function;
-- nobody may call the rule but the reading functions.
--
-- Delivered: a tree_view not by the Owner, from a browser that ran the page,
-- on a counted Tree, on either domain; a Tree counts once, on its first such
-- view. For a fixed today (2026-11-20, a day already over, so "at least 72 /
-- 48 hours" is counted to its end, 2026-11-21 00:00 LA) it answers newly Delivered trees per
-- window and per day, the share of Trees made at least 72 hours ago that
-- were delivered within 72 hours, the median non-Owner visitors per Delivered
-- tree, and the live Trees whose link was first copied at least 48 hours ago
-- that still have no visitor. Recording starts 2026-11-05. At the end, today
-- is the real today, whose ages are counted to now.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_delivered',
  $$select christmas_tree.dashboard_delivered(date '2026-11-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_delivered',
  $$select christmas_tree.dashboard_delivered(date '2026-11-20', '{}')$$, 'permission denied');
:as_service
select tests.throws('service_role cannot call the delivery rule (only the reading functions do)',
  $$select * from christmas_tree._dashboard_delivered_trees('{}', date '2026-11-20')$$, 'permission denied');

:as_admin
\set internal '''25252525-0000-4000-a000-0000000000a1'''
\set tester   '''25252525-0000-4000-a000-0000000000a2'''
\set importer '''25252525-0000-4000-a000-0000000000a3'''
\set backfill_visitor '''25252525-0000-4000-c000-0000000000c1'''
insert into auth.users (id, email, aud, role) values
  (:internal, 'delivered-internal@example.test', 'authenticated', 'authenticated'),
  (:tester, 'e2e-delivered-tester@example.com', 'authenticated', 'authenticated'),
  (:importer, 'delivered-importer@example.test', 'authenticated', 'authenticated');

-- Trees in the table. Real ones have create_tree's 10-character slugs, the
-- imported one a shorter one. Random: never a real one.
create table tests.trees (label text primary key, id uuid not null, slug text not null);
grant select on tests.trees to service_role;
with t as (
  insert into christmas_tree.trees (owner_id, slug, name, deleted_at)
  select o, substr(md5(random()::text || l), 1, case when l = 'm1' then 6 else 10 end), l, d
    from (values
      (:user_a::uuid, 'r1', null::timestamptz), (:user_a::uuid, 'r2', null), (:user_a::uuid, 'r3', null),
      (:user_b::uuid, 'r4', null), (:user_b::uuid, 'r5', null), (:user_b::uuid, 'r6', now()),
      (:user_a::uuid, 'r8', null), (:user_b::uuid, 'r9', null), (:user_b::uuid, 'r10', null), (:user_b::uuid, 'r11', null),
      (:internal::uuid, 'i1', null), (:tester::uuid, 't1', null),
      (:importer::uuid, 'm1', null), (:importer::uuid, 'm2', null)
    ) v(o, l, d)
  returning id, slug, name
)
insert into tests.trees select name, id, slug from t;
-- Known only from their Events: a real Tree, an internal one and a test one, hard-deleted.
insert into tests.trees values
  ('r7', '25252525-0000-4000-b000-0000000000b7', '-'),
  ('gi', '25252525-0000-4000-b000-0000000000b8', '-'),
  ('gt', '25252525-0000-4000-b000-0000000000b9', '-');

-- Only the Events seeded below (the Trees' own tree_created rows go too).
delete from christmas_tree.events;

create function tests.tree(label text) returns uuid language sql as $$ select id from tests.trees where trees.label = tree.label $$;
create function tests.at(day date, hour int) returns timestamptz language sql as $$
  select (day + make_interval(hours => hour)) at time zone 'America/Los_Angeles'
$$;
create function tests.created(label text, owner uuid, at_ts timestamptz, test boolean default false) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, user_id, is_test) values ('tree_created', at_ts, 'db', tests.tree(label), owner, test)
$$;
-- A Tree's view as log_event stores it: a per-Tree stand-in, the hour, no Visitor ID.
create function tests.view(label text, visitor text, at_ts timestamptz, by_owner boolean default false, domain text default 'main',
                           test boolean default false, bot boolean default false, internal boolean default false,
                           env text default 'production') returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, tree_visitor, by_owner, props, env, domain_kind, device, is_test, is_bot, is_internal)
  values ('tree_view', date_trunc('hour', at_ts), 'browser', tests.tree(label), visitor, by_owner, '{}', env, domain, 'mobile', test, bot, internal)
$$;
create function tests.copy(label text, owner uuid, at_ts timestamptz) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, user_id, tree_id, props, env, domain_kind, device)
  values ('copy_link', at_ts, 'browser', gen_random_uuid(), owner, tests.tree(label), '{}', 'production', 'main', 'desktop')
$$;

-- r1: made 11-05, first seen 11-06 (within 72 hours), seen again later by three people in all.
select tests.created('r1', :user_a, tests.at('2026-11-05', 10));
select tests.copy('r1', :user_a, tests.at('2026-11-05', 11));
select tests.view('r1', 'v1', tests.at('2026-11-06', 9));
select tests.view('r1', 'v1', tests.at('2026-11-08', 9));
select tests.view('r1', 'v2', tests.at('2026-11-10', 9));
select tests.view('r1', 'v3', tests.at('2026-11-20', 2));
-- r2: made 11-10, the Owner looks at once; first seen by someone else on 11-14, on a Dedicated domain (after 72 hours).
select tests.created('r2', :user_a, tests.at('2026-11-10', 10));
select tests.copy('r2', :user_a, tests.at('2026-11-10', 11));
select tests.view('r2', 'owner', tests.at('2026-11-10', 12), by_owner => true);
select tests.view('r2', 'v1', tests.at('2026-11-14', 10), domain => 'dedicated');
select tests.view('r2', 'v9', tests.at('2026-11-15', 10));
-- r3: made and copied 11-12; only the Owner, a bot, a test run, an internal browser and a
-- Preview build open it (and someone tomorrow): never delivered, still unseen.
select tests.created('r3', :user_a, tests.at('2026-11-12', 10));
select tests.copy('r3', :user_a, tests.at('2026-11-12', 11));
select tests.view('r3', 'owner', tests.at('2026-11-12', 12), by_owner => true);
select tests.view('r3', 'bot', tests.at('2026-11-13', 12), bot => true);
select tests.view('r3', 'test', tests.at('2026-11-13', 12), test => true);
select tests.view('r3', 'internal', tests.at('2026-11-13', 12), internal => true);
select tests.view('r3', 'preview', tests.at('2026-11-13', 12), env => 'preview');
select tests.view('r3', 'tomorrow', tests.at('2026-11-21', 1));
-- r4: made and copied 11-19 (too young for both rules); delivered today, two visitors.
select tests.created('r4', :user_b, tests.at('2026-11-19', 10));
select tests.copy('r4', :user_b, tests.at('2026-11-19', 11));
select tests.view('r4', 'v5', tests.at('2026-11-20', 0));
select tests.view('r4', 'v5', tests.at('2026-11-20', 0));
select tests.view('r4', 'v6', tests.at('2026-11-20', 0));
select tests.view('r4', 'v10', tests.at('2026-11-21', 1));
-- r5: made 11-15, first copied 11-15 and again 11-19: the first copy counts; unseen.
select tests.created('r5', :user_b, tests.at('2026-11-15', 10));
select tests.copy('r5', :user_b, tests.at('2026-11-15', 12));
select tests.copy('r5', :user_b, tests.at('2026-11-19', 12));
-- r6: made and copied 11-16, then deleted: in the 72-hour group, not waiting for a visitor.
select tests.created('r6', :user_b, tests.at('2026-11-16', 9));
select tests.copy('r6', :user_b, tests.at('2026-11-16', 10));
-- r7: hard-deleted, made 11-08, delivered 11-09.
select tests.created('r7', :user_b, tests.at('2026-11-08', 10));
select tests.view('r7', 'v1', tests.at('2026-11-09', 10));
-- r8: made 11-17 06:00 (72 hours old at 06:00 today, though not when today started), copied 07:00, seen 08:00.
select tests.created('r8', :user_a, tests.at('2026-11-17', 6));
select tests.copy('r8', :user_a, tests.at('2026-11-17', 7));
select tests.view('r8', 'v7', tests.at('2026-11-17', 8));
-- r9: made before recording started (no tree_created), delivered 11-07.
select tests.view('r9', 'v8', tests.at('2026-11-07', 10));
-- r10: made 11-14, delivered 11-15 (within 72 hours).
select tests.created('r10', :user_b, tests.at('2026-11-14', 10));
select tests.view('r10', 'v1', tests.at('2026-11-15', 10));

-- r11: made 11-18 09:00 (not yet 72 hours old), copied 10:00 (48 hours old at 10:00 today), never seen.
select tests.created('r11', :user_b, tests.at('2026-11-18', 9));
select tests.copy('r11', :user_b, tests.at('2026-11-18', 10));

-- Never counted: Trees of an Internal account, a test account and the imported Trees' Owner,
-- hard-deleted ones included.
select tests.created('i1', :internal, tests.at('2026-11-06', 10));
select tests.copy('i1', :internal, tests.at('2026-11-06', 11));
select tests.view('i1', 'v1', tests.at('2026-11-07', 10));
select tests.view('t1', 'v1', tests.at('2026-11-07', 10));
select tests.view('m1', 'v1', tests.at('2026-11-07', 10));
select tests.view('m2', 'v1', tests.at('2026-11-07', 10));
select tests.created('gi', :internal, tests.at('2026-11-06', 10));
select tests.view('gi', 'v1', tests.at('2026-11-07', 10));
select tests.created('gt', '25252525-0000-4000-a000-0000000000ff', tests.at('2026-11-06', 10), test => true);
select tests.view('gt', 'v1', tests.at('2026-11-07', 10));

-- A view the Owner made before signing in on that browser, marked by_owner by the sign-in
-- backfill, through log_event itself; then moved to 11-13 (log_event stamps now()).
:as_service
select tests.ok('log_event stores the Owner''s view before sign-in', christmas_tree.log_event(
  jsonb_build_array(jsonb_build_object('name', 'tree_view', 'slug', (select slug from tests.trees where label = 'r3'), 'props', '{}'::jsonb)),
  jsonb_build_object('source', 'browser', 'visitor_id', :backfill_visitor, 'env', 'production', 'domain_kind', 'main',
                     'device', 'mobile', 'is_bot', false, 'is_internal', false, 'is_test', false)) = '{"ok": true, "accepted": 1}');
select tests.ok('and the sign-in on that browser', christmas_tree.log_event(
  jsonb_build_array(jsonb_build_object('name', 'auth_result', 'props', jsonb_build_object('result', 'ok'))),
  jsonb_build_object('source', 'server', 'visitor_id', :backfill_visitor, 'user_id', :user_a, 'env', 'production',
                     'is_bot', false, 'is_internal', false, 'is_test', false)) = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('the Owner''s earlier view was backfilled by_owner',
  (select count(*) = 1 and bool_and(by_owner) from christmas_tree.events where name = 'tree_view' and ts between now() - interval '2 hours' and now()));
update christmas_tree.events set ts = tests.at('2026-11-13', 10) where name = 'tree_view' and ts between now() - interval '2 hours' and now();
delete from christmas_tree.events where name = 'auth_result';

-- The rule itself, called as the functions' owner.
create function tests.delivered(p_internal uuid[]) returns text[] language sql as $$
  select array_agg(t.label || ' ' || d.day || ' ' || d.visitors order by t.label)
    from christmas_tree._dashboard_delivered_trees(p_internal, date '2026-11-20') d join tests.trees t on t.id = d.tree_id
$$;
select tests.ok('the rule: each delivered Tree once, its first non-Owner view''s day, its non-Owner visitors',
  tests.delivered(array[:internal::uuid])
  = array['r1 2026-11-06 3', 'r10 2026-11-15 1', 'r2 2026-11-14 2', 'r4 2026-11-20 2', 'r7 2026-11-09 1', 'r8 2026-11-17 1', 'r9 2026-11-07 1'],
  tests.delivered(array[:internal::uuid])::text);
select tests.ok('the rule: the first delivery time, to the hour',
  (select d.delivered_at from christmas_tree._dashboard_delivered_trees(array[:internal::uuid], date '2026-11-20') d
    where d.tree_id = tests.tree('r1')) = tests.at('2026-11-06', 9));
select tests.ok('the rule: without the Internal account ids its Trees deliver, test and imported ones never',
  tests.delivered('{}') @> array['i1 2026-11-07 1', 'gi 2026-11-07 1']
  and cardinality(tests.delivered('{}')) = 9);
select tests.ok('the rule: up to the given day only, visitors counted to that day',
  (select array_agg(t.label || ' ' || d.visitors order by t.label)
     from christmas_tree._dashboard_delivered_trees(array[:internal::uuid], date '2026-11-14') d join tests.trees t on t.id = d.tree_id)
  = array['r1 2', 'r2 1', 'r7 1', 'r9 1']);

:as_service
select christmas_tree.dashboard_delivered(date '2026-11-20', array[:internal::uuid]) as doc \gset

select tests.ok('the document has exactly its six keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['delivered', 'delivered_daily', 'recording_start', 'unseen_after_copy', 'visitors_per_tree', 'within_72h']);
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['delivered', 'within_72h', 'visitors_per_tree']) m));
select tests.ok('recording starts on the first recorded day',
  :'doc'::jsonb ->> 'recording_start' = '2026-11-05');

select tests.ok('newly Delivered trees per window, each Tree once',
  :'doc'::jsonb -> 'delivered' = '{"today": 1, "7d": 4, "launch": 7}'::jsonb,
  :'doc'::jsonb ->> 'delivered');

select tests.ok('delivered within 72 hours, of the Trees made in the window at least 72 hours before the end of today',
  :'doc'::jsonb -> 'within_72h' = '{
    "today":  {"trees": 0, "delivered": 0},
    "7d":     {"trees": 4, "delivered": 2},
    "launch": {"trees": 8, "delivered": 4}}'::jsonb,
  :'doc'::jsonb ->> 'within_72h');
select tests.ok('the 72-hour numerator never exceeds its denominator',
  (select bool_and((v ->> 'delivered')::int <= (v ->> 'trees')::int) from jsonb_each(:'doc'::jsonb -> 'within_72h') w(k, v)));

select tests.ok('median non-Owner visitors per Tree delivered in the window, counted to today',
  :'doc'::jsonb -> 'visitors_per_tree' = '{
    "today":  {"trees": 1, "median": 2},
    "7d":     {"trees": 4, "median": 1.5},
    "launch": {"trees": 7, "median": 1}}'::jsonb,
  :'doc'::jsonb ->> 'visitors_per_tree');

select tests.ok('live Trees first copied at least 48 hours before the end of today, and those still without a visitor',
  :'doc'::jsonb -> 'unseen_after_copy' = '{"copied": 6, "unseen": 3}'::jsonb,
  :'doc'::jsonb ->> 'unseen_after_copy');

select tests.ok('the series: 365 days ending today, null before recording started',
  jsonb_array_length(:'doc'::jsonb -> 'delivered_daily') = 365
  and :'doc'::jsonb -> 'delivered_daily' -> 364 ->> 'day' = '2026-11-20'
  and (select bool_and(d -> 'count' = 'null'::jsonb) from jsonb_array_elements(:'doc'::jsonb -> 'delivered_daily') d
        where d ->> 'day' < '2026-11-05'));
select tests.ok('the series: newly Delivered trees per recorded day',
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'delivered_daily') d
    where d ->> 'day' >= '2026-11-05')
  = '[0, 1, 1, 0, 1, 0, 0, 0, 0, 1, 1, 0, 1, 0, 0, 1]'::jsonb,
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'delivered_daily') d
    where d ->> 'day' >= '2026-11-05')::text);

select tests.ok('the Internal account ids reach the rule: without them its Trees count',
  christmas_tree.dashboard_delivered(date '2026-11-20', '{}') -> 'delivered' ->> 'launch' = '9');

-- Today, while it is not over: the ages are counted to now, not to when today started.
-- r11 is made, and its link copied, so that it is 72 (48) hours old now but was not when
-- today started (halfway between the two); r10 a minute short of either.
:as_admin
delete from christmas_tree.events;
create function tests.la_midnight() returns timestamptz language sql as $$
  select (now() at time zone 'America/Los_Angeles')::date::timestamp at time zone 'America/Los_Angeles'
$$;
select tests.created('r11', :user_b, tests.la_midnight() + (now() - tests.la_midnight()) / 2 - interval '72 hours');
select tests.copy('r11', :user_b, tests.la_midnight() + (now() - tests.la_midnight()) / 2 - interval '48 hours');
select tests.created('r10', :user_b, now() - interval '72 hours' + interval '1 minute');
select tests.copy('r10', :user_b, now() - interval '48 hours' + interval '1 minute');
:as_service
select christmas_tree.dashboard_delivered((now() at time zone 'America/Los_Angeles')::date, '{}') as live \gset
select tests.ok('today: a Tree 72 hours old now is in the 72-hour group, one a minute younger is not',
  :'live'::jsonb -> 'within_72h' -> 'launch' = '{"trees": 1, "delivered": 0}'::jsonb,
  :'live'::jsonb ->> 'within_72h');
select tests.ok('today: a link first copied 48 hours ago now waits for a visitor, one a minute younger does not',
  :'live'::jsonb -> 'unseen_after_copy' = '{"copied": 1, "unseen": 1}'::jsonb,
  :'live'::jsonb ->> 'unseen_after_copy');

-- No Event at all: zeros, no median, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_delivered(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, counts are 0, medians null',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'delivered' = '{"today": 0, "7d": 0, "launch": 0}'::jsonb
  and :'empty'::jsonb -> 'within_72h' -> 'launch' = '{"trees": 0, "delivered": 0}'::jsonb
  and :'empty'::jsonb -> 'visitors_per_tree' -> 'launch' = '{"trees": 0, "median": null}'::jsonb
  and :'empty'::jsonb -> 'unseen_after_copy' = '{"copied": 0, "unseen": 0}'::jsonb
  and (select count(*) from jsonb_array_elements(:'empty'::jsonb -> 'delivered_daily') d where d -> 'count' <> 'null'::jsonb) = 3);

\ir _report.psql
