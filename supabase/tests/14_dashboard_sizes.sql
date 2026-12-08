-- dashboard_sizes: only service_role may call it, and it answers one row of
-- non-negative sizes.
begin;
\ir _helpers.psql

:as_anon
select tests.throws('anon cannot call dashboard_sizes',
  $$select * from christmas_tree.dashboard_sizes()$$, 'permission denied');

:as_a
select tests.throws('authenticated cannot call dashboard_sizes',
  $$select * from christmas_tree.dashboard_sizes()$$, 'permission denied');

:as_service
select tests.ok('service_role gets one row of non-negative sizes',
  (select count(*) = 1 and bool_and(db_bytes >= 0 and storage_bytes >= 0)
     from christmas_tree.dashboard_sizes()));

\ir _report.psql
