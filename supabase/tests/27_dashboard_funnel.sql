-- dashboard_funnel: the Dashboard's funnel group (新树主转化), the whole
-- new-Owner funnel from Events. Only service_role may call it.
--
-- For a fixed today (2027-01-20; recording starts 2027-01-05) and per window,
-- the group is the signed-out Visitor IDs whose first landing view in the
-- window falls on that LA day; their later steps count within 7 days of that
-- arrival: clicked sign in (same Visitor ID), signed up (an ok auth_result
-- with is_new_user on the same Visitor ID, after that click), that account's
-- first Tree, that Tree's first photo, that Tree Delivered (the north star's
-- rule). Each step follows the one before: a Tree delivered before its first
-- photo is not delivered here, unless both fall in the same hour (tree views
-- are cut to the hour). Each step: people and the median seconds since the
-- step before (never below 0, for that same hour). The straight path and the
-- path through the Demo tree apart, by last touch: a landing view comes from
-- the Demo tree when the visitor clicked "Make your own tree" there earlier
-- the same LA day and it is the first landing view after that click; a
-- visitor who clicks sign in takes the source of their last landing view at or before
-- the click, everyone else that of their arriving view. The groups by arrival
-- day, those younger than 7 full days in progress; the share of first Trees
-- whose link was copied.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_funnel',
  $$select christmas_tree.dashboard_funnel(date '2027-01-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_funnel',
  $$select christmas_tree.dashboard_funnel(date '2027-01-20', '{}')$$, 'permission denied');
:as_service
select tests.throws('service_role cannot call the step-time helper (only the reading functions do)',
  $$select christmas_tree._dashboard_seconds(now(), now())$$, 'permission denied');

:as_admin
\set internal '''27272727-0000-4000-a000-0000000000f1'''
\set tester   '''27272727-0000-4000-a000-0000000000f2'''
insert into auth.users (id, email, aud, role) values
  (:internal, 'funnel-internal@example.test', 'authenticated', 'authenticated'),
  (:tester, 'e2e-funnel-tester@example.com', 'authenticated', 'authenticated');

-- Only the Events seeded below.
delete from christmas_tree.events;

-- Visitors, accounts and Trees by number; the Trees exist only as their Events.
create function tests.v(n int) returns uuid language sql as $$ select ('27272727-0000-4000-c000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.u(n int) returns uuid language sql as $$ select ('27272727-0000-4000-a000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.t(n int) returns uuid language sql as $$ select ('27272727-0000-4000-b000-' || lpad(n::text, 12, '0'))::uuid $$;
create function tests.at(day date, hour int, minute int default 0) returns timestamptz language sql as $$
  select (day + make_interval(hours => hour, mins => minute)) at time zone 'America/Los_Angeles'
$$;
create function tests.view(visitor uuid, at_ts timestamptz, page text default 'landing', signed_in boolean default false,
                           domain text default 'main', bot boolean default false, test boolean default false,
                           internal boolean default false, env text default 'production') returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_bot, is_test, is_internal)
  values ('page_view', at_ts, 'browser', visitor, jsonb_build_object('page', page, 'signed_in', signed_in), env, domain, 'mobile', bot, test, internal)
$$;
create function tests.make_own(visitor uuid, at_ts timestamptz, page text default 'demo') returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device)
  values ('click_make_own', at_ts, 'browser', visitor, jsonb_build_object('page', page), 'production', 'main', 'mobile')
$$;
create function tests.click(visitor uuid, at_ts timestamptz, bot boolean default false) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_bot)
  values ('click_sign_in', at_ts, 'browser', visitor, '{"placement": "hero"}', 'production', 'main', 'mobile', bot)
$$;
-- As log_event stores it: the server's result, with is_new_user decided in the database.
create function tests.auth(visitor uuid, account uuid, at_ts timestamptz, new_user boolean) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, user_id, props, env)
  values ('auth_result', at_ts, 'server', visitor, account, jsonb_build_object('result', 'ok', 'is_new_user', new_user), 'production')
