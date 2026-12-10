-- Tree views and PIN results: the slug becomes the Tree id inside the
-- database and is dropped; the Visitor ID becomes a per-Tree stand-in (an
-- HMAC under a key kept in Vault); the time is cut to the hour; an unknown
-- slug is answered like a known one; and the by-Owner flag is set at write
-- time and backfilled at a sign-in.
begin;
\ir _helpers.psql
\ir _pending.psql

\set v1 '''20202020-0000-4000-a000-000000000001'''
\set v2 '''20202020-0000-4000-a000-000000000002'''
\set v3 '''20202020-0000-4000-a000-000000000003'''
\set v4 '''20202020-0000-4000-a000-000000000004'''
\set v5 '''20202020-0000-4000-a000-000000000005'''
\set v6 '''20202020-0000-4000-a000-000000000006'''
\set v7 '''20202020-0000-4000-a000-000000000007'''

-- A owns two Trees, B one live and one deleted. Random slugs: never a real one.
create table tests.trees (label text primary key, id uuid not null, slug text not null);
grant select on tests.trees to service_role;
with t as (
  insert into christmas_tree.trees (owner_id, slug, name, deleted_at)
  select o, 'tv' || substr(md5(random()::text || l), 1, 14), 'Tree ' || l, d
    from (values (:user_a::uuid, 'a1', null::timestamptz), (:user_a::uuid, 'a2', null),
                 (:user_b::uuid, 'b1', null), (:user_b::uuid, 'gone', now())) v(o, l, d)
  returning id, slug, name
)
insert into tests.trees select substr(t.name, 6), t.id, t.slug from t;
select slug as s_a1 from tests.trees where label = 'a1' \gset
select slug as s_a2 from tests.trees where label = 'a2' \gset
select slug as s_b1 from tests.trees where label = 'b1' \gset
select slug as s_gone from tests.trees where label = 'gone' \gset

create function tests.ctx(source text, visitor uuid, usr uuid, internal boolean default false)
returns jsonb language sql as $$
  select jsonb_build_object('source', source, 'visitor_id', visitor, 'user_id', usr, 'env', 'production',
    'domain_kind', case when source = 'browser' then 'main' end, 'device', case when source = 'browser' then 'desktop' end,
    'is_bot', false, 'is_internal', internal, 'is_test', true)
$$;
-- One tree_view and one pin_result (with keys that must not survive) for a slug.
create function tests.visit(slug text, visitor uuid, usr uuid default null, internal boolean default false)
returns jsonb language sql as $$
  select christmas_tree.log_event(jsonb_build_array(
    jsonb_build_object('name', 'tree_view', 'slug', slug, 'props', jsonb_build_object('slug', slug, 'pin', '2412')),
    jsonb_build_object('name', 'pin_result', 'slug', slug,
      'props', jsonb_build_object('result', 'wrong', 'pin', '2412', 'attempts', 3, 'visitor_id', visitor))),
    tests.ctx('browser', visitor, usr, internal))
$$;
create function tests.sign_in(visitor uuid, usr uuid, result text default 'ok', internal boolean default false)
returns jsonb language sql as $$
  select christmas_tree.log_event(
    jsonb_build_array(jsonb_build_object('name', 'auth_result', 'props', jsonb_build_object('result', result))),
    tests.ctx('server', visitor, usr, internal))
$$;
create function tests.tree_events_n()
returns bigint language sql security definer set search_path = '' as $$
  select count(*) from christmas_tree.events e where e.name in ('tree_view', 'pin_result')
$$;
-- Every stored Tree Event of one Tree, newest last: stand-in, by-Owner, internal.
create function tests.of(label text)
returns table (id bigint, name text, tree_visitor text, by_owner boolean, is_internal boolean)
language sql security definer set search_path = '' as $$
  select e.id, e.name, e.tree_visitor, e.by_owner, e.is_internal from christmas_tree.events e
    join tests.trees t on t.id = e.tree_id
   where t.label = of.label and e.name in ('tree_view', 'pin_result') order by e.id
$$;
create function tests.last_visitor(label text)
returns text language sql as $$ select tree_visitor from tests.of(label) order by id desc limit 1 $$;
create function tests.last_flags(label text, n int)
returns text language sql as $$
  select string_agg(by_owner::text || '/' || is_internal::text, ',' order by id)
    from (select * from tests.of(label) order by id desc limit n) x
