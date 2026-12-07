-- An optional 4-digit PIN per tree.
--
-- 1. trees gets pin_hash (bcrypt through pgcrypto, null = no PIN),
--    pin_failed_count and pin_locked_until, plus has_pin (generated from
--    pin_hash) so the owner's list can show a lock without reading the hash.
-- 2. Nobody but the database reads pin_hash: anon has no table access at
--    all, and authenticated now has SELECT on named columns only, the three
--    PIN columns left out (so `select *` is refused too). A column added to
--    trees later is invisible to owners until it is granted here.
-- 3. set_tree_pin(tree_id, pin): the owner sets, changes or (null) removes
--    the PIN. Exactly 4 ASCII digits, else invalid_pin; someone else's or no
--    tree is tree_not_found. Any change clears the count and the lock.
-- 4. get_tree(slug, pin default null) replaces get_tree(slug):
--    - no such tree: null; deleted: {"collapsed": true}, before any PIN talk;
--    - no PIN set: as before (pin is ignored);
--    - locked (pin_locked_until in the future): {"pin_required": true,
--      "locked_until": ...}, and the pin is not checked or counted;
--    - no pin sent: {"pin_required": true}, not counted;
--    - wrong pin: {"pin_required": true, "wrong": true}, counted; every 5th
--      wrong try in a row also locks: 1 minute, doubling each 5 more (2, 4,
--      8 ...), at most 1 day, and adds "locked_until";
--    - right pin: the tree as before; the count goes back to 0.
--    It writes the count, so it is volatile now (PostgREST calls it by POST).

alter table christmas_tree.trees
  add column pin_hash         text,
  add column pin_failed_count integer not null default 0
             constraint trees_pin_failed_count_check check (pin_failed_count >= 0),
  add column pin_locked_until timestamptz,
  add column has_pin          boolean generated always as (pin_hash is not null) stored;

revoke select on christmas_tree.trees from authenticated;
grant select (id, owner_id, slug, name, style, created_at, deleted_at, has_pin)
  on christmas_tree.trees to authenticated;

create function christmas_tree.set_tree_pin(tree_id uuid, pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if set_tree_pin.pin is not null and set_tree_pin.pin !~ '^[0-9]{4}$' then
    raise exception 'invalid_pin' using errcode = 'P0001';
  end if;

  update christmas_tree.trees t
     set pin_hash = case when set_tree_pin.pin is null then null
                         else extensions.crypt(set_tree_pin.pin, extensions.gen_salt('bf')) end,
         pin_failed_count = 0,
         pin_locked_until = null
   where t.id = set_tree_pin.tree_id
     and t.owner_id = auth.uid();

  -- Not the caller's (or no such tree, or no caller): same answer either way.
  if not found then
    raise exception 'tree_not_found' using errcode = 'P0001';
  end if;
end;
$$;

drop function christmas_tree.get_tree(text);

create function christmas_tree.get_tree(slug text, pin text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  t     record;
  fails integer;
  until timestamptz;
begin
  select tr.id, tr.style, tr.deleted_at, tr.pin_hash, tr.pin_failed_count, tr.pin_locked_until
    into t
    from christmas_tree.trees tr
   where tr.slug = get_tree.slug;

  if not found then
    return null;
  end if;

  if t.deleted_at is not null then
    return jsonb_build_object('collapsed', true);
  end if;

  if t.pin_hash is not null then
    if t.pin_locked_until > now() then
      return jsonb_build_object('pin_required', true, 'locked_until', t.pin_locked_until);
    end if;

    if get_tree.pin is null then
      return jsonb_build_object('pin_required', true);
    end if;

    -- Read again under a row lock: tries at the same moment are counted one by one.
    select tr.pin_hash, tr.pin_failed_count, tr.pin_locked_until
      into t.pin_hash, t.pin_failed_count, t.pin_locked_until
      from christmas_tree.trees tr
     where tr.id = t.id
       for update;

    if t.pin_locked_until > now() then
      return jsonb_build_object('pin_required', true, 'locked_until', t.pin_locked_until);
    end if;

    if t.pin_hash is not null then
      if extensions.crypt(get_tree.pin, t.pin_hash) = t.pin_hash then
        if t.pin_failed_count <> 0 or t.pin_locked_until is not null then
          update christmas_tree.trees tr
             set pin_failed_count = 0, pin_locked_until = null
           where tr.id = t.id;
        end if;
      else
        fails := t.pin_failed_count + 1;
        if fails % 5 = 0 then
          until := now() + interval '1 minute' * least(power(2, least(fails / 5 - 1, 20)), 1440);
        end if;
        update christmas_tree.trees tr
           set pin_failed_count = fails,
               pin_locked_until = coalesce(until, tr.pin_locked_until)
         where tr.id = t.id;
        return jsonb_build_object('pin_required', true, 'wrong', true)
               || case when until is null then '{}'::jsonb
                       else jsonb_build_object('locked_until', until) end;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'style', t.style,
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'thumb_path', p.thumb_path,
               'full_path',  p.full_path,
               'caption',    p.caption,
               'signed_by',  p.signed_by,
               'position',   p.position)
             order by p.position)
        from christmas_tree.photos p
       where p.tree_id = t.id), '[]'::jsonb));
end;
$$;

revoke execute on function christmas_tree.get_tree(text, text) from public, anon, authenticated;
revoke execute on function christmas_tree.set_tree_pin(uuid, text) from public, anon, authenticated;
grant execute on function christmas_tree.get_tree(text, text) to anon, authenticated, service_role;
grant execute on function christmas_tree.set_tree_pin(uuid, text) to authenticated;

notify pgrst, 'reload schema';
