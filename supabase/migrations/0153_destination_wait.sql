-- «Enviar al auto»: a destination waits up to 15 minutes for the car (issue #290, specs/car-navigate-b2.md R1). NOT APPLIED. Applying it
-- needs the lead's explicit OK: `npx supabase db push`. No Edge Function change and no new types: the same arguments and answers. Deploy the
-- site after it: its texts say 15 minutes.
-- Needs 0151, whose create_car_order this is, with two changes:
--   * an order's expires_at is written here, 15 minutes for `navigate` and 2 minutes for every other kind (the table's default, 0052,
--     stays at 2);
--   * a waiting destination is replaced only by a newer destination, and a waiting order of another kind only by a newer one that is not a
--     destination. So at most two wait for a car, and the poll (at most 3, oldest first) hands both over.
-- The expiry is still decided by the server's clock when the car asks
-- (car_poll_orders and car_orders_expire read expires_at; neither changes). Orders already waiting keep the time they have.
-- Anon surface added: none.
-- Rollback: create the function again from 0151.

create or replace function public.create_car_order(p_kind text, p_args jsonb, p_car uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_per_minute constant integer := 6;
  max_per_hour constant integer := 40;
  order_wait constant interval := interval '2 minutes';
  destination_wait constant interval := interval '15 minutes';
  v_vehicle uuid := public.current_user_vehicle_id();
  v_args jsonb := coalesce(p_args, '{}'::jsonb);
  v_pct integer;
  v_lat numeric;
  v_lon numeric;
  v_label text;
  v_id uuid;
  v_car record;
begin
  if auth.uid() is null or v_vehicle is null then
    return jsonb_build_object('error', 'no_car');
  end if;
  select * into v_car from public.car_connected(v_vehicle, p_car);
  if v_car.refused is not null then
    return jsonb_build_object('error', v_car.refused);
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

  -- «Liberar el auto» holds the same lock: after waiting for it, the car may have no screen left.
  if not exists (select 1 from public.car_devices d where d.car_id = v_car.car and d.revoked_at is null) then
    return jsonb_build_object('error', 'no_car');
  end if;

  if (select count(*) from public.car_orders o
       where o.vehicle_id = v_vehicle and o.created_at > now() - interval '1 minute') >= max_per_minute
     or (select count(*) from public.car_orders o
          where o.vehicle_id = v_vehicle and o.created_at > now() - interval '1 hour') >= max_per_hour then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  perform public.car_orders_expire(v_vehicle);
  -- The latest destination and the latest of the other orders are what the car runs: each supersedes only what waits of its own sort.
  update public.car_orders o
     set state = 'expired', result_code = 'superseded', finished_at = now()
   where o.car_id = v_car.car and o.state = 'queued' and (o.kind = 'navigate') = (p_kind = 'navigate');

  insert into public.car_orders (vehicle_id, car_id, created_by, kind, args, expires_at)
  values (v_vehicle, v_car.car, auth.uid(), p_kind, v_args,
          now() + case when p_kind = 'navigate' then destination_wait else order_wait end)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke execute on function public.create_car_order(text, jsonb, uuid) from public, anon;
grant execute on function public.create_car_order(text, jsonb, uuid) to authenticated;
