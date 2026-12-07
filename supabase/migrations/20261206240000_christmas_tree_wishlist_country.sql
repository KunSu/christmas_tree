-- The wish list also asks for a country, so we know where to open next.
--
-- 1. wishlist.country: two capital letters (an ISO 3166-1 alpha-2 code; the
--    site's list of names is in the code). Null stays allowed for the rows
--    that joined before this column existed.
-- 2. join_wishlist(first_name, last_name, email, country) replaces the
--    3-argument version, which is dropped: a new submission must carry a
--    country (a null one is refused with country_required, a malformed one
--    with 23514 and wishlist_country_check). As before an email that is
--    already on the list changes nothing and reports nothing.

alter table christmas_tree.wishlist
  add column country text
  constraint wishlist_country_check check (country ~ '^[A-Z]{2}$');

drop function christmas_tree.join_wishlist(text, text, text);

create function christmas_tree.join_wishlist(first_name text, last_name text, email text, country text)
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

  insert into christmas_tree.wishlist (first_name, last_name, email, country)
  values (btrim(join_wishlist.first_name), btrim(join_wishlist.last_name), btrim(join_wishlist.email), btrim(join_wishlist.country))
  on conflict (lower(email)) do nothing;
end;
$$;

revoke execute on function christmas_tree.join_wishlist(text, text, text, text) from public, anon, authenticated;
grant execute on function christmas_tree.join_wishlist(text, text, text, text) to anon, authenticated, service_role;
