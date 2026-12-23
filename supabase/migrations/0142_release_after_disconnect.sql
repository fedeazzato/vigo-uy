-- Selling a car: «Liberar el auto» also counts a screen that was disconnected first (specs/selling-a-car.md R4, issue #262).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`. No Edge Function change, no site change, same signatures
-- (nothing changes in src/lib/database.types.ts but the new column). Needs 0097, 0110, 0111.
--
-- Until now release_my_car recorded the handover only while a screen was still active, so a seller who disconnected the screen in the car
-- and released later got no waiting period: the installer slot stayed taken and the family was not told.
--   * car_devices.left_car_hash: the request-code hash the screen had when it was disconnected. 0097 forgets act_car_hash at that moment
--     and still does (every rule about what is linked reads that one); this copy is read by release_my_car only, is not granted to any
--     client, and is wiped at the first disconnect of any screen after its 30 days.
--   * release_my_car, only when the family has no active screen: counts the screens disconnected
--       - in the last 30 days (the slot's own waiting period: the limit only bounds how long the code is kept and how old a screen still
--         speaks for the car; it gives nobody a slot earlier, because the 30 days of 0111 start at the release, not at the disconnect);
--       - since the family's last release (so releasing twice records, notifies and starts nothing the second time);
--       - whose car no other family has connected since, also if that family has disconnected it again.
--     With an active screen it does exactly what it did: a disconnected screen of another car is never swept along.
-- The slot cannot be freed more often than before: one release per disconnect, each car waits its 30 days, a car already waiting keeps its
-- first date (0111), and asking for a new install code puts it back.
-- Screens disconnected before this migration kept no code: releasing them records the handover and tells the family, but frees no slot.
--
-- Anon surface added: none.

-- 1. What a disconnected screen leaves behind ----------------------------------------------------------------------------------------------------

alter table public.car_devices
  add column if not exists left_car_hash bytea check (left_car_hash is null or octet_length(left_car_hash) = 10);

create index if not exists car_devices_left_car_hash_idx on public.car_devices (left_car_hash) where left_car_hash is not null;

comment on column public.car_devices.left_car_hash is
  'act_car_hash as it was when the screen was disconnected, kept 30 days for «Liberar el auto» (0142). Not granted to any client role.';

-- 0097's trigger function (its trigger stays): the reported code is forgotten, its copy kept for the release, old copies wiped. The wipe
-- names no revoked_at, so it does not fire the unlink triggers again; a row somebody else holds is left for the next time.
create or replace function public.car_devices_forget_act()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.revoked_at is not null and old.revoked_at is null then
    new.left_car_hash := old.act_car_hash;
    new.act_car_hash := null;
    new.act_seen_at := null;
    update public.car_devices d set left_car_hash = null
     where d.id in (select x.id from public.car_devices x
                     where x.left_car_hash is not null and x.revoked_at < now() - interval '30 days' and x.id <> new.id
                       for update skip locked);
  end if;
  return new;
end;
$$;

-- 2. The release ---------------------------------------------------------------------------------------------------------------------------------

-- 0110's release; the change is step 1b and the variables it needs. Returns {ok: true, screens, orders, data_deleted} or {ok: false, reason} with reason no_vehicle | view_only. Raises only 'No autorizado.'.
create or replace function public.release_my_car(p_delete_data boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_vehicle uuid;
  v_hashes bytea[];
  v_screens integer;
  v_orders integer;
  v_name text;
  v_delete boolean := coalesce(p_delete_data, false);
  v_last timestamptz;
begin
  if v_uid is null then
    raise exception 'No autorizado.';
  end if;
  v_vehicle := public.current_user_vehicle_id();
  if v_vehicle is null then
    return jsonb_build_object('ok', false, 'reason', 'no_vehicle');
  end if;
  if not public.can_control_car(v_vehicle) then
    return jsonb_build_object('ok', false, 'reason', 'view_only');
  end if;

  -- one release at a time per family, and no order slips in between (create_car_order takes the same lock)
  perform pg_advisory_xact_lock(hashtext('public.car_orders:' || v_vehicle::text));

  -- 1. the screens (the hashes are read first: 0097's trigger clears them on revoke)
  select coalesce(array_agg(distinct d.act_car_hash) filter (where d.act_car_hash is not null), '{}'), count(*)
    into v_hashes, v_screens
    from public.car_devices d
   where d.vehicle_id = v_vehicle and d.revoked_at is null;

  update public.car_devices d
     set revoked_at = now(), revoked_by = v_uid
   where d.vehicle_id = v_vehicle and d.revoked_at is null;

  -- 1b. no active screen: the ones the family disconnected first count, back to its last release or 30 days (the header says why)
  if v_screens = 0 then
    select max(h.released_at) into v_last from public.car_handovers h where h.vehicle_id = v_vehicle;
    select coalesce(array_agg(distinct d.left_car_hash) filter (where d.left_car_hash is not null), '{}'),
           count(distinct coalesce(encode(d.left_car_hash, 'hex'), d.id::text))
      into v_hashes, v_screens
      from public.car_devices d
     where d.vehicle_id = v_vehicle
       and d.revoked_at > now() - interval '30 days'
       and (v_last is null or d.revoked_at > v_last)
       and not exists (
         select 1 from public.car_devices o
          where o.vehicle_id <> v_vehicle
            and o.created_at > d.revoked_at
            and coalesce(o.act_car_hash, o.left_car_hash) = d.left_car_hash);
  end if;

  -- 2. open consents of the family
  delete from public.car_link_consents c where c.vehicle_id = v_vehicle and c.used_at is null;

  -- 3. waiting orders and the pending guest mode request
  update public.car_orders o
     set state = 'cancelled', finished_at = now()
   where o.vehicle_id = v_vehicle and o.state in ('queued', 'taken');
  get diagnostics v_orders = row_count;

  update public.car_guest_requests r
     set state = 'cancelled', finished_at = now()
   where r.vehicle_id = v_vehicle and r.state = 'pending';

  -- 4. locations, at once
  delete from public.car_parking_spots where vehicle_id = v_vehicle;
  delete from public.car_location where vehicle_id = v_vehicle;

  -- 5. the car data, only when asked
  if v_delete then
    delete from public.car_battery_samples where vehicle_id = v_vehicle;
    delete from public.car_drive_samples where vehicle_id = v_vehicle;
    delete from public.car_fault_events where vehicle_id = v_vehicle;
    delete from public.car_odometer_log where vehicle_id = v_vehicle;
  end if;

  if v_screens > 0 then
    -- 6. the record
    insert into public.car_handovers (vehicle_id, released_by, screens, car_hashes, data_deleted)
    values (v_vehicle, v_uid, v_screens, v_hashes, v_delete);

    -- 7. the other members are told (a notice never blocks the release)
    begin
      select coalesce(public.car_order_sender(p.display_name), 'Alguien de tu familia') into v_name
        from public.profiles p where p.id = v_uid;
      insert into public.notifications (user_id, kind, actor_id, title)
      select m.user_id, 'car_released', v_uid, left(coalesce(v_name, 'Alguien de tu familia') || ' liberó el auto', 200)
        from public.vehicle_members m
       where m.vehicle_id = v_vehicle and m.user_id <> v_uid;
    exception when others then
      null;
    end;
  end if;

  return jsonb_build_object('ok', true, 'screens', v_screens, 'orders', v_orders, 'data_deleted', v_delete);
end;
$$;

revoke execute on function public.release_my_car(boolean) from public, anon;
grant execute on function public.release_my_car(boolean) to authenticated;