$$;
create function tests.created(tree uuid, account uuid, at_ts timestamptz) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, user_id) values ('tree_created', at_ts, 'db', tree, account)
$$;
create function tests.photo(tree uuid, account uuid, at_ts timestamptz) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, user_id) values ('photo_added', at_ts, 'db', tree, account)
$$;
create function tests.copy(tree uuid, account uuid, at_ts timestamptz) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, user_id, tree_id, props, env, domain_kind, device)
  values ('copy_link', at_ts, 'browser', gen_random_uuid(), account, tree, '{}', 'production', 'main', 'desktop')
$$;
-- Someone other than the Owner opens the Tree: stored to the hour, with a per-Tree stand-in.
create function tests.opened(tree uuid, at_ts timestamptz) returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, tree_id, tree_visitor, by_owner, props, env, domain_kind, device)
  values ('tree_view', date_trunc('hour', at_ts), 'browser', tree, 'someone', false, '{}', 'production', 'main', 'mobile')
$$;

-- 0: arrives 01-05 (the first recorded day), does nothing else; a bot's click on its Visitor ID does not count.
select tests.view(tests.v(0), tests.at('2027-01-05', 12));
select tests.click(tests.v(0), tests.at('2027-01-05', 12, 5), bot => true);
-- 1: straight, the whole way: arrives 01-06 10:00 (and again at noon), clicks 10:10, signs up
-- 10:12, first Tree 11:12, first photo 13:12 (another later), link copied, opened 01-07 at 09:00.
select tests.view(tests.v(1), tests.at('2027-01-06', 10));
select tests.view(tests.v(1), tests.at('2027-01-06', 12));
select tests.click(tests.v(1), tests.at('2027-01-06', 10, 10));
select tests.auth(tests.v(1), tests.u(1), tests.at('2027-01-06', 10, 12), true);
select tests.created(tests.t(1), tests.u(1), tests.at('2027-01-06', 11, 12));
select tests.photo(tests.t(1), tests.u(1), tests.at('2027-01-06', 13, 12));
select tests.photo(tests.t(1), tests.u(1), tests.at('2027-01-06', 14));
select tests.copy(tests.t(1), tests.u(1), tests.at('2027-01-06', 13, 30));
select tests.opened(tests.t(1), tests.at('2027-01-07', 9, 20));
-- 10: arrives 01-07, clicks sign in only 8 days later: outside its 7 days.
select tests.view(tests.v(10), tests.at('2027-01-07', 10));
select tests.click(tests.v(10), tests.at('2027-01-14', 11));
-- 2: through the Demo tree: "Make your own tree" there 01-08 09:58, arrives 10:00, clicks 10:30,
-- signs up 10:31, first Tree 01-09 10:31, first photo 11:31; someone opens it at 11:40, stored
-- as 11:00, before the photo but in its hour: delivered, and the time between is 0, not negative.
select tests.view(tests.v(2), tests.at('2027-01-08', 9, 50), page => 'demo');
select tests.make_own(tests.v(2), tests.at('2027-01-08', 9, 58));
select tests.view(tests.v(2), tests.at('2027-01-08', 10));
select tests.click(tests.v(2), tests.at('2027-01-08', 10, 30));
select tests.auth(tests.v(2), tests.u(2), tests.at('2027-01-08', 10, 31), true);
select tests.created(tests.t(2), tests.u(2), tests.at('2027-01-09', 10, 31));
select tests.opened(tests.t(2), tests.at('2027-01-09', 11, 40));
select tests.photo(tests.t(2), tests.u(2), tests.at('2027-01-09', 11, 31));
-- 31, 32: sign up 01-09 as an Internal account and as a test account: they stop at the click.
select tests.view(tests.v(31), tests.at('2027-01-09', 10));
select tests.click(tests.v(31), tests.at('2027-01-09', 10, 1));
select tests.auth(tests.v(31), :internal, tests.at('2027-01-09', 10, 2), true);
select tests.created(tests.t(31), :internal, tests.at('2027-01-09', 11));
select tests.view(tests.v(32), tests.at('2027-01-09', 11));
select tests.click(tests.v(32), tests.at('2027-01-09', 11, 1));
select tests.auth(tests.v(32), :tester, tests.at('2027-01-09', 11, 2), true);
select tests.created(tests.t(32), :tester, tests.at('2027-01-09', 12));
-- 3: a returning account: arrives 01-10, clicks, signs in to an account it had: not a sign-up.
-- Back on 01-18 (its first landing view in the last 7 days), without clicking.
select tests.view(tests.v(3), tests.at('2027-01-10', 10));
select tests.click(tests.v(3), tests.at('2027-01-10', 10, 5));
select tests.auth(tests.v(3), :user_b, tests.at('2027-01-10', 10, 6), false);
select tests.created(tests.t(3), :user_b, tests.at('2027-01-10', 11));
select tests.view(tests.v(3), tests.at('2027-01-18', 10));
-- 4: arrives 01-11 10:00, signs up, but makes the first Tree only 01-19: after its 7 days.
select tests.view(tests.v(4), tests.at('2027-01-11', 10));
select tests.click(tests.v(4), tests.at('2027-01-11', 10, 1));
select tests.auth(tests.v(4), tests.u(4), tests.at('2027-01-11', 10, 2), true);
select tests.created(tests.t(4), tests.u(4), tests.at('2027-01-19', 10));
select tests.photo(tests.t(4), tests.u(4), tests.at('2027-01-19', 11));
-- 5: arrives 01-12 09:00 (a group final today), first Tree 09:30 stays empty; the second gets a
-- photo and a copied link: only the first Tree counts.
select tests.view(tests.v(5), tests.at('2027-01-12', 9));
select tests.click(tests.v(5), tests.at('2027-01-12', 9, 1));
select tests.auth(tests.v(5), tests.u(5), tests.at('2027-01-12', 9, 2), true);
select tests.created(tests.t(5), tests.u(5), tests.at('2027-01-12', 9, 30));
select tests.created(tests.t(50), tests.u(5), tests.at('2027-01-12', 10));
select tests.photo(tests.t(50), tests.u(5), tests.at('2027-01-12', 10, 30));
select tests.copy(tests.t(50), tests.u(5), tests.at('2027-01-12', 10, 40));
-- 9: "Make your own tree" on a not-found page before arriving and on a deleted Tree's page after,
-- never on the Demo tree: straight.
select tests.make_own(tests.v(9), tests.at('2027-01-13', 9, 59), page => 'not_found');
select tests.view(tests.v(9), tests.at('2027-01-13', 10));
select tests.make_own(tests.v(9), tests.at('2027-01-13', 10, 30), page => 'deleted');
-- 6: arrives 01-15 10:00 (in progress), clicks 10:03, signs up 10:05, first Tree 12:00, photo
-- 12:30, link copied; nobody has opened it yet.
select tests.view(tests.v(6), tests.at('2027-01-15', 10));
select tests.click(tests.v(6), tests.at('2027-01-15', 10, 3));
select tests.auth(tests.v(6), tests.u(6), tests.at('2027-01-15', 10, 5), true);
select tests.created(tests.t(6), tests.u(6), tests.at('2027-01-15', 12));
select tests.photo(tests.t(6), tests.u(6), tests.at('2027-01-15', 12, 30));
select tests.copy(tests.t(6), tests.u(6), tests.at('2027-01-15', 12, 40));
-- 8: arrives 01-19, clicks only tomorrow: not yet.
select tests.view(tests.v(8), tests.at('2027-01-19', 10));
select tests.click(tests.v(8), tests.at('2027-01-21', 9));
-- 7: through the Demo tree: "Make your own tree" there today 07:50, arrives 08:00, clicks 08:05.
select tests.make_own(tests.v(7), tests.at('2027-01-20', 7, 50));
select tests.view(tests.v(7), tests.at('2027-01-20', 8));
select tests.click(tests.v(7), tests.at('2027-01-20', 8, 5));

