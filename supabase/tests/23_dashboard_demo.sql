-- dashboard_demo: the Demo tree group's reading function. Only service_role
-- may call it. For a given LA day and the Internal account ids it answers
-- the Demo tree page's visitors split into those who came from the landing
-- page and the rest, "Make your own tree" people and clicks on the Demo tree
-- (the not-found and deleted pages apart), the Demo tree's click-through rate
-- over all its visitors, the landing-to-Demo click-through rate over
-- signed-out landing visitors, all three windows, and the Demo tree visitors'
-- 365-day series with the days before recording marked not recorded.
-- Today is fixed at 2027-01-20; recording starts 01-10.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_demo',
  $$select christmas_tree.dashboard_demo(date '2027-01-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_demo',
  $$select christmas_tree.dashboard_demo(date '2027-01-20', '{}')$$, 'permission denied');

:as_admin
delete from christmas_tree.events;

-- Visitor n is 23232323-…-n. One browser Event at 10:00 LA on `day`.
create function tests.ev(name text, n int, day date, props jsonb, domain text default 'main',
                         test boolean default false, bot boolean default false, internal boolean default false)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_test, is_bot, is_internal)
  values (name, (day::timestamp + interval '10 hours') at time zone 'America/Los_Angeles', 'browser',
          ('23232323-0000-4000-a000-' || lpad(n::text, 12, '0'))::uuid, props, 'production', domain, 'mobile', test, bot, internal)
$$;
-- A Demo tree page view, from the landing page's link or not.
create function tests.demo(n int, day date, from_landing boolean default false, domain text default 'main',
                           test boolean default false, bot boolean default false, internal boolean default false)
returns void language sql as $$
  select tests.ev('page_view', n, day,
                  jsonb_build_object('page', 'demo', 'signed_in', false)
                  || case when from_landing then '{"from": "landing"}'::jsonb else '{}'::jsonb end,
                  domain, test, bot, internal)
$$;
create function tests.make_own(n int, day date, page text, domain text default 'main', test boolean default false)
returns void language sql as $$
  select tests.ev('click_make_own', n, day, jsonb_build_object('page', page), domain, test)
$$;
create function tests.landing(n int, day date, signed_in boolean default false)
returns void language sql as $$
  select tests.ev('page_view', n, day, jsonb_build_object('page', 'landing', 'signed_in', signed_in))
$$;
create function tests.open_demo(n int, day date, signed_in boolean default false, test boolean default false)
returns void language sql as $$
  select tests.ev('click_open_demo', n, day, jsonb_build_object('signed_in', signed_in), 'main', test)
$$;

-- Demo tree visitors. Today: 1 from the landing page (twice), 2 directly, 3 both
-- ways (from the landing page, then). 2 came from the landing page on 01-15 too,
-- so in the last 7 days 2 is from the landing page. 4 directly on 01-17, 5 from
-- the landing page on 01-10 (the first recorded day).
select tests.demo(1, date '2027-01-20', from_landing => true);
select tests.demo(1, date '2027-01-20', from_landing => true);
select tests.demo(2, date '2027-01-20');
select tests.demo(3, date '2027-01-20');
select tests.demo(3, date '2027-01-20', from_landing => true);
select tests.demo(2, date '2027-01-15', from_landing => true);
select tests.demo(4, date '2027-01-17');
select tests.demo(5, date '2027-01-10', from_landing => true);
-- Not counted: a Dedicated domain, someone's Tree page, a test run (before 01-10:
-- it does not move the recording start), a bot, an internal browser, tomorrow.
select tests.demo(6, date '2027-01-20', domain => 'dedicated');
select tests.ev('page_view', 6, date '2027-01-20', '{"page": "tree", "signed_in": false}');
select tests.demo(7, date '2027-01-05', test => true);
select tests.demo(8, date '2027-01-20', bot => true);
select tests.demo(9, date '2027-01-20', internal => true);
select tests.demo(12, date '2027-01-21');

-- "Make your own tree". 7 clicked on the Demo tree without a Demo tree view: a
-- click, not in the click-through rate. 2 clicked only on a not-found page: not
-- a Demo tree click.
select tests.make_own(1, date '2027-01-20', 'demo');
select tests.make_own(1, date '2027-01-20', 'demo');
select tests.make_own(7, date '2027-01-20', 'demo');
select tests.make_own(2, date '2027-01-20', 'not_found');
select tests.make_own(4, date '2027-01-17', 'demo');
select tests.make_own(10, date '2027-01-17', 'deleted');
select tests.make_own(5, date '2027-01-10', 'demo');
select tests.make_own(11, date '2027-01-20', 'demo', test => true);
select tests.make_own(6, date '2027-01-20', 'demo', domain => 'dedicated');

-- Landing to Demo. Signed-out landing visitors: 1 and 21 today, 2 on 01-15, 5 on
-- 01-10; 22 is signed in today. 1, 2 and 5 opened the Demo tree from it;
-- 22 did too, signed in (in neither); 23 clicked without a landing view (not in
-- the rate); a test run's click does not count.
select tests.landing(1, date '2027-01-20');
select tests.landing(21, date '2027-01-20');
select tests.landing(2, date '2027-01-15');
select tests.landing(5, date '2027-01-10');
select tests.landing(22, date '2027-01-20', signed_in => true);
select tests.open_demo(1, date '2027-01-20');
select tests.open_demo(22, date '2027-01-20', signed_in => true);
select tests.open_demo(23, date '2027-01-20');
select tests.open_demo(21, date '2027-01-20', test => true);
select tests.open_demo(2, date '2027-01-15');
select tests.open_demo(5, date '2027-01-10');

