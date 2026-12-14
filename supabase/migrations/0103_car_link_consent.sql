-- Car link: the screen connects by itself with the consent given when the install code was issued (specs/car-link-phase0.md, "Consent at
-- activation"; specs/installer-activation.md, "Connect the screen"; issue #202; the car side is the private car repository's #1287).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function changes: the
-- consent is recorded by a plain authenticated RPC, the link happens inside the anon code request, and the car's existing signed poll
-- (poll_car_pairing, 0045) reads the request as claimed.
--
-- Lead's decisions (2026-12-14, car repository #1287): «Silent claim by the installer» and «Consent at activation». When the owner gets the
-- install code on «Activar el instalador», a checkbox (on by default) records «connect this car's screen to my vehicle». The consent is bound
-- to the account, its vehicle and the request code's hash, and lasts 48 hours. The screen app's first pairing request carries the same request
-- code (0102, p_act); the server then links that screen to the consenting account's vehicle, and nobody taps anything.
--
-- What changes:
--   * car_link_consents: one row per (account, car hash): the vehicle at the time of the consent, the window, and when it was used and by which
--     screen. RLS on, no policy, no client grant.
--   * installer_link_consent(p_request, p_consent) (authenticated): records (or, with p_consent = false, withdraws) the caller's consent for
--     the car of a request code. It is accepted only right after an install code was issued to the caller for that car (an
--     installer_activation_issues row less than an hour old), so a consent can only be given at activation.
--   * request_car_pairing (anon): after storing the request, when it carries a request code with an unused consent inside its window, the
--     screen is linked to the consenting account's vehicle in the same transaction, exactly as claim_car_pairing would link it (car_devices row,
--     the request marked claimed). The reply is 0045's byte for byte in every case: the caller learns nothing about consents.
--
-- Why it is safe enough: the request code is not a secret, so anything that presents it inside the window could be linked in place of the
-- real screen. The limits (lead's design points): one use (the consent is spent by the first link), 48 hours, only while the vehicle has NO
-- active screen reporting that code (a silent link never replaces a screen: a reinstall still links from the code on the screen, where 0102
-- replaces the old one), the cap of 3, the 0070 roles checked again at the link (a «view» member's consent authorizes nothing; a member who
-- lost control or left the vehicle, or a suspended account, links nothing), and never another vehicle (the vehicle is fixed at consent time
-- and must still be the account's). The new screen is listed under «Pantalla del auto conectada», where it can be disconnected.
-- car_role_guard (0070) lets the insert through because the anon caller has no auth.uid(); the same rule is therefore checked here by hand.
--
-- Anon surface: unchanged (request_car_pairing stays the only anon function of the car link; it still reads nothing back).
-- Needs 0012 (vehicles), 0045 (car link), 0070 (roles), 0096/0097 (activation, act_car_hash, the parser), 0102 (request_car_pairing with p_act).

-- 1. The consents -------------------------------------------------------------------------------------------------------------------------------

create table if not exists public.car_link_consents (
  user_id uuid not null references auth.users (id) on delete cascade,
  car_hash bytea not null check (octet_length(car_hash) = 10),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  device_id uuid references public.car_devices (id) on delete set null,
  primary key (user_id, car_hash),
  check (expires_at > created_at)
);

create index if not exists car_link_consents_open_idx on public.car_link_consents (car_hash, created_at desc) where used_at is null;

comment on table public.car_link_consents is
  'Consent given at installer activation (0103): link the screen of the car behind car_hash to vehicle_id once, until expires_at. Used only '
  'by request_car_pairing. No client grant; written only by installer_link_consent.';

alter table public.car_link_consents enable row level security;
revoke all on table public.car_link_consents from public, anon, authenticated;

-- 2. The activation page records (or withdraws) the consent -----------------------------------------------------------------------------------

-- Returns {ok: true, consent: true, expires_at} or {ok: true, consent: false} (withdrawn), or {ok: false, reason} with reason one of
-- bad_code (not a request code), no_activation (no install code issued to the caller for that car in the last hour), no_vehicle,
-- view_only (the caller may only view their vehicle's car), linked (the vehicle already has an active screen reporting that code).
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
  elsif exists (
    select 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null and d.act_car_hash = v_hash
  ) then
    v_reason := 'linked';
  end if;

  if v_reason is not null then
    delete from public.car_link_consents c where c.user_id = v_uid and c.car_hash = v_hash and c.used_at is null;
    return jsonb_build_object('ok', false, 'reason', v_reason);
  end if;

  v_expires := now() + window_len;
  insert into public.car_link_consents (user_id, car_hash, vehicle_id, created_at, expires_at)
  values (v_uid, v_hash, v_vehicle, now(), v_expires)
  on conflict (user_id, car_hash) do update
    set vehicle_id = excluded.vehicle_id, created_at = excluded.created_at, expires_at = excluded.expires_at,
        used_at = null, device_id = null;

  return jsonb_build_object('ok', true, 'consent', true, 'expires_at', v_expires);
end;
$$;

-- 3. The car asks for a code (anon): 0102's function, plus the silent link -------------------------------------------------------------------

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
  max_devices constant integer := 3;   -- active devices per vehicle (claim_car_pairing's cap)
  v_key text := btrim(coalesce(p_public_key, ''));
  v_name text;
  v_code text;
  v_expires timestamptz;
  v_hash bytea;
  v_consent public.car_link_consents;
  v_device uuid;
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
         -- never next to (or in place of) a screen of the same car
         and not exists (
           select 1 from public.car_devices d
           where d.vehicle_id = v_consent.vehicle_id and d.revoked_at is null and d.act_car_hash = v_hash
         )
         and (
           select count(*) from public.car_devices d
           where d.vehicle_id = v_consent.vehicle_id and d.revoked_at is null
         ) < max_devices
      then
        insert into public.car_devices (vehicle_id, public_key, name, created_by, act_car_hash)
        values (v_consent.vehicle_id, v_key, v_name, v_consent.user_id, v_hash)
        returning id into v_device;

        update public.car_pairing_requests r
        set claimed_at = now(), claimed_by = v_consent.user_id, vehicle_id = v_consent.vehicle_id, device_id = v_device
        where r.code = v_code;

        update public.car_link_consents c
        set used_at = now(), device_id = v_device
        where c.user_id = v_consent.user_id and c.car_hash = v_hash;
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

-- 4. Privileges ------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.request_car_pairing(text, text, text) from public;
grant execute on function public.request_car_pairing(text, text, text) to anon, authenticated;

revoke execute on function public.installer_link_consent(text, boolean) from public, anon;
grant execute on function public.installer_link_consent(text, boolean) to authenticated;

comment on function public.request_car_pairing(text, text, text) is
  'Anon-callable BY DESIGN (the car has no account): stores a pairing request '
  'for a P-256 public key (and, optionally, the hash of the request code the car shows) '
  'and returns a 6-char code valid 10 minutes. Rate limited per key (6/h) and globally (200/h). '
  'With a request code that has an open consent from activation (0103), links the screen to that account''s vehicle at once.';
comment on function public.installer_link_consent(text, boolean) is
  'At installer activation: the caller consents (or withdraws consent) that the screen of the car behind the request code links to their '
  'vehicle by itself, once, within 48 hours. Needs an install code issued to the caller for that car in the last hour and control of the car.';
