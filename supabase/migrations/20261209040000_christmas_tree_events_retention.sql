-- Retention: Events are kept 400 days (the privacy page says so; the
-- Dashboard's longest trend is 365 days). The daily job
-- (src/app/api/cron/keepalive/route.ts) calls purge_old_events with the
-- secret key after it records its own run:
--   events              ts older than 400 days
--   events_turned_away  days older than 400 days (America/Los_Angeles)
--   events_rate         windows log_event no longer counts (minutes older
--                       than 2 minutes, daily counters older than 2 days;
--                       log_event itself drops them only on the first call
--                       of a minute, so a quiet site keeps some)
-- It answers how many rows each lost. Only service_role may call it.

-- Retention deletes by time alone; the (name, ts) index does not serve that.
-- Events arrive roughly in time order, so a BRIN index is enough and costs
-- next to nothing on insert.
create index events_ts_brin_idx on christmas_tree.events using brin (ts);

create or replace function christmas_tree.purge_old_events()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_events      bigint;
  v_turned_away bigint;
  v_rate        bigint;
begin
  delete from christmas_tree.events where ts < now() - interval '400 days';
  get diagnostics v_events = row_count;

  delete from christmas_tree.events_turned_away
    where day < (now() at time zone 'America/Los_Angeles')::date - 400;
  get diagnostics v_turned_away = row_count;

  delete from christmas_tree.events_rate
   where (key <> '*day' and window_start < date_trunc('minute', now()) - interval '2 minutes')
      or (key = '*day' and window_start < now() - interval '2 days');
  get diagnostics v_rate = row_count;

  return jsonb_build_object('events', v_events, 'turned_away', v_turned_away, 'rate', v_rate);
end $$;

revoke all on function christmas_tree.purge_old_events() from public, anon, authenticated;
grant execute on function christmas_tree.purge_old_events() to service_role;
