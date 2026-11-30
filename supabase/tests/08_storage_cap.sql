-- Storage object cap: at most 42 objects in one tree's folder.
-- Only object *rows* are written, inside this rolled-back transaction; no
-- file is uploaded and the Storage API is never called.
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000011'''
\set tree_b '''a0000000-0000-4000-a000-000000000012'''

:as_admin
insert into christmas_tree.trees (id, owner_id, slug, name) values
  (:tree_a, :user_a, 'testcapa', 'Cap A'),
  (:tree_b, :user_a, 'testcapb', 'Cap B');
-- 41 objects already in A's first folder, put there as admin.
insert into storage.objects (bucket_id, name)
  select 'christmas-tree', 'a0000000-0000-4000-a000-000000000011/existing-' || n || '.webp' from generate_series(1, 41) n;

set local storage.allow_delete_query = 'true';

:as_a
select tests.lives('A uploads the 42nd object into a folder',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000011/n42.webp')$$);
select tests.throws('A cannot upload a 43rd object into that folder',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000011/n43.webp')$$,
  'row-level security');
select tests.throws('A nested path counts toward the same folder',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000011/sub/n43.webp')$$,
  'row-level security');
select tests.lives('A full folder does not block A''s other tree',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000012/n1.webp')$$);
select tests.affects('A deletes one object from the full folder',
  $$delete from storage.objects where bucket_id = 'christmas-tree' and name = 'a0000000-0000-4000-a000-000000000011/existing-1.webp'$$, 1);
select tests.lives('A can upload again once there is room',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000011/n42b.webp')$$);

-- The counting function answers only for the caller's own trees.
:as_b
select tests.ok('B gets no room in A''s folder from the count',
  not christmas_tree_private.folder_has_room('a0000000-0000-4000-a000-000000000012'));
:as_anon
select tests.throws('anon cannot call the count',
  $$select christmas_tree_private.folder_has_room('a0000000-0000-4000-a000-000000000012')$$, 'permission denied');

\ir _report.psql