-- Never an arrival: a signed-in view, a Dedicated domain's, a Demo tree view, a bot's, a test
-- run's, an internal browser's, a Preview build's.
select tests.view(tests.v(41), tests.at('2027-01-14', 10), signed_in => true);
select tests.view(tests.v(42), tests.at('2027-01-14', 10), domain => 'dedicated');
select tests.view(tests.v(43), tests.at('2027-01-14', 10), page => 'demo');
select tests.view(tests.v(44), tests.at('2027-01-14', 10), bot => true);
select tests.view(tests.v(45), tests.at('2027-01-14', 10), test => true);
select tests.view(tests.v(46), tests.at('2027-01-14', 10), internal => true);
select tests.view(tests.v(47), tests.at('2027-01-14', 10), env => 'preview');

:as_service
select christmas_tree.dashboard_funnel(date '2027-01-20', array[:internal::uuid]) as doc \gset

select tests.ok('the document has exactly its four keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['cohorts', 'copied_link', 'recording_start', 'steps']);
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['steps', 'cohorts', 'copied_link']) m));
select tests.ok('recording starts on the first recorded day',
  :'doc'::jsonb ->> 'recording_start' = '2027-01-05');

select tests.ok('since recording started: every path''s steps, people and median seconds since the step before',
  :'doc'::jsonb -> 'steps' -> 'launch' = '{
    "all": {"arrived": 13,
            "clicked_sign_in": {"people": 9, "median_seconds": 180},
            "signed_up":       {"people": 5, "median_seconds": 60},
            "first_tree":      {"people": 4, "median_seconds": 5250},
            "first_photo":     {"people": 3, "median_seconds": 3600},
            "delivered":       {"people": 2, "median_seconds": 35640}},
    "straight": {"arrived": 11,
            "clicked_sign_in": {"people": 7, "median_seconds": 60},
            "signed_up":       {"people": 4, "median_seconds": 90},
            "first_tree":      {"people": 3, "median_seconds": 3600},
            "first_photo":     {"people": 2, "median_seconds": 4500},
            "delivered":       {"people": 1, "median_seconds": 71280}},
    "via_demo": {"arrived": 2,
            "clicked_sign_in": {"people": 2, "median_seconds": 1050},
            "signed_up":       {"people": 1, "median_seconds": 60},
            "first_tree":      {"people": 1, "median_seconds": 86400},
            "first_photo":     {"people": 1, "median_seconds": 3600},
            "delivered":       {"people": 1, "median_seconds": 0}}}'::jsonb,
  :'doc'::jsonb -> 'steps' ->> 'launch');

