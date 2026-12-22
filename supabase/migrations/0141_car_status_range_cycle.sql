-- Car status: the test cycle of the range (specs/range-cycle.md, issue #260). One optional key more in the car's status snapshot:
--   range_cycle text   'CLTC' | 'WLTP' | 'NEDC': the cycle range_km belongs to, as the owner chose it in the car
-- Optional: cars that do not send it keep working; null = not known, and the site then shows the range without a name.
--
-- Trust model unchanged (0045/0048/0052/0054): the Edge Function `car-device` verifies the signature and the shape, and
-- car_store_status validates again. Members read their own vehicle's row (0048 policy). No new function, no new anon surface.
--
-- NOT APPLIED (owner OK required). Order: `npx supabase db push`, deploy `car-device`, `npm run gen:types`. The site and the car app may go
-- before or after: the site reads without the column while it does not exist, and a car whose snapshot is refused for the new key sends
-- it again without it.

alter table public.car_status
  add column if not exists range_cycle text check (range_cycle in ('CLTC', 'WLTP', 'NEDC'));

comment on column public.car_status.range_cycle is
  'Test cycle of range_km (CLTC, WLTP, NEDC); null = not known (specs/range-cycle.md).';

-- Replaces car_store_status as defined in 0054. Same signature, contract and checks, plus range_cycle.
create or replace function public.car_store_status(p_vehicle_id uuid, p_device_id uuid, p_status jsonb, p_live boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_event text;
  v_observed timestamptz;
  v_soc integer;
  v_range integer;
  v_charging boolean;
  v_plugged boolean;
  v_reason text;
  v_remain integer;
  v_limit integer;
  v_remote boolean;
  v_fw text;
  v_odo integer;
  v_cycle text;
  v_rows integer;
begin
  if p_status is null or jsonb_typeof(p_status) <> 'object' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- Unknown keys: nothing extra (e.g. a location) can be stored.
  if exists (select 1 from jsonb_object_keys(p_status) k
             where k not in ('event', 'observed_at', 'soc', 'range_km', 'charging', 'plugged', 'charge_end_reason',
                             'remain_charge_min', 'limit_pct', 'remote_on', 'fw_version', 'odometer_km', 'range_cycle')) then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- fw_version must be a JSON string (or null / absent): a number would otherwise be cast to text silently.
  if p_status ? 'fw_version' and jsonb_typeof(p_status -> 'fw_version') not in ('string', 'null') then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- range_cycle must be a JSON string (or null / absent), one of the three names.
  if p_status ? 'range_cycle' and jsonb_typeof(p_status -> 'range_cycle') not in ('string', 'null') then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- odometer_km must be an integral JSON number (12.5 would round in the cast).
  if p_status ? 'odometer_km' and jsonb_typeof(p_status -> 'odometer_km') <> 'null'
     and (jsonb_typeof(p_status -> 'odometer_km') <> 'number' or (p_status ->> 'odometer_km') !~ '^[0-9]{1,6}$') then
    return jsonb_build_object('error', 'bad_request');
  end if;

  begin
    v_event := p_status ->> 'event';
    v_observed := to_timestamp((p_status ->> 'observed_at')::bigint / 1000.0);
    v_soc := (p_status ->> 'soc')::integer;
    v_range := (p_status ->> 'range_km')::integer;
    v_charging := (p_status ->> 'charging')::boolean;
    v_plugged := (p_status ->> 'plugged')::boolean;
    v_reason := p_status ->> 'charge_end_reason';
    v_remain := (p_status ->> 'remain_charge_min')::integer;
    v_limit := (p_status ->> 'limit_pct')::integer;
    v_remote := (p_status ->> 'remote_on')::boolean;
    v_fw := p_status ->> 'fw_version';
    v_odo := (p_status ->> 'odometer_km')::integer;
    v_cycle := p_status ->> 'range_cycle';
  exception when others then
    return jsonb_build_object('error', 'bad_request');
  end;

  if v_event is null
     or (p_live and v_event <> 'live')
     or (not p_live and v_event not in ('trip_end', 'charge_end'))
     or v_observed is null
     or v_observed > now() + interval '5 minutes'
     or v_observed < now() - interval '7 days'
     or (v_soc is not null and (v_soc < 0 or v_soc > 100))
     or (v_range is not null and (v_range < 0 or v_range > 1500))
     or (v_remain is not null and (v_remain < 0 or v_remain > 1440))
     or (v_limit is not null and (v_limit < 60 or v_limit > 100))
     or (v_fw is not null and v_fw !~ '^[A-Za-z0-9_.-]{1,64}$')
     or (v_odo is not null and (v_odo < 0 or v_odo > 999999))
     or (v_cycle is not null and v_cycle not in ('CLTC', 'WLTP', 'NEDC'))
     or (v_reason is not null and (v_event <> 'charge_end'
         or v_reason not in ('completa', 'limite', 'desenchufado', 'fallo', 'detenida', 'sin_datos'))) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- The cycle names a figure: without the figure it says nothing.
  if v_range is null then
    v_cycle := null;
  end if;

  insert into public.car_status as s
    (vehicle_id, device_id, event, soc, range_km, charging, plugged, charge_end_reason, remain_charge_min, limit_pct,
     remote_on, fw_version, odometer_km, range_cycle, observed_at, received_at)
  values
    (p_vehicle_id, p_device_id, v_event, v_soc, v_range, v_charging, v_plugged, v_reason, v_remain, v_limit,
     v_remote, v_fw, v_odo, v_cycle, v_observed, now())
  on conflict (vehicle_id) do update
    set device_id = excluded.device_id,
        event = excluded.event,
        soc = excluded.soc,
        range_km = excluded.range_km,
        -- Always replaced with the figure it names, also by null: an older name beside a newer figure would be wrong.
        range_cycle = excluded.range_cycle,
        charging = excluded.charging,
        plugged = excluded.plugged,
        charge_end_reason = excluded.charge_end_reason,
        remain_charge_min = excluded.remain_charge_min,
        limit_pct = excluded.limit_pct,
        -- The wave-2 keys change rarely, and a snapshot without them (an older app, a value it could not read) must not wipe a
        -- known value: keep the stored one when the new snapshot says nothing.
        remote_on = coalesce(excluded.remote_on, s.remote_on),
        fw_version = coalesce(excluded.fw_version, s.fw_version),
        odometer_km = coalesce(excluded.odometer_km, s.odometer_km),
        observed_at = excluded.observed_at,
        received_at = excluded.received_at
    where s.observed_at < excluded.observed_at;   -- the newest snapshot wins; a late older one is ignored
  get diagnostics v_rows = row_count;

  return jsonb_build_object('ok', true, 'stored', v_rows > 0);
end;
$$;

-- create or replace keeps the privileges; restated so this file is self-contained: internal, nobody may call it directly.
revoke execute on function public.car_store_status(uuid, uuid, jsonb, boolean) from public, anon, authenticated, service_role;
