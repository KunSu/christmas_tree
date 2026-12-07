-- Deleting keeps a tree for 30 days: it keeps its place among the owner's 3
-- trees (12 covers the count), restoring needs no room but is refused after
-- the 30 days, and the delete date is the database's, not the browser's.
begin;
\ir _helpers.psql

:as_a
select tests.lives('A creates three trees',
  $$select christmas_tree.create_tree('Mom'), christmas_tree.create_tree('Dad'), christmas_tree.create_tree('Sis')$$);
select tests.throws('a 4th tree is refused', $$select christmas_tree.create_tree('Bro')$$, '^tree_limit$');

select tests.affects('A deletes Sis', $$update christmas_tree.trees set deleted_at = now() where name = 'Sis'$$, 1);
select tests.throws('a deleted tree keeps its place for its 30 days: Bro is refused', $$select christmas_tree.create_tree('Bro')$$, '^tree_limit$');
select tests.ok('A has 3 trees, 2 of them not deleted',
  (select count(*) = 3 and count(*) filter (where deleted_at is null) = 2 from christmas_tree.trees));

select tests.affects('a restore adds no tree: Sis comes back', $$update christmas_tree.trees set deleted_at = null where name = 'Sis'$$, 1);

-- The 30 days start from the database's clock.
select tests.affects('A deletes Dad with a made-up date',
  $$update christmas_tree.trees set deleted_at = '2000-01-01' where name = 'Dad'$$, 1);
select tests.ok('the date is now(), not the one sent',
  (select deleted_at = now() from christmas_tree.trees where name = 'Dad'));
select tests.affects('A tries to move the date of a deleted tree',
  $$update christmas_tree.trees set deleted_at = '2999-01-01' where name = 'Dad'$$, 1);
select tests.ok('the date of a deleted tree does not move',
  (select deleted_at = now() from christmas_tree.trees where name = 'Dad'));
select tests.affects('renaming a deleted tree leaves its date alone',
  $$update christmas_tree.trees set name = 'Father' where name = 'Dad'$$, 1);
select tests.ok('still the same date after the rename',
  (select deleted_at = now() from christmas_tree.trees where name = 'Father'));

-- Past 30 days a tree is waiting for the cron and cannot come back.
:as_admin
update christmas_tree.trees set deleted_at = now() - interval '30 days 1 minute' where name = 'Father' and owner_id = :user_a;
insert into christmas_tree.trees (owner_id, slug, name, deleted_at)
  values (:user_a, 'testbro29', 'Bro', now() - interval '29 days 23 hours');
:as_a
select tests.throws('a tree deleted more than 30 days ago cannot be restored',
  $$update christmas_tree.trees set deleted_at = null where name = 'Father'$$, '^tree_expired$');
select tests.affects('A deletes Mom', $$update christmas_tree.trees set deleted_at = now() where name = 'Mom'$$, 1);
select tests.affects('a tree deleted 29 days 23 hours ago can still be restored: Bro',
  $$update christmas_tree.trees set deleted_at = null where name = 'Bro'$$, 1);

:as_b
select tests.affects('B cannot restore A''s tree', $$update christmas_tree.trees set deleted_at = null where name = 'Mom'$$, 0);

:as_admin
select slug as mom_slug from christmas_tree.trees where name = 'Mom' and owner_id = :user_a \gset
:as_anon
select tests.ok('a deleted tree answers only {"collapsed": true} to visitors',
  christmas_tree.get_tree(:'mom_slug') = '{"collapsed": true}'::jsonb);

