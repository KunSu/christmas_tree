-- join_wishlist is throttled for the whole site, in the database.
--
-- Anyone can call it with the publishable key, so before this one script
-- could fill the table without end. Now, before it writes anything:
-- - 20 rows created in the last minute already: wishlist_busy;
-- - 10 000 rows in all: wishlist_full.
-- Both come back as P0001; the form says "Please try again in a minute" for
-- either. A repeated email is refused the same way as a new one, so the
-- answer still never shows who is on the list. One join at a time (a
-- transaction lock), so a burst cannot all pass the same count. The index on
-- created_at keeps the minute's count cheap. Same signature, same grants.

create index wishlist_created_at_idx on christmas_tree.wishlist (created_at);

create or replace function christmas_tree.join_wishlist(first_name text, last_name text, email text, country text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if join_wishlist.country is null then
    raise exception 'country_required' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('christmas_tree.join_wishlist', 0));

  if (select count(*) from christmas_tree.wishlist w where w.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'wishlist_busy' using errcode = 'P0001';
  end if;

  if (select count(*) from christmas_tree.wishlist) >= 10000 then
    raise exception 'wishlist_full' using errcode = 'P0001';
  end if;

  insert into christmas_tree.wishlist (first_name, last_name, email, country)
  values (btrim(join_wishlist.first_name), btrim(join_wishlist.last_name), btrim(join_wishlist.email), btrim(join_wishlist.country))
  on conflict (lower(email)) do nothing;
end;
$$;
