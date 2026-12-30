-- One approval also connects a reinstalled car's screen (issue #283; specs/car-link-phase0.md, R9; vigo-hack#2210).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`. No Edge Function change, no new column, no change to
-- `database.types.ts` (same signatures, same answers). Apply it before the site that goes with it.
--
-- Lead's decision (2026-12-30): the approval given on «Activar el instalador» also replaces the car's earlier screen. Until now a consent was
-- refused ('linked') while a screen of that car was listed, so whoever reinstalled had to scan the code on the screen.
--
-- What changes, on the bodies of 0103 (installer_link_consent) and 0151 (request_car_pairing):
--   * installer_link_consent records the consent also when a screen of the car is listed ('linked' is not answered any more), and withdraws every
--     other open consent for that car.
--   * request_car_pairing: the consent may replace the family's earlier screens of the SAME car, only when each was connected before the consent
--     and has not called since. The old screen is disconnected by the person who approved and the new one is connected in one transaction, as
--     claim_car_pairing does, so the license stays on the car and nobody is told that the car was disconnected.
--   * A car that is disconnected from its own screen withdraws its family's open consent for it (a trigger on car_devices).
-- What does not change: 48 hours, one use, control of the car checked again, only the family of the consent, the caps, and the answer to the car.
--
-- Rollback: create both functions again from 0103 and 0151, and drop the trigger and its function.
-- Needs 0045, 0070, 0096, 0097, 0102, 0103 and 0151.