select tests.ok('the last 7 days: each visitor from their first landing view in the window',
  :'doc'::jsonb -> 'steps' -> '7d' = '{
    "all": {"arrived": 4,
            "clicked_sign_in": {"people": 2, "median_seconds": 240},
            "signed_up":       {"people": 1, "median_seconds": 120},
            "first_tree":      {"people": 1, "median_seconds": 6900},
            "first_photo":     {"people": 1, "median_seconds": 1800},
            "delivered":       {"people": 0, "median_seconds": null}},
    "straight": {"arrived": 3,
            "clicked_sign_in": {"people": 1, "median_seconds": 180},
            "signed_up":       {"people": 1, "median_seconds": 120},
            "first_tree":      {"people": 1, "median_seconds": 6900},
            "first_photo":     {"people": 1, "median_seconds": 1800},
            "delivered":       {"people": 0, "median_seconds": null}},
    "via_demo": {"arrived": 1,
            "clicked_sign_in": {"people": 1, "median_seconds": 300},
            "signed_up":       {"people": 0, "median_seconds": null},
            "first_tree":      {"people": 0, "median_seconds": null},
            "first_photo":     {"people": 0, "median_seconds": null},
            "delivered":       {"people": 0, "median_seconds": null}}}'::jsonb,
  :'doc'::jsonb -> 'steps' ->> '7d');

select tests.ok('today',
  :'doc'::jsonb -> 'steps' -> 'today' -> 'via_demo' -> 'arrived' = '1'
  and :'doc'::jsonb -> 'steps' -> 'today' -> 'via_demo' -> 'clicked_sign_in' = '{"people": 1, "median_seconds": 300}'
  and :'doc'::jsonb -> 'steps' -> 'today' -> 'straight' = '{"arrived": 0,
        "clicked_sign_in": {"people": 0, "median_seconds": null}, "signed_up": {"people": 0, "median_seconds": null},
        "first_tree": {"people": 0, "median_seconds": null}, "first_photo": {"people": 0, "median_seconds": null},
        "delivered": {"people": 0, "median_seconds": null}}',
  :'doc'::jsonb -> 'steps' ->> 'today');

