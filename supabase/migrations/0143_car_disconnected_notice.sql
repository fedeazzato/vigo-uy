-- «Tu auto se desconectó»: the family is told when its screen is disconnected from the car (specs/car-disconnected-notice.md, issue #209;
-- decisions Q2, Q3 and Q7 of 2026-12-16, specs/ux-account-car-lifecycle.md).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function change:
-- `car-device` calls car_unpair by name, same signature and answers. The site may be deployed before or after.
--
--   1. car_unpair (the car's own «Desconectar») tells every member of the family, once: the kind car_disconnected with the screen's id. All of
--      them, because the car does not say who pressed it. A disconnect on the site (revoke_car_device, release_my_car, a screen replaced by a
--      new one of the same car) raises nothing: somebody of the family did it there.
--   2. The last location stays for the family for 7 days after such a disconnect (Q7: it is not a release, and «No fui yo» shows it). Until
--      now 0083's trigger deleted it at once. The parking spots still go at once, and so does everything on a disconnect on the site, on a
--      release, and when a new screen is connected. Who may read it does not change (get_car_location: the administrator and control).
--      No scheduled job exists: it is deleted by the next location any car sends, by a read, or by the next disconnect.
--   3. report_car_disconnect: «Avisarle al equipo de WikiVigo». One notice per disconnect to the active moderators, naming the member who
--      asks. Nothing happens to the car or to any account.
--
-- Nothing here reads or tells whether another family connected the car. Anon surface added: none.
-- Needs 0020 (is_active_moderator), 0045, 0052 (car_order_sender), 0058/0110 (notifications), 0083.

-- 1. The notice ----------------------------------------------------------------------------------------------------------------------------------
-- 0110's list (the last one applied) plus the two kinds of this file.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring', 'car_vault_restore',
                  'family_admin_offer', 'family_admin_answer', 'car_released', 'car_disconnected', 'car_disconnect_report'));

-- The screen a car_disconnected notice is about. Only that kind sets it: a moderator's notice carries no id of the family's screen.
alter table public.notifications
  add column if not exists car_device_id uuid references public.car_devices (id) on delete cascade;
create index if not exists notifications_car_device_idx on public.notifications (car_device_id) where car_device_id is not null;