-- 1. The activation page records the consent (0103's) -------------------------------------------------------------------------------------------

-- Returns {ok: true, consent: true, expires_at} or {ok: true, consent: false} (withdrawn), or {ok: false, reason} with reason one of
-- bad_code (not a request code), no_activation (no install code issued to the caller for that car in the last hour), no_vehicle,
-- view_only (the caller may only view their vehicle's car).
-- A refusal withdraws any open consent of the caller for that car, so an old one never outlives a «no».
create or replace function public.installer_link_consent(p_request text, p_consent boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  window_len constant interval := interval '48 hours';
  v_uid uuid := auth.uid();
  v_hash bytea;
  v_vehicle uuid;
  v_expires timestamptz;
  v_reason text;
begin
  if v_uid is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(v_uid) then
    raise exception 'Tu cuenta está suspendida.';
  end if;

  v_hash := public.installer_activation_parse_request(p_request);
  if v_hash is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_code');
  end if;

  -- old rows go (a used or lapsed consent is kept a week, for questions about a screen that appeared)
  delete from public.car_link_consents c where c.expires_at < now() - interval '7 days';

  if p_consent is not true then
    delete from public.car_link_consents c where c.user_id = v_uid and c.car_hash = v_hash and c.used_at is null;
    return jsonb_build_object('ok', true, 'consent', false);
  end if;

  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = v_uid;

  if not exists (
    select 1 from public.installer_activation_issues i
    where i.user_id = v_uid and i.car_hash = v_hash and i.created_at > now() - interval '1 hour'
  ) then
    v_reason := 'no_activation';
  elsif v_vehicle is null then
    v_reason := 'no_vehicle';
  elsif not (
    exists (select 1 from public.vehicles v where v.id = v_vehicle and v.created_by = v_uid)
    or exists (select 1 from public.vehicle_members m where m.vehicle_id = v_vehicle and m.user_id = v_uid and m.car_role = 'control')
  ) then
    v_reason := 'view_only';
  end if;

  if v_reason is not null then
    delete from public.car_link_consents c where c.user_id = v_uid and c.car_hash = v_hash and c.used_at is null;
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;

  -- 0152: one open consent per car: this one withdraws every older one, also another account's. Two accounts at the same moment take turns.
  perform pg_advisory_xact_lock(hashtext('public.car_link_consents'), hashtext(encode(v_hash, 'hex')));
  delete from public.car_link_consents c where c.car_hash = v_hash and c.user_id <> v_uid and c.used_at is null;

  v_expires := now() + window_len;
  insert into public.car_link_consents (user_id, car_hash, vehicle_id, created_at, expires_at)
  values (v_uid, v_hash, v_vehicle, now(), v_expires)
  on conflict (user_id, car_hash) do update
    set vehicle_id = excluded.vehicle_id, created_at = excluded.created_at, expires_at = excluded.expires_at,
        used_at = null, device_id = null;

  return jsonb_build_object('ok', true, 'consent', true, 'expires_at', v_expires);
end;
$$;

-- 2. The car asks for a code (0151's) --------------------------------------------------------------------------------------------------------------

create or replace function public.request_car_pairing(p_public_key text, p_device_name text default null, p_act text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  ttl constant interval := interval '10 minutes';
  max_per_key constant integer := 6;   -- per public key per hour
  max_total constant integer := 200;   -- all requests per hour (anon caller: no identity to meter)
  v_key text := btrim(coalesce(p_public_key, ''));
  v_name text;
  v_code text;
  v_expires timestamptz;
  v_hash bytea;
  v_consent public.car_link_consents;
  v_device uuid;
  v_place record;
begin
  if not public.is_p256_spki(v_key) then
    raise exception 'Clave del dispositivo no válida.';
  end if;

  -- Serialise requests so the hourly caps cannot be raced.
  perform pg_advisory_xact_lock(hashtext('public.request_car_pairing'));

  delete from public.car_pairing_requests where created_at < now() - interval '1 day';

  if exists (select 1 from public.car_devices d where d.public_key = v_key and d.revoked_at is null) then
    raise exception 'Este auto ya está vinculado.';
  end if;

  if (
    select count(*) from public.car_pairing_requests r
    where r.public_key = v_key and r.created_at > now() - interval '1 hour'
  ) >= max_per_key then
    raise exception 'Demasiados códigos pedidos. Esperá una hora e intentá de nuevo.';
  end if;

  if (
    select count(*) from public.car_pairing_requests r
    where r.created_at > now() - interval '1 hour'
  ) >= max_total then
    raise exception 'Hay demasiados pedidos de vinculación en este momento. Intentá más tarde.';
  end if;

  v_name := public.car_clean_text(p_device_name, 40);
  if v_name = '' then
    v_name := 'Vigo';
  end if;

  -- The request code: checked like the orders poll's (0097); anything that does not pass is ignored, never a refusal.
  v_hash := public.installer_activation_parse_request(p_act);

  v_code := public.generate_car_pairing_code();
  v_expires := now() + ttl;

  insert into public.car_pairing_requests (code, public_key, device_name, expires_at, act_car_hash)
  values (v_code, v_key, v_name, v_expires, v_hash);

  -- 0103: the consent given at activation links the screen now. The newest open consent for this car inside its window; every rule is
  -- checked again here, and when one fails nothing happens (the code stays a normal pending code and the consent stays unused).
  if v_hash is not null then
    select * into v_consent
    from public.car_link_consents c
    where c.car_hash = v_hash and c.used_at is null and c.expires_at > now()
    order by c.created_at desc
    limit 1
    for update;

    if v_consent.user_id is not null then
      -- the cap and the «no screen of this car yet» rule cannot be raced by a claim (claim_car_pairing takes the same lock)
      perform 1 from public.vehicles v where v.id = v_consent.vehicle_id for update;

      if not public.is_user_banned(v_consent.user_id)
         -- still a member of THAT vehicle, with control (0070: the creator, or car_role = 'control')
         and exists (
           select 1 from public.vehicle_members m
           where m.vehicle_id = v_consent.vehicle_id and m.user_id = v_consent.user_id
             and (m.car_role = 'control'
                  or exists (select 1 from public.vehicles v where v.id = m.vehicle_id and v.created_by = v_consent.user_id))
         )
         -- 0152: the family's earlier screens of this car give way only when every one of them was connected before the consent and has not
         -- called since. One that did is working, and nothing is linked next to it or in its place.
         and not exists (
           select 1 from public.car_devices d
           where d.vehicle_id = v_consent.vehicle_id and d.revoked_at is null and d.act_car_hash = v_hash
             and (d.created_at >= v_consent.created_at or d.last_seen_at > v_consent.created_at)
         )
      then
        begin
          -- as the claim of the code on the screen does: disconnected by the person who approved, in the transaction that connects the new one
          update public.car_devices d
             set revoked_at = now(), revoked_by = v_consent.user_id
           where d.vehicle_id = v_consent.vehicle_id and d.revoked_at is null and d.act_car_hash = v_hash;

          select * into v_place from public.car_place_screen(v_consent.vehicle_id, v_hash, null, v_consent.user_id);
          if v_place.refused is not null then
            raise exception using errcode = 'VG152', message = v_place.refused;   -- no place for it: the earlier screens stay as they were
          end if;

          insert into public.car_devices (vehicle_id, car_id, public_key, name, created_by, act_car_hash)
          values (v_consent.vehicle_id, v_place.car, v_key, v_name, v_consent.user_id, v_hash)
          returning id into v_device;

          update public.car_pairing_requests r
          set claimed_at = now(), claimed_by = v_consent.user_id, vehicle_id = v_consent.vehicle_id, device_id = v_device
          where r.code = v_code;

          update public.car_link_consents c
          set used_at = now(), device_id = v_device
          where c.user_id = v_consent.user_id and c.car_hash = v_hash;
        exception when sqlstate 'VG152' then
          null;
        end;
      end if;
    end if;
  end if;

  -- The reply is 0045's, byte for byte: nothing says whether the code was accepted, nor whether the screen is linked already.
  return jsonb_build_object(
    'code', v_code,
    'expires_at', v_expires,
    'ttl_seconds', extract(epoch from ttl)::integer
  );
end;
$$;

-- 3. A car disconnected from its own screen withdraws the open consent -------------------------------------------------------------------------------

-- Disconnected from the car: revoked_at with no revoked_by (0045, 0143). The code comes from the old row: 0097 empties it when a screen is unlinked.
create or replace function public.car_link_consent_withdraw()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.car_link_consents c
   where c.vehicle_id = old.vehicle_id and c.car_hash = old.act_car_hash and c.used_at is null;
  return null;
end;
$$;

drop trigger if exists car_link_consent_withdraw on public.car_devices;
create trigger car_link_consent_withdraw
  after update of revoked_at on public.car_devices
  for each row when (old.revoked_at is null and new.revoked_at is not null and new.revoked_by is null and old.act_car_hash is not null)
  execute function public.car_link_consent_withdraw();

-- 4. Privileges (unchanged for the two functions; written again so that this file says the whole surface) --------------------------------------------

revoke all on function public.car_link_consent_withdraw() from public, anon, authenticated;
revoke execute on function public.installer_link_consent(text, boolean) from public, anon;
grant execute on function public.installer_link_consent(text, boolean) to authenticated;
revoke execute on function public.request_car_pairing(text, text, text) from public;
grant execute on function public.request_car_pairing(text, text, text) to anon, authenticated;
