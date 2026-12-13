-- Car link: a reinstalled screen of the same car replaces that car's old screens instead of hitting the 3-screen limit
-- (specs/car-link-phase0.md, "Same car replaces its old screens", issue #196; the car side is the private car repository's #1197).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function changes: the car
-- asks for its pairing code with plain PostgREST (anon), and nothing in `car-device` changes.
--
-- Lead's decision (2026-12-13): «the server replaces the same car». A screen is known to the site only by its device key, and a reinstalled
-- screen app has a new key, so every reinstall left an active screen that never calls again; the fourth one hit the cap of 3 (0045).
--
-- What changes:
--   * request_car_pairing takes an optional p_act: the request code the car already shows (the same opaque code 0097 stores per screen, checked
--     by installer_activation_parse_request). A malformed code is IGNORED (stored as null), never a refusal; a request without p_act is exactly
--     0045's. Only the 10-byte hash behind the code is stored, on the pairing request (gone with it after a day).
--   * claim_car_pairing, after the per-vehicle lock and BEFORE the cap: when the request carries a hash, the active screens of the CLAIMER'S OWN
--     vehicle that report the same hash (car_devices.act_car_hash) are unlinked (revoked_at, revoked_by = the claimer). Then the cap of 3 is
--     checked as before, and the new screen keeps the hash (act_seen_at null, so its first poll runs 0101's check when 0101 is applied).
--     The reply gains `replaced` (how many screens were unlinked; 0 without a code). All in one transaction: when the cap still refuses, or
--     the role rule refuses, nothing is unlinked.
--   * The cap's sentence says «Vigo» and «pantallas» from the start (CLAUDE.md, Language rule); errors.ts keeps rewording 0045's.
--
-- Why it is safe: the request code is not a secret, so it is trusted for nothing but this: only screens of the vehicle of the signed-in member
-- who claims are ever unlinked, in a claim that member makes. A forged code can at worst unlink one of that member's own screens. The 0070
-- trigger car_role_guard runs on the revoke and on the insert (auth.uid() is set): a member with the «view» role can neither replace nor link.
-- The unlink triggers of 0083, 0085 and 0097 run as for any revoke (location, guest state and the reported code are forgotten).
--
-- Anon surface: unchanged (request_car_pairing stays the only anon function of the car link; it still reads nothing back).
-- One overload of each function: request_car_pairing's 2-argument one is dropped first, and a call with two named arguments (current cars)
-- resolves to the new one (p_act defaults to null); claim_car_pairing keeps its arguments and is replaced in place.
-- Compatibility: an older car that sends no p_act gets 0045's behaviour. A car that sends p_act to a server WITHOUT this migration gets
-- PostgREST's "function not found" (PGRST202, HTTP 404), so the car retries without it (the car repository's side of #1197).
-- Needs 0045 (car link), 0070 (car_role_guard), 0097 (act_car_hash, installer_activation_parse_request).

-- 1. The pairing request keeps the hash of the code the car shows -------------------------------------------------------------------------------

alter table public.car_pairing_requests
  add column if not exists act_car_hash bytea check (act_car_hash is null or octet_length(act_car_hash) = 10);

comment on column public.car_pairing_requests.act_car_hash is
  'The 10-byte hash behind the request code the car showed when it asked for this pairing code (0102), or null. Used only by claim_car_pairing to replace the same car''s screens of the claimer''s vehicle. No client grant.';

-- 2. The car asks for a code (anon), optionally with its request code ---------------------------------------------------------------------------

drop function if exists public.request_car_pairing(text, text);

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

  -- The reply is 0045's, byte for byte: nothing says whether the code was accepted.
  return jsonb_build_object(
    'code', v_code,
    'expires_at', v_expires,
    'ttl_seconds', extract(epoch from ttl)::integer
  );
end;
$$;

-- 3. A signed-in member claims the code: the same car's old screens of the claimer's vehicle are replaced -------------------------------------

-- Same arguments and return type as 0045's: replaced in place (its grants stay; they are restated below).
-- Returns null (instead of raising) for an unknown, expired or already used code, so the failed attempt row survives for rate limiting
-- (0045's contract, unchanged).
create or replace function public.claim_car_pairing(p_code text, p_name text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_failures constant integer := 10;  -- failed claims per user per hour
  max_devices constant integer := 3;    -- active devices per vehicle
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_vehicle uuid;
  v_req public.car_pairing_requests;
  v_name text;
  v_device uuid;
  v_replaced integer := 0;
  recent_failures integer;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;

  delete from public.car_pairing_attempts
  where user_id = auth.uid() and attempted_at < now() - interval '1 hour';

  select count(*) into recent_failures
  from public.car_pairing_attempts
  where user_id = auth.uid();

  if recent_failures >= max_failures then
    raise exception 'Demasiados intentos. Esperá una hora e intentá de nuevo.';
  end if;

  select m.vehicle_id into v_vehicle
  from public.vehicle_members m
  where m.user_id = auth.uid();

  if v_vehicle is null then
    raise exception 'No autorizado.';
  end if;

  -- Row lock: a concurrent claim of the same code waits here, then sees it claimed (single use).
  select * into v_req
  from public.car_pairing_requests r
  where r.code = v_code
  for update;

  if v_req.code is null
     or v_req.claimed_at is not null
     or v_req.expires_at <= now()
     or exists (
       select 1 from public.car_devices d
       where d.public_key = v_req.public_key and d.revoked_at is null
     ) then
    insert into public.car_pairing_attempts (user_id) values (auth.uid());
    return null; -- "Código no válido o vencido." -- mapped by the frontend
  end if;

  -- Serialise claims per vehicle so the device cap cannot be raced.
  perform 1 from public.vehicles v where v.id = v_vehicle for update;

  -- The same car's old screens (a reinstalled screen app has a new key): only the claimer's own vehicle, only active screens that report
  -- the same request code. car_role_guard (0070) refuses this for a member who may only view; the unlink triggers forget their state.
  if v_req.act_car_hash is not null then
    update public.car_devices d
       set revoked_at = now(), revoked_by = auth.uid()
     where d.vehicle_id = v_vehicle
       and d.revoked_at is null
       and d.act_car_hash = v_req.act_car_hash;
    get diagnostics v_replaced = row_count;
  end if;

  if (
    select count(*) from public.car_devices d
    where d.vehicle_id = v_vehicle and d.revoked_at is null
  ) >= max_devices then
    raise exception 'Tu Vigo ya tiene % pantallas conectadas. Desconectá una antes de conectar otra.', max_devices;
  end if;

  v_name := public.car_clean_text(p_name, 40);
  if v_name = '' then
    v_name := v_req.device_name;
  end if;

  -- The new screen keeps the car's code from the start (act_seen_at stays null: its first orders poll stores and checks it as usual).
  insert into public.car_devices (vehicle_id, public_key, name, created_by, act_car_hash)
  values (v_vehicle, v_req.public_key, v_name, auth.uid(), v_req.act_car_hash)
  returning id into v_device;

  update public.car_pairing_requests r
  set claimed_at = now(), claimed_by = auth.uid(), vehicle_id = v_vehicle, device_id = v_device
  where r.code = v_req.code;

  -- Success wipes the counter.
  delete from public.car_pairing_attempts where user_id = auth.uid();

  return jsonb_build_object('device_id', v_device, 'name', v_name, 'replaced', v_replaced);
end;
$$;

-- 4. Privileges: 0045's, for the new signatures ------------------------------------------------------------------------------------------------

revoke execute on function public.request_car_pairing(text, text, text) from public;
grant execute on function public.request_car_pairing(text, text, text) to anon, authenticated;

revoke execute on function public.claim_car_pairing(text, text) from public, anon;
grant execute on function public.claim_car_pairing(text, text) to authenticated;

comment on function public.request_car_pairing(text, text, text) is
  'Anon-callable BY DESIGN (the car has no account): stores a pairing request '
  'for a P-256 public key (and, optionally, the hash of the request code the car shows) '
  'and returns a 6-char code valid 10 minutes. Rate limited per key (6/h) and globally (200/h).';
comment on function public.claim_car_pairing(text, text) is
  'A signed-in member links the car that showed the code to their vehicle. Screens of that vehicle that report the same request code '
  'are unlinked first (a reinstall replaces its old screens), then the cap of 3 active screens applies. Returns {device_id, name, replaced}.';