select tests.ok('each step is a subset of the one before',
  (select bool_and((p -> 'arrived')::int >= (p -> 'clicked_sign_in' ->> 'people')::int
               and (p -> 'clicked_sign_in' ->> 'people')::int >= (p -> 'signed_up' ->> 'people')::int
               and (p -> 'signed_up' ->> 'people')::int >= (p -> 'first_tree' ->> 'people')::int
               and (p -> 'first_tree' ->> 'people')::int >= (p -> 'first_photo' ->> 'people')::int
               and (p -> 'first_photo' ->> 'people')::int >= (p -> 'delivered' ->> 'people')::int)
     from jsonb_each(:'doc'::jsonb -> 'steps') w(k, v), jsonb_each(v) x(path, p)));

select tests.ok('the groups by arrival day, oldest first; younger than 7 full days in progress',
  :'doc'::jsonb -> 'cohorts' -> 'launch' = '[
    {"day": "2027-01-05", "arrived": 1, "clicked_sign_in": 0, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-06", "arrived": 1, "clicked_sign_in": 1, "signed_up": 1, "first_tree": 1, "first_photo": 1, "delivered": 1, "in_progress": false},
    {"day": "2027-01-07", "arrived": 1, "clicked_sign_in": 0, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-08", "arrived": 1, "clicked_sign_in": 1, "signed_up": 1, "first_tree": 1, "first_photo": 1, "delivered": 1, "in_progress": false},
    {"day": "2027-01-09", "arrived": 2, "clicked_sign_in": 2, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-10", "arrived": 1, "clicked_sign_in": 1, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-11", "arrived": 1, "clicked_sign_in": 1, "signed_up": 1, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-12", "arrived": 1, "clicked_sign_in": 1, "signed_up": 1, "first_tree": 1, "first_photo": 0, "delivered": 0, "in_progress": false},
    {"day": "2027-01-13", "arrived": 1, "clicked_sign_in": 0, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": true},
    {"day": "2027-01-15", "arrived": 1, "clicked_sign_in": 1, "signed_up": 1, "first_tree": 1, "first_photo": 1, "delivered": 0, "in_progress": true},
    {"day": "2027-01-19", "arrived": 1, "clicked_sign_in": 0, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": true},
    {"day": "2027-01-20", "arrived": 1, "clicked_sign_in": 1, "signed_up": 0, "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": true}]'::jsonb,
  :'doc'::jsonb -> 'cohorts' ->> 'launch');
select tests.ok('the groups of the last 7 days and of today',
  (select jsonb_agg(c ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'cohorts' -> '7d') c)
    = '["2027-01-15", "2027-01-18", "2027-01-19", "2027-01-20"]'
  and :'doc'::jsonb -> 'cohorts' -> 'today' = '[{"day": "2027-01-20", "arrived": 1, "clicked_sign_in": 1, "signed_up": 0,
        "first_tree": 0, "first_photo": 0, "delivered": 0, "in_progress": true}]',
  :'doc'::jsonb ->> 'cohorts');

select tests.ok('the first Trees whose link was copied within the 7 days, beside the funnel',
  :'doc'::jsonb -> 'copied_link' = '{
    "today":  {"first_trees": 0, "copied": 0},
    "7d":     {"first_trees": 1, "copied": 1},
    "launch": {"first_trees": 4, "copied": 2}}'::jsonb,
  :'doc'::jsonb ->> 'copied_link');

select tests.ok('the Internal account ids reach the function: without them that sign-up counts',
  christmas_tree.dashboard_funnel(date '2027-01-20', '{}') -> 'steps' -> 'launch' -> 'all' -> 'signed_up' ->> 'people' = '6');

-- Out of order: 11 arrives Monday 01-11 and makes a Tree, which someone opens that afternoon,
-- empty; its first photo comes Tuesday morning: not delivered, though both are within the
-- 7 days. 12's Tree has a photo stored before the Tree itself: no first photo, so not delivered.
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(11), tests.at('2027-01-11', 10));
select tests.click(tests.v(11), tests.at('2027-01-11', 10, 1));
select tests.auth(tests.v(11), tests.u(11), tests.at('2027-01-11', 10, 2), true);
select tests.created(tests.t(11), tests.u(11), tests.at('2027-01-11', 11));
select tests.opened(tests.t(11), tests.at('2027-01-11', 15, 10));
select tests.photo(tests.t(11), tests.u(11), tests.at('2027-01-12', 9));
select tests.view(tests.v(12), tests.at('2027-01-11', 10));
select tests.click(tests.v(12), tests.at('2027-01-11', 10, 1));
select tests.auth(tests.v(12), tests.u(12), tests.at('2027-01-11', 10, 2), true);
select tests.photo(tests.t(12), tests.u(12), tests.at('2027-01-11', 10, 30));
select tests.created(tests.t(12), tests.u(12), tests.at('2027-01-11', 11));
select tests.opened(tests.t(12), tests.at('2027-01-11', 15, 10));
:as_service
select christmas_tree.dashboard_funnel(date '2027-01-20', '{}') -> 'steps' -> 'launch' -> 'all' as ordered \gset
select tests.ok('a step before the step before does not count: an empty Tree opened before its first photo, a photo before its Tree',
  :'ordered'::jsonb - 'arrived' - 'clicked_sign_in' - 'signed_up' = '{
    "first_tree":  {"people": 2, "median_seconds": 3480},
    "first_photo": {"people": 1, "median_seconds": 79200},
    "delivered":   {"people": 0, "median_seconds": null}}'::jsonb,
  :'ordered');

