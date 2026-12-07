-- get_tree: a GET cannot test a PIN, and a right PIN keeps the count.
--
-- 1. PostgREST runs a GET in a read-only transaction. There a wrong PIN's
--    count update failed with an error and rolled back, while a right PIN
--    returned the tree: the error told right from wrong, uncounted, so the
--    10 000 PINs could be tried by GET without a lock. Now, for a tree with a
--    PIN, a read-only transaction gets {"pin_required": true} before the PIN
--    is looked at, whatever was sent. The site calls get_tree by POST.
-- 2. A right PIN only lifts a lock that has run out (pin_locked_until back to
--    null); pin_failed_count stays. Before, a visitor who knew the PIN reset
--    the count, so someone guessing went back to the 1-minute lock. Only the
--    owner's set_tree_pin starts the count over.
-- Same signature, same grants.

create or replace function christmas_tree.get_tree(slug text, pin text default null)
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
    -- A GET: a wrong try could not be counted, so no try is checked at all.
    if current_setting('transaction_read_only') = 'on' then
      return jsonb_build_object('pin_required', true);
    end if;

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
        -- The count stays: only the owner's set_tree_pin starts it over.
        if t.pin_locked_until is not null then
          update christmas_tree.trees tr
             set pin_locked_until = null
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

notify pgrst, 'reload schema';
