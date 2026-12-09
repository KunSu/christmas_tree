-- Sign-in results: what happens after a successful sign-in is stored.
--
-- `log_event` (20261209000000) stores each `auth_result` with the Visitor ID
-- and the verified user id, decides `is_new_user` itself, and after an ok
-- one calls `_event_after_sign_in`. That was a no-op; here it gets its first
-- backfill: when the account is Internal (the Dashboard's allowlist, read on
-- the server and passed in as is_internal), that browser's earlier Events
-- are marked internal too, so the site owner's own visits before signing in
-- do not count. Only that Visitor ID's Events; a sign-in without one marks
-- nothing. Tree Events carry no Visitor ID and are not touched here.
--
-- Same signature, replaced in place. Ticket 05 replaces it again, keeping
-- each section below and adding its own (the by-Owner backfill).

create or replace function christmas_tree._event_after_sign_in(p_visitor_id uuid, p_user_id uuid, p_is_internal boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Internal: this browser's earlier Events (events_visitor_id_idx).
  if p_is_internal and p_visitor_id is not null then
    update christmas_tree.events e
       set is_internal = true
     where e.visitor_id = p_visitor_id
       and e.ts <= now()
       and not e.is_internal;
  end if;
end;
$$;

revoke all on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) to service_role;
