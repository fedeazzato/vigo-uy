-- «Borrar mi cuenta» (issue #216, specs/account-deletion.md).
--
-- NOT APPLIED. Written 2026-12-18; apply with `npx supabase db push` (needs the lead's OK), deploy the Edge Function
-- `account-delete`, then `npm run gen:types` (database.types.ts was extended by hand to match this file).
--
-- The account itself is deleted by the Edge Function with the Auth admin API (auth.admin.deleteUser: the service role); every
-- reference to auth.users is `on delete cascade` or `on delete set null` (the audit is in the spec and in
-- scripts/db-checks/account_deletion.mjs, which checks it against all migrations). This file adds what the cascades cannot do:
--
--   account_deletion_summary()          the caller's counts for the page (authenticated)
--   account_delete_prepare(p_user)      the refusal while the person administers a family with other members, and the list of
--                                       families that go with the account (service role only)
--   account_delete_finish(p_vehicles)   after the account is gone: deletes those families when nobody is left in them, so the car's
--                                       data, its screens and its plate go too (service role only)
--
-- A family with other members stays theirs: the person's own entries go with the account, the car's data stays with the family.
-- No function here names a vault table (src/vaultAccess.test.ts): the page counts the Bóveda through RLS, own rows only.

-- 1. The counts ------------------------------------------------------------------------------------------------------------------------

create or replace function public.account_deletion_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_vehicle uuid;
  v_admin boolean := false;
  v_others integer := 0;
  v_car jsonb := null;
begin
  if v_user is null then
    raise exception 'not allowed';
  end if;

  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = v_user limit 1;
  if v_vehicle is not null then
    select coalesce(v.created_by = v_user, false) into v_admin from public.vehicles v where v.id = v_vehicle;
    select count(*) into v_others from public.vehicle_members m where m.vehicle_id = v_vehicle and m.user_id <> v_user;
    -- Alone in the family: the family goes with the account, and the car's data with it.
    if v_others = 0 then
      v_car := jsonb_build_object(
        'screens', (select count(*) from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null),
        'trips', (select count(*) from public.car_drive_samples s where s.vehicle_id = v_vehicle),
        'charges', (select count(*) from public.car_battery_samples s where s.vehicle_id = v_vehicle),
        'other', (select count(*) from public.car_trip_drafts s where s.vehicle_id = v_vehicle)
               + (select count(*) from public.car_charge_drafts s where s.vehicle_id = v_vehicle)
               + (select count(*) from public.car_odometer_log s where s.vehicle_id = v_vehicle)
               + (select count(*) from public.car_fault_events s where s.vehicle_id = v_vehicle)
               + (select count(*) from public.car_diagnostics s where s.vehicle_id = v_vehicle)
               + (select count(*) from public.car_orders s where s.vehicle_id = v_vehicle)
      );
    end if;
  end if;

  return jsonb_build_object(
    'entries', jsonb_build_object(
      'service_entries', (select count(*) from public.service_entries e where e.user_id = v_user),
      'trip_logs', (select count(*) from public.trip_logs e where e.user_id = v_user),
      'part_purchases', (select count(*) from public.part_purchases e where e.user_id = v_user),
      'insurance_quotes', (select count(*) from public.insurance_quotes e where e.user_id = v_user),
      'charging_stations', (select count(*) from public.charging_stations e where e.user_id = v_user),
      'station_reports', (select count(*) from public.station_reports e where e.user_id = v_user),
      'content_comments', (select count(*) from public.content_comments e where e.user_id = v_user),
      'content_reactions', (select count(*) from public.content_reactions e where e.user_id = v_user),
      'route_plans', (select count(*) from public.route_plans e where e.user_id = v_user)
    ),
    'family', jsonb_build_object('others', v_others, 'admin', v_admin),
    'car', v_car,
    'blocked', case when v_admin and v_others > 0 then 'admin_with_members' end
  );
end;
$$;

revoke all on function public.account_deletion_summary() from public, anon;
grant execute on function public.account_deletion_summary() to authenticated;

-- 2. Before the account is deleted -----------------------------------------------------------------------------------------------------

create or replace function public.account_delete_prepare(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid;
  v_admin boolean := false;
  v_others integer := 0;
  v_vehicles uuid[] := '{}';
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = p_user limit 1;
  if v_vehicle is not null then
    perform 1 from public.vehicles v where v.id = v_vehicle for update;
    select coalesce(v.created_by = p_user, false) into v_admin from public.vehicles v where v.id = v_vehicle;
    select count(*) into v_others from public.vehicle_members m where m.vehicle_id = v_vehicle and m.user_id <> p_user;
    -- Q5 (#213): an administrator hands the family over first; a family is never left without one by this path.
    if v_admin and v_others > 0 then
      return jsonb_build_object('error', 'admin_with_members', 'others', v_others);
    end if;
    if v_others = 0 then
      v_vehicles := array[v_vehicle];
    end if;
  end if;

  -- Families the person created and later left, kept only because their entries pointed at them (cleanup_orphan_vehicle, 0016):
  -- the entries go with the account, so these go too.
  v_vehicles := v_vehicles || coalesce((
    select array_agg(v.id)
    from public.vehicles v
    where v.created_by = p_user
      and v.id is distinct from v_vehicle
      and not exists (select 1 from public.vehicle_members m where m.vehicle_id = v.id)
  ), '{}');

  -- Nobody can join a family that is about to go: its open invites are withdrawn now.
  delete from public.vehicle_invites i where i.vehicle_id = any (v_vehicles);

  return jsonb_build_object('ok', true, 'vehicles', to_jsonb(v_vehicles));
end;
$$;

revoke all on function public.account_delete_prepare(uuid) from public, anon, authenticated;
grant execute on function public.account_delete_prepare(uuid) to service_role;

-- 3. After the account is deleted ------------------------------------------------------------------------------------------------------

create or replace function public.account_delete_finish(p_vehicles uuid[])
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  -- Only families nobody is in: a family someone joined in the meantime stays. Deleting the family deletes the car's data, its
  -- screens (unlinked), its location and its plate (every car table is `on delete cascade` from vehicles). Entries of former
  -- members that still point at it keep themselves (trip_logs / service_entries / part_purchases.vehicle_id are `set null`).
  delete from public.vehicles v
  where v.id = any (coalesce(p_vehicles, '{}'))
    and not exists (select 1 from public.vehicle_members m where m.vehicle_id = v.id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.account_delete_finish(uuid[]) from public, anon, authenticated;
grant execute on function public.account_delete_finish(uuid[]) to service_role;