-- 0045's car_unpair plus the notice. A second call answers «revoked» from the guard, so there is one notice per disconnect.
create or replace function public.car_unpair(p_device_id uuid, p_ts bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  update public.car_devices d set revoked_at = now(), revoked_by = null where d.id = p_device_id;

  begin
    insert into public.notifications (user_id, kind, car_device_id, title)
    select m.user_id, 'car_disconnected', p_device_id, 'Tu auto se desconectó'
      from public.vehicle_members m
     where m.vehicle_id = g.accepted_vehicle;
  exception when others then
    null;                                                       -- a notice never keeps the car from disconnecting
  end;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.car_unpair(uuid, bigint) from public, anon, authenticated;
grant execute on function public.car_unpair(uuid, bigint) to service_role;

-- 2. The last location, 7 days more ----------------------------------------------------------------------------------------------------------------

-- Deletes the locations of families with no active screen, unless one was disconnected from the car (no revoked_by) in the last 7 days.
create or replace function public.car_location_purge_unlinked()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  delete from public.car_location l
   where not exists (
     select 1 from public.car_devices d
      where d.vehicle_id = l.vehicle_id
        and (d.revoked_at is null or (d.revoked_by is null and d.revoked_at > now() - interval '7 days')));
$$;

revoke execute on function public.car_location_purge_unlinked() from public, anon, authenticated, service_role;

-- 0083's trigger function: what a family without an active screen loses, and when.
create or replace function public.car_location_forget_unlinked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_vehicle uuid;
  v_device uuid;
  v_from_car boolean := false;
begin
  if tg_op = 'DELETE' then
    v_vehicle := old.vehicle_id;
    v_device := old.id;
  else
    v_vehicle := new.vehicle_id;
    v_device := new.id;
    v_from_car := tg_op = 'UPDATE' and new.revoked_at is not null and new.revoked_by is null;
  end if;
  -- The family still has (or, for a new screen, already had) another active one: its location goes on.
  if v_vehicle is not null and not exists (
       select 1 from public.car_devices d
        where d.vehicle_id = v_vehicle and d.revoked_at is null and (tg_op <> 'INSERT' or d.id <> v_device)) then
    delete from public.car_parking_spots where vehicle_id = v_vehicle;
    if not v_from_car then
      delete from public.car_location where vehicle_id = v_vehicle;
    end if;
    perform public.car_location_purge_unlinked();
  end if;
  return null;
end;
$$;

revoke all on function public.car_location_forget_unlinked() from public, anon, authenticated;

drop trigger if exists car_location_forget_unlinked on public.car_devices;
create trigger car_location_forget_unlinked
  after insert or update of revoked_at or delete on public.car_devices
  for each row execute function public.car_location_forget_unlinked();

-- Any location a car sends also clears the ones whose 7 days are over.
create or replace function public.car_location_purge_on_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.car_location_purge_unlinked();
  return null;
end;
$$;

revoke all on function public.car_location_purge_on_write() from public, anon, authenticated, service_role;

drop trigger if exists car_location_purge_on_write on public.car_location;
create trigger car_location_purge_on_write
  after insert or update on public.car_location
  for each statement execute function public.car_location_purge_on_write();

-- 0083's read; the only change is the purge before it, so an expired location is never answered.
create or replace function public.get_car_location()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  r public.car_location;
  v_last jsonb := null;
  v_spots jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or v_vehicle is null or not public.can_control_car(v_vehicle) then
    return jsonb_build_object('allowed', false);
  end if;

  perform public.car_location_purge_unlinked();
  delete from public.car_parking_spots
   where vehicle_id = v_vehicle and observed_at < now() - interval '7 days';

  select * into r from public.car_location l where l.vehicle_id = v_vehicle;
  if r.vehicle_id is null then
    return jsonb_build_object('allowed', true, 'mode', null, 'last', null, 'spots', '[]'::jsonb);
  end if;

  if r.observed_at is not null then
    v_last := jsonb_build_object('kind', r.kind, 'lat', r.lat, 'lon', r.lon, 'acc_m', r.acc_m,
                                 'observed_at', r.observed_at, 'received_at', r.received_at);
  end if;

  if r.mode = 'spots' then
    select coalesce(jsonb_agg(jsonb_build_object('lat', s.lat, 'lon', s.lon, 'acc_m', s.acc_m, 'observed_at', s.observed_at)
                              order by s.observed_at desc), '[]'::jsonb)
      into v_spots
      from (select * from public.car_parking_spots s0
             where s0.vehicle_id = v_vehicle and s0.observed_at >= now() - interval '7 days'
             order by s0.observed_at desc limit 300) s;
  end if;

  return jsonb_build_object('allowed', true, 'mode', r.mode, 'last', v_last, 'spots', v_spots);
end;
$$;

revoke execute on function public.get_car_location() from public, anon;
grant execute on function public.get_car_location() to authenticated;

-- 3. «No fui yo» -----------------------------------------------------------------------------------------------------------------------------------

alter table public.car_devices add column if not exists disconnect_reported_at timestamptz;

comment on column public.car_devices.disconnect_reported_at is
  'When a member told the WikiVigo team that they do not recognise this disconnect (0143). Not granted to any client role.';

-- A member of the screen's family, for a screen disconnected from the car in the last 30 days. Returns {ok: true, already} or
-- {ok: false, reason: 'not_found'} (one answer for everything else: it says nothing about screens of other families).
create or replace function public.report_car_disconnect(p_device_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_reported timestamptz;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  select d.disconnect_reported_at into v_reported
    from public.car_devices d
   where d.id = p_device_id and d.vehicle_id = public.current_user_vehicle_id()
     and d.revoked_by is null and d.revoked_at > now() - interval '30 days'
     for update;
  if not found or public.is_user_banned(auth.uid()) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_reported is not null then
    return jsonb_build_object('ok', true, 'already', true);
  end if;

  update public.car_devices d set disconnect_reported_at = now() where d.id = p_device_id;
  select public.car_order_sender(p.display_name) into v_name from public.profiles p where p.id = auth.uid();
  -- not swallowed: if the team cannot be told, the member must see it and try again
  insert into public.notifications (user_id, kind, actor_id, title)
  select p.id, 'car_disconnect_report', auth.uid(), left(coalesce(v_name, 'Alguien') || ' no reconoce la desconexión de su auto', 200)
    from public.profiles p
   where p.is_moderator and public.is_active_moderator(p.id);
  return jsonb_build_object('ok', true, 'already', false);
end;
$$;

revoke execute on function public.report_car_disconnect(uuid) from public, anon;
grant execute on function public.report_car_disconnect(uuid) to authenticated;
