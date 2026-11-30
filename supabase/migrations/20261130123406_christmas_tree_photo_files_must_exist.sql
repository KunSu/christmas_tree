-- Refuse a photo row whose files are not in Storage.
--
-- The browser uploads both files, then inserts the row. If that insert comes
-- late (a laptop asleep for more than 10 minutes), another tab's drawer may
-- have swept the files as orphans meanwhile; the row would then point at
-- nothing. The insert trigger now checks that thumb_path and full_path are
-- objects of the christmas-tree bucket and otherwise raises
-- photo_files_missing (SQLSTATE P0001). The import script uploads before it
-- inserts, so it is not affected.
--
-- Same function as 20261130072830 with one check added after the path check.
-- It already runs as definer with an empty search_path, which is what lets it
-- read storage.objects past Storage's RLS.
create or replace function christmas_tree.photos_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tree_owner   uuid;
  tree_deleted timestamptz;
begin
  -- Serialize all photo inserts so concurrent uploads cannot overshoot the
  -- per-tree or site-wide limit. Traffic is tiny, so one global lock is fine.
  perform pg_advisory_xact_lock(hashtextextended('christmas_tree.photos_before_insert', 0));

  select t.owner_id, t.deleted_at
    into tree_owner, tree_deleted
    from christmas_tree.trees t
   where t.id = new.tree_id
     for update;

  if not found then
    raise exception 'tree_not_found' using errcode = 'P0001';
  end if;

  -- Same outcome as the RLS policy, but before any other check so a caller
  -- learns nothing about someone else's tree. Service role has no uid.
  if auth.uid() is not null and tree_owner <> auth.uid() then
    raise exception 'new row violates row-level security policy for table "photos"'
      using errcode = '42501';
  end if;

  if (select count(*) from christmas_tree.photos p where p.tree_id = new.tree_id) >= 20 then
    raise exception 'tree_photo_limit' using errcode = 'P0001';
  end if;

  if tree_deleted is not null then
    raise exception 'tree_collapsed' using errcode = 'P0001';
  end if;

  if (select count(*) from christmas_tree.photos) >= 1500 then
    raise exception 'site_photo_limit' using errcode = 'P0001';
  end if;

  if not (starts_with(new.thumb_path, new.tree_id::text || '/')
          and starts_with(new.full_path, new.tree_id::text || '/')) then
    raise exception 'photo_path_outside_tree' using errcode = 'P0001';
  end if;

  if not (exists (select 1 from storage.objects o
                   where o.bucket_id = 'christmas-tree' and o.name = new.thumb_path)
          and exists (select 1 from storage.objects o
                       where o.bucket_id = 'christmas-tree' and o.name = new.full_path)) then
    raise exception 'photo_files_missing' using errcode = 'P0001';
  end if;

  if new.position is null then
    select coalesce(max(p.position), 0) + 1
      into new.position
      from christmas_tree.photos p
     where p.tree_id = new.tree_id;
  end if;

  return new;
end;
$$;
