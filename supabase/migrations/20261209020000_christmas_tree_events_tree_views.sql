-- Tree views and PIN results, without linkable visitors.
--
-- `log_event` (20261209000000) sends every `tree_view` and `pin_result`
-- through `_event_tree_fields`, which answered nulls (nothing stored). Here
-- it gets its body: the slug names a Tree a Visitor could open (it exists
-- and is not deleted), the Event is stored with that Tree's id and, in place
-- of the Visitor ID, a per-Tree stand-in: hex HMAC-SHA256 of
-- (Visitor ID, Tree id). The same browser on the same Tree gives the same
-- stand-in, on another Tree another one, so the stand-ins of two Trees
-- cannot be linked to each other or to the browser's other Events. The slug
-- and the Visitor ID are stored nowhere; `log_event` cuts the time to the
-- hour. An unknown or deleted slug answers nulls (not stored, same answer),
-- after the same work, so the time taken says little about it.
--
-- The key: 32 random bytes made inside the database when this migration
-- first runs and kept in Supabase Vault. Nobody holds it: it is in no file,
-- environment variable or log, and only these security-definer functions
-- read it (`_event_tree_key`, callable by no role but its owner).
--
-- By the Owner: the session is the Tree's Owner, or this browser's Visitor
-- ID already signed in (`auth_result` ok) as the Owner. And at each sign-in
-- (`_event_after_sign_in`, which keeps 04's internal backfill as it is), the
-- stand-in of this browser is recomputed for each of that user's Trees and
-- matching earlier views and PIN results are marked by the Owner; after an
-- Internal account's sign-in, this browser's views and PIN results on every
-- Tree are marked internal too (the spec's "on any Tree").

-- The key, created only if absent: a later run keeps it, and every stand-in.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'christmas_tree_events_tree_visitor_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'christmas_tree_events_tree_visitor_key',
      'HMAC key of the per-Tree visitor stand-in (christmas_tree.events.tree_visitor). Never copy it out.');
  end if;
end;
$$;

-- Backfills look up a Tree's Events by stand-in.
create index if not exists events_tree_visitor_idx
  on christmas_tree.events (tree_id, tree_visitor) where tree_visitor is not null;

create or replace function christmas_tree._event_tree_key()
returns bytea
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_key bytea;
begin
  select decode(s.decrypted_secret, 'hex') into v_key
    from vault.decrypted_secrets s where s.name = 'christmas_tree_events_tree_visitor_key';
  if v_key is null or length(v_key) < 32 then
    raise exception 'tree_visitor_key_missing' using errcode = 'P0001';
  end if;
  return v_key;
end;
$$;

create or replace function christmas_tree._event_tree_fields(
  p_slug text, p_visitor_id uuid, p_user_id uuid,
  out tree_id uuid, out tree_visitor text, out by_owner boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid;
  v_owner uuid;
  v_vis   text;
  v_by    boolean;
begin
  -- Only a Tree a Visitor could open (get_tree: found and not deleted).
  select t.id, t.owner_id into v_id, v_owner
    from christmas_tree.trees t
   where t.slug = p_slug and t.deleted_at is null;

  -- The same work for a known and an unknown slug (the nil uuid stands in).
  v_vis := encode(extensions.hmac(
             convert_to(p_visitor_id::text || coalesce(v_id, '00000000-0000-0000-0000-000000000000'::uuid)::text, 'UTF8'),
             christmas_tree._event_tree_key(), 'sha256'), 'hex');
  v_by := coalesce(p_user_id = v_owner, false)
          or exists (select 1 from christmas_tree.events e
                      where e.visitor_id = p_visitor_id and e.name = 'auth_result'
                        and e.user_id = v_owner and e.props->>'result' = 'ok');

  if v_id is null then
    return;  -- all nulls: not stored
  end if;
  tree_id := v_id;
  tree_visitor := v_vis;  -- null without a Visitor ID
  by_owner := v_by;
end;
$$;

create or replace function christmas_tree._event_after_sign_in(p_visitor_id uuid, p_user_id uuid, p_is_internal boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key bytea;
begin
  -- Internal: this browser's earlier Events (events_visitor_id_idx). From 04, unchanged.
  if p_is_internal and p_visitor_id is not null then
    update christmas_tree.events e
       set is_internal = true
     where e.visitor_id = p_visitor_id
       and e.ts <= now()
       and not e.is_internal;
  end if;

  -- Tree Events carry no Visitor ID: find this browser's by its stand-in.
  if p_visitor_id is null then
    return;
  end if;
  v_key := christmas_tree._event_tree_key();

  -- By the Owner: this browser's earlier views and PIN results of the user's Trees.
  if p_user_id is not null then
    update christmas_tree.events e
       set by_owner = true
      from christmas_tree.trees t
     where t.owner_id = p_user_id
       and e.tree_id = t.id
       and e.tree_visitor = encode(extensions.hmac(convert_to(p_visitor_id::text || t.id::text, 'UTF8'), v_key, 'sha256'), 'hex')
       and e.name in ('tree_view', 'pin_result')
       and e.ts <= now()
       and e.by_owner is distinct from true;
  end if;

  -- Internal: this browser's earlier views and PIN results on every Tree.
  if p_is_internal then
    update christmas_tree.events e
       set is_internal = true
      from (select d.tree_id,
                   encode(extensions.hmac(convert_to(p_visitor_id::text || d.tree_id::text, 'UTF8'), v_key, 'sha256'), 'hex') as tv
              from (select distinct x.tree_id from christmas_tree.events x where x.tree_visitor is not null) d) s
     where e.tree_id = s.tree_id
       and e.tree_visitor = s.tv
       and e.name in ('tree_view', 'pin_result')
       and e.ts <= now()
       and not e.is_internal;
  end if;
end;
$$;

revoke all on function christmas_tree._event_tree_key() from public, anon, authenticated, service_role;
revoke all on function christmas_tree._event_tree_fields(text, uuid, uuid) from public, anon, authenticated;
revoke all on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function christmas_tree._event_tree_fields(text, uuid, uuid) to service_role;
grant execute on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) to service_role;
