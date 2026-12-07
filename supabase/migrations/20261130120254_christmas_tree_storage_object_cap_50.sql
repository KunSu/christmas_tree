-- Raise the per-tree Storage folder cap from 42 to 50 objects.
--
-- A file whose write had an unclear outcome (a lost answer, a 5xx) is now
-- kept until the owner's drawer sweeps it, at least 10 minutes later, rather
-- than removed at once. 50 leaves room for a few of those next to 20 photos
-- of two files each. Same function and policy as 20261130113131; only the
-- number changes.
create or replace function christmas_tree_private.folder_has_room(folder text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from christmas_tree.trees t
                  where t.id::text = folder and t.owner_id = (select auth.uid()))
     and (select count(*) from storage.objects o
           where o.bucket_id = 'christmas-tree' and o.name like folder || '/%') < 50;
$$;
