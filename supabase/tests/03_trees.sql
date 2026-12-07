-- Tickets 05, 08: trees are created only through create_tree, at most 3 per
-- owner (deleted ones in their 30 days count; 12 covers that), readable and
-- editable only by their owner.
begin;
\ir _helpers.psql

:as_a
select tests.lives('A creates a first tree', $$select christmas_tree.create_tree('Mom')$$);

select tests.ok('create_tree generates a 10-character [a-z0-9] slug',
  (select slug from christmas_tree.trees where name = 'Mom') ~ '^[a-z0-9]{10}$');
select tests.ok('create_tree defaults the style to classic and leaves it visible',
  (select style = 'classic' and deleted_at is null from christmas_tree.trees where name = 'Mom'));
select tests.ok('create_tree returns the new tree',
  (select (christmas_tree.create_tree('Dad')).name) = 'Dad');
select tests.ok('two trees get different slugs',
  (select count(distinct slug) from christmas_tree.trees) = 2);

-- A third tree: the 4th is refused, and deleting a tree does not make room (09 and 12 cover that).
select tests.lives('A creates a third tree', $$select christmas_tree.create_tree('Sis')$$);
select tests.throws('4th tree is refused', $$select christmas_tree.create_tree('Bro')$$, '^tree_limit$');
select tests.affects('A deletes a tree', $$update christmas_tree.trees set deleted_at = now() where name = 'Sis'$$, 1);
select tests.throws('the deleted tree still takes its place: 4th is refused', $$select christmas_tree.create_tree('Bro')$$, '^tree_limit$');

select tests.throws('client cannot INSERT a tree directly',
  $$insert into christmas_tree.trees (owner_id, slug, name) values ('aaaaaaaa-0000-4000-a000-00000000000a', 'mychosenslug', 'x')$$,
  'permission denied');
select tests.throws('create_tree takes no slug argument',
  $$select christmas_tree.create_tree(name => 'x', slug => 'mychosenslug')$$, 'does not exist');

-- Owner may change only name and deleted_at.
select tests.affects('A renames own tree', $$update christmas_tree.trees set name = 'Mother' where name = 'Mom'$$, 1);
select tests.affects('A restores a deleted tree', $$update christmas_tree.trees set deleted_at = null where name = 'Sis'$$, 1);
select tests.throws('A cannot change slug', $$update christmas_tree.trees set slug = 'mine' where name = 'Mother'$$, 'permission denied');
select tests.throws('A cannot change style', $$update christmas_tree.trees set style = 'rose' where name = 'Mother'$$, 'permission denied');
select tests.throws('A cannot change owner_id', $$update christmas_tree.trees set owner_id = 'bbbbbbbb-0000-4000-a000-00000000000b' where name = 'Mother'$$, 'permission denied');
select tests.throws('A cannot change created_at', $$update christmas_tree.trees set created_at = now() where name = 'Mother'$$, 'permission denied');
select tests.throws('A cannot hard-DELETE a tree', $$delete from christmas_tree.trees where name = 'Mother'$$, 'permission denied');
select tests.throws('31-character rename is rejected', $$update christmas_tree.trees set name = repeat('n', 31) where name = 'Mother'$$, 'trees_name_check');
select tests.throws('empty rename is rejected', $$update christmas_tree.trees set name = '' where name = 'Mother'$$, 'trees_name_check');

:as_b
select tests.ok('B cannot see A''s trees', (select count(*) from christmas_tree.trees) = 0);
select tests.affects('B cannot rename A''s tree', $$update christmas_tree.trees set name = 'pwned'$$, 0);
select tests.affects('B cannot delete A''s tree', $$update christmas_tree.trees set deleted_at = now()$$, 0);
select tests.throws('create_tree rejects a 31-character name', $$select christmas_tree.create_tree(repeat('n', 31))$$, 'trees_name_check');
select tests.throws('create_tree rejects an empty name', $$select christmas_tree.create_tree('')$$, 'trees_name_check');
select tests.lives('B can still create own tree (limit is per owner)', $$select christmas_tree.create_tree('Friend')$$);
select tests.ok('B sees only own tree', (select array_agg(name) from christmas_tree.trees) = array['Friend']);

:as_admin
select tests.ok('A''s trees are unchanged by B',
  (select array_agg(name order by name) from christmas_tree.trees where owner_id = :user_a) = array['Dad', 'Mother', 'Sis']);

\ir _report.psql
