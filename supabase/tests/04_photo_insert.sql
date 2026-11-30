-- Ticket 06: the insert trigger enforces 20 photos per tree, no inserts into a
-- collapsed tree, and paths inside the tree's own folder. (The 1500 site-wide
-- limit is deliberately not tested.)
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000001'''
\set tree_c '''a0000000-0000-4000-a000-000000000002'''

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values
  (:tree_a, :user_a, 'testphotosa', 'Photos'),
  (:tree_c, :user_a, 'testphotosc', 'Collapsed');
update christmas_tree.trees set deleted_at = now() where id = :tree_c;

-- The insert A's browser sends: both paths under '<tree_id>/'.
create function tests.photo_sql(tree uuid, thumb_dir text default null, full_dir text default null)
returns text language sql as $$
  select format(
    'insert into christmas_tree.photos (tree_id, thumb_path, full_path) values (%L, %L, %L)',
    tree,
    coalesce(thumb_dir, tree::text) || '/' || gen_random_uuid() || '-thumb.webp',
    coalesce(full_dir, tree::text) || '/' || gen_random_uuid() || '-full.webp')
$$;

:as_a
select tests.lives('A inserts a photo into own tree', tests.photo_sql(:tree_a));
select tests.ok('position defaults to the end of the tree (first photo = 1)',
  (select array_agg(position) from christmas_tree.photos) = array[1]);
select tests.lives('A inserts a second photo', tests.photo_sql(:tree_a));
select tests.ok('second photo is appended at position 2',
  (select array_agg(position order by position) from christmas_tree.photos) = array[1, 2]);

select tests.throws('thumb_path outside the tree folder is rejected',
  tests.photo_sql(:tree_a, thumb_dir => 'a0000000-0000-4000-a000-000000000002'), '^photo_path_outside_tree$');
select tests.throws('full_path outside the tree folder is rejected',
  tests.photo_sql(:tree_a, full_dir => 'elsewhere'), '^photo_path_outside_tree$');
select tests.throws('a path that only starts with the tree id string is rejected',
  tests.photo_sql(:tree_a, thumb_dir => 'a0000000-0000-4000-a000-000000000001x'), '^photo_path_outside_tree$');

select tests.throws('insert into a collapsed tree is rejected',
  tests.photo_sql(:tree_c), '^tree_collapsed$');

select tests.throws('client cannot choose the photo id',
  format('insert into christmas_tree.photos (id, tree_id, thumb_path, full_path) values (gen_random_uuid(), %L, %L, %L)',
         :tree_a, :tree_a || '/x.webp', :tree_a || '/y.webp'),
  'permission denied');

-- Fill up to 20, then the 21st must fail.
do $$
begin
  for i in 3 .. 20 loop
    execute tests.photo_sql('a0000000-0000-4000-a000-000000000001');
  end loop;
end $$;
select tests.ok('A filled the tree to 20 photos', (select count(*) from christmas_tree.photos) = 20);
select tests.throws('21st photo is rejected', tests.photo_sql(:tree_a), '^tree_photo_limit$');
select tests.affects('after deleting one photo, a new one fits again',
  $$delete from christmas_tree.photos where position = 20$$, 1);
select tests.lives('20th photo inserted again', tests.photo_sql(:tree_a));

:as_b
select tests.throws('B cannot insert a photo into A''s tree', tests.photo_sql(:tree_a), 'row-level security');
select tests.throws('B cannot insert into A''s collapsed tree either (no state leak)', tests.photo_sql(:tree_c), 'row-level security');

:as_anon
select tests.throws('anon cannot insert photos', tests.photo_sql(:tree_a), 'permission denied');

\ir _report.psql
