-- Tree and photo Events written by the database: creating a Tree, adding a
-- photo, deleting a Tree (soft, permanent, purge, account) and restoring one.
-- They go straight into the events table (not through log_event, not counted
-- by the limits), carry the Tree id and the Owner's user id, and are tagged
-- test when the Owner's email has the automated tests' shape.
begin;
\ir _helpers.psql
\ir _pending.psql

-- T: an Owner with the tests' e-mail shape (src/dashboard/metrics.ts).
\set user_t '''cccccccc-0000-4000-a000-00000000000c'''
\set as_t 'reset role; set local role authenticated; set local request.jwt.claims = ''{"role":"authenticated","sub":"cccccccc-0000-4000-a000-00000000000c"}'';'
insert into auth.users (id, email, aud, role) values
  (:user_t, 'e2e-owner-sqltest-0001@example.com', 'authenticated', 'authenticated');

-- The live project keeps recording while this runs, the automated tests'
-- Owners' Tree Events included: `tests.mine` is this file's Events, those after
-- the newest one seen here that belong to its own accounts (the fixed ids
-- below, aaaaaaaa-0000-4000-a000-… and the like) or, without an account, were
-- stamped with this transaction's now().
select coalesce(max(id), 0) as first_event from christmas_tree.events \gset
create view tests.mine as
  select * from christmas_tree.events
   where id > :first_event
     and (user_id::text ~ '^([0-9a-f])\1{7}-0000-4000-a000-' or (user_id is null and ts = now()));

-- The database-written Events of one Tree, oldest first.
create function tests.db_events(tree uuid)
returns table (name text, mode text, user_id uuid, is_test boolean)
language sql security definer set search_path = '' as $$
  select e.name, e.props->>'mode', e.user_id, e.is_test
    from christmas_tree.events e where e.source = 'db' and e.tree_id = tree order by e.id
$$;
create function tests.names(tree uuid)
returns text[] language sql security definer set search_path = '' as $$
  select coalesce(array_agg(e.name || coalesce(':' || (e.props->>'mode'), '') order by e.id), '{}')
    from christmas_tree.events e where e.source = 'db' and e.tree_id = tree
$$;
create function tests.rate_rows()
returns bigint language sql security definer set search_path = '' as $$
  select count(*) from christmas_tree.events_rate
$$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

-- Creating a Tree.
:as_a
select tests.lives('A creates a tree', $$select christmas_tree.create_tree('Mom')$$);
:as_admin
select id as mom_id from christmas_tree.trees where name = 'Mom' and owner_id = :user_a \gset
select tests.ok('creating a tree writes tree_created', tests.names(:'mom_id') = array['tree_created']);
select tests.ok('tree_created carries the Owner and no test tag for an ordinary e-mail',
  (select user_id = :user_a and not is_test from tests.db_events(:'mom_id')));

-- Nobody can call the functions behind the triggers.
select tests.ok('no Data API role may execute the trigger functions or their helpers',
  not exists (
    select 1 from pg_proc p, unnest(array['anon', 'authenticated', 'service_role']) r
     where p.pronamespace = 'christmas_tree'::regnamespace
       and p.proname in ('_event_owner_is_test', '_event_db_write', 'trees_after_insert_event',
                         'trees_after_update_event', 'trees_after_delete_event', 'photos_after_insert_event')
       and has_function_privilege(r, p.oid, 'execute')));
select tests.ok('the trigger functions are security definer with an empty search_path',
  (select bool_and(p.prosecdef and p.proconfig = array['search_path=""']) and count(*) = 6
     from pg_proc p
    where p.pronamespace = 'christmas_tree'::regnamespace
      and p.proname in ('_event_owner_is_test', '_event_db_write', 'trees_after_insert_event',
                        'trees_after_update_event', 'trees_after_delete_event', 'photos_after_insert_event')));

