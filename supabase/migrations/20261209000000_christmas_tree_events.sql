-- Events: the site records its own visits, clicks and results.
--
-- `events` holds every Event, `events_turned_away` counts the Events the
-- limits refused (per Los Angeles day and per reason), `events_rate` counts
-- Events per fixed one-minute window (key: a Visitor ID, or '*' for the whole
-- site; rows a few minutes old are deleted as it goes, and nothing in it links
-- a visitor to a Tree) and per Los Angeles day for the whole site (key '*day',
-- window_start the day's start; deleted after 2 days). RLS is on with no
-- policy and no role has a grant on any of the three, so the Data API cannot
-- read or write them.
--
-- `log_event(p_events, p_context)` is the one way in, callable by
-- service_role only (the site's endpoint, the sign-in callback, the cron
-- route). It knows all 19 Event names and the properties of each; unknown
-- names are dropped, and so are unknown property keys and values that do not
-- match (the Event itself is kept). Browser names are accepted only with
-- source 'browser', server names only with 'server'; the 4 names the database
-- triggers write never go through it. Per call, the whole batch (at most 50
-- items) is in or out: first the site-wide limits (5 000 Events a minute and
-- 200 000 a Los Angeles day, every source) answer `server_busy`, then the
-- per-visitor one (120 a minute, browser Events with a Visitor ID only)
-- answers `too_frequent`, each with `retry_after`: the seconds to the end of
-- the minute, or for the daily cap to the next Los Angeles midnight, at most
-- an hour. The Events the database triggers write are outside every limit.
-- The `accepted` count does not depend on whether a slug names a Tree; a
-- batch's repeats of one slug (same Tree Event name and PIN result) count
-- and are looked up once.
--
-- Two extension points, replaced by later migrations with the same
-- signature instead of editing log_event: `_event_tree_fields` turns a
-- slug into the Tree id, the per-Tree visitor stand-in and the by-Owner flag
-- (here it always answers nulls, so Tree Events are answered like any other
-- and stored nowhere; the slug is never stored), and `_event_after_sign_in`
-- runs after a successful sign-in is stored (a no-op here).

create table christmas_tree.events (
  id           bigint generated always as identity primary key,
  name         text not null constraint events_name_check check (name in (
                 'page_view', 'click_sign_in', 'click_open_demo', 'click_make_own', 'wishlist_open',
                 'wishlist_result', 'photo_upload', 'copy_link', 'scene_start', 'scene_load', 'tree_view',
                 'pin_result', 'auth_result', 'cron_run', 'server_error', 'tree_created', 'photo_added',
                 'tree_deleted', 'tree_restored')),
  ts           timestamptz not null default now(),
  source       text not null constraint events_source_check check (source in ('browser', 'server', 'db')),
  visitor_id   uuid,
  user_id      uuid,  -- no foreign key: Events outlive accounts
  tree_id      uuid,  -- no foreign key: Trees are hard-deleted
  tree_visitor text,
  by_owner     boolean,
  props        jsonb not null default '{}' constraint events_props_check check (jsonb_typeof(props) = 'object'),
  env          text,
  domain_kind  text constraint events_domain_kind_check check (domain_kind in ('main', 'dedicated')),
  device       text constraint events_device_check check (device in ('mobile', 'desktop')),
  is_bot       boolean not null default false,
  is_test      boolean not null default false,
  is_internal  boolean not null default false
);

-- The Dashboard's per-name summary, and a visitor's own Events (its first
-- sign-in click, the backfills at sign-in).
create index events_name_ts_idx on christmas_tree.events (name, ts);
create index events_visitor_id_idx on christmas_tree.events (visitor_id, name, ts) where visitor_id is not null;
-- Whether an account has signed in before (is_new_user).
create index events_auth_user_idx on christmas_tree.events (user_id) where name = 'auth_result';

create table christmas_tree.events_turned_away (
  day    date not null,  -- America/Los_Angeles
  reason text not null constraint events_turned_away_reason_check check (reason in ('server_busy', 'too_frequent')),
  count  bigint not null default 0,
  primary key (day, reason)
);

create table christmas_tree.events_rate (
  key          text not null,  -- a Visitor ID, '*' for the whole site, '*day' for the whole site's day
  window_start timestamptz not null,
  count        integer not null,
  primary key (key, window_start)
);
create index events_rate_window_start_idx on christmas_tree.events_rate (window_start);

alter table christmas_tree.events enable row level security;
alter table christmas_tree.events_turned_away enable row level security;
alter table christmas_tree.events_rate enable row level security;
revoke all on christmas_tree.events, christmas_tree.events_turned_away, christmas_tree.events_rate
  from public, anon, authenticated;

-- Extension point: a Tree Event's slug to its Tree. A null tree_id means the
-- Event is not stored (the caller's answer stays the same). Ticket 05
-- replaces it.
create or replace function christmas_tree._event_tree_fields(
  p_slug text, p_visitor_id uuid, p_user_id uuid,
  out tree_id uuid, out tree_visitor text, out by_owner boolean)
language sql
security definer
set search_path = ''
as $$
  select null::uuid, null::text, null::boolean;
$$;

-- Extension point: runs after a successful sign-in is stored. Tickets 04 and
-- 05 replace it with the backfills.
create or replace function christmas_tree._event_after_sign_in(p_visitor_id uuid, p_user_id uuid, p_is_internal boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  null;
end;
$$;

create or replace function christmas_tree.log_event(p_events jsonb, p_context jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_uuid     constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  c_browser  constant text[] := array['page_view', 'click_sign_in', 'click_open_demo', 'click_make_own',
    'wishlist_open', 'wishlist_result', 'photo_upload', 'copy_link', 'scene_start', 'scene_load',
    'tree_view', 'pin_result'];
  c_server   constant text[] := array['auth_result', 'cron_run', 'server_error'];
  -- tree_created, photo_added, tree_deleted, tree_restored: written by triggers only.
  v_source   text := p_context->>'source';
  v_visitor  uuid;
  v_user     uuid;
  v_env      text;
  v_domain   text;
  v_device   text;
  v_bot      boolean := coalesce(p_context->'is_bot' = 'true'::jsonb, false);
  v_internal boolean := coalesce(p_context->'is_internal' = 'true'::jsonb, false);
  v_test     boolean := coalesce(p_context->'is_test' = 'true'::jsonb, false);
  v_window   timestamptz := date_trunc('minute', now());
  -- Today in Los Angeles: when it began and when it ends.
  v_day      timestamptz := date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';
  v_next_day timestamptz := (date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day')
                              at time zone 'America/Los_Angeles';
  v_retry_at timestamptz;
  v_n        integer;
  v_fresh    boolean;
  v_reason   text;
  v_accepted integer := 0;
  v_item     jsonb;
  v_name     text;
  v_props    jsonb;
  v_slug     text;
  v_seen     text[] := '{}';
  v_seen_key text;
  v_ts       timestamptz;
  v_row_vid  uuid;
  v_row_user uuid;
  v_tree_id  uuid;
  v_tree_vis text;
  v_by_owner boolean;
begin
  if v_source is null or v_source not in ('browser', 'server') then
    raise exception 'invalid_source' using errcode = 'P0001';
  end if;

  if p_context->>'visitor_id' ~ c_uuid then v_visitor := (p_context->>'visitor_id')::uuid; end if;
  if p_context->>'user_id' ~ c_uuid then v_user := (p_context->>'user_id')::uuid; end if;
  if p_context->>'env' ~ '^[a-z0-9_-]{1,20}$' then v_env := p_context->>'env'; end if;
  if p_context->>'domain_kind' in ('main', 'dedicated') then v_domain := p_context->>'domain_kind'; end if;
  if p_context->>'device' in ('mobile', 'desktop') then v_device := p_context->>'device'; end if;

  if jsonb_typeof(p_events) is distinct from 'array' then
    return jsonb_build_object('ok', true, 'accepted', 0);
  end if;
  v_n := least(jsonb_array_length(p_events), 50);
  if v_n = 0 then
    return jsonb_build_object('ok', true, 'accepted', 0);
  end if;

  -- Limits: fixed one-minute windows plus one Los Angeles day, the whole
  -- batch in or out. Each conditional upsert counts and checks in one step,
  -- so concurrent calls cannot all pass the same count; a batch turned away
  -- by a later check gives back what the earlier ones counted.
  insert into christmas_tree.events_rate as r (key, window_start, count)
  values ('*', v_window, v_n)
  on conflict (key, window_start) do update set count = r.count + excluded.count
    where r.count + excluded.count <= 5000
  returning r.xmax = 0 into v_fresh;
  if not found then
    v_reason := 'server_busy';
    v_retry_at := v_window + interval '1 minute';
  else
    if v_fresh then  -- first call of the minute: drop old windows, and daily counters after 2 days
      delete from christmas_tree.events_rate
       where (key <> '*day' and window_start < v_window - interval '2 minutes')
          or (key = '*day' and window_start < now() - interval '2 days');
    end if;
    insert into christmas_tree.events_rate as r (key, window_start, count)
    values ('*day', v_day, v_n)
    on conflict (key, window_start) do update set count = r.count + excluded.count
      where r.count + excluded.count <= 200000;
    if not found then
      v_reason := 'server_busy';
      v_retry_at := least(v_next_day, now() + interval '1 hour');
      update christmas_tree.events_rate set count = count - v_n where key = '*' and window_start = v_window;
    elsif v_source = 'browser' and v_visitor is not null then
      insert into christmas_tree.events_rate as r (key, window_start, count)
      values (v_visitor::text, v_window, v_n)
      on conflict (key, window_start) do update set count = r.count + excluded.count
        where r.count + excluded.count <= 120;
      if not found then
        v_reason := 'too_frequent';
        v_retry_at := v_window + interval '1 minute';
        update christmas_tree.events_rate set count = count - v_n
         where (key = '*' and window_start = v_window) or (key = '*day' and window_start = v_day);
      end if;
    end if;
  end if;

  if v_reason is not null then
    insert into christmas_tree.events_turned_away as t (day, reason, count)
    values ((now() at time zone 'America/Los_Angeles')::date, v_reason, v_n)
    on conflict (day, reason) do update set count = t.count + excluded.count;
    return jsonb_build_object('ok', false, 'reason', v_reason,
      'retry_after', greatest(1, ceil(extract(epoch from v_retry_at - now())))::integer);
  end if;

  for v_item in
    select e.value from jsonb_array_elements(p_events) with ordinality as e(value, i) where e.i <= 50 order by e.i
  loop
    v_name := case when jsonb_typeof(v_item->'name') = 'string' then v_item->>'name' end;
    if v_name is null
       or not (v_name = any (case v_source when 'browser' then c_browser else c_server end)) then
      continue;
    end if;

    -- Keep only the known keys of this name, with a value that matches.
    select coalesce(jsonb_object_agg(p.key, p.value), '{}') into v_props
      from jsonb_each(case when jsonb_typeof(v_item->'props') = 'object' then v_item->'props' else '{}' end) p
      join (values
        ('page_view',       'page',         'enum', array['landing', 'demo', 'tree', 'start', 'owner', 'trees', 'not_found', 'deleted']),
        ('page_view',       'signed_in',    'bool', null),
        ('page_view',       'from',         'enum', array['landing']),
        ('click_sign_in',   'placement',    'enum', array['hero', 'footer']),
        ('click_open_demo', 'signed_in',    'bool', null),
        ('click_make_own',  'page',         'enum', array['demo', 'not_found', 'deleted']),
        ('wishlist_result', 'result',       'enum', array['ok', 'busy', 'full', 'failed']),
        ('photo_upload',    'result',       'enum', array['ok', 'failed']),
        ('photo_upload',    'stage',        'enum', array['prepare', 'upload', 'insert']),
        ('photo_upload',    'error_code',   'text', array['^[A-Za-z0-9_.:-]{1,40}$']),
        ('scene_start',     'page',         'enum', array['landing', 'demo', 'tree', 'owner']),
        ('scene_start',     'attempt_id',   'text', array[c_uuid]),
        ('scene_load',      'page',         'enum', array['landing', 'demo', 'tree', 'owner']),
        ('scene_load',      'attempt_id',   'text', array[c_uuid]),
        ('scene_load',      'result',       'enum', array['ok', 'unsupported', 'not_ready_15s']),
        ('scene_load',      'ms',           'int',  array['0', '600000']),
        ('pin_result',      'result',       'enum', array['shown', 'ok', 'wrong', 'locked']),
        ('auth_result',     'result',       'enum', array['ok', 'failed']),
        ('cron_run',        'awake_ok',     'bool', null),
        ('cron_run',        'purged',       'int',  array['0', '2147483647']),
        ('cron_run',        'purge_failed', 'int',  array['0', '2147483647']),
        ('server_error',    'route',        'enum', array['/', '/auth/callback', '/start', '/t/[slug]']),
        ('server_error',    'error_type',   'text', array['^[A-Za-z][A-Za-z0-9_]{0,39}$'])
      ) as s(name, key, kind, arg) on s.name = v_name and s.key = p.key
     where case s.kind
             when 'enum' then jsonb_typeof(p.value) = 'string' and p.value #>> '{}' = any (s.arg)
             when 'bool' then jsonb_typeof(p.value) = 'boolean'
             when 'text' then jsonb_typeof(p.value) = 'string' and p.value #>> '{}' ~ s.arg[1]
             when 'int'  then case when jsonb_typeof(p.value) <> 'number' then false
                                   else p.value::numeric = trunc(p.value::numeric)
                                    and p.value::numeric between s.arg[1]::numeric and s.arg[2]::numeric end
             else false
           end;

    -- A slug is looked up at most once per batch for each Tree Event (and
    -- PIN result), so repeating one candidate slug cannot add up the time a
    -- known one takes; later repeats are skipped and not counted, the same
    -- for known and unknown slugs.
    if v_name in ('tree_view', 'pin_result') then
      v_seen_key := v_name || '|' || coalesce(v_props->>'result', '') || '|' || coalesce(v_item->>'slug', '');
      if v_seen_key = any (v_seen) then
        continue;
      end if;
      v_seen := v_seen || v_seen_key;
    end if;
    v_accepted := v_accepted + 1;

    v_ts := now();
    v_row_vid := case when v_source = 'browser' then v_visitor end;
    v_row_user := null;
    v_tree_id := null;
    v_tree_vis := null;
    v_by_owner := null;

    case v_name
      when 'page_view' then
        if v_props->>'page' in ('owner', 'trees') then v_row_user := v_user; end if;
        -- Its exact time and Visitor ID could be lined up with that Tree's
        -- hour-cut tree_view, so a tree page view does not keep the Visitor
        -- ID (as the scene Events of the tree page).
        if v_props->>'page' = 'tree' then v_row_vid := null; end if;
      when 'photo_upload' then
        v_row_user := v_user;
      when 'copy_link' then
        v_row_user := v_user;
        if jsonb_typeof(v_item->'tree_id') = 'string' and v_item->>'tree_id' ~ c_uuid then
          v_tree_id := (v_item->>'tree_id')::uuid;
        end if;
      when 'scene_start', 'scene_load' then
        if v_props->>'page' = 'tree' then v_row_vid := null; end if;
      when 'tree_view', 'pin_result' then
        v_slug := case when jsonb_typeof(v_item->'slug') = 'string' and length(v_item->>'slug') <= 100
                       then v_item->>'slug' end;
        select f.tree_id, f.tree_visitor, f.by_owner into v_tree_id, v_tree_vis, v_by_owner
          from christmas_tree._event_tree_fields(v_slug, v_visitor, v_user) f;
        if v_tree_id is null then
          continue;  -- answered like a stored one
        end if;
        v_row_vid := null;
        v_ts := date_trunc('hour', now());
      when 'auth_result' then
        v_row_vid := v_visitor;
        v_row_user := v_user;
        -- A new account: created after this browser's first stored sign-in
        -- click, and never signed in successfully before (so signing in again
        -- on the same browser is not a new account a second time).
        v_props := v_props || jsonb_build_object('is_new_user', coalesce(
          (select u.created_at > (select min(e.ts) from christmas_tree.events e
                                   where e.visitor_id = v_visitor and e.name = 'click_sign_in')
                  and not exists (select 1 from christmas_tree.events e
                                   where e.name = 'auth_result' and e.user_id = v_user and e.props->>'result' = 'ok')
             from auth.users u where u.id = v_user), false));
      else
        null;
    end case;

    insert into christmas_tree.events
      (name, ts, source, visitor_id, user_id, tree_id, tree_visitor, by_owner, props,
       env, domain_kind, device, is_bot, is_test, is_internal)
    values
      (v_name, v_ts, v_source, v_row_vid, v_row_user, v_tree_id, v_tree_vis, v_by_owner, v_props,
       v_env, v_domain, v_device, v_bot, v_test, v_internal);

    if v_name = 'auth_result' and v_props->>'result' = 'ok' then
      perform christmas_tree._event_after_sign_in(v_visitor, v_user, v_internal);
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'accepted', v_accepted);
end;
$$;

revoke all on function christmas_tree.log_event(jsonb, jsonb) from public, anon, authenticated;
revoke all on function christmas_tree._event_tree_fields(text, uuid, uuid) from public, anon, authenticated;
revoke all on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function christmas_tree.log_event(jsonb, jsonb) to service_role;
grant execute on function christmas_tree._event_tree_fields(text, uuid, uuid) to service_role;
grant execute on function christmas_tree._event_after_sign_in(uuid, uuid, boolean) to service_role;
