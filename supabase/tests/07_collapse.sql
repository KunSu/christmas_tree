-- Ticket 08: collapsing hides the photos from get_tree; restoring brings them back.
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000001'''

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values (:tree_a, :user_a, 'testcollapse', 'Collapse');
select tests.add_files(:tree_a || '/t1.webp', :tree_a || '/f1.webp');
insert into christmas_tree.photos (tree_id, thumb_path, full_path, caption, position) values
  (:tree_a, :tree_a || '/t1.webp', :tree_a || '/f1.webp', 'secret', 1);

:as_a
select tests.affects('A collapses own tree',
  $$update christmas_tree.trees set deleted_at = now() where id = 'a0000000-0000-4000-a000-000000000001'$$, 1);

:as_anon
select tests.ok('visitor gets only {"collapsed": true}',
  christmas_tree.get_tree('testcollapse') = '{"collapsed": true}'::jsonb);
select tests.ok('no photo data leaks from a collapsed tree',
  christmas_tree.get_tree('testcollapse')::text !~ 'secret|webp');

:as_a
select tests.ok('A still sees the collapsed tree and its deleted_at (for the restore button)',
  (select deleted_at is not null from christmas_tree.trees where slug = 'testcollapse'));
select tests.affects('A restores own tree',
  $$update christmas_tree.trees set deleted_at = null where id = 'a0000000-0000-4000-a000-000000000001'$$, 1);

:as_anon
select tests.ok('after restore the visitor sees the photos again',
  christmas_tree.get_tree('testcollapse') -> 'photos' -> 0 ->> 'caption' = 'secret');

:as_b
select tests.affects('B cannot collapse A''s tree',
  $$update christmas_tree.trees set deleted_at = now() where id = 'a0000000-0000-4000-a000-000000000001'$$, 0);

:as_anon
select tests.ok('A''s tree is still visible after B''s attempt',
  christmas_tree.get_tree('testcollapse') ? 'photos');

\ir _report.psql
