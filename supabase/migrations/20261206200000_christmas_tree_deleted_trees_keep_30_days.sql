-- Deleting a tree keeps it for 30 days, and a deleted tree no longer takes
-- one of the owner's 3 places.
--
-- "Collapse" (deleted_at set) is now "Delete": the tree is hidden from
-- visitors as before, the owner can restore it for 30 days, and after that
-- the daily cron (/api/cron/keepalive, secret key) removes its Storage files
-- and then the row (photos go with it, on delete cascade).
--
-- 1. create_tree counts only trees that are not deleted, so an owner can
--    delete a tree and make a new one at once.
-- 2. A new BEFORE UPDATE trigger on trees:
--    - restoring (deleted_at from a value to null) is refused with tree_limit
--      when the owner already has 3 trees that are not deleted, and with
--      tree_expired once the tree was deleted more than 30 days ago (the
--      cron is about to remove it, files first);
--    - when an owner deletes a tree, deleted_at is set to now(): the 30 days
--      start from the database's clock, not the browser's, and an owner
--      cannot move that date afterwards. The secret key (no auth.uid()) can
--      still write any date, for tests and repairs.
-- Both take the same per-owner lock as create_tree, so a restore and a new
-- tree in two tabs cannot both pass the limit.
--
-- The wire names stay as they were: get_tree still answers
-- {"collapsed": true} for a deleted tree, and a photo insert into one still
-- raises tree_collapsed.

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

  -- Deleted trees do not count.
  if (select count(*) from christmas_tree.trees t where t.owner_id = uid and t.deleted_at is null) >= 3 then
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

-- Runs as definer so the count sees all of the owner's trees whoever updates.
create function christmas_tree.trees_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is not null and new.deleted_at is null then
    perform pg_advisory_xact_lock(hashtextextended('christmas_tree.create_tree:' || old.owner_id::text, 0));

    if old.deleted_at < now() - interval '30 days' then
      raise exception 'tree_expired' using errcode = 'P0001';
    end if;

    if (select count(*) from christmas_tree.trees t
         where t.owner_id = old.owner_id and t.deleted_at is null and t.id <> old.id) >= 3 then
      raise exception 'tree_limit' using errcode = 'P0001';
    end if;
  elsif auth.uid() is not null and new.deleted_at is distinct from old.deleted_at then
    -- An owner deleting: the database's clock. An owner re-dating a deleted tree: ignored.
    new.deleted_at := case when old.deleted_at is null then now() else old.deleted_at end;
  end if;

  return new;
end;
$$;

revoke execute on function christmas_tree.trees_before_update() from public, anon, authenticated;

create trigger trees_before_update
  before update on christmas_tree.trees
  for each row execute function christmas_tree.trees_before_update();
