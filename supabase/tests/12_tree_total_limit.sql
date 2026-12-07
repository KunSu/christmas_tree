-- An owner has at most 3 trees in all: the ones not deleted and the deleted
-- ones still in their 30 days. Deleting makes no room; a tree past its 30 days
-- (waiting for the cron) or claimed for removal does not count. A restore adds
-- no tree, so it asks for no room.
begin;
\ir _helpers.psql

:as_a
select tests.lives('A creates three trees and deletes them',
  $$select christmas_tree.create_tree('Mom'), christmas_tree.create_tree('Dad'), christmas_tree.create_tree('Sis')$$);
select tests.affects('A deletes all three', $$update christmas_tree.trees set deleted_at = now()$$, 3);
select tests.throws('a 4th tree is refused with tree_limit although none is left that is not deleted',
  $$select christmas_tree.create_tree('Four')$$, '^tree_limit$');
select tests.ok('A still has 3 trees', (select count(*) = 3 from christmas_tree.trees));

select tests.affects('a restore adds none: Mom comes back', $$update christmas_tree.trees set deleted_at = null where name = 'Mom'$$, 1);
select tests.affects('A deletes Mom again', $$update christmas_tree.trees set deleted_at = now() where name = 'Mom'$$, 1);

-- An owner who is over 3 already (made before the limit): a restore is not refused.
:as_admin
insert into christmas_tree.trees (owner_id, slug, name, deleted_at) values (:user_a, 'testfourth', 'Old fourth', now());
:as_a
select tests.affects('with 3 others a restore still works', $$update christmas_tree.trees set deleted_at = null where name = 'Mom'$$, 1);
select tests.throws('but nothing new can be created', $$select christmas_tree.create_tree('Five')$$, '^tree_limit$');
:as_admin
delete from christmas_tree.trees where slug = 'testfourth';

-- A tree past its 30 days is waiting for the cron and no longer counts.
update christmas_tree.trees set deleted_at = now() - interval '29 days 23 hours' where name = 'Dad' and owner_id = :user_a;
:as_a
select tests.throws('a tree deleted 29 days 23 hours ago still counts', $$select christmas_tree.create_tree('Four')$$, '^tree_limit$');
:as_admin
update christmas_tree.trees set deleted_at = now() - interval '30 days 1 minute' where name = 'Dad' and owner_id = :user_a;
:as_a
select tests.lives('with Dad past his 30 days there is room for one more', $$select christmas_tree.create_tree('Four')$$);
select tests.throws('and then no more', $$select christmas_tree.create_tree('Five')$$, '^tree_limit$');

-- A claimed tree does not count either: its files are going.
:as_admin
update christmas_tree.trees set purge_claimed_at = now() where name = 'Sis' and owner_id = :user_a;
:as_a
select tests.lives('with Sis claimed there is room again', $$select christmas_tree.create_tree('Five')$$);
select tests.throws('and then no more, again', $$select christmas_tree.create_tree('Six')$$, '^tree_limit$');

:as_b
select tests.lives('the limit is per owner: B creates a tree', $$select christmas_tree.create_tree('Friend')$$);

\ir _report.psql
