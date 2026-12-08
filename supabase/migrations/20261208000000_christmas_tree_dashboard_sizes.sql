-- Dashboard sizes: one row of database size and total Storage size.
--
-- The dashboard's capacity section needs the database's and the Storage
-- bucket's sizes, neither of which is readable through the Data API as a
-- plain select. `dashboard_sizes` is a security-definer function, callable
-- by `service_role` only (the dashboard's server-side loader, never a
-- browser): `pg_database_size` needs no scan and `storage.objects.metadata`
-- already carries each object's size, so the Storage total is a sum over it,
-- not a call out to the Storage API.
create or replace function christmas_tree.dashboard_sizes()
returns table (db_bytes bigint, storage_bytes bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    pg_database_size(current_database()),
    coalesce((select sum((o.metadata->>'size')::bigint) from storage.objects o), 0);
$$;

revoke all on function christmas_tree.dashboard_sizes() from public, anon, authenticated;
grant execute on function christmas_tree.dashboard_sizes() to service_role;
