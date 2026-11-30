-- Cap each tree's Storage folder at 42 objects.
--
-- A tree holds 20 photos of two files each (thumb and full); 42 leaves room
-- for one upload whose row is still being written. Without a cap an owner
-- could skip the site and upload into their own folder without end.
--
-- A policy on storage.objects cannot query storage.objects itself (Postgres
-- reports infinite recursion), so the count lives in a security definer
-- function. It sits in a schema the Data API does not expose, and it answers
-- only for a folder of a tree the caller owns.
create schema if not exists christmas_tree_private;
revoke all on schema christmas_tree_private from public;
grant usage on schema christmas_tree_private to authenticated;

-- True when `folder` is a tree of the caller's with fewer than 42 objects.
-- It counts the objects already there, not the one being inserted: the 42nd
-- gets in, the 43rd does not. Two uploads racing at 41 can both pass; the
-- photo row limit still holds the tree to 20 photos.
create function christmas_tree_private.folder_has_room(folder text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from christmas_tree.trees t
                  where t.id::text = folder and t.owner_id = (select auth.uid()))
     and (select count(*) from storage.objects o
           where o.bucket_id = 'christmas-tree' and o.name like folder || '/%') < 42;
$$;
revoke execute on function christmas_tree_private.folder_has_room(text) from public, anon;
grant execute on function christmas_tree_private.folder_has_room(text) to authenticated;

drop policy christmas_tree_insert_own on storage.objects;

create policy christmas_tree_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'christmas-tree'
    and exists (select 1 from christmas_tree.trees t
                 where t.id::text = (storage.foldername(objects.name))[1]
                   and t.owner_id = (select auth.uid())
                   and t.deleted_at is null)
    and christmas_tree_private.folder_has_room((storage.foldername(objects.name))[1])
  );
