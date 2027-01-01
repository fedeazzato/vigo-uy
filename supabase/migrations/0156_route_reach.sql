-- «¿Llego a…?» from the car (specs/route-reach.md, #302): what the Edge Function `route-reach` keeps and the limits it obeys.
-- Service-role only: RLS on, no policies, no client privileges, functions executable by service_role alone.
--   route_reach_places    towns found (or not) on OpenStreetMap's geocoder, so that it is asked once. The key is a keyed hash of the
--                         text; the payload is public towns. No person, no car, no position, no road.
--   route_reach_counters  requests per client (a keyed hash of the address, one day at most) and per map service.
--   route_reach_services  when each map service may be asked again.
-- Apply with `npx supabase db push`, before deploying the function.

-- 1. Tables -------------------------------------------------------------------------

create table public.route_reach_places (
  place_key text primary key check (place_key ~ '^[0-9a-f]{32}$'),
  -- [{name, region, country, lat, lng}], best first; [] = there is no such town.
  places jsonb not null check (jsonb_typeof(places) = 'array' and jsonb_array_length(places) <= 5 and octet_length(places::text) <= 4000),
  expires_at timestamptz not null
);

create index route_reach_places_expires_idx on public.route_reach_places (expires_at);

create table public.route_reach_counters (
  bucket text not null check (char_length(bucket) between 1 and 60),
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (bucket, window_start)
);

create index route_reach_counters_window_idx on public.route_reach_counters (window_start);

create table public.route_reach_services (
  service text primary key check (service in ('nominatim', 'fossgis', 'osrm')),
  next_at timestamptz not null default '-infinity',
  blocked_until timestamptz not null default '-infinity'
);

insert into public.route_reach_services (service) values ('nominatim'), ('fossgis'), ('osrm');

alter table public.route_reach_places enable row level security;
alter table public.route_reach_counters enable row level security;
alter table public.route_reach_services enable row level security;

-- Supabase's default privileges grant ALL on new public tables to anon and authenticated: take them back.
revoke all on public.route_reach_places from anon, authenticated;
revoke all on public.route_reach_counters from anon, authenticated;
revoke all on public.route_reach_services from anon, authenticated;

-- 2. Begin: the limit per client, and the town if it is known already ------------------
-- {"error": "rate_limited", "retry_after": s} | {"places": [...] | null}. p_place null = only the limit.

create function public.route_reach_begin(p_client text, p_place text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  req_limit constant integer := 20;  -- per client per 10 minutes
  v_window timestamptz := to_timestamp(floor(extract(epoch from now()) / 600) * 600);
  v_hits integer;
  v_places jsonb;
begin
  if p_client is null or p_client !~ '^[0-9a-f]{32}$' then
    raise exception 'route_reach_begin: invalid client';
  end if;
  if p_place is not null and p_place !~ '^[0-9a-f]{32}$' then
    raise exception 'route_reach_begin: invalid place';
  end if;

  delete from public.route_reach_counters c where c.window_start < now() - interval '1 day';
  delete from public.route_reach_places p where p.expires_at <= now();

  insert into public.route_reach_counters as c (bucket, window_start, hits)
  values ('req:' || p_client, v_window, 1)
  on conflict (bucket, window_start) do update set hits = c.hits + 1
  returning c.hits into v_hits;
  if v_hits > req_limit then
    return jsonb_build_object(
      'error', 'rate_limited',
      'retry_after', greatest(1, ceil(extract(epoch from (v_window + interval '10 minutes' - now())))::integer)
    );
  end if;

  if p_place is not null then
    select p.places into v_places from public.route_reach_places p where p.place_key = p_place;
  end if;
  return jsonb_build_object('places', v_places);
end;
$$;

-- 3. A turn with a map service -------------------------------------------------------------
-- The wait in milliseconds before the request may go out, or null: not now (blocked, over a limit, or too long a queue).
-- One queue for everybody, as the services' rules count the whole application:
--   nominatim  1 a second at most     (https://operations.osmfoundation.org/policies/nominatim/)
--   fossgis    10 a minute on average (https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/)
--   osrm       no figure, best effort; 1 a second here

create function public.route_reach_turn(p_service text)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_wait constant interval := interval '2500 milliseconds';
  day_limit constant integer := 1000;
  minute_limit constant integer := 10;
  v_gap constant interval := interval '1100 milliseconds';
  v_now timestamptz;
  v_at timestamptz;
  v_row public.route_reach_services%rowtype;
  v_used integer;
begin
  -- The row lock is the queue: the time is read after it is ours.
  select * into v_row from public.route_reach_services s where s.service = p_service for update;
  if not found then
    raise exception 'route_reach_turn: unknown service';
  end if;
  v_now := clock_timestamp();
  if v_row.blocked_until > v_now then
    return null;
  end if;
  v_at := greatest(v_now, v_row.next_at);
  if v_at - v_now > max_wait then
    return null;
  end if;

  select coalesce(sum(c.hits), 0) into v_used from public.route_reach_counters c
  where c.bucket = 'day:' || p_service and c.window_start = date_trunc('day', v_now);
  if v_used >= day_limit then
    return null;
  end if;
  if p_service = 'fossgis' then
    select coalesce(sum(c.hits), 0) into v_used from public.route_reach_counters c
    where c.bucket = 'min:' || p_service and c.window_start = date_trunc('minute', v_at);
    if v_used >= minute_limit then
      return null;
    end if;
    insert into public.route_reach_counters as c (bucket, window_start, hits)
    values ('min:' || p_service, date_trunc('minute', v_at), 1)
    on conflict (bucket, window_start) do update set hits = c.hits + 1;
  end if;

  insert into public.route_reach_counters as c (bucket, window_start, hits)
  values ('day:' || p_service, date_trunc('day', v_now), 1)
  on conflict (bucket, window_start) do update set hits = c.hits + 1;
  update public.route_reach_services s set next_at = v_at + v_gap where s.service = p_service;
  return ceil(extract(epoch from (v_at - v_now)) * 1000)::integer;
end;
$$;

-- 4. A service refused us: leave it alone for a while -----------------------------------------

create function public.route_reach_block(p_service text)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.route_reach_services s set blocked_until = now() + interval '15 minutes' where s.service = p_service;
$$;

-- 5. Remember a town -----------------------------------------------------------------------------

create function public.route_reach_remember(p_place text, p_places jsonb)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.route_reach_places as p (place_key, places, expires_at)
  values (p_place, p_places, now() + case when jsonb_array_length(p_places) > 0 then interval '90 days' else interval '7 days' end)
  on conflict (place_key) do update set places = excluded.places, expires_at = excluded.expires_at;
$$;

-- 6. Privileges ------------------------------------------------------------------------------------
-- Supabase's default privileges grant EXECUTE to anon and authenticated apart from PUBLIC: revoke from each.

revoke execute on function public.route_reach_begin(text, text) from public, anon, authenticated;
revoke execute on function public.route_reach_turn(text) from public, anon, authenticated;
revoke execute on function public.route_reach_block(text) from public, anon, authenticated;
revoke execute on function public.route_reach_remember(text, jsonb) from public, anon, authenticated;
grant execute on function public.route_reach_begin(text, text) to service_role;
grant execute on function public.route_reach_turn(text) to service_role;
grant execute on function public.route_reach_block(text) to service_role;
grant execute on function public.route_reach_remember(text, jsonb) to service_role;