-- What the cron does with the secret key: claim the trees past 30 days (the
-- database's clock decides), remove their files, then delete only claimed rows.
-- A claimed tree cannot come back, so its row never outlives its files.
:as_admin
select id as sis_id from christmas_tree.trees where name = 'Sis' and owner_id = :user_a \gset
select tests.add_files(:'sis_id' || '/t.webp', :'sis_id' || '/f.webp');
insert into christmas_tree.photos (tree_id, thumb_path, full_path) values (:'sis_id', :'sis_id' || '/t.webp', :'sis_id' || '/f.webp');
select tests.affects('the secret key can write any delete date (no stamping without a user)',
  $$update christmas_tree.trees set deleted_at = now() - interval '31 days'
     where name = 'Sis' and owner_id = 'aaaaaaaa-0000-4000-a000-00000000000a'$$, 1);
update christmas_tree.trees set deleted_at = now() - interval '30 days' where name = 'Mom' and owner_id = :user_a;
insert into christmas_tree.trees (owner_id, slug, name, deleted_at)
  values (:user_a, 'testrecent29', 'Recent', now() - interval '29 days 23 hours');

:as_anon
select tests.throws('anon cannot claim', $$select christmas_tree.claim_expired_trees()$$, 'permission denied');
:as_a
select tests.throws('an owner cannot claim', $$select christmas_tree.claim_expired_trees()$$, 'permission denied');
select tests.throws('an owner cannot read the claim', $$select purge_claimed_at from christmas_tree.trees$$, 'permission denied');
select tests.throws('an owner cannot write the claim', $$update christmas_tree.trees set purge_claimed_at = null$$, 'permission denied');

:as_admin
create temp table claimed on commit drop as select christmas_tree.claim_expired_trees() as id;
select tests.ok('the claim returns A''s trees deleted more than 30 days ago: Father and Sis',
  (select array_agg(t.name order by t.name) from claimed c join christmas_tree.trees t on t.id = c.id where t.owner_id = :user_a)
  = array['Father', 'Sis']);
select tests.ok('they are marked with the claim time',
  (select bool_and(purge_claimed_at = now()) from christmas_tree.trees where owner_id = :user_a and name in ('Father', 'Sis')));
select tests.ok('a tree deleted exactly 30 days ago and one deleted 29 days 23 hours ago are not claimed',
  (select bool_and(purge_claimed_at is null) from christmas_tree.trees where owner_id = :user_a and name in ('Mom', 'Recent')));
select tests.ok('trees that are not deleted are not claimed',
  (select bool_and(purge_claimed_at is null) from christmas_tree.trees where owner_id = :user_a and deleted_at is null));
select tests.ok('claiming again returns them again (their files may not all have gone), claim time unchanged',
  (select count(*) from christmas_tree.claim_expired_trees() c join christmas_tree.trees t on t.id = c
    where t.owner_id = :user_a and t.purge_claimed_at = now()) = 2);
-- A claimed tree whose 30 days have not run out on some clock: the claim alone stops a restore.
update christmas_tree.trees set purge_claimed_at = now() where name = 'Recent' and owner_id = :user_a;

:as_a
select tests.throws('a claimed tree cannot be restored: tree_purging',
  $$update christmas_tree.trees set deleted_at = null where name = 'Sis'$$, '^tree_purging$');
select tests.throws('a claimed tree inside its 30 days cannot be restored either',
  $$update christmas_tree.trees set deleted_at = null where name = 'Recent'$$, '^tree_purging$');
select tests.affects('a claimed tree can still be renamed (no restore)',
  $$update christmas_tree.trees set name = 'Sister' where name = 'Sis'$$, 1);
select tests.ok('the claimed trees stay deleted',
  (select bool_and(deleted_at is not null) from christmas_tree.trees where name in ('Sister', 'Recent', 'Father')));

:as_admin
update christmas_tree.trees set purge_claimed_at = null where name = 'Recent' and owner_id = :user_a;
select tests.affects('the cron''s row delete leaves a tree that is not claimed (Mom)',
  $$delete from christmas_tree.trees where id = (select id from christmas_tree.trees
     where name = 'Mom' and owner_id = 'aaaaaaaa-0000-4000-a000-00000000000a') and purge_claimed_at is not null$$, 0);
select tests.affects('and deletes a claimed one (Sister)',
  $$delete from christmas_tree.trees where id = (select id from christmas_tree.trees
     where name = 'Sister' and owner_id = 'aaaaaaaa-0000-4000-a000-00000000000a') and purge_claimed_at is not null$$, 1);
select tests.ok('its photos went with it',
  (select count(*) from christmas_tree.photos where tree_id = :'sis_id') = 0);
select tests.ok('A''s other trees stay',
  (select array_agg(name order by name) from christmas_tree.trees where owner_id = :user_a) = array['Bro', 'Father', 'Mom', 'Recent']);

\ir _report.psql
