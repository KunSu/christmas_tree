-- A wish list for people outside the US, where the site is not open yet.
--
-- 1. christmas_tree.wishlist keeps a first name, a last name and an email
--    (unique ignoring case). Row level security is on with no policy, and
--    anon and authenticated have no privilege on the table: nobody reads,
--    updates or deletes through the Data API. Only service_role (the secret
--    key, server side and tests) has access, to send the one "we are open in
--    your region" mail and to remove a row on request.
-- 2. join_wishlist(first_name, last_name, email) is the only way in. It runs
--    as its owner (security definer), trims the three values and inserts.
--    An email that is already there is not an error and is not reported:
--    the answer is the same, so nobody can find out who is on the list.
--    The table's checks (names 1-50 characters, email of a sane shape and at
--    most 254 characters) reject bad input with SQLSTATE 23514 and the
--    constraint name.

create table christmas_tree.wishlist (
  id         uuid primary key default gen_random_uuid(),
  first_name text not null
             constraint wishlist_first_name_check check (char_length(first_name) between 1 and 50 and first_name !~ '[[:cntrl:]]'),
  last_name  text not null
             constraint wishlist_last_name_check check (char_length(last_name) between 1 and 50 and last_name !~ '[[:cntrl:]]'),
  email      text not null
             constraint wishlist_email_check check (char_length(email) <= 254 and email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+\.[^@[:space:][:cntrl:].]+$'),
  created_at timestamptz not null default now()
);

create unique index wishlist_email_lower_key on christmas_tree.wishlist (lower(email));

alter table christmas_tree.wishlist enable row level security;
revoke all on christmas_tree.wishlist from public, anon, authenticated;
grant select, delete on christmas_tree.wishlist to service_role;

create function christmas_tree.join_wishlist(first_name text, last_name text, email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into christmas_tree.wishlist (first_name, last_name, email)
  values (btrim(join_wishlist.first_name), btrim(join_wishlist.last_name), btrim(join_wishlist.email))
  on conflict (lower(email)) do nothing;
end;
$$;

revoke execute on function christmas_tree.join_wishlist(text, text, text) from public, anon, authenticated;
grant execute on function christmas_tree.join_wishlist(text, text, text) to anon, authenticated, service_role;
