-- Events summary: the Dashboard's "记录接入" screen reads this one function to
-- see whether recording works, right after launch.
--
-- `events_summary()` is a security-definer function, callable by
-- service_role only (the Dashboard's server-side loader, never a browser).
-- It answers, in one jsonb document:
--   - `by_name`: all 19 Event names (even the ones with no rows yet), each
--     with its count in the last 7 days and the time of its last one ever
--     (within the 400 days kept), so a name quiet for a week still shows
--     when it last arrived. The
--     site owner's own testing and the automated tests' Events (is_test) and
--     anything that looked like a bot (is_bot) are left out of both, so a
--     name only shows "已接入" once a real visitor triggered it; whether an
--     Event is internal is decided later, when the Dashboard reads it (PR 4),
--     so internal traffic is not filtered here.
--   - `turned_away`: the last 30 Los Angeles days of `events_turned_away`,
--     already grouped by day and reason.
--   - `events_bytes`: the Events table's on-disk size, for the capacity row.
create or replace function christmas_tree.events_summary()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'by_name', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'name', n.name,
               'count_7d', coalesce(c.count_7d, 0),
               'last_at', c.last_at
             ) order by n.name), '[]'::jsonb)
        from (values
          ('page_view'), ('click_sign_in'), ('click_open_demo'), ('click_make_own'), ('wishlist_open'),
          ('wishlist_result'), ('photo_upload'), ('copy_link'), ('scene_start'), ('scene_load'), ('tree_view'),
          ('pin_result'), ('auth_result'), ('cron_run'), ('server_error'), ('tree_created'), ('photo_added'),
          ('tree_deleted'), ('tree_restored')
        ) as n(name)
        -- Per name, so both read the (name, ts) index: the week's rows, and
        -- the newest row walking back from the end.
        cross join lateral (
          select (select count(*) from christmas_tree.events e
                   where e.name = n.name and e.ts >= now() - interval '7 days' and not e.is_test and not e.is_bot) as count_7d,
                 (select max(e.ts) from christmas_tree.events e
                   where e.name = n.name and not e.is_test and not e.is_bot) as last_at
        ) c
    ),
    'turned_away', (
      select coalesce(jsonb_agg(jsonb_build_object('day', day, 'reason', reason, 'count', count) order by day, reason), '[]'::jsonb)
        from christmas_tree.events_turned_away
       where day >= (now() at time zone 'America/Los_Angeles')::date - 29
    ),
    'events_bytes', pg_total_relation_size('christmas_tree.events')
  );
$$;

revoke all on function christmas_tree.events_summary() from public, anon, authenticated;
grant execute on function christmas_tree.events_summary() to service_role;
