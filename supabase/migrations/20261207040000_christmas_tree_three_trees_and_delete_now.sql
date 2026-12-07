-- An owner has at most 3 trees, deleted ones in their 30 days included; and
-- an owner can have a tree removed for good at once.
--
-- 1. 20261207030000 stopped at 3 not deleted and 6 in all. Now one number:
--    create_tree refuses with tree_limit once the owner has 3 trees that have
--    not been purged: not deleted, or deleted in the last 30 days. A tree past
--    its 30 days is waiting for the cron and no longer counts, and neither
--    does one claimed for removal (claim_own_tree below, or the cron's claim).
-- 2. A restore adds no tree, so it no longer checks the count: the
--    tree_limit check and its lock are gone from trees_before_update.
--    tree_purging and tree_expired stay.
-- 3. claim_own_tree(tree_id), authenticated only: the first step of "Delete
--    permanently", as claim_expired_trees is of the cron's removal. It claims
--    the caller's own tree (purge_claimed_at, so it cannot be restored, and
--    deleted_at so visitors see it gone at once) and returns its id; for a
--    tree that is not the caller's, or does not exist, it returns null and
--    changes nothing. The server then removes the files and the row with the
--    secret key, only for an id this function returned.
-- Same lock as before in create_tree, so two tabs cannot both pass the count.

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

  -- One create_tree at a time per owner, so two tabs cannot both pass the check.
  perform pg_advisory_xact_lock(hashtextextended('christmas_tree.create_tree:' || uid::text, 0));

  -- 3 in all: not deleted, or deleted in the last 30 days, and not claimed for removal.
  if (select count(*) from christmas_tree.trees t
       where t.owner_id = uid
         and t.purge_claimed_at is null
         and (t.deleted_at is null or t.deleted_at >= now() - interval '30 days')) >= 3 then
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
    -- The purge has it: its files may be going already.
    if old.purge_claimed_at is not null then
      raise exception 'tree_purging' using errcode = 'P0001';
    end if;

    if old.deleted_at < now() - interval '30 days' then
      raise exception 'tree_expired' using errcode = 'P0001';
    end if;

    -- No count here: a restore does not add a tree, so it stays within 3.
  elsif auth.uid() is not null and new.deleted_at is distinct from old.deleted_at then
    -- An owner deleting: the database's clock. An owner re-dating a deleted tree: ignored.
    new.deleted_at := case when old.deleted_at is null then now() else old.deleted_at end;
  end if;

  return new;
end;
$$;

create function christmas_tree.claim_own_tree(tree_id uuid)
returns uuid
language sql
volatile
security definer
set search_path = ''
as $$
  update christmas_tree.trees t
     set purge_claimed_at = coalesce(t.purge_claimed_at, now()),
         deleted_at       = coalesce(t.deleted_at, now())
   where t.id = claim_own_tree.tree_id
     and t.owner_id = auth.uid()
  returning t.id;
$$;

revoke execute on function christmas_tree.claim_own_tree(uuid) from public, anon;
grant execute on function christmas_tree.claim_own_tree(uuid) to authenticated;

notify pgrst, 'reload schema';