$$;
grant execute on all functions in schema tests to service_role;

-- The key: one Vault secret, created at migration time, out of everyone's reach but the functions'.
:as_admin
select tests.ok('the stand-in key is one Vault secret',
  (select count(*) from vault.secrets where name = 'christmas_tree_events_tree_visitor_key') = 1);
select tests.ok('the key is 32 random bytes, not empty',
  (select length(decode(decrypted_secret, 'hex')) from vault.decrypted_secrets
    where name = 'christmas_tree_events_tree_visitor_key') = 32);
select tests.ok('no function holds the key in its source',
  not exists (select 1 from pg_proc p, vault.decrypted_secrets s
               where s.name = 'christmas_tree_events_tree_visitor_key' and p.prosrc like '%' || s.decrypted_secret || '%'));
select tests.ok('Vault is not exposed through the Data API',
  (select bool_and(not (c like 'pgrst.db_schemas=%' and c ~ '(^|[=, ])vault($|,)'))
     from pg_roles r, unnest(coalesce(r.rolconfig, '{}')) c where r.rolname = 'authenticator'));
select tests.ok('the functions are security definer with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) from pg_proc p
    where p.oid in ('christmas_tree._event_tree_fields(text, uuid, uuid)'::regprocedure,
                    'christmas_tree._event_after_sign_in(uuid, uuid, boolean)'::regprocedure,
                    'christmas_tree._event_tree_key()'::regprocedure)));
:as_anon
select tests.throws('anon cannot read the Vault', $$select * from vault.decrypted_secrets$$, 'permission denied');
select tests.throws('anon cannot call _event_tree_key', $$select christmas_tree._event_tree_key()$$, 'permission denied');
select tests.throws('anon cannot call _event_tree_fields',
  $$select * from christmas_tree._event_tree_fields('x', null, null)$$, 'permission denied');
:as_a
select tests.throws('authenticated cannot read the Vault', $$select * from vault.decrypted_secrets$$, 'permission denied');
select tests.throws('authenticated cannot call _event_tree_key', $$select christmas_tree._event_tree_key()$$, 'permission denied');
select tests.throws('authenticated cannot call _event_tree_fields',
  $$select * from christmas_tree._event_tree_fields('x', null, null)$$, 'permission denied');
select tests.throws('authenticated cannot call _event_after_sign_in',
  $$select christmas_tree._event_after_sign_in(null, null, false)$$, 'permission denied');
:as_service
select tests.throws('service_role cannot call _event_tree_key either', $$select christmas_tree._event_tree_key()$$, 'permission denied');

-- A Visitor's view and PIN result: Tree id, stand-in, the hour; nothing of the slug or the visitor.
:as_service
select tests.ok('a known slug is answered ok', tests.visit(:'s_a1', :v1) = '{"ok": true, "accepted": 2}');
:as_admin
select tests.ok('both Events are stored for the Tree, by a Visitor',
  (select count(*) = 2 and bool_and(e.tree_id = t.id and e.visitor_id is null and e.user_id is null and e.by_owner = false
                                     and e.source = 'browser' and e.tree_visitor ~ '^[0-9a-f]{64}$')
     from christmas_tree.events e join tests.trees t on t.label = 'a1' where e.name in ('tree_view', 'pin_result')));
select tests.ok('their time is cut to the hour',
  (select bool_and(ts = date_trunc('hour', now())) from christmas_tree.events where name in ('tree_view', 'pin_result')));
select tests.ok('only the known properties are kept (no slug, PIN or attempts)',
  (select array_agg(props order by id) from christmas_tree.events where name in ('tree_view', 'pin_result'))
  = array['{}', '{"result":"wrong"}']::jsonb[]);

-- Stand-ins: per visitor and per Tree.
:as_service
select tests.visit(:'s_a1', :v1);
select tests.visit(:'s_a2', :v1);
select tests.visit(:'s_a1', :v2);
:as_admin
select tests.ok('the same visitor on the same Tree gets the same stand-in',
  (select count(distinct tree_visitor) from (select * from tests.of('a1') order by id limit 4) x) = 1);
select tests.ok('the same visitor on another Tree gets another stand-in',
  tests.last_visitor('a2') <> (select tree_visitor from tests.of('a1') limit 1));
