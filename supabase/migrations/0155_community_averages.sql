-- Community averages (specs/community-averages.md, issue #299): the consumption and the battery averages are published once a month, for
-- groups of 6 or more cars, and a published figure is never recalculated. NOT APPLIED. Applying it needs the lead's explicit OK:
-- `npx supabase db push`, then deploy car-device (its new actions call the functions of part 5), then the site.
-- Needs 0061 (car data) and 0151 (the guard).
--   1. vehicle_data_sharing: when the consumption choice was made, and where (the site or the car).
--   2. car_drive_samples: six optional figures of a trip; car_submit_data accepts them (0061's, nothing else changes but part 4's call).
--   3. The published months: two tables with no direct access.
--   4. Publishing: internal, at most once a day, started by a signed call of a car (the project has no scheduler).
--   5. The car's two calls: its own participation, and the published averages.
--   6. consumption_atlas() and battery_health_community() read the published months, with the columns they had (trips and km are null).
-- Anon surface added: none.
-- Rollback: create set_vehicle_data_sharing, car_submit_data, consumption_atlas and battery_health_community again from 0061, and drop the new
-- functions; the new columns and tables can stay.

-- 1. The choice ---------------------------------------------------------------------------------------------------------------------------------

alter table public.vehicle_data_sharing
  add column if not exists consumption_atlas_at timestamptz,
  add column if not exists consumption_atlas_by text check (consumption_atlas_by in ('web', 'car'));

comment on column public.vehicle_data_sharing.consumption_atlas_at is
  'When the consumption_atlas choice was made (updated_at moves with every switch). Null = before 0155.';

create or replace function public.set_vehicle_data_sharing(p_key text, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
begin
  if auth.uid() is null or v_vehicle is null or public.is_user_banned(auth.uid()) then
    raise exception 'not allowed';
  end if;
  if p_key not in ('verified_km_public', 'battery_community', 'consumption_atlas', 'eco_league', 'fault_matching')
     or p_on is null then
    raise exception 'bad request';
  end if;
  insert into public.vehicle_data_sharing (vehicle_id) values (v_vehicle) on conflict (vehicle_id) do nothing;
  execute format('update public.vehicle_data_sharing set %I = $1, updated_by = $2, updated_at = now() where vehicle_id = $3', p_key)
    using p_on, auth.uid(), v_vehicle;
  if p_key = 'consumption_atlas' then
    update public.vehicle_data_sharing set consumption_atlas_at = now(), consumption_atlas_by = 'web' where vehicle_id = v_vehicle;
  end if;
end;
$$;

-- How many times a car changed the choice today (at most 10). No client access.
create table if not exists public.car_sharing_changes (
  vehicle_id uuid primary key references public.vehicles (id) on delete cascade,
  day date not null,
  changes smallint not null
);
alter table public.car_sharing_changes enable row level security;
revoke all on public.car_sharing_changes from public, anon, authenticated;

-- 2. The trip's figures -------------------------------------------------------------------------------------------------------------------------

alter table public.car_drive_samples
  add column if not exists pack_wh integer check (pack_wh in (44940, 51870)),
  add column if not exists fast_pct smallint check (fast_pct between 0 and 100),
  add column if not exists climate_pct smallint check (climate_pct between 0 and 100),
  add column if not exists hard_accels integer check (hard_accels between 0 and 10000),
  add column if not exists hard_brakes integer check (hard_brakes between 0 and 10000),
  add column if not exists dense_km numeric(7, 1) check (dense_km between 0 and 2000);

comment on column public.car_drive_samples.pack_wh is 'The battery energy_kwh was worked out with. A trip without it does not count in the averages.';
comment on column public.car_drive_samples.fast_pct is '% of the trip''s time at 100 km/h or more.';
comment on column public.car_drive_samples.climate_pct is '% of the trip''s time with the climate control on.';
comment on column public.car_drive_samples.dense_km is 'The km hard_accels and hard_brakes were counted over.';

-- 3. The published months -----------------------------------------------------------------------------------------------------------------------

create table if not exists public.consumption_months (
  month date not null check (extract(day from month) = 1),
  speed_band text not null check (speed_band in ('lt30', '30_60', '60_90', 'ge90')),
  temp_band text not null check (temp_band in ('lt10', '10_25', 'gt25')),
  cars smallint not null check (cars in (6, 10, 20)),
  kwh_per_100km numeric(4, 1) not null,
  fast_pct smallint,
  climate_pct smallint,
  hard_accels smallint,
  hard_brakes smallint,
  published_at timestamptz not null default now(),
  primary key (month, speed_band, temp_band)
);
create table if not exists public.battery_months (
  month date not null check (extract(day from month) = 1),
  model text not null,
  km_band integer not null,
  cars smallint not null check (cars in (6, 10, 20)),
  capacity_kwh numeric(5, 1) not null,
  published_at timestamptz not null default now(),
  primary key (month, model, km_band)
);
-- One row: the last day it was looked at.
create table if not exists public.community_averages_state (
  id boolean primary key default true check (id),
  last_run date not null
);
comment on table public.consumption_months is
  'Consumption averages, one row per month and group, written once and never updated (specs/community-averages.md). cars = at least that many.';
comment on table public.battery_months is
  'Battery capacity medians, one row per month, model and 20 000 km band, written once and never updated (specs/community-averages.md).';

alter table public.consumption_months enable row level security;
alter table public.battery_months enable row level security;
alter table public.community_averages_state enable row level security;
revoke all on public.consumption_months, public.battery_months, public.community_averages_state from public, anon, authenticated;

-- 4. Publishing ---------------------------------------------------------------------------------------------------------------------------------

-- The number of cars as it is shown: at least 6, 10 or 20; null = too few to publish.
create or replace function public.community_cars(p_cars bigint)
returns smallint
language sql
immutable
set search_path = public
as $$
  select (case when p_cars >= 20 then 20 when p_cars >= 10 then 10 when p_cars >= 6 then 6 end)::smallint
$$;

-- Writes the groups that are due and not published yet. A month is due from day 8 of the next one and for 90 days. A family counts as one car,
-- and every car weighs the same. Each extra figure needs 6 cars of its own.
create or replace function public.community_averages_publish(p_today date default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'America/Montevideo')::date);
  v_month date;
  v_from timestamptz;
  v_to timestamptz;
  v_rows integer;
  v_total integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('public.community_averages'));
  for v_month in
    select m::date
      from generate_series(date_trunc('month', v_today::timestamp) - interval '6 months', date_trunc('month', v_today::timestamp), interval '1 month') m
     where v_today >= (m + interval '1 month')::date + 7
       and v_today < (m + interval '1 month')::date + 7 + 90
  loop
    v_from := v_month::timestamp at time zone 'America/Montevideo';
    v_to := (v_month + interval '1 month') at time zone 'America/Montevideo';

    insert into public.consumption_months
      (month, speed_band, temp_band, cars, kwh_per_100km, fast_pct, climate_pct, hard_accels, hard_brakes)
    with trips as (
      select s.vehicle_id, s.distance_km as km, s.energy_kwh as kwh, s.fast_pct as fast, s.climate_pct as climate, s.hard_accels as accels,
             s.hard_brakes as brakes, s.dense_km,
             case when s.avg_speed_kmh < 30 then 'lt30' when s.avg_speed_kmh < 60 then '30_60' when s.avg_speed_kmh < 90 then '60_90'
                  else 'ge90' end as speed_band,
             case when s.temp_c < 10 then 'lt10' when s.temp_c <= 25 then '10_25' else 'gt25' end as temp_band
        from public.car_drive_samples s
        join public.vehicle_data_sharing v on v.vehicle_id = s.vehicle_id and v.consumption_atlas
       where s.started_at >= v_from and s.started_at < v_to
         and s.pack_wh is not null and s.energy_kwh is not null and s.avg_speed_kmh is not null and s.temp_c is not null
         and s.distance_km >= 5
         and s.energy_kwh * 100 / s.distance_km between 3 and 60          -- drop implausible trips
    ), car as (
      select t.speed_band, t.temp_band, t.vehicle_id,
             sum(t.kwh) * 100 / sum(t.km) as kwh100,
             sum(t.fast * t.km) / nullif(sum(t.km) filter (where t.fast is not null), 0) as fast,
             sum(t.climate * t.km) / nullif(sum(t.km) filter (where t.climate is not null), 0) as climate,
             case when sum(t.dense_km) filter (where t.accels is not null) >= 30
                  then sum(t.accels) filter (where t.dense_km is not null) * 100 / sum(t.dense_km) filter (where t.accels is not null) end as accels,
             case when sum(t.dense_km) filter (where t.brakes is not null) >= 30
                  then sum(t.brakes) filter (where t.dense_km is not null) * 100 / sum(t.dense_km) filter (where t.brakes is not null) end as brakes
        from trips t
       group by t.speed_band, t.temp_band, t.vehicle_id
      having count(*) >= 3 and sum(t.km) >= 30
    )
    select v_month, c.speed_band, c.temp_band, public.community_cars(count(*)), round(avg(c.kwh100) * 2) / 2,
           case when count(c.fast) >= 6 then round(avg(c.fast) / 5) * 5 end,
           case when count(c.climate) >= 6 then round(avg(c.climate) / 5) * 5 end,
           case when count(c.accels) >= 6 then round(avg(c.accels)) end,
           case when count(c.brakes) >= 6 then round(avg(c.brakes)) end
      from car c
     group by c.speed_band, c.temp_band
    having count(*) >= 6
    on conflict (month, speed_band, temp_band) do nothing;
    get diagnostics v_rows = row_count;
    v_total := v_total + v_rows;

    insert into public.battery_months (month, model, km_band, cars, capacity_kwh)
    with car as (
      select coalesce(f.model, 'sin_modelo') as model, (s.odometer_km / 20000) * 20000 as km_band, s.vehicle_id,
             percentile_cont(0.5) within group (order by s.capacity_kwh) as cap
        from public.car_battery_samples s
        join public.vehicles f on f.id = s.vehicle_id
        join public.vehicle_data_sharing v on v.vehicle_id = s.vehicle_id and v.battery_community
       where s.ended_at >= v_from and s.ended_at < v_to and s.capacity_kwh is not null and s.odometer_km is not null
       group by 1, 2, 3
    )
    select v_month, c.model, c.km_band, public.community_cars(count(*)),
           round(percentile_cont(0.5) within group (order by c.cap)::numeric * 2) / 2
      from car c
     group by c.model, c.km_band
    having count(*) >= 6
    on conflict (month, model, km_band) do nothing;
    get diagnostics v_rows = row_count;
    v_total := v_total + v_rows;
  end loop;
  return v_total;
