-- dashboard_landing: the landing group's reading function. Only service_role
-- may call it. For a given LA day and the Internal account ids it answers
-- signed-out landing visitors (with signed-in visitors and page views beside
-- them), sign-in clicks split top (hero) / bottom (footer), the sign-in
-- click-through rate over signed-out visitors only, all three windows, and
-- the signed-out visitors' 365-day series with the days before recording
-- marked not recorded. Today is fixed at 2027-01-20; recording starts 01-10.
begin;
\ir _helpers.psql
\ir _pending.psql

:as_anon
select tests.throws('anon cannot call dashboard_landing',
  $$select christmas_tree.dashboard_landing(date '2027-01-20', '{}')$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call dashboard_landing',
  $$select christmas_tree.dashboard_landing(date '2027-01-20', '{}')$$, 'permission denied');

:as_admin
delete from christmas_tree.events;

-- Visitor n is 22222222-…-n. One browser Event at 10:00 LA on `day`.
create function tests.ev(name text, n int, day date, props jsonb, domain text default 'main',
                         test boolean default false, bot boolean default false, internal boolean default false)
returns void language sql as $$
  insert into christmas_tree.events (name, ts, source, visitor_id, props, env, domain_kind, device, is_test, is_bot, is_internal)
  values (name, (day::timestamp + interval '10 hours') at time zone 'America/Los_Angeles', 'browser',
          ('22222222-0000-4000-a000-' || lpad(n::text, 12, '0'))::uuid, props, 'production', domain, 'desktop', test, bot, internal)
$$;
create function tests.landing(n int, day date, signed_in boolean default false, domain text default 'main',
                              test boolean default false, bot boolean default false, internal boolean default false)
returns void language sql as $$
  select tests.ev('page_view', n, day, jsonb_build_object('page', 'landing', 'signed_in', signed_in), domain, test, bot, internal)
$$;
create function tests.click(n int, day date, placement text, test boolean default false)
returns void language sql as $$
  select tests.ev('click_sign_in', n, day, jsonb_build_object('placement', placement), 'main', test)
$$;

-- Signed-out visitors: 1 today (twice), 2 on 01-17, 11 on 01-15, 3 on 01-10 (the first recorded day).
select tests.landing(1, date '2027-01-20');
select tests.landing(1, date '2027-01-20');
select tests.landing(2, date '2027-01-17');
select tests.landing(11, date '2027-01-15');
select tests.landing(3, date '2027-01-10');
-- Signed in: 4 today.
select tests.landing(4, date '2027-01-20', signed_in => true);
-- Not counted: a Dedicated domain, the Demo tree page, a test run (before 01-10:
-- it does not move the recording start), a bot, an internal browser, tomorrow.
select tests.landing(5, date '2027-01-20', domain => 'dedicated');
select tests.ev('page_view', 6, date '2027-01-20', '{"page": "demo", "signed_in": false}');
select tests.landing(7, date '2027-01-05', test => true);
select tests.landing(8, date '2027-01-20', bot => true);
select tests.landing(9, date '2027-01-20', internal => true);
select tests.landing(12, date '2027-01-21');

-- Sign-in clicks. 10 clicked without a landing view, 4 only ever had a signed-in one:
-- both count as clicks, neither in the click-through rate.
select tests.click(1, date '2027-01-20', 'hero');
select tests.click(1, date '2027-01-20', 'hero');
select tests.click(1, date '2027-01-20', 'footer');
select tests.click(10, date '2027-01-20', 'hero');
select tests.click(4, date '2027-01-20', 'hero');
select tests.click(2, date '2027-01-17', 'hero');
select tests.click(3, date '2027-01-10', 'footer');
select tests.click(7, date '2027-01-20', 'hero', test => true);

:as_service
select christmas_tree.dashboard_landing(date '2027-01-20', '{}') as doc \gset

select tests.ok('the document has exactly its five keys',
  (select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb) k)
  = array['recording_start', 'sign_in_clicks', 'sign_in_rate', 'visitors', 'visitors_daily']);
select tests.ok('every windowed value has the three windows',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(:'doc'::jsonb -> m) k) = array['7d', 'launch', 'today'])
     from unnest(array['visitors', 'sign_in_clicks', 'sign_in_rate']) m));
select tests.ok('recording starts on the first recorded day, not the earlier test run',
  :'doc'::jsonb ->> 'recording_start' = '2027-01-10');