select tests.ok('another visitor on the same Tree gets another stand-in',
  tests.last_visitor('a1') <> (select tree_visitor from tests.of('a1') limit 1));

-- Unknown, deleted, missing or overlong slugs: the same answer, nothing stored.
:as_service
select tests.tree_events_n() as before_n \gset
select tests.ok('an unknown slug is answered exactly like a known one',
  tests.visit('tvnosuchtree0000', :v3) = tests.visit(:'s_a1', :v3));
select tests.ok('a deleted Tree''s slug is answered exactly like a live one',
  tests.visit(:'s_gone', :v3) = tests.visit(:'s_b1', :v3));
select tests.ok('no slug, a null slug and an overlong one are answered like a known one',
  christmas_tree.log_event(jsonb_build_array('{"name":"tree_view"}'::jsonb, '{"name":"pin_result","slug":null}'::jsonb,
    jsonb_build_object('name', 'tree_view', 'slug', repeat('a', 500))), tests.ctx('browser', :v3, null))
  = '{"ok": true, "accepted": 3}');
:as_admin
select tests.ok('only the known live Trees'' Events were stored', tests.tree_events_n() = :before_n + 4);
select tests.ok('nothing is stored for the deleted Tree', not exists (select 1 from tests.of('gone')));
:as_service
select tests.visit(:'s_b1', null);
:as_admin
select tests.ok('a view without a Visitor ID is stored without a stand-in', tests.last_visitor('b1') is null);

-- One batch looks a slug up at most once per Event name (and PIN result), so
-- repeating a candidate slug cannot add up the time a known one takes.
create function tests.repeat_of(n int, ev jsonb) returns jsonb language sql as $$
  select jsonb_agg(ev) from generate_series(1, n)
$$;
grant execute on function tests.repeat_of(int, jsonb) to service_role;
:as_service
select tests.tree_events_n() as before_n \gset
select tests.ok('a known slug repeated 50 times in one batch is accepted once',
  christmas_tree.log_event(tests.repeat_of(50, jsonb_build_object('name', 'tree_view', 'slug', :'s_a1')),
    tests.ctx('browser', '20202020-0000-4000-a000-000000000008', null)) = '{"ok": true, "accepted": 1}');
select tests.ok('an unknown slug repeated 50 times is answered the same',
  christmas_tree.log_event(tests.repeat_of(50, '{"name":"tree_view","slug":"tvnosuchtree0001"}'::jsonb),
    tests.ctx('browser', '20202020-0000-4000-a000-000000000009', null)) = '{"ok": true, "accepted": 1}');
select tests.ok('pin_result repeats count once per slug and result, a tree_view of that slug once more, other slugs apart',
  christmas_tree.log_event(
    tests.repeat_of(10, jsonb_build_object('name', 'pin_result', 'slug', :'s_a2', 'props', '{"result":"wrong"}'::jsonb))
    || tests.repeat_of(10, jsonb_build_object('name', 'pin_result', 'slug', :'s_a2', 'props', '{"result":"ok"}'::jsonb))
    || jsonb_build_array(jsonb_build_object('name', 'pin_result', 'slug', :'s_a2', 'props', '{"result":"shown"}'::jsonb),
                         jsonb_build_object('name', 'tree_view', 'slug', :'s_a2'),
                         jsonb_build_object('name', 'tree_view', 'slug', :'s_a1'),
                         jsonb_build_object('name', 'tree_view', 'slug', 'tvnosuchtree0001'),
                         '{"name":"page_view","props":{"page":"tree"}}'::jsonb,
                         '{"name":"page_view","props":{"page":"tree"}}'::jsonb),
    tests.ctx('browser', '20202020-0000-4000-a000-00000000000a', null)) = '{"ok": true, "accepted": 8}');
:as_admin
select tests.ok('only the first of each repeat was stored',
  tests.tree_events_n() = :before_n + 6, (tests.tree_events_n() - :before_n)::text);

-- By the Owner at write time: the session is the Owner, or this browser signed in as them.
:as_service
select tests.visit(:'s_a1', :v4, :user_a);
select tests.visit(:'s_a1', :v4, :user_b);
:as_admin
select tests.ok('the Owner''s own session marks the view by the Owner, another session does not',
  tests.last_flags('a1', 4) = 'true/false,true/false,false/false,false/false', tests.last_flags('a1', 4));
