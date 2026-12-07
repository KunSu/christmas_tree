-- join_wishlist (20261206220000) failed on every call with 'column reference
-- "email" is ambiguous': in `on conflict (lower(email))` the parameter `email`
-- and the table column of the same name are both in scope, and an index
-- inference expression cannot be qualified. `#variable_conflict use_column`
-- makes a bare name mean the column; the parameters are always written as
-- join_wishlist.<name>. Same signature, same grants.

create or replace function christmas_tree.join_wishlist(first_name text, last_name text, email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  insert into christmas_tree.wishlist (first_name, last_name, email)
  values (btrim(join_wishlist.first_name), btrim(join_wishlist.last_name), btrim(join_wishlist.email))
  on conflict (lower(email)) do nothing;
end;
$$;
