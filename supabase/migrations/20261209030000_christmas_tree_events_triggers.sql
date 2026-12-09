-- Tree and photo Events written by the database itself, so they are counted
-- even though the rows are later hard-deleted, and cannot be faked from a
-- browser.
--
-- AFTER triggers on christmas_tree.trees and christmas_tree.photos:
--   insert on trees                     -> tree_created
--   insert on photos                    -> photo_added
--   update of deleted_at, null -> set   -> tree_deleted {mode: soft}, except
--     when the same update also claims the tree (purge_claimed_at null -> set,
--     claim_own_tree on a tree that was not deleted): that is the first step
--     of a permanent delete, counted once when the row goes
--   update of deleted_at, set -> null   -> tree_restored
--   delete on trees                     -> tree_deleted with mode
--     account    the Owner's auth.users row is already gone: the delete is the
--                cascade of the account's deletion
--     permanent  claimed less than 30 days after it was deleted
--                (claim_own_tree, "Delete permanently")
--     purge      otherwise: claimed by the daily job (claim_expired_trees),
--                or a row deleted without a claim (the tests' cleanup,
--                repairs with the secret key)
--
-- Each Event: source 'db', the Tree id, user_id = the Owner, props {} (or
-- {mode}), every other column at its default (no visitor id, no stand-in,
-- no env, domain or device). is_test is true when the Owner's e-mail has the
-- automated tests' shape, the one the Dashboard already uses to leave the
-- tests' accounts out (src/dashboard/metrics.ts: /^e2e-.*@example\.com$/i).
-- When the account is gone its e-mail can no longer be read, so the Tree's
-- earlier database-written Events give the tag (its own tree_created); a
-- Tree from before recording began gets false. Whether an Event is internal
-- is decided when the Dashboard reads it, from its allowlist.
--
-- The triggers insert into events directly (never through log_event) and do
-- not touch events_rate, so they never count towards the limits. Recording
-- must never block the Owner's action: the insert runs in its own
-- exception block, and a failure only raises a warning carrying the SQLSTATE
-- (nothing about the Tree), so the create, upload, delete or restore goes on.
-- The functions are security definer with an empty search_path; nobody is
-- granted execute (only the triggers call them).

-- The tests' e-mail shape, in one place on the database side.
create function christmas_tree._event_owner_is_test(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select u.email ~* '^e2e-.*@example\.com$' from auth.users u where u.id = p_owner), false);
$$;

-- Writes one database Event; never raises.
create function christmas_tree._event_db_write(p_name text, p_tree uuid, p_owner uuid, p_props jsonb, p_is_test boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into christmas_tree.events (name, source, tree_id, user_id, props, is_test)
  values (p_name, 'db', p_tree, p_owner, p_props, coalesce(p_is_test, false));
exception when others then
  raise warning 'christmas_tree: database Event % not recorded (SQLSTATE %)', p_name, sqlstate;
end;
$$;

create function christmas_tree.trees_after_insert_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform christmas_tree._event_db_write('tree_created', new.id, new.owner_id, '{}',
    christmas_tree._event_owner_is_test(new.owner_id));
  return null;
end;
$$;

create function christmas_tree.trees_after_update_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    -- A permanent delete's claim is counted when the row goes, not as a soft delete.
    if not (old.purge_claimed_at is null and new.purge_claimed_at is not null) then
      perform christmas_tree._event_db_write('tree_deleted', new.id, new.owner_id, '{"mode":"soft"}',
        christmas_tree._event_owner_is_test(new.owner_id));
    end if;
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform christmas_tree._event_db_write('tree_restored', new.id, new.owner_id, '{}',
      christmas_tree._event_owner_is_test(new.owner_id));
  end if;
  return null;
end;
$$;

create function christmas_tree.trees_after_delete_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mode text;
  v_test boolean;
begin
  if not exists (select 1 from auth.users u where u.id = old.owner_id) then
    v_mode := 'account';
    select bool_or(e.is_test) into v_test
      from christmas_tree.events e where e.source = 'db' and e.tree_id = old.id;
  else
    v_mode := case when old.purge_claimed_at - old.deleted_at < interval '30 days' then 'permanent' else 'purge' end;
    v_test := christmas_tree._event_owner_is_test(old.owner_id);
  end if;
  perform christmas_tree._event_db_write('tree_deleted', old.id, old.owner_id, jsonb_build_object('mode', v_mode), v_test);
  return null;
end;
$$;

create function christmas_tree.photos_after_insert_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  select t.owner_id into v_owner from christmas_tree.trees t where t.id = new.tree_id;
  perform christmas_tree._event_db_write('photo_added', new.tree_id, v_owner, '{}',
    christmas_tree._event_owner_is_test(v_owner));
  return null;
end;
$$;

revoke all on function christmas_tree._event_owner_is_test(uuid) from public, anon, authenticated, service_role;
revoke all on function christmas_tree._event_db_write(text, uuid, uuid, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function christmas_tree.trees_after_insert_event() from public, anon, authenticated, service_role;
revoke all on function christmas_tree.trees_after_update_event() from public, anon, authenticated, service_role;
revoke all on function christmas_tree.trees_after_delete_event() from public, anon, authenticated, service_role;
revoke all on function christmas_tree.photos_after_insert_event() from public, anon, authenticated, service_role;

-- The account-mode lookup of a Tree's earlier database Events.
create index events_db_tree_id_idx on christmas_tree.events (tree_id) where source = 'db';

create trigger trees_after_insert_event
  after insert on christmas_tree.trees
  for each row execute function christmas_tree.trees_after_insert_event();

create trigger trees_after_update_event
  after update of deleted_at on christmas_tree.trees
  for each row when (old.deleted_at is distinct from new.deleted_at)
  execute function christmas_tree.trees_after_update_event();

create trigger trees_after_delete_event
  after delete on christmas_tree.trees
  for each row execute function christmas_tree.trees_after_delete_event();

create trigger photos_after_insert_event
  after insert on christmas_tree.photos
  for each row execute function christmas_tree.photos_after_insert_event();
