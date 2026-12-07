-- The purge claims a tree before it removes anything, and a claimed tree
-- cannot be restored.
--
-- Before, the cron listed trees deleted before a cutoff from Vercel's clock,
-- removed their files, then deleted the rows; a restore in between (or one
-- the database's own clock still allowed) left a tree that was back with its
-- files gone.
--
-- 1. trees.purge_claimed_at: set once the purge has taken the tree. Not
--    granted to owners (they read and write named columns only).
-- 2. claim_expired_trees(), service_role only: in one statement marks every
--    tree deleted more than 30 days ago by the database's now() and returns
--    their ids. A tree claimed before keeps its first claim time and comes
--    back again, so a run whose files would not all go is retried.
-- 3. trees_before_update refuses to restore a claimed tree with tree_purging,
--    before the tree_expired and tree_limit checks. The claim and a restore
--    both lock the row, so one of them waits for the other and then sees it.
-- The cron removes files only of the trees it claimed and deletes a row only
-- when it is claimed.

alter table christmas_tree.trees add column purge_claimed_at timestamptz;

create function christmas_tree.claim_expired_trees()
returns setof uuid
language sql
volatile
security definer
set search_path = ''
as $$
  update christmas_tree.trees t
     set purge_claimed_at = coalesce(t.purge_claimed_at, now())
   where t.deleted_at < now() - interval '30 days'
  returning t.id;
$$;

revoke execute on function christmas_tree.claim_expired_trees() from public, anon, authenticated;
grant execute on function christmas_tree.claim_expired_trees() to service_role;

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

notify pgrst, 'reload schema';
