-- Selling a car: «Liberar el auto» (specs/selling-a-car.md R1, issue #210; study specs/ux-account-car-lifecycle.md §3.5, decisions Q1, Q3, Q6,
-- Q7 of 2026-12-16 and the lead's answer of 2026-12-18 on #210: «Also members with control»).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function change: a released
-- screen is told on its next call that it is revoked (car_device_accept, 0045/0052), as after «Desconectar».
--
-- One call, one transaction, so a seller never ends half-released. release_my_car(p_delete_data):
--   1. revokes every active screen of the caller's family (the same revoke as revoke_car_device; one car per family, Q12);
--   2. withdraws the family's open link consents (0103: unused, so a screen cannot link itself silently after the release);
--   3. cancels the family's waiting remote orders (queued or taken, 0052) and its pending guest mode request (0085);
--   4. deletes the family's stored location and parking spots at once (Q7; 0083's unlink trigger does it too, this does not rely on it);
--   5. with p_delete_data (unticked on the page, Q6) deletes the car data the car sent, the four kinds of «Privacidad» (delete_my_car_data,
--      0061: battery, drive, fault, odometer); otherwise keeps it;
--   6. records the release in car_handovers (who, when, the request-code hashes the released screens reported: the installer slot's waiting
--      period, issue #211, reads them);
--   7. notifies the other members, «{nombre} liberó el auto» (Q3). The notice names the member who released it and nobody else.
-- Who: the family's administrator (vehicles.created_by) and members with control (0070 can_control_car). A «view» member is refused.
-- A second call is harmless: with no active screen it revokes nothing, records nothing and notifies nobody; it still deletes what is left
-- (locations, and the data when asked), which is what «the screen was already disconnected» needs (study §3.5, last uncoordinated row).
-- The seller's history, privacy keys, family and beta flag are untouched (study §3.5 table).
--
-- Anon surface added: none. Needs 0045, 0052/0055 (orders), 0058/0098 (notifications), 0061 (car data), 0070 (roles), 0083 (location),
-- 0085 (guest mode), 0097 (act_car_hash), 0103 (consents).

-- 0. The role trigger, fixed (issue #224) -------------------------------------------------------------------------------------------------------
-- 0070's car_role_guard() read new.revoked_at in the same expression that tested the table name; PL/pgSQL resolves that field when it plans
-- the expression, so on car_orders (no such column) every signed-in insert or update raised «record "new" has no field "revoked_at"»
-- (create_car_order, cancel_car_order, and this release's cancelling of orders). Same rules; the field is read only for car_devices.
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

-- 1. The record ---------------------------------------------------------------------------------------------------------------------------------

create table if not exists public.car_handovers (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  released_by uuid references auth.users (id) on delete set null,
  released_at timestamptz not null default now(),
  screens integer not null check (screens >= 1),
  -- the 10-byte request-code hashes the released screens reported (0097); empty when none had reported one
  car_hashes bytea[] not null default '{}',
  data_deleted boolean not null default false
);

create index if not exists car_handovers_vehicle_idx on public.car_handovers (vehicle_id, released_at desc);

comment on table public.car_handovers is
  'One row per «Liberar el auto» that released at least one screen (specs/selling-a-car.md). Written only by release_my_car. No client grant.';

alter table public.car_handovers enable row level security;
revoke all on table public.car_handovers from public, anon, authenticated;

-- 2. The notice kind ----------------------------------------------------------------------------------------------------------------------------
-- 0120's list (applied: 0098's plus the two family_admin_* kinds, #213), plus 'car_released'. 0110 is applied after 0120.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring', 'car_vault_restore',
                  'family_admin_offer', 'family_admin_answer', 'car_released'));

-- 3. The release --------------------------------------------------------------------------------------------------------------------------------

-- Returns {ok: true, screens, orders, data_deleted} or {ok: false, reason} with reason no_vehicle | view_only. Raises only 'No autorizado.'.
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
