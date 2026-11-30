-- Ticket 06: the insert trigger enforces 20 photos per tree, no inserts into a
-- collapsed tree, paths inside the tree's own folder, and both files already
-- in Storage. (The 1500 site-wide limit is deliberately not tested.)
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000001'''
\set tree_c '''a0000000-0000-4000-a000-000000000002'''

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values
  (:tree_a, :user_a, 'testphotosa', 'Photos'),
  (:tree_c, :user_a, 'testphotosc', 'Collapsed');
update christmas_tree.trees set deleted_at = now() where id = :tree_c;

-- The insert A's browser sends: both paths under '<tree_id>/', after both
-- files are in Storage. `without` ('thumb' or 'full') leaves that file out.
create function tests.photo_sql(tree uuid, thumb_dir text default null, full_dir text default null, without text default null)
returns text language plpgsql as $$
declare
  t_path text := coalesce(thumb_dir, tree::text) || '/' || gen_random_uuid() || '-thumb.webp';
  f_path text := coalesce(full_dir, tree::text) || '/' || gen_random_uuid() || '-full.webp';
begin
  if without is distinct from 'thumb' then perform tests.add_files(t_path); end if;
  if without is distinct from 'full' then perform tests.add_files(f_path); end if;
  return format('insert into christmas_tree.photos (tree_id, thumb_path, full_path) values (%L, %L, %L)', tree, t_path, f_path);
end $$;

:as_a
select tests.lives('A inserts a photo into own tree once both files are in Storage', tests.photo_sql(:tree_a));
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

-- Tab B's drawer may sweep files whose row is still on its way; the row must
-- not land pointing at them.
select tests.throws('a photo whose thumb is not in Storage is rejected',
  tests.photo_sql(:tree_a, without => 'thumb'), '^photo_files_missing$');
select tests.throws('a photo whose full image is not in Storage is rejected',
  tests.photo_sql(:tree_a, without => 'full'), '^photo_files_missing$');
select tests.ok('a refused photo leaves no row',
  (select count(*) from christmas_tree.photos) = 2);
:as_admin
select tests.throws('the secret key gets the same refusal',
  tests.photo_sql(:tree_a, without => 'thumb'), '^photo_files_missing$');
:as_a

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
