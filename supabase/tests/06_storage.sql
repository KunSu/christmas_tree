-- Tickets 02, 06, 07: Storage policies on bucket christmas-tree.
-- Only object *rows* are written, inside this rolled-back transaction; no
-- file is uploaded and the Storage API is never called.
begin;
\ir _helpers.psql

\set tree_a '''a0000000-0000-4000-a000-000000000001'''
\set tree_c '''a0000000-0000-4000-a000-000000000002'''

:as_admin
select tests.ok('bucket christmas-tree is public, 1 MB, image/webp only',
  (select public and file_size_limit = 1048576 and allowed_mime_types = array['image/webp']
     from storage.buckets where id = 'christmas-tree'));
select tests.ok('the bucket has no SELECT policy for anon or public',
  not exists (select 1 from pg_policies
               where schemaname = 'storage' and tablename = 'objects'
                 and cmd in ('SELECT', 'ALL')
                 and (roles && array['anon', 'public']::name[])
                 and coalesce(qual, '') ~ 'christmas-tree'));

insert into christmas_tree.trees (id, owner_id, slug, name) values
  (:tree_a, :user_a, 'teststorage', 'Storage'),
  (:tree_c, :user_a, 'teststoragec', 'Collapsed');
update christmas_tree.trees set deleted_at = now() where id = :tree_c;
-- An existing object of A's, put there as admin.
insert into storage.objects (bucket_id, name) values ('christmas-tree', :tree_a || '/existing.webp');

-- Storage API deletes set this; direct deletes are otherwise blocked.
set local storage.allow_delete_query = 'true';

:as_b
select tests.throws('B cannot upload into A''s tree folder',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000001/evil.webp')$$,
  'row-level security');
select tests.ok('B cannot list A''s folder', (select count(*) from storage.objects where bucket_id = 'christmas-tree') = 0);
select tests.affects('B cannot delete A''s files',
  $$delete from storage.objects where bucket_id = 'christmas-tree' and name = 'a0000000-0000-4000-a000-000000000001/existing.webp'$$, 0);
select tests.throws('B cannot upload to a folder that is no tree',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'not-a-tree/evil.webp')$$, 'row-level security');
select tests.throws('B cannot upload to the bucket root',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'evil.webp')$$, 'row-level security');

:as_anon
select tests.throws('anon cannot upload',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000001/evil.webp')$$,
  'row-level security|permission denied');
select tests.ok('anon cannot list the bucket', (select count(*) from storage.objects where bucket_id = 'christmas-tree') = 0);

:as_a
select tests.lives('A uploads into own tree folder',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000001/new.webp')$$);
select tests.throws('A cannot upload into own collapsed tree',
  $$insert into storage.objects (bucket_id, name) values ('christmas-tree', 'a0000000-0000-4000-a000-000000000002/new.webp')$$,
  'row-level security');
select tests.ok('A sees only own tree folder objects', (select count(*) from storage.objects where bucket_id = 'christmas-tree') = 2);
select tests.affects('A deletes own file',
  $$delete from storage.objects where bucket_id = 'christmas-tree' and name = 'a0000000-0000-4000-a000-000000000001/existing.webp'$$, 1);

\ir _report.psql
