-- An owner has at most 6 trees in all, deleted ones in their 30 days included.
--
-- Since 20261206200000 a deleted tree no longer took one of the owner's 3
-- places, so delete and create could be repeated without end, each deleted
-- tree kept (with its files) for 30 days. Now, besides at most 3 that are not
-- deleted:
-- - create_tree refuses with tree_limit once the owner has 6 trees that are
--   not deleted or were deleted in the last 30 days (a tree past its 30 days
--   is waiting for the cron and no longer counts);
-- - a restore adds no tree, so it stays within 6; it is refused with
--   tree_limit only when the owner has 6 others already (possible for trees
--   made before this limit).
-- Same lock as before, so two tabs cannot both pass either count.

create or replace function christmas_tree.create_tree(name text)
returns christmas_tree.trees
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  alphabet constant text := 'abcdefghijklmnopqrstuvwxyz0123456789';
  rnd      bytea;
  new_slug text;
  b        int;
  created  christmas_tree.trees;
begin
  if uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;

  -- One create_tree (or restore) at a time per owner, so two tabs cannot both pass the check.
  perform pg_advisory_xact_lock(hashtextextended('christmas_tree.create_tree:' || uid::text, 0));

  -- 3 not deleted, and 6 in all with the deleted ones still in their 30 days.
  if (select count(*) filter (where t.deleted_at is null) >= 3
             or count(*) filter (where t.deleted_at is null or t.deleted_at >= now() - interval '30 days') >= 6
        from christmas_tree.trees t where t.owner_id = uid) then
    raise exception 'tree_limit' using errcode = 'P0001';
  end if;

  loop
    new_slug := '';
    rnd := extensions.gen_random_bytes(32);
    for i in 0 .. 31 loop
      exit when char_length(new_slug) = 10;
      b := get_byte(rnd, i);
      if b < 252 then -- 252 = 7 * 36, keeps the draw unbiased
        new_slug := new_slug || substr(alphabet, b % 36 + 1, 1);
      end if;
    end loop;
    continue when char_length(new_slug) < 10;

    begin
      insert into christmas_tree.trees (owner_id, slug, name)
      values (uid, new_slug, create_tree.name)
      returning * into created;
      return created;
    exception when unique_violation then
      -- slug collision: draw again
    end;
  end loop;
end;
$$;

create or replace function christmas_tree.trees_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is null then
    perform pg_advisory_xact_lock(hashtextextended('christmas_tree.create_tree:' || old.owner_id::text, 0));

    -- The purge has it: its files may be going already.
    if old.purge_claimed_at is not null then
      raise exception 'tree_purging' using errcode = 'P0001';
    end if;

    if old.deleted_at < now() - interval '30 days' then
      raise exception 'tree_expired' using errcode = 'P0001';
    end if;

    -- The others: 3 not deleted at most, and 6 in all with this one.
    if (select count(*) filter (where t.deleted_at is null) >= 3
               or count(*) filter (where t.deleted_at is null or t.deleted_at >= now() - interval '30 days') >= 6
          from christmas_tree.trees t
         where t.owner_id = old.owner_id and t.id <> old.id) then
      raise exception 'tree_limit' using errcode = 'P0001';
    end if;
  elsif auth.uid() is not null and new.deleted_at is distinct from old.deleted_at then
    -- An owner deleting: the database's clock. An owner re-dating a deleted tree: ignored.
    new.deleted_at := case when old.deleted_at is null then now() else old.deleted_at end;
  end if;

  return new;
end;
$$;