-- Which path one visitor is on: each case below seeds a single visitor arriving 01-11 10:00
-- (unless it says otherwise), read in one window.
:as_admin
create function tests.path_of(w text default 'launch') returns text language sql as $$
  select case when d -> 'via_demo' ->> 'arrived' = '1' and d -> 'straight' ->> 'arrived' = '0' then 'via_demo'
              when d -> 'straight' ->> 'arrived' = '1' and d -> 'via_demo' ->> 'arrived' = '0' then 'straight'
              else d::text end
    from (select christmas_tree.dashboard_funnel(date '2027-01-20', '{}') -> 'steps' -> w as d) s
$$;

-- The usual way through the Demo tree: landing page, Demo tree, "Make your own tree" (which leads
-- back to the landing page), sign in there.
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(20), tests.at('2027-01-11', 10));
select tests.view(tests.v(20), tests.at('2027-01-11', 10, 2), page => 'demo');
select tests.make_own(tests.v(20), tests.at('2027-01-11', 10, 3));
select tests.view(tests.v(20), tests.at('2027-01-11', 10, 4));
select tests.click(tests.v(20), tests.at('2027-01-11', 10, 5));
select tests.auth(tests.v(20), tests.u(20), tests.at('2027-01-11', 10, 6), true);
:as_service
select tests.ok('landing, Demo tree, "Make your own tree", landing, sign in: through the Demo tree',
  tests.path_of() = 'via_demo', tests.path_of());

-- "Make your own tree" at 09:00, back on the landing page only at 15:00 the same LA day.
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(25), tests.at('2027-01-11', 9));
select tests.view(tests.v(25), tests.at('2027-01-11', 15));
select tests.click(tests.v(25), tests.at('2027-01-11', 15, 5));
:as_service
select tests.ok('"Make your own tree" 09:00, landing 15:00 the same day, sign in: through the Demo tree',
  tests.path_of() = 'via_demo', tests.path_of());

-- "Make your own tree" at 23:50, the landing view at 00:10: the next LA day.
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(26), tests.at('2027-01-10', 23, 50));
select tests.view(tests.v(26), tests.at('2027-01-11', 0, 10));
select tests.click(tests.v(26), tests.at('2027-01-11', 0, 15));
:as_service
select tests.ok('"Make your own tree" 23:50, landing 00:10 the next LA day, sign in: straight',
  tests.path_of() = 'straight', tests.path_of());

-- Only the first landing view after "Make your own tree" comes from it: sign in after a second one.
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(27), tests.at('2027-01-11', 10));
select tests.make_own(tests.v(27), tests.at('2027-01-11', 10, 5));
select tests.view(tests.v(27), tests.at('2027-01-11', 10, 6));
select tests.view(tests.v(27), tests.at('2027-01-11', 10, 8));
select tests.click(tests.v(27), tests.at('2027-01-11', 10, 10));
:as_service
select tests.ok('"Make your own tree", landing, landing again the same day, sign in: the last view is the second, straight',
  tests.path_of() = 'straight', tests.path_of());