end;
$$;

-- Called from a car's signed calls: the first one of each day publishes; the others return at once. It never makes the car's call fail.
create or replace function public.community_averages_due()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'America/Montevideo')::date;
begin
  if exists (select 1 from public.community_averages_state s where s.last_run >= v_today)
     or not pg_try_advisory_xact_lock(hashtext('public.community_averages')) then
    return;
  end if;
  insert into public.community_averages_state as s (id, last_run) values (true, v_today)
  on conflict (id) do update set last_run = excluded.last_run where s.last_run < excluded.last_run;
  if not found then
    return;
  end if;
  begin
    perform public.community_averages_publish(v_today);
  exception when others then
    raise warning 'community_averages_publish: %', sqlerrm;   -- tried again tomorrow
  end;
end;
$$;

revoke execute on function public.community_cars(bigint) from public, anon, authenticated;
revoke execute on function public.community_averages_publish(date) from public, anon, authenticated;
revoke execute on function public.community_averages_due() from public, anon, authenticated;

-- 0061's, with the six optional figures of a trip and the daily call above.
create or replace function public.car_submit_data(p_device_id uuid, p_ts bigint, p_draft jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_kind text;
  v_keys text[];
  v_client uuid;
  v_start timestamptz;
  v_end timestamptz;
  v_num jsonb;
  v_rows integer := 0;
  v_today integer;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_kind := p_draft ->> 'kind';
  v_keys := case v_kind
    when 'battery' then array['kind', 'client_id', 'started_at', 'ended_at', 'energy_kwh', 'start_soc', 'end_soc', 'temp_c', 'odometer_km']
    when 'drive' then array['kind', 'client_id', 'started_at', 'ended_at', 'distance_km', 'energy_kwh', 'avg_speed_kmh', 'temp_c',
                            'regen_kwh', 'brake_events', 'regen_pct', 'pack_wh', 'fast_pct', 'climate_pct', 'hard_accels', 'hard_brakes', 'dense_km']
    when 'fault' then array['kind', 'client_id', 'observed_at', 'source', 'code', 'value', 'odometer_km']
  end;
  if v_keys is null or exists (select 1 from jsonb_object_keys(p_draft) k where k <> all (v_keys)) then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- integer keys must be integral JSON numbers (12.5 would round in the cast)
  if exists (select 1 from jsonb_each(p_draft) e
              where e.key in ('start_soc', 'end_soc', 'temp_c', 'odometer_km', 'brake_events', 'value', 'started_at', 'ended_at',
                              'observed_at', 'pack_wh', 'fast_pct', 'climate_pct', 'hard_accels', 'hard_brakes')
                and (jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^-?[0-9]{1,13}$'))
     or exists (select 1 from jsonb_each(p_draft) e
                 where e.key in ('energy_kwh', 'distance_km', 'avg_speed_kmh', 'regen_kwh', 'regen_pct', 'dense_km')
                   and jsonb_typeof(e.value) <> 'number') then
    return jsonb_build_object('error', 'bad_request');
  end if;

  begin
    v_client := (p_draft ->> 'client_id')::uuid;
    v_start := to_timestamp(coalesce(p_draft ->> 'started_at', p_draft ->> 'observed_at')::bigint / 1000.0);
    v_end := to_timestamp(coalesce(p_draft ->> 'ended_at', p_draft ->> 'observed_at')::bigint / 1000.0);
  exception when others then
    return jsonb_build_object('error', 'bad_request');
  end;
  if v_client is null or v_start is null or v_end is null or v_end < v_start
     or v_end > now() + interval '5 minutes' or v_start < now() - interval '90 days' then
    return jsonb_build_object('error', 'bad_request');
  end if;

  execute format('select count(*) from public.%I where vehicle_id = $1 and received_at > now() - interval ''1 day''',
                 case v_kind when 'battery' then 'car_battery_samples' when 'drive' then 'car_drive_samples' else 'car_fault_events' end)
    into v_today using g.accepted_vehicle;
  if v_today >= 200 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  begin
    if v_kind = 'battery' then
      insert into public.car_battery_samples
        (vehicle_id, device_id, client_id, started_at, ended_at, energy_kwh, start_soc, end_soc, temp_c, odometer_km)
      values
        (g.accepted_vehicle, p_device_id, v_client, v_start, v_end, (p_draft ->> 'energy_kwh')::numeric,
         (p_draft ->> 'start_soc')::smallint, (p_draft ->> 'end_soc')::smallint, (p_draft ->> 'temp_c')::smallint,
         (p_draft ->> 'odometer_km')::integer)
      on conflict (vehicle_id, client_id) do nothing;
    elsif v_kind = 'drive' then
      insert into public.car_drive_samples
        (vehicle_id, device_id, client_id, started_at, ended_at, distance_km, energy_kwh, avg_speed_kmh, temp_c, regen_kwh,
         brake_events, regen_pct, pack_wh, fast_pct, climate_pct, hard_accels, hard_brakes, dense_km)
      values
        (g.accepted_vehicle, p_device_id, v_client, v_start, v_end, (p_draft ->> 'distance_km')::numeric,
         (p_draft ->> 'energy_kwh')::numeric, (p_draft ->> 'avg_speed_kmh')::numeric, (p_draft ->> 'temp_c')::smallint,
         (p_draft ->> 'regen_kwh')::numeric, (p_draft ->> 'brake_events')::integer, (p_draft ->> 'regen_pct')::numeric,
         (p_draft ->> 'pack_wh')::integer, (p_draft ->> 'fast_pct')::smallint, (p_draft ->> 'climate_pct')::smallint,
         (p_draft ->> 'hard_accels')::integer, (p_draft ->> 'hard_brakes')::integer, (p_draft ->> 'dense_km')::numeric)
      on conflict (vehicle_id, client_id) do nothing;
    else
      insert into public.car_fault_events (vehicle_id, device_id, client_id, observed_at, source, code, value, odometer_km)
      values
        (g.accepted_vehicle, p_device_id, v_client, v_start, p_draft ->> 'source', p_draft ->> 'code', (p_draft ->> 'value')::integer,
         (p_draft ->> 'odometer_km')::integer)
      on conflict (vehicle_id, client_id) do nothing;
    end if;
    get diagnostics v_rows = row_count;
  exception when check_violation or not_null_violation or numeric_value_out_of_range or invalid_text_representation then
    return jsonb_build_object('error', 'bad_request');
  end;

  perform public.community_averages_due();
  return jsonb_build_object('ok', true, 'stored', v_rows > 0);
end;
$$;

-- 5. The car's calls ----------------------------------------------------------------------------------------------------------------------------

-- Reads the car's participation in the consumption average, or sets it. p_chosen_at = when the owner chose (ms): a choice older than the one
-- kept is ignored, so the answer always says what is in force. Changes consumption_atlas only.
-- {"ok","on","at"(ms or null),"by","drive":2} (drive 2 = the trip's six figures are understood) or {"error"}.
create or replace function public.car_data_sharing(p_device_id uuid, p_ts bigint, p_set boolean default null, p_chosen_at bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_changes_per_day constant integer := 10;
  v_today date := (now() at time zone 'America/Montevideo')::date;
  g record;
  s public.vehicle_data_sharing;
  v_chosen timestamptz;
  v_changes integer;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if (p_set is null) <> (p_chosen_at is null) or p_chosen_at <= 0 or p_chosen_at > p_ts + 300000 then
    return jsonb_build_object('error', 'bad_request');
  end if;
  perform public.community_averages_due();

  if p_set is not null then
    v_chosen := least(to_timestamp(p_chosen_at / 1000.0), now());
    insert into public.vehicle_data_sharing (vehicle_id) values (g.accepted_vehicle) on conflict (vehicle_id) do nothing;
    select * into s from public.vehicle_data_sharing v where v.vehicle_id = g.accepted_vehicle for update;
    if s.consumption_atlas_at is null or v_chosen > s.consumption_atlas_at then
      if s.consumption_atlas is distinct from p_set then
        insert into public.car_sharing_changes as c (vehicle_id, day, changes) values (g.accepted_vehicle, v_today, 1)
        on conflict (vehicle_id) do update
          set changes = case when c.day = excluded.day then c.changes + 1 else 1 end, day = excluded.day
          where c.day <> excluded.day or c.changes < max_changes_per_day
        returning c.changes into v_changes;
        if v_changes is null then
          return jsonb_build_object('error', 'rate_limited');
        end if;
      end if;
      update public.vehicle_data_sharing v
         set consumption_atlas = p_set, consumption_atlas_at = v_chosen, consumption_atlas_by = 'car', updated_by = null, updated_at = now()
       where v.vehicle_id = g.accepted_vehicle;
    end if;
  end if;

  select * into s from public.vehicle_data_sharing v where v.vehicle_id = g.accepted_vehicle;
  return jsonb_build_object('ok', true, 'on', coalesce(s.consumption_atlas, false),
    'at', floor(extract(epoch from s.consumption_atlas_at) * 1000)::bigint, 'by', s.consumption_atlas_by, 'drive', 2);
end;
$$;

-- The last 3 published months of each group, none older than 12 months; only while the car takes part.
-- {"ok","off":true} | {"ok","same":true} (p_have is the version the car has) | {"ok","version","groups":[...]} | {"error"}.
create or replace function public.car_consumption_compare(p_device_id uuid, p_ts bigint, p_have text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_groups jsonb;
  v_version text;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  perform public.community_averages_due();
  if not public.vehicle_shares(g.accepted_vehicle, 'consumption_atlas') then
    return jsonb_build_object('ok', true, 'off', true);
  end if;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'month', to_char(r.month, 'YYYY-MM'), 'speed', r.speed_band, 'temp', r.temp_band, 'cars', r.cars, 'kwh', r.kwh_per_100km,
             'fast', r.fast_pct, 'climate', r.climate_pct, 'accels', r.hard_accels, 'brakes', r.hard_brakes))
           order by r.month desc, r.speed_band, r.temp_band), '[]'::jsonb)
    into v_groups
    from (select m.*, row_number() over (partition by m.speed_band, m.temp_band order by m.month desc) as n
            from public.consumption_months m
           where m.month >= date_trunc('month', now() at time zone 'America/Montevideo') - interval '12 months') r
   where r.n <= 3;
  v_version := left(md5(v_groups::text), 16);
  if p_have = v_version then
    return jsonb_build_object('ok', true, 'same', true);
  end if;
  return jsonb_build_object('ok', true, 'version', v_version, 'groups', v_groups);
end;
$$;

revoke execute on function public.car_data_sharing(uuid, bigint, boolean, bigint) from public, anon, authenticated;
revoke execute on function public.car_consumption_compare(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.car_data_sharing(uuid, bigint, boolean, bigint) to service_role;
grant execute on function public.car_consumption_compare(uuid, bigint, text) to service_role;

-- 6. What the site reads ------------------------------------------------------------------------------------------------------------------------

-- The tables by season, temperature and speed are made from the groups published in the last 12 months, and from nothing else.
create or replace function public.consumption_atlas()
returns table (dimension text, bucket text, vehicles integer, trips integer, km numeric, kwh_per_100km numeric)
language sql
stable
security definer
set search_path = public
as $$
  with p as (
    select m.*, case extract(month from m.month)::int
                  when 12 then 'verano' when 1 then 'verano' when 2 then 'verano'
                  when 3 then 'otono' when 4 then 'otono' when 5 then 'otono'
                  when 6 then 'invierno' when 7 then 'invierno' when 8 then 'invierno'
                  else 'primavera' end as season
      from public.consumption_months m
     where m.month >= date_trunc('month', now() at time zone 'America/Montevideo') - interval '12 months'
  ), b as (
    select 'season' as dimension, p.season as bucket, p.cars, p.kwh_per_100km from p
    union all select 'temp', p.temp_band, p.cars, p.kwh_per_100km from p
    union all select 'speed', p.speed_band, p.cars, p.kwh_per_100km from p
  )
  select b.dimension, b.bucket, max(b.cars)::int, null::int, null::numeric, round(sum(b.kwh_per_100km * b.cars) / sum(b.cars), 1)
    from b
   group by b.dimension, b.bucket
   order by b.dimension, b.bucket
$$;

-- The last published month of each model and 20 000 km band, none older than 12 months.
create or replace function public.battery_health_community()
returns table (model text, km_band integer, vehicles integer, median_capacity_kwh numeric)
language sql
stable
security definer
set search_path = public
as $$
  select distinct on (m.model, m.km_band) m.model, m.km_band, m.cars::int, m.capacity_kwh
    from public.battery_months m
   where m.month >= date_trunc('month', now() at time zone 'America/Montevideo') - interval '12 months'
   order by m.model, m.km_band, m.month desc
$$;