:as_service
select christmas_tree.dashboard_demo(date '2027-01-20', '{}') as doc \gset

select tests.ok('the document has exactly its six keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['landing_to_demo_rate', 'make_own_clicks', 'make_own_rate', 'recording_start', 'visitors', 'visitors_daily']);
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['visitors', 'make_own_clicks', 'make_own_rate', 'landing_to_demo_rate']) m));
select tests.ok('recording starts on the first recorded day, not the earlier test run',
  :'doc'::jsonb ->> 'recording_start' = '2027-01-10');

select tests.ok('visitors: from the landing page (any view in the window from it) and the rest',
  :'doc'::jsonb -> 'visitors' = '{
    "today":  {"from_landing": 2, "other": 1, "all": 3},
    "7d":     {"from_landing": 3, "other": 1, "all": 4},
    "launch": {"from_landing": 4, "other": 1, "all": 5}}'::jsonb,
  :'doc'::jsonb ->> 'visitors');

select tests.ok('make your own tree: people and clicks on the Demo tree, the not-found and deleted pages apart',
  :'doc'::jsonb -> 'make_own_clicks' = '{
    "today":  {"demo": {"people": 2, "clicks": 3}, "not_found": {"people": 1, "clicks": 1}, "deleted": {"people": 0, "clicks": 0}},
    "7d":     {"demo": {"people": 3, "clicks": 4}, "not_found": {"people": 1, "clicks": 1}, "deleted": {"people": 1, "clicks": 1}},
    "launch": {"demo": {"people": 4, "clicks": 5}, "not_found": {"people": 1, "clicks": 1}, "deleted": {"people": 1, "clicks": 1}}}'::jsonb,
  :'doc'::jsonb ->> 'make_own_clicks');

select tests.ok('Demo click-through rate: Demo tree visitors who clicked there, over all Demo tree visitors',
  :'doc'::jsonb -> 'make_own_rate' = '{
    "today":  {"clicked": 1, "visitors": 3},
    "7d":     {"clicked": 2, "visitors": 4},
    "launch": {"clicked": 3, "visitors": 5}}'::jsonb,
  :'doc'::jsonb ->> 'make_own_rate');

select tests.ok('landing to Demo: signed-out landing visitors who opened the Demo tree signed out, over signed-out landing visitors',
  :'doc'::jsonb -> 'landing_to_demo_rate' = '{
    "today":  {"clicked": 1, "visitors": 2},
    "7d":     {"clicked": 2, "visitors": 3},
    "launch": {"clicked": 3, "visitors": 4}}'::jsonb,
  :'doc'::jsonb ->> 'landing_to_demo_rate');

select tests.ok('the series: 365 days ending today',
  jsonb_array_length(:'doc'::jsonb -> 'visitors_daily') = 365
  and :'doc'::jsonb -> 'visitors_daily' -> 0 ->> 'day' = '2026-01-21'
  and :'doc'::jsonb -> 'visitors_daily' -> 364 ->> 'day' = '2027-01-20');
select tests.ok('the series: days before recording started are not recorded (null)',
  (select bool_and(d -> 'count' = 'null'::jsonb) from jsonb_array_elements(:'doc'::jsonb -> 'visitors_daily') d
    where d ->> 'day' < '2027-01-10'));
select tests.ok('the series: Demo tree visitors per recorded day',
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'visitors_daily') d
    where d ->> 'day' >= '2027-01-10')
  = '[1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 3]'::jsonb,
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'visitors_daily') d
    where d ->> 'day' >= '2027-01-10')::text);

-- The Internal account ids reach the shared rules: a Demo tree view by the
-- internal account (as if it carried the user) drops out.
:as_admin
insert into christmas_tree.events (name, ts, source, visitor_id, user_id, props, env, domain_kind, device)
values ('page_view', (date '2027-01-20' + interval '11 hours') at time zone 'America/Los_Angeles', 'browser',
        '23232323-0000-4000-a000-000000000013', '23232323-0000-4000-b000-000000000013',
        '{"page": "demo", "signed_in": false}', 'production', 'main', 'desktop');
:as_service
select tests.ok('an Internal account''s Event counts without its id, not with it',
  (christmas_tree.dashboard_demo(date '2027-01-20', '{}') -> 'visitors' -> 'today' ->> 'all')::int = 4
  and (christmas_tree.dashboard_demo(date '2027-01-20', array['23232323-0000-4000-b000-000000000013'::uuid])
         -> 'visitors' -> 'today' ->> 'all')::int = 3);

-- No Event at all: zeros, not nulls, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_demo(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, every count is 0',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'visitors' -> 'launch' = '{"from_landing": 0, "other": 0, "all": 0}'::jsonb
  and :'empty'::jsonb -> 'make_own_rate' -> '7d' = '{"clicked": 0, "visitors": 0}'::jsonb
  and :'empty'::jsonb -> 'landing_to_demo_rate' -> 'today' = '{"clicked": 0, "visitors": 0}'::jsonb
  and :'empty'::jsonb -> 'make_own_clicks' -> 'today' -> 'deleted' = '{"people": 0, "clicks": 0}'::jsonb
  and (select count(*) from jsonb_array_elements(:'empty'::jsonb -> 'visitors_daily') d where d -> 'count' <> 'null'::jsonb) = 3);

\ir _report.psql