-- A landing view before "Make your own tree" the same day does not come from it: sign in from there.
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(30), tests.at('2027-01-11', 10));
select tests.make_own(tests.v(30), tests.at('2027-01-11', 10, 5));
select tests.click(tests.v(30), tests.at('2027-01-11', 10, 6));
:as_service
select tests.ok('"Make your own tree" after the last landing view before the sign-in click: straight',
  tests.path_of() = 'straight', tests.path_of());

-- "Make your own tree" on the Demo tree only after clicking sign in.
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(21), tests.at('2027-01-11', 10));
select tests.click(tests.v(21), tests.at('2027-01-11', 10, 5));
select tests.make_own(tests.v(21), tests.at('2027-01-11', 10, 10));
:as_service
select tests.ok('"Make your own tree" on the Demo tree after the sign-in click: straight',
  tests.path_of() = 'straight', tests.path_of());

-- "Make your own tree" on the not-found and the deleted page, each right before a landing view,
-- before arriving and before the sign-in click.
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(22), tests.at('2027-01-11', 9, 59), page => 'not_found');
select tests.view(tests.v(22), tests.at('2027-01-11', 10));
select tests.make_own(tests.v(22), tests.at('2027-01-11', 10, 3), page => 'deleted');
select tests.view(tests.v(22), tests.at('2027-01-11', 10, 4));
select tests.click(tests.v(22), tests.at('2027-01-11', 10, 5));
:as_service
select tests.ok('"Make your own tree" on the not-found or deleted page does not count: straight',
  tests.path_of() = 'straight', tests.path_of());
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(28), tests.at('2027-01-11', 9, 59), page => 'deleted');
select tests.view(tests.v(28), tests.at('2027-01-11', 10));
:as_service
select tests.ok('no sign-in click, arriving right after "Make your own tree" on the deleted page: straight',
  tests.path_of() = 'straight', tests.path_of());

-- An old "Make your own tree", on an earlier day: weeks before, it brought the visitor's first arrival (since
-- recording started), but not their visit in the last 7 days, where they click sign in.
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(29), tests.at('2026-12-28', 9, 58));
select tests.view(tests.v(29), tests.at('2026-12-28', 10));
select tests.view(tests.v(29), tests.at('2027-01-15', 10));
select tests.click(tests.v(29), tests.at('2027-01-15', 10, 5));
:as_service
select tests.ok('a "Make your own tree" weeks before does not make a later visit through the Demo tree',
  tests.path_of('launch') = 'via_demo' and tests.path_of('7d') = 'straight',
  tests.path_of('launch') || ' / ' || tests.path_of('7d'));

-- Never clicks sign in: the arriving view decides.
:as_admin
delete from christmas_tree.events;
select tests.make_own(tests.v(23), tests.at('2027-01-11', 9, 40));
select tests.view(tests.v(23), tests.at('2027-01-11', 10));
:as_service
select tests.ok('no sign-in click, arriving after "Make your own tree" on the Demo tree that day: through the Demo tree',
  tests.path_of() = 'via_demo', tests.path_of());
:as_admin
delete from christmas_tree.events;
select tests.view(tests.v(24), tests.at('2027-01-11', 10));
select tests.make_own(tests.v(24), tests.at('2027-01-11', 10, 30));
select tests.view(tests.v(24), tests.at('2027-01-11', 10, 31));
:as_service
select tests.ok('no sign-in click, "Make your own tree" and a landing view only after arriving: straight',
  tests.path_of() = 'straight', tests.path_of());

-- No Event at all: zeros, no medians, no groups, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_funnel(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, counts are 0, medians null, no groups',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'steps' -> 'launch' -> 'all' = '{"arrived": 0,
        "clicked_sign_in": {"people": 0, "median_seconds": null}, "signed_up": {"people": 0, "median_seconds": null},
        "first_tree": {"people": 0, "median_seconds": null}, "first_photo": {"people": 0, "median_seconds": null},
        "delivered": {"people": 0, "median_seconds": null}}'
  and :'empty'::jsonb -> 'cohorts' = '{"today": [], "7d": [], "launch": []}'
  and :'empty'::jsonb -> 'copied_link' -> 'launch' = '{"first_trees": 0, "copied": 0}',
  :'empty');

\ir _report.psql
