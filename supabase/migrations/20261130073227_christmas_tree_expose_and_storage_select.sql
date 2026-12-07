-- 1. Expose christmas_tree to the Data API.
--
-- Done through PostgREST's in-database config because the Management API
-- token was not reachable from the migration session. In-database config
-- overrides the dashboard's "Exposed schemas" setting, so if that setting is
-- later changed, keep this list in sync (or `reset pgrst.db_schemas`).
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, christmas_tree';
notify pgrst, 'reload config';

-- 2. Let a tree's owner see that tree's objects.
--
-- Storage's remove() runs `DELETE ... WHERE name IN (...)`, and Postgres
-- applies SELECT policies to any DELETE whose WHERE reads columns. Without
-- this policy the delete policy matches nothing and owners could never free
-- their files. Visitors still get no SELECT policy: they cannot list folders
-- and read only through public URLs.
create policy christmas_tree_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'christmas-tree'
    and exists (select 1 from christmas_tree.trees t
                 where t.id::text = (storage.foldername(objects.name))[1]
                   and t.owner_id = (select auth.uid()))
  );