:as_service
select tests.sign_in(:v5, :user_a, 'failed');
select tests.visit(:'s_a1', :v5);
:as_admin
select tests.ok('a failed sign-in as the Owner does not make the browser the Owner',
  tests.last_flags('a1', 2) = 'false/false,false/false', tests.last_flags('a1', 2));
:as_service
select tests.sign_in(:v5, :user_a);
select tests.visit(:'s_a2', :v5);
select tests.visit(:'s_b1', :v5);
:as_admin
select tests.ok('a browser signed in as the Owner is the Owner on their Trees, signed out too',
  tests.last_flags('a2', 2) = 'true/false,true/false', tests.last_flags('a2', 2));
select tests.ok('that browser is still a Visitor on someone else''s Tree',
  tests.last_flags('b1', 2) = 'false/false,false/false', tests.last_flags('b1', 2));

-- The backfill at sign-in: that user's Trees, that browser only.
:as_service
select tests.visit(:'s_a1', :v6);
select tests.visit(:'s_a2', :v6);
select tests.visit(:'s_b1', :v6);
select tests.visit(:'s_a1', :v7);
:as_admin
select tests.ok('before signing in, they are Visitors',
  tests.last_flags('a1', 4) = 'false/false,false/false,false/false,false/false');
:as_service
select tests.sign_in(:v6, :user_a);
:as_admin
select tests.ok('a sign-in marks that browser''s earlier views of the user''s Trees by the Owner',
  tests.last_flags('a2', 2) = 'true/false,true/false'
  and (select string_agg(by_owner::text, ',' order by id) from (select * from tests.of('a1') order by id desc limit 4) x)
      = 'true,true,false,false', tests.last_flags('a1', 4));
select tests.ok('and not the views of someone else''s Tree', tests.last_flags('b1', 2) = 'false/false,false/false');
select tests.ok('the backfill never touched another Tree Event''s stand-in or Tree',
  (select count(*) from christmas_tree.events where name in ('tree_view', 'pin_result') and (tree_id is null or visitor_id is not null)) = 0);

-- Internal sign-in: that browser's views are internal on every Tree; by the Owner only on the user's.
:as_service
select christmas_tree.log_event('[{"name":"page_view","props":{"page":"landing"}}]', tests.ctx('browser', :v7, null));
select tests.visit(:'s_b1', :v7);
select tests.sign_in(:v7, :user_b, 'ok', true);
:as_admin
select tests.ok('an internal sign-in marks that browser''s views internal, by the Owner on the user''s Tree',
  tests.last_flags('b1', 2) = 'true/true,true/true', tests.last_flags('b1', 2));
select tests.ok('and internal, not by the Owner, on someone else''s Tree',
  tests.last_flags('a1', 2) = 'false/true,false/true', tests.last_flags('a1', 2));
select tests.ok('the internal backfill of 04 still marks its other Events',
  (select bool_and(is_internal) from christmas_tree.events where visitor_id = :v7));
select tests.ok('other browsers'' views are not internal',
  (select count(*) from christmas_tree.events where name in ('tree_view', 'pin_result') and is_internal) = 4);

-- Nothing of a slug or a Visitor ID anywhere in a stored Tree Event, in any column.
select tests.ok('no stored Tree Event holds a slug or a Visitor ID',
  not exists (select 1 from christmas_tree.events e, tests.trees t,
                (values (:v1::text), (:v2), (:v3), (:v4), (:v5), (:v6), (:v7)) v(id)
               where e.name in ('tree_view', 'pin_result')
                 and (to_jsonb(e)::text like '%' || t.slug || '%' or to_jsonb(e)::text like '%' || v.id || '%')));

-- Applying the migration again keeps the key (and so every stand-in).
select tests.last_visitor('a2') as a2_before \gset
set local client_min_messages = warning;
\ir ../migrations/20261209020000_christmas_tree_events_tree_views.sql
:as_service
select tests.visit(:'s_a2', :v1);
:as_admin
select tests.ok('a second run creates no second key',
  (select count(*) from vault.secrets where name = 'christmas_tree_events_tree_visitor_key') = 1);
select tests.ok('and keeps the stand-ins', tests.last_visitor('a2') <> :'a2_before'
  and tests.last_visitor('a2') = (select tree_visitor from tests.of('a2') limit 1));

\ir _report.psql
