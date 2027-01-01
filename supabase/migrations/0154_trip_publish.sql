-- Publish a trip sent from the car, and choose what to hide (#292, specs/trip-publish.md).
--
--   1. car_trip_drafts: what each drive was (`drives`), the trip published from the draft and the choice made.
--   2. trip_logs: the figures of the car; trip_routes: the route as published, already cut.
--   3. trip_hidden_places / trip_hidden_uses: what the family hides and which trips use it. Members only.
--   4. The cut and the rounding, in one place.
--   5. trip_publish_preview / trip_publish / trip_hidden_place_forget: signed-in members of the draft's family.
--   6. car_submit_trip_draft accepts `drives` (0050's function, otherwise unchanged).
--
-- The full route stays in car_trip_drafts (members only) and nothing readable by others refers to it.
-- Anon surface added: select on trip_routes, exactly where the trip itself can be read.
-- Order: this migration, then the Edge Function `car-device`, then the car's release. Not applied without the lead's OK.

-- 1. The draft ------------------------------------------------------------------------

alter table public.car_trip_drafts
  add column drives jsonb check (jsonb_typeof(drives) = 'array' and jsonb_array_length(drives) between 1 and 20),
  add column trip_id uuid references public.trip_logs (id) on delete set null,
  add column choice jsonb;

create index car_trip_drafts_trip_idx on public.car_trip_drafts (trip_id) where trip_id is not null;

comment on column public.car_trip_drafts.drives is 'One object per drive, oldest first; the contract is in specs/trip-publish.md. Null: the car did not send it.';
comment on column public.car_trip_drafts.trip_id is 'The trip published from this draft. Only the family reads it; the trip does not refer back.';

-- A deleted trip gives its draft back to the list, so a full route is never kept out of the owner's sight.
create function public.trip_log_returns_draft()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.car_trip_drafts set status = 'pending', used_at = null, trip_id = null where trip_id = old.id;
  return old;
end;
$$;

create trigger trip_log_returns_draft
  before delete on public.trip_logs
  for each row execute function public.trip_log_returns_draft();

-- 2. What is published ----------------------------------------------------------------

alter table public.trip_logs
  add column consumption_kwh_100km numeric(4, 1) check (consumption_kwh_100km between 0 and 100),
  add column distance_approx boolean not null default false,
  add column climate_pct smallint check (climate_pct between 0 and 100),
  add column outside_temp_c smallint check (outside_temp_c between -40 and 70),
  add column outside_temp_approx boolean not null default false,
  add column drives jsonb check (jsonb_typeof(drives) = 'array' and jsonb_array_length(drives) <= 20 and pg_column_size(drives) <= 8000);

comment on column public.trip_logs.distance_approx is 'Part of the route is hidden: the distance and the figures near the hidden part are rounded.';

create table public.trip_routes (
  trip_id uuid primary key references public.trip_logs (id) on delete cascade,
  lines jsonb not null default '[]'::jsonb check (jsonb_typeof(lines) = 'array'),
  start_hidden boolean not null default false,
  end_hidden boolean not null default false,
  hidden_stops smallint not null default 0,
  has_gap boolean not null default false
);

comment on table public.trip_routes is
  'The route of a trip as published: a list of lines of [lat, lng], already cut. Written only by trip_publish (specs/trip-publish.md).';

alter table public.trip_routes enable row level security;
revoke all on public.trip_routes from anon, authenticated;
grant select on public.trip_routes to anon, authenticated;

-- Readable exactly when the trip is: the subquery runs with the reader's own policies on trip_logs.
create policy "the route is readable where its trip is"
  on public.trip_routes for select
  to anon, authenticated
  using (exists (select 1 from public.trip_logs t where t.id = trip_id));

-- 3. What the family hides ------------------------------------------------------------

create table public.trip_hidden_places (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  km smallint not null check (km in (1, 2, 5, 10)),
  -- false: seen only in a preview, applies to nothing yet.
  active boolean not null default false,
  -- The area of each distance (1, 2, 5, 10 km), drawn once. Each one contains the smaller ones.
  centers jsonb not null,
  created_at timestamptz not null default now()
);
create index trip_hidden_places_vehicle_idx on public.trip_hidden_places (vehicle_id);

create table public.trip_hidden_uses (
  trip_id uuid not null references public.trip_logs (id) on delete cascade,
  place_id uuid not null references public.trip_hidden_places (id) on delete cascade,
  primary key (trip_id, place_id)
);
create index trip_hidden_uses_place_idx on public.trip_hidden_uses (place_id);

comment on table public.trip_hidden_places is 'Places a family hides in its published trips. The family only: moderators do not read it.';

alter table public.trip_hidden_places enable row level security;
alter table public.trip_hidden_uses enable row level security;
revoke all on public.trip_hidden_places, public.trip_hidden_uses from anon, authenticated;
grant select on public.trip_hidden_places, public.trip_hidden_uses to authenticated;

create policy "members can select their hidden places"
  on public.trip_hidden_places for select
  to authenticated
  using (vehicle_id = public.current_user_vehicle_id());

create policy "members can select the uses of their hidden places"
  on public.trip_hidden_uses for select
  to authenticated
  using (exists (select 1 from public.trip_hidden_places p where p.id = place_id and p.vehicle_id = public.current_user_vehicle_id()));

-- No insert, update or delete for anyone: only the functions below write.

-- 4. The cut and the rounding ---------------------------------------------------------

create function public.trip_geo_km(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision
language sql
immutable
set search_path = public
as $$
  select 12742 * asin(least(1, sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
    + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2))));
$$;

-- Ends this close are the same place (and a charge this close to a station is at it).
create function public.trip_same_place_km()
returns double precision
language sql
immutable
set search_path = public
as $$ select 0.3::double precision $$;

-- The four areas of a new place: offsets in km, drawn at random, each up to its distance away and containing the area before it.
create function public.trip_draw_centers()
returns jsonb
language plpgsql
volatile
set search_path = public
as $$
declare
  k integer;
  prev_k integer;
  px double precision := 0;
  py double precision := 0;
  x double precision;
  y double precision;
  ang double precision;
  dist double precision;
  res jsonb := '{}'::jsonb;
begin
  foreach k in array array[1, 2, 5, 10] loop
    loop
      -- the first 48 bits of a random uuid
      ang := 2 * pi() * (('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint / 281474976710656.0);
      dist := k * sqrt(('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))::bit(48)::bigint / 281474976710656.0);
      x := dist * cos(ang);
      y := dist * sin(ang);
      exit when prev_k is null or sqrt(power(x - px, 2) + power(y - py, 2)) <= 2 * (k - prev_k);
    end loop;
    res := res || jsonb_build_object(k::text, jsonb_build_array(round(x::numeric, 5), round(y::numeric, 5)));
    px := x;
    py := y;
    prev_k := k;
  end loop;
  return res;
end;
$$;

-- The area of a place for a distance. The radius is twice the distance, plus what lets two ends 300 m apart share it.
create function public.trip_area(p_lat double precision, p_lng double precision, p_centers jsonb, p_km integer)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'lat', p_lat + (p_centers -> p_km::text ->> 1)::double precision / 111.195,
    'lng', p_lng + (p_centers -> p_km::text ->> 0)::double precision / (111.195 * cos(radians(p_lat))),
    'r', 2 * p_km + public.trip_same_place_km() + 0.03);
$$;

create function public.trip_in_areas(p_areas jsonb, p_lat double precision, p_lng double precision)
returns boolean
language sql
immutable
set search_path = public
as $$
  select p_lat is not null and p_lng is not null and exists (
    select 1 from jsonb_array_elements(p_areas) a
     where public.trip_geo_km((a ->> 'lat')::double precision, (a ->> 'lng')::double precision, p_lat, p_lng) <= (a ->> 'r')::double precision);
$$;

-- Drops every stretch between two points that touches an area, and rounds the rest to about 10 m. The only place where a route is cut.
create function public.trip_cut_lines(p_lines jsonb, p_areas jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  with areas as materialized (
    select (a ->> 'lat')::double precision as lat, (a ->> 'lng')::double precision as lng, (a ->> 'r')::double precision as r,
           111.195 * cos(radians((a ->> 'lat')::double precision)) as kx
      from jsonb_array_elements(p_areas) a
  ), seg as materialized (
    select l.li, p.pi, (p.v ->> 0)::double precision as lat, (p.v ->> 1)::double precision as lng,
           lead((p.v ->> 0)::double precision) over w as lat2, lead((p.v ->> 1)::double precision) over w as lng2
      from jsonb_array_elements(p_lines) with ordinality l(v, li)
      cross join lateral jsonb_array_elements(l.v) with ordinality p(v, pi)
    window w as (partition by l.li order by p.pi)
  ), kept as (
    select s.*, s.pi - row_number() over (partition by s.li order by s.pi) as run
      from seg s
     where s.lat2 is not null
       and not exists (
         select 1
           from areas a
           cross join lateral (select (s.lng - a.lng) * a.kx as ax, (s.lat - a.lat) * 111.195 as ay,
                                      (s.lng2 - s.lng) * a.kx as dx, (s.lat2 - s.lat) * 111.195 as dy) c
           cross join lateral (select coalesce(least(1, greatest(0, -(c.ax * c.dx + c.ay * c.dy) / nullif(c.dx * c.dx + c.dy * c.dy, 0))), 0) as t) n
          where power(c.ax + n.t * c.dx, 2) + power(c.ay + n.t * c.dy, 2) <= a.r * a.r)
  ), points as (
    select li, run, pi, lat, lng from kept
    union all
    select li, run, max(pi) + 1, (array_agg(lat2 order by pi desc))[1], (array_agg(lng2 order by pi desc))[1] from kept group by li, run
  ), lines as (
    select li, min(pi) as first, jsonb_agg(jsonb_build_array(trim_scale(round(lat::numeric, 4)), trim_scale(round(lng::numeric, 4))) order by pi) as line
      from points group by li, run
  )
  select coalesce(jsonb_agg(line order by li, first), '[]'::jsonb) from lines;
$$;

-- Rounding for a hidden distance; null = nothing hidden, the figure as it is.
create function public.trip_round_distance(p_km numeric, p_hide integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case when p_hide is null then round(p_km)::integer
    else least(5000, greatest(s, round(p_km / s) * s))::integer end
  from (select case p_hide when 1 then 5 when 2 then 10 when 5 then 20 else 50 end as s) x;
$$;

create function public.trip_round_soc(p_soc numeric, p_hide integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case when p_hide is null then p_soc::integer when p_hide >= 10 then null
    when p_hide >= 5 then (round(p_soc / 10) * 10)::integer else (round(p_soc / 5) * 5)::integer end;
$$;

create function public.trip_round_climate(p_pct numeric, p_hide integer)
returns integer
language sql
immutable
set search_path = public
as $$
  select case when p_hide is null then round(p_pct)::integer else (round(p_pct / 5) * 5)::integer end;
$$;

-- The published drives with the rounding of a hidden distance (the consumption of each to the nearest 0.5, the climate share to 5 %).
create function public.trip_round_drives(p_drives jsonb, p_hide integer)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select case when p_drives is null or p_hide is null then p_drives else (
    select jsonb_agg(d
      || case when d ? 'consumption_kwh_100km'
           then jsonb_build_object('consumption_kwh_100km', trim_scale(round((d ->> 'consumption_kwh_100km')::numeric * 2) / 2)) else '{}'::jsonb end
      || case when d ? 'climate_pct'
           then jsonb_build_object('climate_pct', public.trip_round_climate((d ->> 'climate_pct')::numeric, p_hide)) else '{}'::jsonb end
      order by o)
    from jsonb_array_elements(p_drives) with ordinality x(d, o)) end;
$$;

-- A hidden stop, as published: no place, and its battery rounded.
create function public.trip_blank_stop(p_stop jsonb, p_hide integer)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select (p_stop - 'station_id') || jsonb_build_object(
    'name', 'Parada sin mostrar el lugar',
    'arrival_percentage', public.trip_round_soc((p_stop ->> 'arrival_percentage')::numeric, p_hide),
    'departure_percentage', public.trip_round_soc((p_stop ->> 'departure_percentage')::numeric, p_hide));
$$;

-- What a draft publishes with a choice. Writes one thing: the place of an end or stop hidden for the first time, as pending.
-- choice = {"km": 1|2|5|10, "places": {"start"|"end"|"charge:N"|"halt:N": "hide"|"show"}, "drives_out": [N], "stops_out": [N],
--           "stations": {"N": station id}, "route": false}; N counts from 0 in the draft's own order. An end it does not name is hidden.
create function public.trip_publish_compute(d public.car_trip_drafts, p_choice jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  same constant double precision := public.trip_same_place_km();
  long_stay constant bigint := 3 * 3600 * 1000;
  ch jsonb := coalesce(p_choice, '{}'::jsonb);
  v_km integer;
  v_real boolean := d.drives is not null;
  all_drives jsonb;
  inc jsonb := '[]'::jsonb;          -- the drives included, each with its index "i" and its points "pts"
  dr jsonb;
  prev jsonb;
  i integer := 0;
  pos integer := 0;
  pts jsonb;
  raw_lines jsonb := '[]'::jsonb;
  places jsonb := '[]'::jsonb;       -- what may be hidden: key, lat, lng, default, reason, at
  charges jsonb := '[]'::jsonb;
  c record;
  s record;
  v_sid uuid;
  v_sname text;
  v_slat double precision;
  v_slng double precision;
  v_skm double precision;
  v_lat double precision;
  v_lng double precision;
  v_near integer;
  v_stay bigint;
  v_def boolean;
  v_reason text;
  p jsonb;
  m public.trip_hidden_places;
  v_hide boolean;
  v_locked boolean;
  v_say text;
  out_places jsonb := '[]'::jsonb;
  hid jsonb := '{}'::jsonb;          -- place id -> km
  shown uuid[] := '{}';
  areas jsonb := '[]'::jsonb;
  k integer;                         -- the largest distance hidden in this trip, null = nothing
  a jsonb;
  lines jsonb;
  stops jsonb := '[]'::jsonb;
  stop jsonb;
  own_charges jsonb := '[]'::jsonb;
  v_hidden boolean;
  n_hidden integer := 0;
  v_start_h boolean;
  v_end_h boolean;
  has_gap boolean := false;
  tot record;
  pub_drives jsonb;
  pub jsonb;
  v_first bigint;
  v_last bigint;
begin
  -- the choice
  if jsonb_typeof(ch) <> 'object' or pg_column_size(ch) > 4000 then
    return jsonb_build_object('error', 'bad_choice');
  end if;
  if exists (select 1 from jsonb_object_keys(ch) x where x not in ('km', 'places', 'drives_out', 'stops_out', 'stations', 'route'))
     or jsonb_typeof(coalesce(ch -> 'places', '{}')) <> 'object' or jsonb_typeof(coalesce(ch -> 'stations', '{}')) <> 'object'
     or jsonb_typeof(coalesce(ch -> 'drives_out', '[]')) <> 'array' or jsonb_typeof(coalesce(ch -> 'stops_out', '[]')) <> 'array'
     or jsonb_typeof(coalesce(ch -> 'route', 'true')) <> 'boolean'
     or coalesce(ch -> 'km', '1') not in ('1'::jsonb, '2'::jsonb, '5'::jsonb, '10'::jsonb) then
    return jsonb_build_object('error', 'bad_choice');
  end if;
  if exists (select 1 from jsonb_each(coalesce(ch -> 'places', '{}')) x
              where x.value not in ('"hide"'::jsonb, '"show"'::jsonb) or x.key !~ '^(start|end|(charge|halt):[0-9]{1,2})$')
     or exists (select 1 from jsonb_array_elements(coalesce(ch -> 'drives_out', '[]') || coalesce(ch -> 'stops_out', '[]')) x where jsonb_typeof(x) <> 'number')
     or exists (select 1 from jsonb_each(coalesce(ch -> 'stations', '{}')) x where x.key !~ '^[0-9]{1,2}$' or jsonb_typeof(x.value) <> 'string'
                  or not exists (select 1 from public.charging_stations cs where cs.id::text = x.value #>> '{}' and not cs.hidden)) then
    return jsonb_build_object('error', 'bad_choice');
  end if;
  v_km := coalesce((ch ->> 'km')::integer, 1);

  -- the drives; a draft without them counts as one
  all_drives := coalesce(d.drives, jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'started_at', round(extract(epoch from d.started_at) * 1000), 'ended_at', round(extract(epoch from d.ended_at) * 1000),
    'distance_km', d.distance_km, 'points', jsonb_array_length(d.route), 'energy_kwh', d.energy_kwh, 'start_soc', d.start_soc, 'end_soc', d.end_soc))));
  for dr in select value from jsonb_array_elements(all_drives) loop
    select coalesce(jsonb_agg(r.value order by r.o), '[]'::jsonb) into pts
      from jsonb_array_elements(d.route) with ordinality r(value, o) where r.o > pos and r.o <= pos + (dr ->> 'points')::integer;
    pos := pos + (dr ->> 'points')::integer;
    dr := dr || jsonb_build_object('i', i, 'pts', pts);
    all_drives := jsonb_set(all_drives, array[i::text], dr);
    if not v_real or not coalesce(ch -> 'drives_out', '[]') @> to_jsonb(i) then
      inc := inc || jsonb_build_array(dr);
    end if;
    i := i + 1;
  end loop;
  if jsonb_array_length(inc) = 0 then
    return jsonb_build_object('error', 'nothing_left');
  end if;
  v_first := (inc -> 0 ->> 'started_at')::bigint;
  v_last := (inc -> -1 ->> 'ended_at')::bigint;

  -- the charges between them, with their place and station
  for c in
    select x.o - 1 as n, x.v, (x.v ->> 'started_at')::bigint as t0, (x.v ->> 'ended_at')::bigint as t1
      from jsonb_array_elements(d.charges) with ordinality x(v, o)
     where (x.v ->> 'started_at')::bigint between v_first and v_last
     order by 3, 1
  loop
    v_lat := (c.v ->> 'lat')::double precision;
    v_lng := (c.v ->> 'lon')::double precision;
    v_stay := c.t1 - c.t0;
    if v_real then
      -- the drive before it and the one after it
      select (x ->> 'i')::integer into v_near from jsonb_array_elements(all_drives) x
       where (x ->> 'started_at')::bigint <= c.t0 order by (x ->> 'i')::integer desc limit 1;
      if v_near is not null then
        if v_lat is null and jsonb_array_length(all_drives -> v_near -> 'pts') > 0 then
          v_lat := (all_drives -> v_near -> 'pts' -> -1 ->> 0)::double precision;
          v_lng := (all_drives -> v_near -> 'pts' -> -1 ->> 1)::double precision;
        end if;
        if (all_drives -> (v_near + 1)) is not null then
          v_stay := greatest(v_stay, (all_drives -> (v_near + 1) ->> 'started_at')::bigint - (all_drives -> v_near ->> 'ended_at')::bigint);
        end if;
      end if;
    end if;
    v_sid := null;
    v_sname := null;
    v_slat := null;
    v_slng := null;
    v_skm := null;
    if coalesce(ch -> 'stations', '{}') ? c.n::text then
      select cs.id, cs.name, cs.lat, cs.lng, 0 into v_sid, v_sname, v_slat, v_slng, v_skm
        from public.charging_stations cs where cs.id::text = ch -> 'stations' ->> c.n::text;
    elsif v_lat is not null then
      select cs.id, cs.name, cs.lat, cs.lng, public.trip_geo_km(v_lat, v_lng, cs.lat::double precision, cs.lng::double precision)
        into v_sid, v_sname, v_slat, v_slng, v_skm
        from public.charging_stations cs
       where not cs.hidden and cs.lat between v_lat - 0.01 and v_lat + 0.01 and cs.lng between v_lng - 0.02 and v_lng + 0.02
         and public.trip_geo_km(v_lat, v_lng, cs.lat::double precision, cs.lng::double precision) <= same
       order by 5, 1 limit 1;
    end if;
    -- a long stay that is not right at the station may be a home near it
    v_reason := case when v_sid is null then 'no_station' when v_stay >= long_stay and v_skm > 0.1 then 'long_stay' end;
    charges := charges || jsonb_build_array(jsonb_build_object('n', c.n, 'v', c.v, 't0', c.t0, 't1', c.t1, 'lat', v_lat, 'lng', v_lng,
      'station_id', v_sid, 'station_name', v_sname, 'slat', v_slat, 'slng', v_slng));
    if v_lat is not null then
      places := places || jsonb_build_array(jsonb_build_object('key', 'charge:' || c.n, 'lat', v_lat, 'lng', v_lng,
        'default', v_reason is not null, 'reason', v_reason, 'at', c.t0, 'stay_min', round(v_stay / 60000.0), 'station', v_sname));
    end if;
  end loop;

  -- the line, drive by drive, and the other long stays and gaps
  prev := null;
  for dr in select value from jsonb_array_elements(inc) loop
    pts := dr -> 'pts';
    v_def := true;
    if prev is not null then
      v_stay := (dr ->> 'started_at')::bigint - (prev ->> 'ended_at')::bigint;
      if jsonb_array_length(pts) > 0 and jsonb_array_length(prev -> 'pts') > 0 then
        v_def := (dr ->> 'i')::integer <> (prev ->> 'i')::integer + 1
          or public.trip_geo_km((prev -> 'pts' -> -1 ->> 0)::double precision, (prev -> 'pts' -> -1 ->> 1)::double precision,
                                (pts -> 0 ->> 0)::double precision, (pts -> 0 ->> 1)::double precision) > same;
      end if;
      has_gap := has_gap or (v_def and (jsonb_array_length(d.route) > 0 or (dr ->> 'i')::integer <> (prev ->> 'i')::integer + 1));
      if v_def or v_stay >= long_stay then
        for p in select y.x from (values (prev -> 'pts' -> -1), (pts -> 0)) y(x) where y.x is not null loop
          -- a charge made right there already speaks for the place
          if not exists (select 1 from jsonb_array_elements(places) q
                          where public.trip_geo_km((q ->> 'lat')::double precision, (q ->> 'lng')::double precision,
                                                   (p ->> 0)::double precision, (p ->> 1)::double precision)
                                <= case when q ->> 'key' = 'halt:' || (prev ->> 'i') then 0.05 else 0.15 end) then
            places := places || jsonb_build_array(jsonb_build_object('key', 'halt:' || (prev ->> 'i'), 'lat', p -> 0, 'lng', p -> 1,
              'default', true, 'reason', case when v_def then 'gap' else 'long_stay' end, 'at', prev -> 'ended_at', 'stay_min', round(v_stay / 60000.0)));
          end if;
        end loop;
      end if;
    end if;
    if jsonb_array_length(pts) > 0 then
      if v_def then
        raw_lines := raw_lines || jsonb_build_array(pts);
      else
        raw_lines := jsonb_set(raw_lines, array[(jsonb_array_length(raw_lines) - 1)::text], (raw_lines -> -1) || pts);
      end if;
    end if;
    prev := dr;
  end loop;

  if jsonb_array_length(raw_lines) > 0 then
    places := jsonb_build_array(
      jsonb_build_object('key', 'start', 'lat', raw_lines -> 0 -> 0 -> 0, 'lng', raw_lines -> 0 -> 0 -> 1, 'default', true),
      jsonb_build_object('key', 'end', 'lat', raw_lines -> -1 -> -1 -> 0, 'lng', raw_lines -> -1 -> -1 -> 1, 'default', true)) || places;
  end if;

  -- what is hidden: the choice, and what the family already hides
  for p in select value from jsonb_array_elements(places) loop
    v_lat := (p ->> 'lat')::double precision;
    v_lng := (p ->> 'lng')::double precision;
    select * into m from public.trip_hidden_places h
     where h.vehicle_id = d.vehicle_id and public.trip_geo_km(h.lat, h.lng, v_lat, v_lng) <= same
     order by h.active desc, public.trip_geo_km(h.lat, h.lng, v_lat, v_lng), h.created_at limit 1;
    v_locked := m.id is not null and m.active
      and exists (select 1 from public.trip_hidden_uses u where u.place_id = m.id and u.trip_id is distinct from d.trip_id);
    v_say := ch -> 'places' ->> (p ->> 'key');
    v_hide := v_locked or case when v_say is not null then v_say = 'hide' else (p ->> 'default')::boolean or coalesce(m.active, false) end;
    if v_hide then
      if m.id is null then
        insert into public.trip_hidden_places (vehicle_id, lat, lng, km, centers)
        values (d.vehicle_id, v_lat, v_lng, v_km, public.trip_draw_centers()) returning * into m;
      end if;
      hid := hid || jsonb_build_object(m.id::text, greatest(v_km, case when v_locked then m.km end, (hid ->> m.id::text)::integer));
    elsif m.id is not null and m.active then
      shown := shown || m.id;
    end if;
    out_places := out_places || jsonb_build_array((p - 'lat' - 'lng') || jsonb_build_object('locked', v_locked));
  end loop;
  -- a place hidden through one end is hidden through the other too
  select coalesce(array_agg(x), '{}') into shown from unnest(shown) x where not hid ? x::text;
  -- the family's other places that this trip passes by
  lines := public.trip_cut_lines(raw_lines, '[]'::jsonb);
  for m in select * from public.trip_hidden_places h where h.vehicle_id = d.vehicle_id and h.active and not hid ? h.id::text and h.id <> all (shown) loop
    a := jsonb_build_array(public.trip_area(m.lat, m.lng, m.centers, m.km));
    if public.trip_cut_lines(raw_lines, a) <> lines
       or exists (select 1 from jsonb_array_elements(charges) x where public.trip_in_areas(a, (x ->> 'lat')::double precision, (x ->> 'lng')::double precision)) then
      hid := hid || jsonb_build_object(m.id::text, m.km);
    end if;
  end loop;
  select coalesce(jsonb_agg(public.trip_area(h.lat, h.lng, h.centers, (hid ->> h.id::text)::integer) order by h.id), '[]'::jsonb),
         max((hid ->> h.id::text)::integer)
    into areas, k from public.trip_hidden_places h where hid ? h.id::text;

  lines := case when coalesce((ch ->> 'route')::boolean, true) then public.trip_cut_lines(raw_lines, areas) else '[]'::jsonb end;
  v_start_h := public.trip_in_areas(areas, (raw_lines -> 0 -> 0 ->> 0)::double precision, (raw_lines -> 0 -> 0 ->> 1)::double precision);
  v_end_h := public.trip_in_areas(areas, (raw_lines -> -1 -> -1 ->> 0)::double precision, (raw_lines -> -1 -> -1 ->> 1)::double precision);

  -- the stops
  for s in select x.value as x, (x.value ->> 'n')::integer as n, x.value -> 'v' as v from jsonb_array_elements(charges) with ordinality x order by x.ordinality loop
    v_hidden := public.trip_in_areas(areas, (s.x ->> 'lat')::double precision, (s.x ->> 'lng')::double precision)
      or public.trip_in_areas(areas, (s.x ->> 'slat')::double precision, (s.x ->> 'slng')::double precision)
      or ((s.x ->> 'lat') is null and (s.x ->> 'station_id') is null);
    v_def := not coalesce(ch -> 'stops_out', '[]') @> to_jsonb(s.n);
    own_charges := own_charges || jsonb_build_array(jsonb_build_object('n', s.n, 'started_at', s.x -> 't0', 'ended_at', s.x -> 't1',
      'start_soc', s.v -> 'start_soc', 'end_soc', s.v -> 'end_soc', 'station_id', s.x -> 'station_id', 'station_name', s.x -> 'station_name',
      'included', v_def, 'hidden', v_hidden, 'located', (s.x ->> 'lat') is not null));
    if v_def then
      stop := jsonb_build_object('name', coalesce(s.x ->> 'station_name', 'Carga'), 'arrival_percentage', s.v -> 'start_soc',
        'departure_percentage', s.v -> 'end_soc', 'duration_minutes', round(((s.x ->> 't1')::bigint - (s.x ->> 't0')::bigint) / 60000.0),
        'station_id', s.x -> 'station_id');
      if v_hidden then
        stop := public.trip_blank_stop(stop, k);
        n_hidden := n_hidden + 1;
      end if;
      stops := stops || jsonb_build_array(jsonb_strip_nulls(stop) || jsonb_build_object('t', s.x -> 't0'));
    end if;
  end loop;

  -- the figures: of the whole journey, and of each drive when there are several
  select sum((x ->> 'distance_km')::numeric) as km,
         case when bool_and(x ? 'energy_kwh') then sum((x ->> 'energy_kwh')::numeric) end as kwh,
         case when bool_and(x ? 'driving_s') then sum((x ->> 'driving_s')::numeric) end as secs,
         case when bool_and(x ? 'climate_pct') then sum((x ->> 'climate_pct')::numeric * (x ->> 'driving_s')::numeric) / sum((x ->> 'driving_s')::numeric) end as climate,
         case when bool_and(x ? 'temp_c') then sum((x ->> 'temp_c')::numeric * (x ->> 'driving_s')::numeric) / sum((x ->> 'driving_s')::numeric) end as temp,
         bool_or(x ? 'temp_approx') as temp_approx
    into tot from jsonb_array_elements(inc) x;
  if v_real and jsonb_array_length(inc) > 1 then
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'after_stops', (select count(*) from jsonb_array_elements(stops) q where (q ->> 't')::bigint < (y.x ->> 'started_at')::bigint),
             'consumption_kwh_100km', case when (y.x ->> 'distance_km')::numeric >= 5 and (y.x ->> 'energy_kwh')::numeric <= (y.x ->> 'distance_km')::numeric
                then trim_scale(round((y.x ->> 'energy_kwh')::numeric * 100 / (y.x ->> 'distance_km')::numeric, 1)) end,
             'climate_pct', y.x -> 'climate_pct', 'outside_temp_c', y.x -> 'temp_c', 'outside_temp_approx', y.x -> 'temp_approx')) order by y.o)
      into pub_drives from jsonb_array_elements(inc) with ordinality y(x, o);
  end if;

  pub := jsonb_build_object(
    'distance_km', public.trip_round_distance(tot.km, k),
    'distance_approx', k is not null,
    'consumption_kwh_100km', case when tot.km >= 5 and tot.kwh <= tot.km then round(tot.kwh * 100 / tot.km, 1) end,
    'average_speed_kmh', case when tot.secs > 0 and tot.km * 3600 / tot.secs <= 250 then round(tot.km * 3600 / tot.secs) when not v_real then round(d.avg_speed_kmh) end,
    'starting_charge_percentage', public.trip_round_soc((inc -> 0 ->> 'start_soc')::numeric, case when v_start_h then k end),
    'ending_charge_percentage', public.trip_round_soc((inc -> -1 ->> 'end_soc')::numeric, case when v_end_h then k end),
    'climate_pct', public.trip_round_climate(tot.climate, k),
    'outside_temp_c', round(tot.temp)::integer,
    'outside_temp_approx', tot.temp is not null and coalesce(tot.temp_approx, false),
    'drives', public.trip_round_drives(pub_drives, k),
    'charging_stops', (select coalesce(jsonb_agg(z.v - 't' order by z.o), '[]'::jsonb) from jsonb_array_elements(stops) with ordinality z(v, o)),
    'lines', lines, 'start_hidden', v_start_h, 'end_hidden', v_end_h, 'hidden_stops', n_hidden, 'has_gap', has_gap);

  -- whether each place ends up hidden, whatever the reason
  select coalesce(jsonb_agg(o.v || jsonb_build_object('hidden',
           public.trip_in_areas(areas, (q.v ->> 'lat')::double precision, (q.v ->> 'lng')::double precision)) order by o.n), '[]'::jsonb)
    into out_places
    from jsonb_array_elements(out_places) with ordinality o(v, n)
    join jsonb_array_elements(places) with ordinality q(v, n) on q.n = o.n;

  return jsonb_build_object('ok', true, 'public', pub,
    'own', jsonb_build_object('km', v_km, 'areas', areas, 'places', out_places, 'charges', own_charges,
      'drives_in', (select jsonb_agg(x -> 'i') from jsonb_array_elements(inc) x)),
    'fingerprint', md5(pub::text || ch::text),
    'internal', jsonb_build_object('hid', hid, 'shown', to_jsonb(shown)));
end;
$$;

-- A place hidden for the first time, or with a larger distance, also cuts the family's trips already published. Works on the published
-- route, so it can only hide more, with or without the draft.
create function public.trip_recut_others(p_vehicle uuid, p_places uuid[], p_except uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  t record;
  pl public.trip_hidden_places;
  one jsonb;
  a jsonb;
  cut jsonb;
  ids uuid[];
  k integer;
  new_lines jsonb;
  v_start boolean;
  v_end boolean;
  v_stops jsonb;
begin
  for t in
    select l.id, l.distance_km, l.charging_stops, l.starting_charge_percentage, l.ending_charge_percentage, l.climate_pct, l.drives,
           r.lines, r.start_hidden, r.end_hidden
      from public.trip_logs l join public.trip_routes r on r.trip_id = l.id
     where l.vehicle_id = p_vehicle and l.id <> p_except and cardinality(p_places) > 0
     order by l.id
     for update of l, r
  loop
    new_lines := t.lines;
    ids := '{}';
    a := '[]'::jsonb;
    for pl in select * from public.trip_hidden_places where id = any (p_places) order by id loop
      one := jsonb_build_array(public.trip_area(pl.lat, pl.lng, pl.centers, pl.km));
      cut := public.trip_cut_lines(new_lines, one);
      if cut <> new_lines or exists (select 1 from public.trip_hidden_uses u where u.trip_id = t.id and u.place_id = pl.id) then
        ids := ids || pl.id;
        a := a || one;
        new_lines := cut;
      end if;
    end loop;
    continue when cardinality(ids) = 0;
    insert into public.trip_hidden_uses (trip_id, place_id) select t.id, x from unnest(ids) x on conflict do nothing;
    select max(h.km) into k from public.trip_hidden_uses u join public.trip_hidden_places h on h.id = u.place_id where u.trip_id = t.id;
    v_start := t.start_hidden or (t.lines <> '[]'::jsonb and (t.lines -> 0 -> 0) is distinct from (new_lines -> 0 -> 0));
    v_end := t.end_hidden or (t.lines <> '[]'::jsonb and (t.lines -> -1 -> -1) is distinct from (new_lines -> -1 -> -1));
    select coalesce(jsonb_agg(jsonb_strip_nulls(case
             when not x.s ? 'station_id' and x.s ->> 'name' = 'Parada sin mostrar el lugar' then public.trip_blank_stop(x.s, k)
             when exists (select 1 from public.charging_stations c where c.id::text = x.s ->> 'station_id'
                            and public.trip_in_areas(a, c.lat::double precision, c.lng::double precision)) then public.trip_blank_stop(x.s, k)
             else x.s end) order by x.o), '[]'::jsonb)
      into v_stops from jsonb_array_elements(t.charging_stops) with ordinality x(s, o);
    update public.trip_routes set lines = new_lines, start_hidden = v_start, end_hidden = v_end,
           hidden_stops = (select count(*) from jsonb_array_elements(v_stops) q where not q ? 'station_id' and q ->> 'name' = 'Parada sin mostrar el lugar')
     where trip_id = t.id;
    update public.trip_logs set
           distance_km = public.trip_round_distance(t.distance_km, k), distance_approx = true, charging_stops = v_stops,
           starting_charge_percentage = public.trip_round_soc(t.starting_charge_percentage, case when v_start then k end),
           ending_charge_percentage = public.trip_round_soc(t.ending_charge_percentage, case when v_end then k end),
           climate_pct = public.trip_round_climate(t.climate_pct, k), drives = public.trip_round_drives(t.drives, k)
     where id = t.id;
  end loop;
end;
$$;

-- 5. The calls ------------------------------------------------------------------------

-- The draft of the caller's own family, or null. Writers of one family wait for each other.
create function public.trip_publish_draft(p_draft uuid)
returns public.car_trip_drafts
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  d public.car_trip_drafts;
begin
  if auth.uid() is null or v_vehicle is null then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtext('public.trip_hidden_places:' || v_vehicle::text));
  select * into d from public.car_trip_drafts where id = p_draft and vehicle_id = v_vehicle and status <> 'discarded';
  return d;
end;
$$;

-- {"ok", "public": exactly what others will read, "own": what only the family sees, "fingerprint"} or {"error"}.
create function public.trip_publish_preview(p_draft uuid, p_choice jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d public.car_trip_drafts := public.trip_publish_draft(p_draft);
begin
  if d.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  delete from public.trip_hidden_places where vehicle_id = d.vehicle_id and not active and created_at < now() - interval '7 days';
  return public.trip_publish_compute(d, p_choice) - 'internal';
end;
$$;

-- p_fields = {"origin", "destination", "trip_date", "model", "rating", "notes", "is_public"}. Publishes what the preview with this
-- fingerprint showed; on a draft already published, updates its trip. Returns {"ok", "trip_id"} or {"error"}.
create function public.trip_publish(p_draft uuid, p_choice jsonb, p_fields jsonb, p_fingerprint text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d public.car_trip_drafts := public.trip_publish_draft(p_draft);
  r jsonb;
  p jsonb;
  hid jsonb;
  f jsonb := coalesce(p_fields, '{}'::jsonb);
  v_origin text := btrim(f ->> 'origin');
  v_dest text := btrim(f ->> 'destination');
  v_date date;
  v_rating integer;
  v_public boolean;
  v_trip uuid;
  v_author uuid;
  v_changed uuid[];
begin
  if d.id is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;
  begin
    v_date := coalesce((f ->> 'trip_date')::date, (d.started_at at time zone 'America/Montevideo')::date);
    v_rating := (f ->> 'rating')::integer;
    v_public := coalesce((f ->> 'is_public')::boolean, true);
  exception when others then
    return jsonb_build_object('error', 'bad_request');
  end;
  if coalesce(v_origin, '') = '' or coalesce(v_dest, '') = '' then
    return jsonb_build_object('error', 'missing_city');
  end if;
  if char_length(v_origin) > 80 or char_length(v_dest) > 80 or char_length(f ->> 'notes') > 2000 or v_rating not between 1 and 5
     or v_date > current_date + 1 or v_date < date '2020-01-01'
     or coalesce(f ->> 'model', 'E2') not in ('E2', 'E2+') then
    return jsonb_build_object('error', 'bad_request');
  end if;
  if v_public and (f ->> 'model') is null then
    return jsonb_build_object('error', 'missing_model');
  end if;
  if d.trip_id is not null then
    select user_id into v_author from public.trip_logs where id = d.trip_id;
    if v_author is distinct from auth.uid() then
      return jsonb_build_object('error', 'other_author');
    end if;
  end if;

  r := public.trip_publish_compute(d, p_choice);
  if r ? 'error' then
    return r;
  end if;
  if r ->> 'fingerprint' is distinct from p_fingerprint then
    return jsonb_build_object('error', 'changed');
  end if;
  p := r -> 'public';
  hid := r -> 'internal' -> 'hid';
  if jsonb_array_length(p -> 'charging_stops') > 20 then
    return jsonb_build_object('error', 'too_many_stops');
  end if;

  if d.trip_id is null then
    insert into public.trip_logs (user_id, title, origin, destination, trip_date, is_public)
    values (auth.uid(), v_origin || ' → ' || v_dest, v_origin, v_dest, v_date, v_public) returning id into v_trip;
  else
    v_trip := d.trip_id;
  end if;
  update public.trip_logs set
    title = v_origin || ' → ' || v_dest, origin = v_origin, destination = v_dest, trip_date = v_date, is_public = v_public,
    model = f ->> 'model', rating = v_rating, notes = nullif(btrim(f ->> 'notes'), ''),
    distance_km = (p ->> 'distance_km')::integer, distance_approx = (p ->> 'distance_approx')::boolean,
    consumption_kwh_100km = (p ->> 'consumption_kwh_100km')::numeric, average_speed_kmh = (p ->> 'average_speed_kmh')::numeric,
    starting_charge_percentage = (p ->> 'starting_charge_percentage')::integer, ending_charge_percentage = (p ->> 'ending_charge_percentage')::integer,
    climate_pct = (p ->> 'climate_pct')::integer, outside_temp_c = (p ->> 'outside_temp_c')::integer, outside_temp_approx = (p ->> 'outside_temp_approx')::boolean,
    drives = nullif(p -> 'drives', 'null'::jsonb), charging_stops = p -> 'charging_stops'
  where id = v_trip;
  insert into public.trip_routes (trip_id, lines, start_hidden, end_hidden, hidden_stops, has_gap)
  values (v_trip, p -> 'lines', (p ->> 'start_hidden')::boolean, (p ->> 'end_hidden')::boolean, (p ->> 'hidden_stops')::integer, (p ->> 'has_gap')::boolean)
  on conflict (trip_id) do update set lines = excluded.lines, start_hidden = excluded.start_hidden, end_hidden = excluded.end_hidden,
    hidden_stops = excluded.hidden_stops, has_gap = excluded.has_gap;

  -- what this trip hides is what the family hides from now on
  select coalesce(array_agg(h.id), '{}') into v_changed
    from public.trip_hidden_places h where hid ? h.id::text and (not h.active or h.km < (hid ->> h.id::text)::integer);
  update public.trip_hidden_places h set active = true, km = (hid ->> h.id::text)::integer where hid ? h.id::text;
  delete from public.trip_hidden_uses where trip_id = v_trip;
  insert into public.trip_hidden_uses (trip_id, place_id) select v_trip, x::uuid from jsonb_object_keys(hid) x;
  delete from public.trip_hidden_places h
   where h.vehicle_id = d.vehicle_id and r -> 'internal' -> 'shown' ? h.id::text
     and not exists (select 1 from public.trip_hidden_uses u where u.place_id = h.id);
  perform public.trip_recut_others(d.vehicle_id, v_changed, v_trip);

  update public.car_trip_drafts set status = 'used', used_at = now(), trip_id = v_trip, choice = coalesce(p_choice, '{}'::jsonb) where id = d.id;
  return jsonb_build_object('ok', true, 'trip_id', v_trip);
end;
$$;

create function public.trip_hidden_place_forget(p_place uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
begin
  if auth.uid() is null or v_vehicle is null then
    return jsonb_build_object('error', 'not_found');
  end if;
  perform pg_advisory_xact_lock(hashtext('public.trip_hidden_places:' || v_vehicle::text));
  if not exists (select 1 from public.trip_hidden_places where id = p_place and vehicle_id = v_vehicle) then
    return jsonb_build_object('error', 'not_found');
  end if;
  if exists (select 1 from public.trip_hidden_uses where place_id = p_place) then
    return jsonb_build_object('error', 'in_use');
  end if;
  delete from public.trip_hidden_places where id = p_place;
  return jsonb_build_object('ok', true);
end;
$$;

-- 6. The signed call of the car, with `drives` ----------------------------------------

-- The rules of «Contract of drives» (specs/trip-publish.md). Anything odd: false.
create function public.car_trip_drives_ok(p_drives jsonb, p_trips integer, p_distance numeric, p_start bigint, p_end bigint, p_points integer)
returns boolean
language plpgsql
immutable
set search_path = public
as $$
declare
  d jsonb;
  v_prev bigint := p_start;
  v_points integer := 0;
  v_km numeric := 0;
begin
  if jsonb_typeof(p_drives) <> 'array' or jsonb_array_length(p_drives) <> p_trips then
    return false;
  end if;
  for d in select value from jsonb_array_elements(p_drives) loop
    if jsonb_typeof(d) <> 'object' or not d ?& array['started_at', 'ended_at', 'driving_s', 'distance_km', 'points'] then
      return false;
    end if;
    if exists (select 1 from jsonb_each(d) e where e.key not in
         ('started_at', 'ended_at', 'driving_s', 'distance_km', 'points', 'energy_kwh', 'start_soc', 'end_soc', 'climate_pct', 'temp_c', 'temp_approx')
         or (e.key <> 'temp_approx' and jsonb_typeof(e.value) <> 'number')) then
      return false;
    end if;
    if exists (select 1 from jsonb_each_text(d) e where e.key not in ('temp_approx', 'distance_km', 'energy_kwh') and e.value::numeric % 1 <> 0)
       or (d ? 'temp_approx' and (d -> 'temp_approx' <> 'true'::jsonb or not d ? 'temp_c'))
       or (d ->> 'started_at')::numeric < v_prev or (d ->> 'ended_at')::numeric < (d ->> 'started_at')::numeric or (d ->> 'ended_at')::numeric > p_end
       or (d ->> 'driving_s')::numeric not between 1 and 604800
       or (d ->> 'distance_km')::numeric not between 0 and 5000
       or (d ->> 'points')::numeric not between 0 and 2000
       or (d ->> 'energy_kwh')::numeric not between 0 and 1000
       or (d ->> 'start_soc')::numeric not between 0 and 100 or (d ->> 'end_soc')::numeric not between 0 and 100
       or (d ->> 'climate_pct')::numeric not between 0 and 100
       or (d ->> 'temp_c')::numeric not between -40 and 70 then
      return false;
    end if;
    v_prev := (d ->> 'ended_at')::numeric::bigint;
    v_points := v_points + (d ->> 'points')::numeric::integer;
    v_km := v_km + (d ->> 'distance_km')::numeric;
  end loop;
  return v_points = p_points and abs(v_km - p_distance) <= 0.1 * p_trips;
exception when others then
  return false;
end;
$$;

create or replace function public.car_submit_trip_draft(p_device_id uuid, p_ts bigint, p_draft jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_client uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_trips integer;
  v_dist numeric;
  v_energy numeric;
  v_ssoc integer;
  v_esoc integer;
  v_speed numeric;
  v_route jsonb;
  v_charges jsonb;
  v_pair jsonb;
  v_c jsonb;
  v_rows integer;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then
    return jsonb_build_object('error', 'bad_request');
  end if;

  begin
    v_client := (p_draft ->> 'client_id')::uuid;
    v_start := to_timestamp((p_draft ->> 'started_at')::bigint / 1000.0);
    v_end := to_timestamp((p_draft ->> 'ended_at')::bigint / 1000.0);
    v_trips := (p_draft ->> 'trip_count')::integer;
    v_dist := (p_draft ->> 'distance_km')::numeric;
    v_energy := (p_draft ->> 'energy_kwh')::numeric;
    v_ssoc := (p_draft ->> 'start_soc')::integer;
    v_esoc := (p_draft ->> 'end_soc')::integer;
    v_speed := (p_draft ->> 'avg_speed_kmh')::numeric;
    v_route := coalesce(p_draft -> 'route', '[]'::jsonb);
    v_charges := coalesce(p_draft -> 'charges', '[]'::jsonb);
  exception when others then
    return jsonb_build_object('error', 'bad_request');
  end;

  if v_client is null or v_start is null or v_end is null or v_end < v_start
     or v_end > now() + interval '5 minutes' or v_start < now() - interval '90 days'
     or v_trips is null or v_trips < 1 or v_trips > 20
     or v_dist is null or v_dist < 0 or v_dist > 5000
     or (v_energy is not null and (v_energy < 0 or v_energy > 1000))
     or (v_ssoc is not null and (v_ssoc < 0 or v_ssoc > 100))
     or (v_esoc is not null and (v_esoc < 0 or v_esoc > 100))
     or (v_speed is not null and (v_speed < 0 or v_speed > 250))
     or jsonb_typeof(v_route) <> 'array' or jsonb_array_length(v_route) > 2000
     or jsonb_typeof(v_charges) <> 'array' or jsonb_array_length(v_charges) > 30 then
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- every route element is [lat, lon] with numbers in range
  for v_pair in select value from jsonb_array_elements(v_route) loop
    if jsonb_typeof(v_pair) <> 'array' or jsonb_array_length(v_pair) <> 2
       or jsonb_typeof(v_pair -> 0) <> 'number' or jsonb_typeof(v_pair -> 1) <> 'number'
       or (v_pair ->> 0)::numeric not between -90 and 90 or (v_pair ->> 1)::numeric not between -180 and 180 then
      return jsonb_build_object('error', 'bad_request');
    end if;
  end loop;

  -- every charge is an object with known keys and numbers in range (lat/lon optional together)
  for v_c in select value from jsonb_array_elements(v_charges) loop
    if jsonb_typeof(v_c) <> 'object'
       or exists (select 1 from jsonb_object_keys(v_c) k
                  where k not in ('started_at', 'ended_at', 'start_soc', 'end_soc', 'energy_kwh', 'end_reason', 'lat', 'lon'))
       or jsonb_typeof(v_c -> 'started_at') <> 'number' or jsonb_typeof(v_c -> 'ended_at') <> 'number'
       or (v_c ->> 'ended_at')::numeric < (v_c ->> 'started_at')::numeric
       or (v_c ? 'start_soc' and (v_c ->> 'start_soc')::numeric not between 0 and 100)
       or (v_c ? 'end_soc' and (v_c ->> 'end_soc')::numeric not between 0 and 100)
       or (v_c ? 'energy_kwh' and (v_c ->> 'energy_kwh')::numeric not between 0 and 200)
       or (v_c ? 'end_reason' and (v_c ->> 'end_reason') not in ('completa', 'limite', 'desenchufado', 'fallo', 'detenida', 'sin_datos'))
       or ((v_c ? 'lat') <> (v_c ? 'lon'))
       or (v_c ? 'lat' and ((v_c ->> 'lat')::numeric not between -90 and 90 or (v_c ->> 'lon')::numeric not between -180 and 180)) then
      return jsonb_build_object('error', 'bad_request');
    end if;
  end loop;

  -- what each drive was, when the car sends it
  if p_draft ? 'drives' and not public.car_trip_drives_ok(p_draft -> 'drives', v_trips, v_dist, (p_draft ->> 'started_at')::bigint,
                                                        (p_draft ->> 'ended_at')::bigint, jsonb_array_length(v_route)) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  insert into public.car_trip_drafts
    (vehicle_id, device_id, client_id, started_at, ended_at, trip_count, distance_km, energy_kwh,
     start_soc, end_soc, avg_speed_kmh, route, charges, drives)
  values
    (g.accepted_vehicle, p_device_id, v_client, v_start, v_end, v_trips, round(v_dist, 1),
     case when v_energy is null then null else round(v_energy, 2) end,
     v_ssoc, v_esoc, case when v_speed is null then null else round(v_speed, 1) end, v_route, v_charges, p_draft -> 'drives')
  on conflict (vehicle_id, client_id) do nothing;
  get diagnostics v_rows = row_count;

  -- D7: at most 50 pending drafts per vehicle; the oldest pending ones go
  if v_rows > 0 then
    delete from public.car_trip_drafts d
     where d.vehicle_id = g.accepted_vehicle and d.status = 'pending'
       and d.id in (select id from public.car_trip_drafts
                     where vehicle_id = g.accepted_vehicle and status = 'pending'
                     order by received_at desc offset 50);
  end if;

  return jsonb_build_object('ok', true, 'stored', v_rows > 0);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

-- 7. Privileges -----------------------------------------------------------------------

-- Everything above is internal except the three calls.
revoke execute on function public.trip_log_returns_draft() from public, anon, authenticated;
revoke execute on function public.trip_geo_km(double precision, double precision, double precision, double precision) from public, anon, authenticated;
revoke execute on function public.trip_same_place_km() from public, anon, authenticated;
revoke execute on function public.trip_draw_centers() from public, anon, authenticated;
revoke execute on function public.trip_area(double precision, double precision, jsonb, integer) from public, anon, authenticated;
revoke execute on function public.trip_in_areas(jsonb, double precision, double precision) from public, anon, authenticated;
revoke execute on function public.trip_cut_lines(jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.trip_round_distance(numeric, integer) from public, anon, authenticated;
revoke execute on function public.trip_round_soc(numeric, integer) from public, anon, authenticated;
revoke execute on function public.trip_round_climate(numeric, integer) from public, anon, authenticated;
revoke execute on function public.trip_round_drives(jsonb, integer) from public, anon, authenticated;
revoke execute on function public.trip_blank_stop(jsonb, integer) from public, anon, authenticated;
revoke execute on function public.trip_publish_compute(public.car_trip_drafts, jsonb) from public, anon, authenticated;
revoke execute on function public.trip_recut_others(uuid, uuid[], uuid) from public, anon, authenticated;
revoke execute on function public.trip_publish_draft(uuid) from public, anon, authenticated;
revoke execute on function public.trip_publish_preview(uuid, jsonb) from public, anon;
revoke execute on function public.trip_publish(uuid, jsonb, jsonb, text) from public, anon;
revoke execute on function public.trip_hidden_place_forget(uuid) from public, anon;
revoke execute on function public.car_trip_drives_ok(jsonb, integer, numeric, bigint, bigint, integer) from public, anon, authenticated;
grant execute on function public.trip_publish_preview(uuid, jsonb) to authenticated;
grant execute on function public.trip_publish(uuid, jsonb, jsonb, text) to authenticated;
grant execute on function public.trip_hidden_place_forget(uuid) to authenticated;

revoke execute on function public.car_submit_trip_draft(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.car_submit_trip_draft(uuid, bigint, jsonb) to service_role;
