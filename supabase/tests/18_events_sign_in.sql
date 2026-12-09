-- Sign-in results: whether a sign-in made a new account (decided by the
-- database from the browser's first sign-in click), and the internal
-- backfill: after an Internal account signs in on a browser, that Visitor
-- ID's earlier Events are marked internal, and nothing else is.
begin;
\ir _helpers.psql
\ir _pending.psql

\set u_new '''cccccccc-0000-4000-a000-00000000000c'''
\set u_old '''dddddddd-0000-4000-a000-00000000000d'''
\set v_click '''18181818-0000-4000-a000-000000000001'''
\set v_none '''18181818-0000-4000-a000-000000000002'''
\set v_int '''18181818-0000-4000-a000-000000000003'''
\set v_other '''18181818-0000-4000-a000-000000000004'''
\set v_plain '''18181818-0000-4000-a000-000000000005'''
\set v_fail '''18181818-0000-4000-a000-000000000006'''
\set v_busy '''18181818-0000-4000-a000-000000000007'''
\set u_retry '''eeeeeeee-0000-4000-a000-00000000000e'''
\set v_retry '''18181818-0000-4000-a000-000000000008'''
insert into auth.users (id, email, aud, role, created_at) values
  (:u_new, 'tree-test-new@example.test', 'authenticated', 'authenticated', now() + interval '1 minute'),
  (:u_retry, 'tree-test-retry@example.test', 'authenticated', 'authenticated', now() + interval '1 minute'),
  (:u_old, 'tree-test-old@example.test', 'authenticated', 'authenticated', now() - interval '1 day');

create function tests.ctx(source text, visitor uuid, usr uuid, internal boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('source', source, 'visitor_id', visitor, 'user_id', usr, 'env', 'production',
    'domain_kind', case when source = 'browser' then 'main' end, 'device', case when source = 'browser' then 'desktop' end,
    'is_bot', false, 'is_internal', internal, 'is_test', true)
$$;
create function tests.sign_in(visitor uuid, usr uuid, result text default 'ok', internal boolean default false,
                              extra jsonb default '{}')
returns jsonb language sql as $$
  select christmas_tree.log_event(
    jsonb_build_array(jsonb_build_object('name', 'auth_result', 'props', jsonb_build_object('result', result) || extra)),
    tests.ctx('server', visitor, usr, internal))
$$;
-- Some browser Events of one visitor, none internal.
create function tests.browse(visitor uuid)
returns jsonb language sql as $$
  select christmas_tree.log_event('[{"name":"page_view","props":{"page":"landing"}},
    {"name":"click_sign_in","props":{"placement":"hero"}},{"name":"wishlist_open"}]', tests.ctx('browser', visitor, null))
$$;
create function tests.internal_of(visitor uuid)
returns boolean[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(e.is_internal order by e.id), '{}') from christmas_tree.events e where e.visitor_id = visitor
$$;
create function tests.new_user_of(visitor uuid, usr uuid)
returns text language sql security definer set search_path = '' as $$
  select string_agg(e.props->>'is_new_user', ',' order by e.id) from christmas_tree.events e
   where e.name = 'auth_result' and e.visitor_id is not distinct from visitor and e.user_id is not distinct from usr
$$;
grant execute on all functions in schema tests to service_role;

-- Privileges stay as 01 set them.
:as_anon
select tests.throws('anon cannot call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in(null, null, false)$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in(null, null, false)$$, 'permission denied');
:as_admin
select tests.ok('_event_after_sign_in is still security definer with an empty search_path',
  (select p.prosecdef and p.proconfig = array['search_path=""']
     from pg_proc p where p.oid = 'christmas_tree._event_after_sign_in(uuid, uuid, boolean)'::regprocedure));

-- New account: created after this browser's first sign-in click.
:as_service
select christmas_tree.log_event('[{"name":"click_sign_in","props":{"placement":"hero"}}]', tests.ctx('browser', :v_click, null));
select tests.sign_in(:v_click, :u_new);
select tests.sign_in(:v_click, :u_old);
select tests.sign_in(:v_none, :u_new);
select tests.sign_in(null, :u_new);
:as_admin
select tests.ok('an account created after the first sign-in click is new', tests.new_user_of(:v_click, :u_new) = 'true');
select tests.ok('an account created before the click is not new', tests.new_user_of(:v_click, :u_old) = 'false');
select tests.ok('a sign-in on a browser that never clicked is not new', tests.new_user_of(:v_none, :u_new) = 'false');
select tests.ok('a sign-in without a Visitor ID is not new', tests.new_user_of(null, :u_new) = 'false');

:as_service
select tests.sign_in(:v_none, :u_old, 'ok', false, '{"is_new_user":true}');
select tests.sign_in(:v_click, :u_new, 'ok', false, '{"is_new_user":false}');
:as_admin
select tests.ok('a caller''s is_new_user is ignored both ways',
  tests.new_user_of(:v_none, :u_old) = 'false' and tests.new_user_of(:v_click, :u_new) = 'true,false',
  tests.new_user_of(:v_click, :u_new));

-- Only the account's first successful sign-in is new: a later one on the same
-- browser is not (an earlier failed one, which has no account, changes nothing).
:as_service
select christmas_tree.log_event('[{"name":"click_sign_in","props":{"placement":"hero"}}]', tests.ctx('browser', :v_retry, null));
select tests.sign_in(:v_retry, null, 'failed');
select tests.sign_in(:v_retry, :u_retry);
select tests.sign_in(:v_retry, :u_retry);
:as_admin
select tests.ok('a second sign-in of a new account on the same browser is not new',
  tests.new_user_of(:v_retry, :u_retry) = 'true,false', tests.new_user_of(:v_retry, :u_retry));

-- Internal backfill: only that Visitor ID's earlier Events, only for an internal sign-in.
:as_service
select tests.browse(:v_int);
select tests.browse(:v_other);
select tests.browse(:v_plain);
select tests.browse(:v_fail);
select christmas_tree.log_event('[{"name":"cron_run","props":{"awake_ok":true}}]', tests.ctx('server', null, null));
:as_admin
-- One of this browser's Events dated after the sign-in (not earlier): left as it is.
insert into christmas_tree.events (name, ts, source, visitor_id) values ('page_view', now() + interval '1 hour', 'browser', :v_int);
:as_service
select tests.ok('an internal sign-in is stored', tests.sign_in(:v_int, :u_old, 'ok', true) = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('an internal sign-in marks that browser''s earlier Events internal (and the sign-in itself)',
  tests.internal_of(:v_int) = array[true, true, true, false, true],
  tests.internal_of(:v_int)::text);
select tests.ok('another browser''s Events are left alone', tests.internal_of(:v_other) = array[false, false, false]);
select tests.ok('Events without a Visitor ID are left alone',
  (select bool_and(not is_internal) from christmas_tree.events where visitor_id is null and name = 'cron_run'));

:as_service
select tests.sign_in(:v_plain, :u_old, 'ok', false);
select tests.sign_in(:v_fail, null, 'failed', true);
select tests.sign_in(null, :u_old, 'ok', true);
:as_admin
select tests.ok('a sign-in that is not internal marks nothing', tests.internal_of(:v_plain) = array[false, false, false, false]);
select tests.ok('a failed sign-in triggers no backfill',
  tests.internal_of(:v_fail) = array[false, false, false, true], tests.internal_of(:v_fail)::text);
select tests.ok('an internal sign-in without a Visitor ID marks nothing else',
  (select count(*) from christmas_tree.events where is_internal) = 6);

-- Called directly (as log_event does), it is the same backfill.
:as_service
select tests.browse(:v_other);
select tests.lives('service_role can call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in('18181818-0000-4000-a000-000000000004', 'dddddddd-0000-4000-a000-00000000000d', true)$$);
:as_admin
select tests.ok('the direct call marks that visitor''s Events', tests.internal_of(:v_other) = array[true, true, true, true, true, true]);

-- Server Events count towards the site-wide limit only.
delete from christmas_tree.events_rate;
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*', date_trunc('minute', now()), 4999),
  (:v_busy, date_trunc('minute', now()), 120);
:as_service
select tests.ok('a sign-in from a browser at its own limit still goes in',
  tests.sign_in(:v_busy, :u_old) = '{"ok": true, "accepted": 1}');
:as_admin
select tests.ok('the sign-in counted site-wide, not for the visitor',
  (select count from christmas_tree.events_rate where key = '*') = 5000
  and (select count from christmas_tree.events_rate where key = :v_busy::text) = 120);
:as_service
select tests.ok('at the site-wide limit a sign-in is turned away as server_busy',
  tests.sign_in(:v_busy, :u_old)->>'reason' = 'server_busy');
:as_admin
select tests.ok('the turned-away sign-in is not stored',
  (select count(*) from christmas_tree.events where name = 'auth_result' and visitor_id = :v_busy) = 1);

\ir _report.psql
