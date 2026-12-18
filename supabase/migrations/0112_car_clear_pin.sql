-- «Quitar el PIN» (specs/car-clear-pin.md, issue #220; study specs/ux-account-car-lifecycle.md Q8, and the lead's decision of 2026-12-18 on
-- #220: «Any time, PIN predates the link»). A member with control of the family the car is linked to can ask the car to clear its owner PIN,
-- so a buyer who got the car with the seller's PIN is not locked out. It is one more kind of the E3 remote order (0052/0055): kind
-- 'clear_pin', args exactly {}.
--
-- The CAR is the judge, the server only carries the order: the car clears the PIN only while that PIN was set BEFORE the car was linked to
-- the family it is linked to now (the previous owner's PIN), and then asks for a new PIN at once. A PIN chosen after the current link is
-- refused with the new result code 'pin_current'; a car with no PIN answers 'no_pin'. The server sets no time window (the lead's decision).
-- Who may send it: the family's administrator and members with control, as every order (0070's car_role_guard trigger); a «view» member is
-- refused by the trigger.
--
-- Trust model unchanged: the web writes only through create_car_order (members, rate-limited), the car only through the signed, guarded
-- car_poll_orders / car_order_result. No anon surface.
--
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, deploy `car-device` (it accepts the two new result codes),
-- then `npm run gen:types`. The button stays hidden until the site is built with VITE_CAR_CLEAR_PIN=1, after the car release that runs it.
-- Needs 0052, 0055, 0070.

-- 0. The role trigger, fixed (issue #224) -------------------------------------------------------------------------------------------------------
-- Byte for byte the body of 0110's fix (PR #226), so the two migrations can land in either order. 0070's car_role_guard() read new.revoked_at
-- in the same expression that tested the table name; PL/pgSQL resolves that field when it plans the expression, so on car_orders (no such
-- column) every signed-in insert or update raised «record "new" has no field "revoked_at"». Same rules; the field is read only for car_devices.
create or replace function public.car_role_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;                                   -- the car (service role) and migrations
  end if;
  if tg_table_name = 'car_devices' and tg_op = 'UPDATE' then
    if new.revoked_at is not distinct from old.revoked_at then
      return new;                                 -- not a revoke (e.g. last_seen bookkeeping)
    end if;
  end if;
  if not public.can_control_car(new.vehicle_id) then
    raise exception 'Tu permiso en este vehículo es solo ver. Pedile a quien creó el vehículo que te dé control.';
  end if;
  return new;
end;
$$;

revoke all on function public.car_role_guard() from public, anon, authenticated;

-- 1. car_orders: the kind and the two result codes ----------------------------------------------------------------------------------------------
-- The args check (0055 car_orders_args_check) already asks {} of every kind it does not name, so clear_pin needs no change there.
alter table public.car_orders drop constraint car_orders_kind_check;
alter table public.car_orders drop constraint car_orders_result_code_check;

alter table public.car_orders
  add constraint car_orders_kind_check
    check (kind in ('windows_open_all', 'windows_close_all', 'ventilate', 'charge_limit', 'charge_stop', 'navigate', 'clear_pin')),
  add constraint car_orders_result_code_check check (result_code in (
    'ok', 'remote_off', 'not_parked', 'not_calibrated', 'car_wash', 'not_charging', 'car_error', 'busy', 'no_executor',
    'expired_on_car', 'no_app', 'pin_current', 'no_pin', 'not_picked_up', 'superseded'));

-- 2. create_car_order: + clear_pin ---------------------------------------------------------------------------------------------------------------
-- Replaces 0055's definition: identical except the kind list.
create or replace function public.create_car_order(p_kind text, p_args jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_per_minute constant integer := 6;
  max_per_hour constant integer := 40;
  v_vehicle uuid := public.current_user_vehicle_id();
  v_args jsonb := coalesce(p_args, '{}'::jsonb);
  v_pct integer;
  v_lat numeric;
  v_lon numeric;
  v_label text;
  v_id uuid;
begin
  if auth.uid() is null or v_vehicle is null
     or not exists (select 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null) then
    return jsonb_build_object('error', 'no_car');
  end if;

  if p_kind is null
     or p_kind not in ('windows_open_all', 'windows_close_all', 'ventilate', 'charge_limit', 'charge_stop', 'navigate', 'clear_pin')
     or jsonb_typeof(v_args) <> 'object' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  if p_kind = 'charge_limit' then
    -- Exactly {"pct": <integer 60..100>}; unknown keys are refused.
    if not (v_args ? 'pct') or v_args - 'pct' <> '{}'::jsonb
       or jsonb_typeof(v_args -> 'pct') <> 'number' or (v_args ->> 'pct') !~ '^[0-9]{1,3}$' then
      return jsonb_build_object('error', 'bad_request');
    end if;
    v_pct := (v_args ->> 'pct')::integer;
    if v_pct < 60 or v_pct > 100 then
      return jsonb_build_object('error', 'bad_request');
    end if;
    v_args := jsonb_build_object('pct', v_pct);
  elsif p_kind = 'navigate' then
    -- Exactly {"lat","lon","label"}; unknown keys are refused. (0, 0) is refused: it is what a missing coordinate looks like.
    if v_args - 'lat' - 'lon' - 'label' <> '{}'::jsonb or not (v_args ? 'lat' and v_args ? 'lon' and v_args ? 'label')
       or jsonb_typeof(v_args -> 'lat') <> 'number' or jsonb_typeof(v_args -> 'lon') <> 'number'
       or jsonb_typeof(v_args -> 'label') <> 'string' then
      return jsonb_build_object('error', 'bad_request');
    end if;
    v_lat := round((v_args ->> 'lat')::numeric, 6);
    v_lon := round((v_args ->> 'lon')::numeric, 6);
    v_label := public.car_clean_text(v_args ->> 'label', 80);
    if v_lat < -90 or v_lat > 90 or v_lon < -180 or v_lon > 180 or (v_lat = 0 and v_lon = 0)
       or v_label is null or v_label = '' then
      return jsonb_build_object('error', 'bad_request');
    end if;
    v_args := jsonb_build_object('lat', v_lat, 'lon', v_lon, 'label', v_label);
  elsif v_args <> '{}'::jsonb then
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- Serialise the vehicle's order writers so the rate limit cannot be raced.
  perform pg_advisory_xact_lock(hashtext('public.car_orders:' || v_vehicle::text));

  if (select count(*) from public.car_orders o
       where o.vehicle_id = v_vehicle and o.created_at > now() - interval '1 minute') >= max_per_minute
     or (select count(*) from public.car_orders o
          where o.vehicle_id = v_vehicle and o.created_at > now() - interval '1 hour') >= max_per_hour then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  perform public.car_orders_expire(v_vehicle);
  -- The car only ever runs the latest intent: older queued orders are superseded (a new destination replaces an old one too).
  update public.car_orders o
     set state = 'expired', result_code = 'superseded', finished_at = now()
   where o.vehicle_id = v_vehicle and o.state = 'queued';

  insert into public.car_orders (vehicle_id, created_by, kind, args)
  values (v_vehicle, auth.uid(), p_kind, v_args)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- 3. car_order_result: + pin_current, no_pin ------------------------------------------------------------------------------------------------------
-- Replaces 0055's definition: identical except the accepted code list.
create or replace function public.car_order_result(
  p_device_id uuid,
  p_ts bigint,
  p_id uuid,
  p_state text,
  p_code text,
  p_text text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  o public.car_orders;
  v_text text;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  if p_state is null or p_state not in ('done', 'failed')
     or p_code is null or p_code not in ('ok', 'remote_off', 'not_parked', 'not_calibrated', 'car_wash', 'not_charging',
                                         'car_error', 'busy', 'no_executor', 'expired_on_car', 'no_app',
                                         'pin_current', 'no_pin')
     or (p_text is not null and char_length(p_text) > 200) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  select * into o from public.car_orders c where c.id = p_id for update;
  if o.id is null or o.vehicle_id <> g.accepted_vehicle or o.device_id is distinct from p_device_id then
    return jsonb_build_object('error', 'bad_request');
  end if;
  if o.state in ('done', 'failed') and o.state = p_state and o.result_code = p_code then
    return jsonb_build_object('ok', true);
  end if;
  if o.state <> 'taken' then
    return jsonb_build_object('error', 'bad_request');
  end if;

  v_text := nullif(public.car_clean_text(p_text, 200), '');
  update public.car_orders c
     set state = p_state, result_code = p_code, result_text = v_text, finished_at = now()
   where c.id = o.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- 4. Privileges (create or replace keeps them; restated) ----------------------------------------------------------------------------------------
revoke execute on function public.create_car_order(text, jsonb) from public, anon;
grant execute on function public.create_car_order(text, jsonb) to authenticated;
revoke execute on function public.car_order_result(uuid, bigint, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.car_order_result(uuid, bigint, uuid, text, text, text) to service_role;