-- Adding a photo.
select tests.add_files(:'mom_id' || '/t.webp', :'mom_id' || '/f.webp');
:as_a
select tests.lives('A adds a photo',
  $$insert into christmas_tree.photos (tree_id, thumb_path, full_path) values ('$$ || :'mom_id' || $$', '$$
    || :'mom_id' || $$/t.webp', '$$ || :'mom_id' || $$/f.webp')$$);
:as_admin
select tests.ok('adding a photo writes photo_added with the Owner',
  tests.names(:'mom_id') = array['tree_created', 'photo_added']
  and (select bool_and(user_id = :user_a) from tests.db_events(:'mom_id')));

-- Soft delete, restore.
:as_a
select tests.affects('A deletes Mom', $$update christmas_tree.trees set deleted_at = now() where name = 'Mom'$$, 1);
:as_admin
select tests.ok('the Owner''s delete writes tree_deleted mode soft',
  tests.names(:'mom_id') = array['tree_created', 'photo_added', 'tree_deleted:soft']);
:as_a
select tests.affects('A renames the deleted tree', $$update christmas_tree.trees set name = 'Mum' where name = 'Mom'$$, 1);
select tests.affects('A tries to re-date the deleted tree', $$update christmas_tree.trees set deleted_at = now() - interval '1 day' where name = 'Mum'$$, 1);
:as_admin
update christmas_tree.trees set deleted_at = now() - interval '2 days' where id = :'mom_id';
select tests.ok('renaming or re-dating a deleted tree writes nothing',
  tests.names(:'mom_id') = array['tree_created', 'photo_added', 'tree_deleted:soft']);
:as_a
select tests.affects('A restores Mum', $$update christmas_tree.trees set deleted_at = null where name = 'Mum'$$, 1);
:as_admin
select tests.ok('restoring writes tree_restored',
  tests.names(:'mom_id') = array['tree_created', 'photo_added', 'tree_deleted:soft', 'tree_restored']);

-- Permanent delete of a tree that was not deleted: one Event, when the row goes.
:as_a
select tests.lives('A creates Dad', $$select christmas_tree.create_tree('Dad')$$);
:as_admin
select id as dad_id from christmas_tree.trees where name = 'Dad' and owner_id = :user_a \gset
:as_a
select tests.ok('A claims Dad (Delete permanently)', christmas_tree.claim_own_tree(:'dad_id') = :'dad_id');
:as_admin
select tests.ok('the claim alone writes no delete', tests.names(:'dad_id') = array['tree_created']);
select tests.affects('the server deletes the claimed row',
  $$delete from christmas_tree.trees where id = '$$ || :'dad_id' || $$' and purge_claimed_at is not null$$, 1);
select tests.ok('a permanent delete is counted once, as permanent, with no soft delete',
  tests.names(:'dad_id') = array['tree_created', 'tree_deleted:permanent']);

-- Permanent delete from the Trash: the soft delete came first, then the permanent one.
:as_a
select tests.lives('A creates Sis', $$select christmas_tree.create_tree('Sis')$$);
:as_admin
select id as sis_id from christmas_tree.trees where name = 'Sis' and owner_id = :user_a \gset
:as_a
select tests.affects('A deletes Sis', $$update christmas_tree.trees set deleted_at = now() where name = 'Sis'$$, 1);
:as_admin
update christmas_tree.trees set deleted_at = now() - interval '29 days' where id = :'sis_id';
:as_a
select tests.ok('A claims the deleted Sis', christmas_tree.claim_own_tree(:'sis_id') = :'sis_id');
:as_admin
delete from christmas_tree.trees where id = :'sis_id' and purge_claimed_at is not null;
select tests.ok('Sis deleted from the Trash: soft then permanent',
  tests.names(:'sis_id') = array['tree_created', 'tree_deleted:soft', 'tree_deleted:permanent']);

-- The daily purge: claimed by claim_expired_trees more than 30 days after the delete.
:as_a
select tests.lives('A creates Bro', $$select christmas_tree.create_tree('Bro')$$);
:as_admin
select id as bro_id from christmas_tree.trees where name = 'Bro' and owner_id = :user_a \gset
:as_a
select tests.affects('A deletes Bro', $$update christmas_tree.trees set deleted_at = now() where name = 'Bro'$$, 1);
:as_admin
update christmas_tree.trees set deleted_at = now() - interval '31 days' where id = :'bro_id';
:as_service
select tests.ok('the cron claims Bro', exists (select 1 from christmas_tree.claim_expired_trees() c where c = :'bro_id'));
delete from christmas_tree.trees where id = :'bro_id' and purge_claimed_at is not null;
:as_admin
select tests.ok('the purge writes tree_deleted mode purge, and the claim nothing',
  tests.names(:'bro_id') = array['tree_created', 'tree_deleted:soft', 'tree_deleted:purge']);

-- A row deleted without a claim (the tests' cleanup, a repair) counts as purge.
:as_a
select tests.lives('A creates Kid', $$select christmas_tree.create_tree('Kid')$$);
:as_admin
select id as kid_id from christmas_tree.trees where name = 'Kid' and owner_id = :user_a \gset
delete from christmas_tree.trees where id = :'kid_id';
select tests.ok('an unclaimed row delete writes tree_deleted mode purge',
  tests.names(:'kid_id') = array['tree_created', 'tree_deleted:purge']);

-- The test tag: the Owner's e-mail has the tests' shape.
:as_t
select tests.lives('T creates a tree', $$select christmas_tree.create_tree('Test')$$);
:as_admin
select id as t1_id from christmas_tree.trees where name = 'Test' and owner_id = :user_t \gset
select tests.add_files(:'t1_id' || '/t.webp', :'t1_id' || '/f.webp');
:as_t
insert into christmas_tree.photos (tree_id, thumb_path, full_path) values (:'t1_id', :'t1_id' || '/t.webp', :'t1_id' || '/f.webp');
update christmas_tree.trees set deleted_at = now() where id = :'t1_id';
update christmas_tree.trees set deleted_at = null where id = :'t1_id';
:as_admin
select tests.ok('every Event of a tests'' Owner is tagged test',
  tests.names(:'t1_id') = array['tree_created', 'photo_added', 'tree_deleted:soft', 'tree_restored']
  and (select bool_and(is_test and user_id = :user_t) from tests.db_events(:'t1_id')));
select tests.ok('no Event of the ordinary Owner is tagged test',
  (select bool_and(not is_test) from christmas_tree.events where source = 'db' and user_id = :user_a));
insert into auth.users (id, email, aud, role) values
  ('dddddddd-0000-4000-a000-000000000001', 'E2E-Owner-X@Example.COM', 'authenticated', 'authenticated'),
  ('dddddddd-0000-4000-a000-000000000002', 'e2e-x@example.com.evil', 'authenticated', 'authenticated'),
  ('dddddddd-0000-4000-a000-000000000003', 'xe2e-x@example.com', 'authenticated', 'authenticated'),
  ('dddddddd-0000-4000-a000-000000000004', 'e2e-x@example.test', 'authenticated', 'authenticated');
select tests.ok('the shape is the Dashboard''s: e2e-…@example.com in any case, nothing else',
  (select array_agg(christmas_tree._event_owner_is_test(u.id) order by u.id) from auth.users u
    where u.id::text like 'dddddddd-%') = array[true, false, false, false]);

-- The account goes: a real cascade from deleting the auth user.
\set user_e '''eeeeeeee-0000-4000-a000-00000000000e'''
\set as_e 'reset role; set local role authenticated; set local request.jwt.claims = ''{"role":"authenticated","sub":"eeeeeeee-0000-4000-a000-00000000000e"}'';'
insert into auth.users (id, email, aud, role) values (:user_e, 'tree-test-e@example.test', 'authenticated', 'authenticated');
:as_e
select tests.lives('E creates three trees',
  $$select christmas_tree.create_tree('Live'), christmas_tree.create_tree('Trash'), christmas_tree.create_tree('Claimed')$$);
update christmas_tree.trees set deleted_at = now() where name = 'Trash';
select christmas_tree.claim_own_tree(id) from christmas_tree.trees where name = 'Claimed';
:as_admin
select id as e_live from christmas_tree.trees where name = 'Live' and owner_id = :user_e \gset
select id as e_trash from christmas_tree.trees where name = 'Trash' and owner_id = :user_e \gset
select id as e_claimed from christmas_tree.trees where name = 'Claimed' and owner_id = :user_e \gset
select tests.affects('deleting E''s account', $$delete from auth.users where id = 'eeeeeeee-0000-4000-a000-00000000000e'$$, 1);
select tests.ok('the cascade took E''s trees', not exists (select 1 from christmas_tree.trees where owner_id = :user_e));
select tests.ok('a live tree that goes with the account: tree_deleted mode account',
  tests.names(:'e_live') = array['tree_created', 'tree_deleted:account']);
select tests.ok('a tree in the Trash that goes with the account: soft, then account',
  tests.names(:'e_trash') = array['tree_created', 'tree_deleted:soft', 'tree_deleted:account']);
select tests.ok('a claimed tree that goes with the account: account, not permanent',
  tests.names(:'e_claimed') = array['tree_created', 'tree_deleted:account']);
select tests.ok('the account Events keep the Owner''s user id, untagged',
  (select bool_and(user_id = :user_e and not is_test) from tests.mine where source = 'db' and props->>'mode' = 'account'));

select tests.affects('deleting the tests'' Owner T', $$delete from auth.users where id = 'cccccccc-0000-4000-a000-00000000000c'$$, 1);
select tests.ok('a tests'' Owner''s account Event is still tagged test, from the tree''s own Events',
  tests.names(:'t1_id') = array['tree_created', 'photo_added', 'tree_deleted:soft', 'tree_restored', 'tree_deleted:account']
  and (select bool_and(is_test and user_id = :user_t) from tests.db_events(:'t1_id')));

-- Not through log_event and not counted by the limits: a full minute and a full day change nothing.
-- The site-wide counters of this minute and this day (log_event counts to this transaction's
-- now()) are set full, over the live project's if it has them; the turned-away days are
-- compared with what they were.
select coalesce(jsonb_object_agg(day || ' ' || reason, count), '{}') as turned_away_before
  from christmas_tree.events_turned_away \gset
insert into christmas_tree.events_rate (key, window_start, count) values
  ('*', date_trunc('minute', now()), 5000),
  ('*day', date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles', 200000)
on conflict (key, window_start) do update set count = excluded.count;
:as_a
select tests.lives('A creates a tree while the site-wide limit is full', $$select christmas_tree.create_tree('Busy')$$);
:as_admin
select id as busy_id from christmas_tree.trees where name = 'Busy' and owner_id = :user_a \gset
select tests.ok('tree_created is written anyway', tests.names(:'busy_id') = array['tree_created']);
select tests.ok('and the limits did not count it or turn anything away',
  (select count(*) = 2 and sum(count) = 205000 from christmas_tree.events_rate
    where (key = '*' and window_start = date_trunc('minute', now()))
       or (key = '*day' and window_start = date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'))
  and (select coalesce(jsonb_object_agg(day || ' ' || reason, count), '{}') from christmas_tree.events_turned_away)
      = :'turned_away_before'::jsonb);

-- Every database Event carries only the contract's columns.
select tests.ok('every database Event: source db, tree id and user id, nothing of a visitor or a request',
  (select count(*) > 0 and bool_and(
       tree_id is not null and user_id is not null and visitor_id is null and tree_visitor is null
       and by_owner is null and env is null and domain_kind is null and device is null
       and not is_bot and not is_internal and ts = now()
       and case name when 'tree_deleted' then props ?& array['mode'] and props - 'mode' = '{}'::jsonb
                                              and props->>'mode' in ('soft', 'permanent', 'purge', 'account')
                     when 'tree_created' then props = '{}'
                     when 'photo_added' then props = '{}'
                     when 'tree_restored' then props = '{}'
                     else false end)
     from tests.mine where source = 'db')
  and not exists (select 1 from tests.mine where source <> 'db'));

-- Recording never blocks the Owner: a failing insert into events is swallowed.
alter table christmas_tree.events add constraint test_refuse_db check (source <> 'db') not valid;
set local client_min_messages = error;
:as_a
select tests.lives('A creates a tree while Events cannot be written', $$select christmas_tree.create_tree('Calm')$$);
select tests.affects('and deletes it', $$update christmas_tree.trees set deleted_at = now() where name = 'Calm'$$, 1);
select tests.affects('and restores it', $$update christmas_tree.trees set deleted_at = null where name = 'Calm'$$, 1);
:as_admin
select id as calm_id from christmas_tree.trees where name = 'Calm' and owner_id = :user_a \gset
select tests.lives('a photo still goes in', $$select tests.add_files('$$ || :'calm_id' || $$/t.webp', '$$ || :'calm_id' || $$/f.webp');
  insert into christmas_tree.photos (tree_id, thumb_path, full_path) values ('$$ || :'calm_id' || $$', '$$
    || :'calm_id' || $$/t.webp', '$$ || :'calm_id' || $$/f.webp')$$);
select tests.affects('and the row delete still goes', $$delete from christmas_tree.trees where id = '$$ || :'calm_id' || $$'$$, 1);
select tests.ok('nothing was recorded for it', tests.names(:'calm_id') = '{}');
reset client_min_messages;

\ir _report.psql
