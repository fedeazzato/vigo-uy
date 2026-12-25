-- Licenses (6/6): a new PIN is confirmed on the phone (specs/car-pin-confirm.md, issue #272).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then the Edge Function `car-device`, then `npm run gen:types`.
-- Needs 0045, 0070 and 0094. It names nothing of the licenses nor of 0144 (several cars per family): correct with and without either, and it does
-- not ask for codes_on or calls_on. Applying it changes nothing for a car of today: no function or table that exists is touched.
--
-- On a linked car a first or a forgotten PIN is confirmed on the phone. The screen asks for a request (car_pin_request, signed, through
-- car-device), shows its code as a QR, a person with control of the car opens it and answers (my_pin_request, answer_pin_request), and the screen
-- collects the answer (car_pin_poll), which car-device signs. The PIN stays in the car: nothing here ever carries it.
--
-- One row per screen: a new request takes the place of the earlier one, whose code and answer are gone with it. A request takes one answer, ends
-- after 10 minutes, and is good only while its screen is linked. The code is kept as a hash; who answered is not kept.
--
-- The calls have their own guard, as the renewal (0146): their own last time and their own hourly counts. They do not move last_seen_at. A row is
-- deleted when its screen has made no call for an hour, by the next request of any other screen (there is no scheduled job).
--
-- Locks: the screen's row first, then its request; so an answer, a new request and unlinking the screen wait for each other.
--
-- Anon surface added: none.

create table if not exists public.car_pin_requests (
  device_id uuid primary key references public.car_devices (id) on delete cascade,
  nonce bytea not null check (octet_length(nonce) = 16),                -- the screen's, new for each request: the signed answer carries it
  code_hash bytea not null unique check (octet_length(code_hash) = 32),
  expires_at timestamptz not null,
  answer text check (answer in ('accepted', 'refused')),                -- null: nobody answered yet
  last_ts bigint not null,                                              -- the guard: the last accepted call, and the hour the calls are counted in
  window_at timestamptz not null,
  requests integer not null default 0,
  polls integer not null default 0
);

comment on table public.car_pin_requests is
  'The last request of each screen to choose a new PIN (0150, specs/car-pin-confirm.md). Never the PIN. No client grant; deleted after an hour.';

alter table public.car_pin_requests enable row level security;
revoke all on public.car_pin_requests from public, anon, authenticated;

-- 1. The guard (internal) --------------------------------------------------------------------------------------------------------------------------------

-- 0052's checks on this file's own columns. Holds the screen's row to the end of the transaction. Null when the call is good, else the refusal.
create or replace function public.car_pin_guard(p_device_id uuid, p_ts bigint, p_poll boolean)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_skew_ms constant bigint := 300000;
  max_requests constant integer := 30;                                  -- an hour: it protects the server, it is no limit for a person
  max_polls constant integer := 1200;                                   -- an hour: one every 3 seconds
  v_dev public.car_devices;
  r public.car_pin_requests;
begin
  select * into v_dev from public.car_devices d where d.id = p_device_id for update;
  if not found then
    return 'unknown';
  end if;
  if v_dev.revoked_at is not null or not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_dev.vehicle_id) then
    return 'revoked';
  end if;
  if p_ts is null or abs(p_ts - floor(extract(epoch from clock_timestamp()) * 1000)::bigint) > max_skew_ms then
    return 'clock';
  end if;
  select * into r from public.car_pin_requests x where x.device_id = p_device_id for update;
  if not found then
    return null;
  end if;
  if p_ts <= r.last_ts then
    return 'replay';
  end if;
  if r.window_at < now() - interval '1 hour' then
    update public.car_pin_requests x set window_at = now(), requests = 0, polls = 0 where x.device_id = p_device_id;
  elsif (p_poll and r.polls >= max_polls) or (not p_poll and r.requests >= max_requests) then
    return 'rate_limited';
  end if;
  return null;
end;
$$;

-- 2. The screen (car-device, after it verified the signature) ----------------------------------------------------------------------------------------------