select tests.ok('visitors: signed out, signed in and page views per window',
  :'doc'::jsonb -> 'visitors' = '{
    "today":  {"signed_out": 1, "signed_in": 1, "page_views": 3},
    "7d":     {"signed_out": 3, "signed_in": 1, "page_views": 5},
    "launch": {"signed_out": 4, "signed_in": 1, "page_views": 6}}'::jsonb,
  :'doc'::jsonb ->> 'visitors');

select tests.ok('sign-in clicks: people and clicks, top and bottom apart and together',
  :'doc'::jsonb -> 'sign_in_clicks' = '{
    "today":  {"hero": {"people": 3, "clicks": 4}, "footer": {"people": 1, "clicks": 1}, "all": {"people": 3, "clicks": 5}},
    "7d":     {"hero": {"people": 4, "clicks": 5}, "footer": {"people": 1, "clicks": 1}, "all": {"people": 4, "clicks": 6}},
    "launch": {"hero": {"people": 4, "clicks": 5}, "footer": {"people": 2, "clicks": 2}, "all": {"people": 5, "clicks": 7}}}'::jsonb,
  :'doc'::jsonb ->> 'sign_in_clicks');

select tests.ok('click-through rate: signed-out landing visitors who clicked, over signed-out landing visitors',
  :'doc'::jsonb -> 'sign_in_rate' = '{
    "today":  {"clicked": 1, "visitors": 1},
    "7d":     {"clicked": 2, "visitors": 3},
    "launch": {"clicked": 3, "visitors": 4}}'::jsonb,
  :'doc'::jsonb ->> 'sign_in_rate');

select tests.ok('the series: 365 days ending today',
  jsonb_array_length(:'doc'::jsonb -> 'visitors_daily') = 365
  and :'doc'::jsonb -> 'visitors_daily' -> 0 ->> 'day' = '2026-01-21'
  and :'doc'::jsonb -> 'visitors_daily' -> 364 ->> 'day' = '2027-01-20');
select tests.ok('the series: days before recording started are not recorded (null)',
  (select bool_and(d -> 'count' = 'null'::jsonb) from jsonb_array_elements(:'doc'::jsonb -> 'visitors_daily') d
    where d ->> 'day' < '2027-01-10'));
select tests.ok('the series: signed-out landing visitors per recorded day',
  (select jsonb_agg(d -> 'count' order by d ->> 'day') from jsonb_array_elements(:'doc'::jsonb -> 'visitors_daily') d
    where d ->> 'day' >= '2027-01-10')
  = '[1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1]'::jsonb);

-- The Internal account ids reach the shared rules: a landing view by the
-- internal account (as recorded on a page that carries the user) drops out.
:as_admin
insert into christmas_tree.events (name, ts, source, visitor_id, user_id, props, env, domain_kind, device)
values ('page_view', (date '2027-01-20' + interval '11 hours') at time zone 'America/Los_Angeles', 'browser',
        '22222222-0000-4000-a000-000000000013', '22222222-0000-4000-b000-000000000013',
        '{"page": "landing", "signed_in": false}', 'production', 'main', 'desktop');
:as_service
select tests.ok('an Internal account''s Event counts without its id, not with it',
  (christmas_tree.dashboard_landing(date '2027-01-20', '{}') -> 'visitors' -> 'today' ->> 'signed_out')::int = 2
  and (christmas_tree.dashboard_landing(date '2027-01-20', array['22222222-0000-4000-b000-000000000013'::uuid])
         -> 'visitors' -> 'today' ->> 'signed_out')::int = 1);

-- No Event at all: zeros, not nulls, and the fixed start.
:as_admin
delete from christmas_tree.events;
:as_service
select christmas_tree.dashboard_landing(date '2026-12-12', '{}') as empty \gset
select tests.ok('with no Event: recording starts 2026-12-10, every count is 0',
  :'empty'::jsonb ->> 'recording_start' = '2026-12-10'
  and :'empty'::jsonb -> 'visitors' -> 'launch' = '{"signed_out": 0, "signed_in": 0, "page_views": 0}'::jsonb
  and :'empty'::jsonb -> 'sign_in_rate' -> '7d' = '{"clicked": 0, "visitors": 0}'::jsonb
  and :'empty'::jsonb -> 'sign_in_clicks' -> 'today' -> 'all' = '{"people": 0, "clicks": 0}'::jsonb
  and (select count(*) from jsonb_array_elements(:'empty'::jsonb -> 'visitors_daily') d where d -> 'count' <> 'null'::jsonb) = 3);

\ir _report.psql