-- A new request, in place of the earlier one. p_nonce: 16 bytes in hex, never the one of the request it replaces. {code, expires_in} or {error}:
-- unknown | revoked | clock | replay | rate_limited | bad_request. The code is given once and not kept.
create or replace function public.car_pin_request(p_device_id uuid, p_ts bigint, p_nonce text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  life constant interval := interval '10 minutes';                      -- as the pairing code
  v_error text;
  v_nonce bytea;
  v_code text := replace(gen_random_uuid()::text, '-', '');             -- 122 random bits
begin
  v_error := public.car_pin_guard(p_device_id, p_ts, false);
  if v_error is not null then
    return jsonb_build_object('error', v_error);
  end if;
  if p_nonce is null or p_nonce !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_nonce := decode(p_nonce, 'hex');
  if exists (select 1 from public.car_pin_requests x where x.device_id = p_device_id and x.nonce = v_nonce) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  delete from public.car_pin_requests x
   where x.device_id in (select y.device_id from public.car_pin_requests y
                          where y.last_ts < p_ts - 3600000 and y.device_id <> p_device_id for update skip locked);

  insert into public.car_pin_requests as x (device_id, nonce, code_hash, expires_at, last_ts, window_at, requests)
  values (p_device_id, v_nonce, sha256(convert_to(v_code, 'UTF8')), clock_timestamp() + life, p_ts, now(), 1)
  on conflict (device_id) do update
     set nonce = excluded.nonce, code_hash = excluded.code_hash, expires_at = excluded.expires_at, answer = null, last_ts = excluded.last_ts,
         requests = x.requests + 1;
  return jsonb_build_object('code', v_code, 'expires_in', extract(epoch from life)::integer);
end;
$$;

-- How the request of this nonce is: {state: 'pending', expires_in} | {state: 'accepted' | 'refused', day} | {state: 'expired'} | {error}: as above,
-- or no_request (another request took its place, or there was none). An answer may be collected again until it ends: a reply can be lost.
create or replace function public.car_pin_poll(p_device_id uuid, p_ts bigint, p_nonce text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_error text;
  r public.car_pin_requests;
begin
  v_error := public.car_pin_guard(p_device_id, p_ts, true);
  if v_error is not null then
    return jsonb_build_object('error', v_error);
  end if;
  if p_nonce is null or p_nonce !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  update public.car_pin_requests x set last_ts = p_ts, polls = x.polls + 1 where x.device_id = p_device_id returning * into r;
  if r.device_id is null or r.nonce <> decode(p_nonce, 'hex') then
    return jsonb_build_object('error', 'no_request');
  end if;
  if r.expires_at <= clock_timestamp() then
    return jsonb_build_object('state', 'expired');
  end if;
  if r.answer is null then
    return jsonb_build_object('state', 'pending', 'expires_in', ceil(extract(epoch from r.expires_at - clock_timestamp()))::integer);
  end if;
  return jsonb_build_object('state', r.answer, 'day', floor(extract(epoch from now()) / 86400)::integer);
end;
$$;

-- 3. The person ----------------------------------------------------------------------------------------------------------------------------------------------

-- May the signed-in person answer for this car? In the family now, and its administrator or a member with control (0070).
create or replace function public.car_pin_may_answer(p_vehicle uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.can_control_car(p_vehicle)
     and exists (select 1 from public.vehicle_members m where m.vehicle_id = p_vehicle and m.user_id = auth.uid());
$$;

-- What the page of the QR shows: {state: 'open', name, model, color, expires_in} | {state: 'not_yours'} (and nothing about the car) |
-- {state: 'gone'}: ended, answered, replaced, or its screen was unlinked.
create or replace function public.my_pin_request(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  select d.name, d.vehicle_id, d.reported_model, d.reported_color, x.expires_at into r
    from public.car_pin_requests x join public.car_devices d on d.id = x.device_id
   where x.code_hash = sha256(convert_to(coalesce(p_code, ''), 'UTF8')) and x.answer is null and x.expires_at > clock_timestamp()
     and d.revoked_at is null;
  if not found then
    return jsonb_build_object('state', 'gone');
  end if;
  if not public.car_pin_may_answer(r.vehicle_id) then
    return jsonb_build_object('state', 'not_yours');
  end if;
  return jsonb_build_object('state', 'open', 'name', r.name, 'model', r.reported_model, 'color', r.reported_color,
                            'expires_in', ceil(extract(epoch from r.expires_at - clock_timestamp()))::integer);
end;
$$;

-- «Aceptar» (true) or «No fui yo» (false), once. {ok: true} | {ok: false, error: 'gone' | 'not_yours'}. The screen has at least 3 minutes to
-- collect it. A refusal ends this request and does nothing else.
create or replace function public.answer_pin_request(p_code text, p_accept boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_hash bytea := sha256(convert_to(coalesce(p_code, ''), 'UTF8'));
  v_device uuid;
  v_vehicle uuid;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if p_accept is null then
    raise exception 'Falta la respuesta.';
  end if;
  select x.device_id into v_device from public.car_pin_requests x where x.code_hash = v_hash;
  select d.vehicle_id into v_vehicle from public.car_devices d where d.id = v_device and d.revoked_at is null for update;
  if not found or not exists (select 1 from public.car_pin_requests x
                               where x.code_hash = v_hash and x.answer is null and x.expires_at > clock_timestamp()) then
    return jsonb_build_object('ok', false, 'error', 'gone');
  end if;
  if not public.car_pin_may_answer(v_vehicle) then
    return jsonb_build_object('ok', false, 'error', 'not_yours');
  end if;
  update public.car_pin_requests x
     set answer = case when p_accept then 'accepted' else 'refused' end,
         expires_at = greatest(x.expires_at, clock_timestamp() + interval '3 minutes')
   where x.code_hash = v_hash;
  return jsonb_build_object('ok', true);
end;
$$;

-- 4. Privileges ------------------------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.car_pin_guard(uuid, bigint, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.car_pin_may_answer(uuid) from public, anon, authenticated, service_role;

revoke execute on function public.car_pin_request(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.car_pin_request(uuid, bigint, text) to service_role;
revoke execute on function public.car_pin_poll(uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.car_pin_poll(uuid, bigint, text) to service_role;

revoke execute on function public.my_pin_request(text) from public, anon;
grant execute on function public.my_pin_request(text) to authenticated;
revoke execute on function public.answer_pin_request(text, boolean) from public, anon;
grant execute on function public.answer_pin_request(text, boolean) to authenticated;
