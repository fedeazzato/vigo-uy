-- Several cars in one family, step S1: the car record, and remote orders and guest mode requests per car (specs/several-cars-per-family.md,
-- issue #233). NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function
-- change: `car-device` calls the same functions with the same arguments and gets the same answers. The site may be deployed before or after.
-- Needs 0052, 0085, 0097, 0101, 0102, 0103, 0112 and 0142. It replaces nothing that 0142 to 0150 define, and works with the licenses in use
-- (0145 to 0149): those know a car by the same request-code hash, and follow every screen that is linked or unlinked with triggers of their own.
--
-- Until now an order belonged to the family and the first screen that asked took it: in a family with two cars, opening the windows of one
-- could open the other's. Now every screen is in one car (car_devices.car_id), an order or a request names its car, and only a screen of
-- that car gets it.
--   * cars: at least one per family (a trigger on vehicles). A car is known by its request-code hash (car_hash) once a screen reports it.
--   * A member's call that names no car (p_car null) means the only CONNECTED car: the only one with an active screen. With two connected it
--     is refused ('choose_car'), never guessed. A car whose screens were all disconnected (sold, or its head unit replaced) therefore never
--     gets in the way of the family's current one, and does not count for the cap.
--   * Caps: 3 active screens per car, 3 connected cars per family. A license is not asked for here: a car without one is connected all the same.
--   * Per family until the later steps: the status, the location, the guest mode STATE (S2) and «Liberar el auto» (S9).
-- Every function below is the last definition of its migration plus the car; the comment above each says which one and what changed.
--
-- Anon surface added: none (request_car_pairing keeps its signature, its grants and its answer).

-- 1. The car record --------------------------------------------------------------------------------------------------------------------------

create table public.cars (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,   -- the family
  name text check (name is null or char_length(name) between 1 and 30),        -- set by the family (S3); null = none yet
  car_hash bytea check (car_hash is null or octet_length(car_hash) = 10),       -- the request-code hash (0097), when known
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  released_at timestamptz,                                                      -- «Liberar el auto» of one car (S9); nothing sets it yet
  unique (id, vehicle_id)                                                       -- so a row can never name a car of another family
);
create unique index cars_family_hash_idx on public.cars (vehicle_id, car_hash) where car_hash is not null;
create index cars_vehicle_idx on public.cars (vehicle_id);

comment on table public.cars is
  'The cars of a family (specs/several-cars-per-family.md). Written only by the car link functions. car_hash is granted to no client role.';

alter table public.cars enable row level security;
revoke all on public.cars from public, anon, authenticated;
grant select (id, vehicle_id, name, created_at, released_at) on public.cars to authenticated;
create policy "Members read their family's cars" on public.cars
  for select to authenticated using (vehicle_id = public.current_user_vehicle_id());

-- Every new family starts with its car, whoever inserts it (sign-up, leaving a family, a hand-over).
create or replace function public.vehicle_first_car()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.cars (vehicle_id, created_by) values (new.id, new.created_by);
  return null;
end;
$$;

revoke all on function public.vehicle_first_car() from public, anon, authenticated;

create trigger vehicle_first_car
  after insert on public.vehicles
  for each row execute function public.vehicle_first_car();

-- 2. The families there are now --------------------------------------------------------------------------------------------------------------
-- The first car of a family takes the code of its oldest active screen that reports one; every other code its active screens report is
-- another car. A disconnected screen goes to the car whose code it had, while 0142 keeps it. Every other one goes to the first car.

alter table public.car_devices add column car_id uuid;
alter table public.car_orders add column car_id uuid;
alter table public.car_guest_requests add column car_id uuid;

with codes as (
  select d.vehicle_id, d.act_car_hash, min(d.created_at) as since,
         row_number() over (partition by d.vehicle_id order by min(d.created_at), d.act_car_hash) as n
    from public.car_devices d
   where d.revoked_at is null and d.act_car_hash is not null
   group by d.vehicle_id, d.act_car_hash
)
insert into public.cars (vehicle_id, car_hash, created_at, created_by)
select v.id, c.act_car_hash, case when coalesce(c.n, 1) = 1 then v.created_at else greatest(c.since, v.created_at + interval '1 millisecond') end,
       v.created_by
  from public.vehicles v
  left join codes c on c.vehicle_id = v.id;

update public.car_devices d
   set car_id = coalesce(
     (select c.id from public.cars c
       where c.vehicle_id = d.vehicle_id and c.car_hash = case when d.revoked_at is null then d.act_car_hash else d.left_car_hash end),
     (select c.id from public.cars c where c.vehicle_id = d.vehicle_id order by c.created_at, c.id limit 1));

-- Orders and requests: the car of the screen that took them, else the first car.
update public.car_orders o
   set car_id = coalesce(
     (select d.car_id from public.car_devices d where d.id = o.device_id and d.vehicle_id = o.vehicle_id),
     (select c.id from public.cars c where c.vehicle_id = o.vehicle_id order by c.created_at, c.id limit 1));
update public.car_guest_requests r
   set car_id = coalesce(
     (select d.car_id from public.car_devices d where d.id = r.device_id and d.vehicle_id = r.vehicle_id),
     (select c.id from public.cars c where c.vehicle_id = r.vehicle_id order by c.created_at, c.id limit 1));

-- What nobody has taken yet in a family with several cars was not meant for one of them: it is not handed to a guess.
update public.car_orders o set state = 'cancelled', finished_at = now()
 where o.state = 'queued' and (select count(*) from public.cars c where c.vehicle_id = o.vehicle_id) > 1;
update public.car_guest_requests r set state = 'cancelled', finished_at = now()
 where r.state = 'pending' and (select count(*) from public.cars c where c.vehicle_id = r.vehicle_id) > 1;

alter table public.car_devices
  alter column car_id set not null,
  add constraint car_devices_car_fkey foreign key (car_id, vehicle_id) references public.cars (id, vehicle_id);
alter table public.car_orders
  alter column car_id set not null,
  add constraint car_orders_car_fkey foreign key (car_id, vehicle_id) references public.cars (id, vehicle_id);
alter table public.car_guest_requests
  alter column car_id set not null,
  add constraint car_guest_requests_car_fkey foreign key (car_id, vehicle_id) references public.cars (id, vehicle_id);

create index car_devices_car_idx on public.car_devices (car_id);
create index car_orders_car_queued_idx on public.car_orders (car_id) where state = 'queued';
drop index public.car_guest_requests_one_pending_idx;
create unique index car_guest_requests_one_pending_idx on public.car_guest_requests (car_id) where state = 'pending';

grant select (car_id) on public.car_devices to authenticated;

do $$
declare
  v_families integer;
begin
  select count(*) into v_families from (select 1 from public.cars group by vehicle_id having count(*) > 1) x;
  raise notice 'families with more than one car: %', v_families;
end;
$$;

-- 3. Which car ---------------------------------------------------------------------------------------------------------------------------------

-- For a member's action: the car it is for, or why not. refused: 'no_car' (none connected, or p_car is not a connected car of this family:
-- one answer, so it says nothing about other families) | 'choose_car' (several connected and none named). Internal.
create function public.car_connected(p_vehicle uuid, p_car uuid, out car uuid, out refused text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cars uuid[];
begin
  select coalesce(array_agg(distinct d.car_id), '{}') into v_cars
    from public.car_devices d
   where d.vehicle_id = p_vehicle and d.revoked_at is null and (p_car is null or d.car_id = p_car);
  if cardinality(v_cars) = 0 then
    refused := 'no_car';
  elsif cardinality(v_cars) > 1 then
    refused := 'choose_car';
  else
    car := v_cars[1];
  end if;
end;
$$;

-- For a screen being connected: its car, created when needed. The caller holds the family's vehicles row. With a code (p_hash): the car that
-- has it; else the family's only car when its code is not known yet; else a new car. Not a car whose connected screen now reports another code:
-- for the licenses (0148) those are two cars, so that car keeps its screen, with the code it reports, and this one is a new car.
-- Without a code: p_car, or the family's only car.
-- Writes only when refused is null: 'not_yours' | 'choose_car' | 'cars_full' | 'screens_full' (cap = the number for the sentence). Internal.
create function public.car_place_screen(p_vehicle uuid, p_hash bytea, p_car uuid, p_by uuid, out car uuid, out refused text, out cap integer)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_cars uuid[];
  v_screens integer;
  v_kept uuid;         -- the car that had this code and whose screen reports another one
  v_reported bytea;    -- that other one
begin
  cap := 3;
  select coalesce(array_agg(c.id), '{}') into v_cars from public.cars c where c.vehicle_id = p_vehicle and c.released_at is null;

  if p_car is not null and p_car <> all (v_cars) then
    refused := 'not_yours';
    return;
  end if;

  if p_hash is not null then
    select c.id into car from public.cars c where c.vehicle_id = p_vehicle and c.car_hash = p_hash;
    if car is null and cardinality(v_cars) = 1 then
      select c.id into car from public.cars c where c.id = v_cars[1] and c.car_hash is null;
    end if;
    select d.act_car_hash into v_reported from public.car_devices d
     where d.car_id = car and d.revoked_at is null and d.act_car_hash <> p_hash order by d.created_at, d.id limit 1;
    if found then
      v_kept := car;
      car := null;
    end if;
  elsif p_car is not null then
    car := p_car;
  elsif cardinality(v_cars) = 1 then
    car := v_cars[1];
  elsif cardinality(v_cars) > 1 then
    refused := 'choose_car';
    return;
  end if;

  select count(*) into v_screens from public.car_devices d where d.car_id = car and d.revoked_at is null;
  if v_screens >= cap then
    refused := 'screens_full';
  elsif v_screens = 0
        and (select count(distinct d.car_id) from public.car_devices d where d.vehicle_id = p_vehicle and d.revoked_at is null) >= cap then
    refused := 'cars_full';
  end if;
  if refused is not null then
    car := null;
    return;
  end if;

  if v_kept is not null then
    update public.cars c
       set car_hash = case when not exists (select 1 from public.cars o where o.vehicle_id = p_vehicle and o.car_hash = v_reported) then v_reported end
     where c.id = v_kept;
  end if;
  if car is null then
    insert into public.cars (vehicle_id, car_hash, created_by) values (p_vehicle, p_hash, p_by) returning id into car;
  else
    update public.cars c set car_hash = coalesce(c.car_hash, p_hash), released_at = null where c.id = car;
  end if;
end;
$$;

-- 4. The guard: 0052's, and it also says which car the screen is in -----------------------------------------------------------------------------
-- New out parameters need a drop; the callers read it as a record and resolve it again on their next call.

drop function public.car_device_accept(uuid, bigint, text);

create function public.car_device_accept(
  p_device_id uuid,
  p_ts bigint,
  p_kind text default 'default',
  out accepted_vehicle uuid,
  out reject_reason text,
  out accepted_car uuid
)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_skew_ms constant bigint := 300000;
  max_per_hour constant integer := 120;          -- every call but a poll (phase 0)
  max_polls_per_hour constant integer := 600;    -- 'poll' (E3: every 10 s for 10 min, then every 60 s)
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_dev public.car_devices;
  v_is_poll boolean;
  v_window_start timestamptz;
  v_window_count integer;
begin
  if p_kind is null or p_kind not in ('default', 'poll') then
    raise exception 'car_device_accept: unknown kind %', p_kind;
  end if;
  v_is_poll := p_kind = 'poll';

  -- Row lock: two concurrent requests with the same ts cannot both pass.
  select * into v_dev from public.car_devices d where d.id = p_device_id for update;

  if v_dev.id is null then
    reject_reason := 'unknown';
    return;
  end if;
  if v_dev.revoked_at is not null then
    reject_reason := 'revoked';
    return;
  end if;
  -- A vehicle nobody belongs to any more (its last member moved away and it
  -- was kept for its content) cannot be managed by anyone: retire the device.
  if not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_dev.vehicle_id) then
    update public.car_devices d set revoked_at = now() where d.id = v_dev.id;
    reject_reason := 'revoked';
    return;
  end if;
  if p_ts is null or abs(p_ts - now_ms) > max_skew_ms then
    reject_reason := 'clock';
    return;
  end if;
  -- One replay counter for every kind: polls and other calls share the strictly increasing ts.
  if p_ts <= v_dev.last_request_ts then
    reject_reason := 'replay';
    return;
  end if;

  if v_is_poll then
    v_window_start := v_dev.poll_window_started_at;
    v_window_count := v_dev.poll_window_count;
  else
    v_window_start := v_dev.window_started_at;
    v_window_count := v_dev.window_count;
  end if;
  if v_window_start is null or v_window_start < now() - interval '1 hour' then
    v_window_start := now();
    v_window_count := 0;
  end if;
  if v_window_count >= (case when v_is_poll then max_polls_per_hour else max_per_hour end) then
    reject_reason := 'rate_limited';
    return;
  end if;

  if v_is_poll then
    update public.car_devices d
    set last_request_ts = p_ts,
        last_seen_at = now(),
        poll_window_started_at = v_window_start,
        poll_window_count = v_window_count + 1
    where d.id = v_dev.id;
  else
    update public.car_devices d
    set last_request_ts = p_ts,
        last_seen_at = now(),
        window_started_at = v_window_start,
        window_count = v_window_count + 1
    where d.id = v_dev.id;
  end if;

  accepted_vehicle := v_dev.vehicle_id;
  accepted_car := v_dev.car_id;
end;
$$;

-- 5. Connecting a screen -------------------------------------------------------------------------------------------------------------------------

-- 0103's: the consent branch places the screen in its car; the cap is per car and per family (car_place_screen).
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
         -- never next to (or in place of) a screen of the same car
         and not exists (
           select 1 from public.car_devices d
           where d.vehicle_id = v_consent.vehicle_id and d.revoked_at is null and d.act_car_hash = v_hash
         )
      then
        select * into v_place from public.car_place_screen(v_consent.vehicle_id, v_hash, null, v_consent.user_id);
        if v_place.refused is null then
          insert into public.car_devices (vehicle_id, car_id, public_key, name, created_by, act_car_hash)
          values (v_consent.vehicle_id, v_place.car, v_key, v_name, v_consent.user_id, v_hash)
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
  end if;

  -- The reply is 0045's, byte for byte: nothing says whether the code was accepted, nor whether the screen is linked already.
  return jsonb_build_object(
    'code', v_code,
    'expires_at', v_expires,
    'ttl_seconds', extract(epoch from ttl)::integer
  );
end;
$$;

-- 0102's: the same, plus p_car (the car the person chose) and the answer {"error":"choose_car","cars":[{id,name,screens}]} for a screen that
-- sends no code in a family with several cars.
drop function public.claim_car_pairing(text, text);

create function public.claim_car_pairing(p_code text, p_name text default null, p_car uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_failures constant integer := 10;  -- failed claims per user per hour
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_vehicle uuid;
  v_req public.car_pairing_requests;
  v_name text;
  v_device uuid;
  v_replaced integer := 0;
  recent_failures integer;
  v_place record;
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

  -- 0151: which car of the family this screen is in
  select * into v_place from public.car_place_screen(v_vehicle, v_req.act_car_hash, p_car, auth.uid());
  if v_place.refused = 'choose_car' then
    -- nothing was written and the code stays valid: the page asks and calls again with p_car
    return jsonb_build_object('error', 'choose_car', 'cars', (
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'screens', (
               select coalesce(jsonb_agg(d.name order by d.created_at), '[]'::jsonb)
                 from public.car_devices d where d.car_id = c.id and d.revoked_at is null))
             order by c.created_at, c.id)
        from public.cars c where c.vehicle_id = v_vehicle and c.released_at is null));
  elsif v_place.refused = 'not_yours' then
    raise exception 'No autorizado.';
  elsif v_place.refused = 'cars_full' then
    raise exception 'Tu familia ya tiene % autos conectados. Desconectá la pantalla de uno antes de conectar otro.', v_place.cap;
  elsif v_place.refused = 'screens_full' then
    raise exception 'Tu Vigo ya tiene % pantallas conectadas. Desconectá una antes de conectar otra.', v_place.cap;
  end if;

  v_name := public.car_clean_text(p_name, 40);
  if v_name = '' then
    v_name := v_req.device_name;
  end if;

  -- The new screen keeps the car's code from the start (act_seen_at stays null: its first orders poll stores and checks it as usual).
  insert into public.car_devices (vehicle_id, car_id, public_key, name, created_by, act_car_hash)
  values (v_vehicle, v_place.car, v_req.public_key, v_name, auth.uid(), v_req.act_car_hash)
  returning id into v_device;

  update public.car_pairing_requests r
  set claimed_at = now(), claimed_by = auth.uid(), vehicle_id = v_vehicle, device_id = v_device
  where r.code = v_req.code;

  -- Success wipes the counter.
  delete from public.car_pairing_attempts where user_id = auth.uid();

  return jsonb_build_object('device_id', v_device, 'name', v_name, 'replaced', v_replaced);
end;
$$;

-- 0101's: the car learns its code from the first poll that brings one. Locks: the poll already holds its screen, and the update below takes the
-- license of the car (0148's trigger). A claim holds the family first and then waits for either, so the poll never waits for the family: when
-- somebody holds it, nothing is stored now and the next poll does it.
create or replace function public.car_act_store(p_device uuid, p_act jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_hash bytea;
  v_old bytea;
  v_seen timestamptz;
  v_car uuid;
  v_vehicle uuid;
begin
  if p_act is null or jsonb_typeof(p_act) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_act) k where k <> 'req')
     or jsonb_typeof(p_act -> 'req') is distinct from 'string' then
    return;
  end if;
  v_hash := public.installer_activation_parse_request(p_act ->> 'req');
  if v_hash is null then
    return;
  end if;

  select d.act_car_hash, d.act_seen_at, d.car_id, d.vehicle_id into v_old, v_seen, v_car, v_vehicle
    from public.car_devices d
   where d.id = p_device and d.revoked_at is null;
  if not found then
    return;
  end if;
  if v_old is not distinct from v_hash and v_seen is not null and v_seen >= now() - interval '1 hour' then
    return;   -- the common poll: nothing changed, nothing written, nothing compared
  end if;

  perform 1 from public.vehicles v where v.id = v_vehicle for key share skip locked;
  if not found then
    return;
  end if;

  update public.car_devices d set act_car_hash = v_hash, act_seen_at = now() where d.id = p_device;

  -- 0151: a car whose code nobody knew takes the first one its screen reports, unless another car of the family has it. The screen never
  -- changes car here: a code is not a secret, and a screen could otherwise bring another car's orders to itself.
  if exists (select 1 from public.cars c where c.id = v_car and c.car_hash is null) then
    begin
      update public.cars c set car_hash = v_hash where c.id = v_car and c.car_hash is null;
    exception when unique_violation then
      null;
    end;
  end if;

  perform public.car_activation_check(p_device, v_hash, v_old);
end;
$$;

-- 6. Orders ---------------------------------------------------------------------------------------------------------------------------------------

-- 0112's: + p_car, 'choose_car'; the order is for one car and replaces only that car's waiting ones. The lock and the rate limit stay per family.
-- (cancel_car_order needs no car: the order's id names it.)
drop function public.create_car_order(text, jsonb);

create function public.create_car_order(p_kind text, p_args jsonb, p_car uuid default null)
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
  -- The car only ever runs the latest intent: its older queued orders are superseded (a new destination replaces an old one too).
  update public.car_orders o
     set state = 'expired', result_code = 'superseded', finished_at = now()
   where o.car_id = v_car.car and o.state = 'queued';

  insert into public.car_orders (vehicle_id, car_id, created_by, kind, args)
  values (v_vehicle, v_car.car, auth.uid(), p_kind, v_args)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- 0097's: hands over only the orders and the guest mode request of the screen's own car.
create or replace function public.car_poll_orders(p_device_id uuid, p_ts bigint, p_live jsonb, p_guest jsonb default null, p_act jsonb default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_live jsonb;
  v_orders jsonb;
  v_err jsonb;
  v_guest jsonb;
  v_has_guest boolean := p_guest is not null and jsonb_typeof(p_guest) <> 'null';
begin
  select * into g from public.car_device_accept(p_device_id, p_ts, 'poll');
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  -- The car's request code: never refuses the poll (a malformed one is ignored), writes only when it changed.
  if p_act is not null and jsonb_typeof(p_act) = 'object' then
    perform public.car_act_store(p_device_id, p_act);
  end if;

  perform public.car_orders_expire(g.accepted_vehicle);

  if p_live is not null and jsonb_typeof(p_live) <> 'null' then
    v_live := public.car_store_status(g.accepted_vehicle, p_device_id, p_live, true);
    if v_live ? 'error' then
      return v_live;   -- bad_request; no order is handed over
    end if;
  end if;

  if v_has_guest then
    v_err := public.car_guest_store(g.accepted_vehicle, p_device_id, p_guest);
    if v_err is not null then
      return v_err;    -- bad_request; nothing is handed over
    end if;
  end if;

  with picked as (
    select o.id
      from public.car_orders o
     where o.car_id = g.accepted_car and o.state = 'queued' and o.expires_at >= now()
     order by o.created_at
     limit 3
       for update skip locked
  ), taken as (
    update public.car_orders o
       set state = 'taken', taken_at = now(), device_id = p_device_id
      from picked
     where o.id = picked.id
    returning o.id, o.kind, o.args, o.created_at, o.expires_at, o.created_by
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'kind', t.kind,
           'args', t.args,
           'created_at', floor(extract(epoch from t.created_at) * 1000)::bigint,
           'expires_at', floor(extract(epoch from t.expires_at) * 1000)::bigint,
           'sender', public.car_order_sender(p.display_name)
         ) order by t.created_at), '[]'::jsonb)
    into v_orders
    from taken t
    left join public.profiles p on p.id = t.created_by;

  if not v_has_guest then
    return jsonb_build_object('ok', true, 'orders', v_orders);   -- old cars: byte-identical reply
  end if;

  -- The pending request, handed over on every poll until the car reports it handled (the car runs each id once).
  perform public.car_guest_expire(g.accepted_vehicle);
  with pending as (
    update public.car_guest_requests r
       set sent_at = coalesce(r.sent_at, now()), device_id = p_device_id
     where r.car_id = g.accepted_car and r.state = 'pending'
    returning r.id, r.want, r.created_at, r.expires_at, r.created_by
  )
  select jsonb_build_object(
           'id', q.id,
           'want', q.want,
           'at', floor(extract(epoch from q.created_at) * 1000)::bigint,
           'expires_at', case when q.expires_at is null then null
                              else floor(extract(epoch from q.expires_at) * 1000)::bigint end,
           'sender', public.car_order_sender(p.display_name))
    into v_guest
    from pending q
    left join public.profiles p on p.id = q.created_by
   limit 1;

  return jsonb_build_object('ok', true, 'orders', v_orders, 'guest', v_guest);
end;
$$;

-- 7. Guest mode requests -------------------------------------------------------------------------------------------------------------------------------

-- 0085's: a screen settles only its own car's request.
create or replace function public.car_guest_store(p_vehicle uuid, p_device uuid, p_guest jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_state text;
  v_since timestamptz;
  v_last uuid;
  v_code text;
  v_prev text;
  v_by uuid;
  v_from_web boolean;
  v_name text;
  v_car uuid := (select d.car_id from public.car_devices d where d.id = p_device);
begin
  if jsonb_typeof(p_guest) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_guest) k where k not in ('state', 'since', 'last_id', 'last_code'))
     or jsonb_typeof(p_guest -> 'state') is distinct from 'string'
     or coalesce(jsonb_typeof(p_guest -> 'since'), 'null') not in ('null', 'number')
     or coalesce(jsonb_typeof(p_guest -> 'last_id'), 'null') not in ('null', 'string')
     or coalesce(jsonb_typeof(p_guest -> 'last_code'), 'null') not in ('null', 'string') then
    return jsonb_build_object('error', 'bad_request');
  end if;

  v_state := p_guest ->> 'state';
  v_code := p_guest ->> 'last_code';
  if v_state not in ('on', 'off', 'unsupported')
     or (jsonb_typeof(p_guest -> 'since') = 'number' and v_state <> 'on')
     or ((p_guest ->> 'last_id') is null) <> (v_code is null)
     or (v_code is not null and v_code not in ('ok', 'unsupported', 'no_pin', 'failed', 'expired_on_car')) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  begin
    if jsonb_typeof(p_guest -> 'since') = 'number' then
      if (p_guest ->> 'since') !~ '^[1-9][0-9]{0,15}$' then
        return jsonb_build_object('error', 'bad_request');
      end if;
      v_since := to_timestamp((p_guest ->> 'since')::bigint / 1000.0);
      if v_since > now() + interval '5 minutes' or v_since < timestamptz '2025-01-01' then
        return jsonb_build_object('error', 'bad_request');
      end if;
    end if;
    if (p_guest ->> 'last_id') is not null then
      if (p_guest ->> 'last_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        return jsonb_build_object('error', 'bad_request');
      end if;
      v_last := (p_guest ->> 'last_id')::uuid;
    end if;
  exception when others then
    return jsonb_build_object('error', 'bad_request');
  end;

  select s.state into v_prev from public.car_guest_state s where s.vehicle_id = p_vehicle for update;

  insert into public.car_guest_state as s (vehicle_id, state, since, device_id, reported_at)
  values (p_vehicle, v_state, v_since, p_device, now())
  on conflict (vehicle_id) do update
    set state = excluded.state, since = excluded.since, device_id = excluded.device_id, reported_at = excluded.reported_at;

  -- The request the car handled: only a pending one of this car is settled (a retry, or an id of another car, is a no-op).
  if v_last is not null then
    update public.car_guest_requests r
       set state = case when v_code = 'ok' then 'done' else 'failed' end,
           result_code = v_code, finished_at = now(), device_id = p_device
     where r.id = v_last and r.car_id = v_car and r.state = 'pending';
  end if;

  -- Entered / left guest mode (first report 'on' counts as entering; 'unsupported' never notifies).
  if v_state in ('on', 'off') and ((v_prev is null and v_state = 'on') or (v_prev in ('on', 'off') and v_prev <> v_state)) then
    -- Was it a WikiVigo request (done in the last 5 minutes, same direction)? Then say who asked.
    select r.created_by into v_by
      from public.car_guest_requests r
     where r.car_id = v_car and r.state = 'done' and r.want = v_state and r.finished_at > now() - interval '5 minutes'
     order by r.finished_at desc
     limit 1;
    v_from_web := found;
    if v_by is not null then
      select p.display_name into v_name from public.profiles p where p.id = v_by;
    end if;
    perform public.car_guest_notify(
      p_vehicle,
      v_by,
      null,
      case when v_state = 'on' then 'El auto entró en modo invitado' else 'El auto salió del modo invitado' end
        || case when v_name is not null then ' (lo pidió ' || v_name || ' desde WikiVigo)'
                when v_from_web then ' (pedido desde WikiVigo)'
                else ' (desde la pantalla del auto)' end);
  end if;

  return null;
end;
$$;

-- 0085's: + p_car, 'choose_car'; one pending request per car.
drop function public.set_car_guest_mode(boolean);

create function public.set_car_guest_mode(p_on boolean, p_car uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  v_want text;
  v_id uuid;
  v_name text;
  v_car record;
begin
  if auth.uid() is null or v_vehicle is null or not public.can_control_car(v_vehicle) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  if p_on is null then
    return jsonb_build_object('error', 'bad_request');
  end if;
  select * into v_car from public.car_connected(v_vehicle, p_car);
  if v_car.refused is not null then
    return jsonb_build_object('error', v_car.refused);
  end if;
  if not exists (select 1 from public.car_guest_state s where s.vehicle_id = v_vehicle and s.state in ('on', 'off')) then
    return jsonb_build_object('error', 'not_supported');
  end if;

  -- Two members tapping at once: one at a time per vehicle (also keeps the rate count exact).
  perform pg_advisory_xact_lock(hashtext('car_guest:' || v_vehicle::text));
  if not exists (select 1 from public.car_devices d where d.car_id = v_car.car and d.revoked_at is null) then
    return jsonb_build_object('error', 'no_car');
  end if;
  if (select count(*) from public.car_guest_requests r
       where r.vehicle_id = v_vehicle and r.created_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  perform public.car_guest_expire(v_vehicle);
  update public.car_guest_requests
     set state = 'superseded', finished_at = now()
   where car_id = v_car.car and state = 'pending';

  v_want := case when p_on then 'on' else 'off' end;
  insert into public.car_guest_requests (vehicle_id, car_id, want, created_by, expires_at)
  values (v_vehicle, v_car.car, v_want, auth.uid(), case when p_on then now() + interval '12 hours' end)
  returning id into v_id;

  select p.display_name into v_name from public.profiles p where p.id = auth.uid();
  perform public.car_guest_notify(
    v_vehicle, auth.uid(), auth.uid(),
    coalesce(v_name, 'Alguien') || ' pidió ' || case when p_on then 'activar' else 'desactivar' end
      || ' el modo invitado del auto');

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

-- 0085's: + p_car. Without it: the only pending request of the family; with two, 'choose_car'.
drop function public.cancel_car_guest_request();

create function public.cancel_car_guest_request(p_car uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  v_ids uuid[];
begin
  if auth.uid() is null or v_vehicle is null or not public.can_control_car(v_vehicle) then
    return jsonb_build_object('error', 'not_allowed');
  end if;
  perform public.car_guest_expire(v_vehicle);
  select array_agg(r.id) into v_ids
    from public.car_guest_requests r
   where r.vehicle_id = v_vehicle and r.state = 'pending' and (p_car is null or r.car_id = p_car);
  if cardinality(v_ids) > 1 then
    return jsonb_build_object('error', 'choose_car');
  end if;
  update public.car_guest_requests
     set state = 'cancelled', finished_at = now()
   where id = v_ids[1] and state = 'pending';
  if not found then
    return jsonb_build_object('error', 'not_pending');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 0085's: a car left without a screen loses its pending request, also when the family has another car connected.
create or replace function public.car_guest_forget_unlinked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  d public.car_devices := case when tg_op = 'DELETE' then old else new end;
begin
  if not exists (select 1 from public.car_devices x where x.car_id = d.car_id and x.revoked_at is null) then
    update public.car_guest_requests
       set state = 'cancelled', finished_at = now()
     where car_id = d.car_id and state = 'pending';
  end if;
  if not exists (select 1 from public.car_devices x where x.vehicle_id = d.vehicle_id and x.revoked_at is null) then
    delete from public.car_guest_state where vehicle_id = d.vehicle_id;
  end if;
  return null;
end;
$$;

-- 8. Privileges --------------------------------------------------------------------------------------------------------------------------------------
-- A function that was dropped and created again starts with the default ones: each is restated as its migration left it.

revoke execute on function public.car_connected(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.car_place_screen(uuid, bytea, uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.car_device_accept(uuid, bigint, text) from public, anon, authenticated, service_role;
revoke execute on function public.car_act_store(uuid, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.car_guest_store(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.car_guest_forget_unlinked() from public, anon, authenticated;

revoke execute on function public.request_car_pairing(text, text, text) from public;
grant execute on function public.request_car_pairing(text, text, text) to anon, authenticated;

revoke execute on function public.claim_car_pairing(text, text, uuid) from public, anon;
grant execute on function public.claim_car_pairing(text, text, uuid) to authenticated;
revoke execute on function public.create_car_order(text, jsonb, uuid) from public, anon;
grant execute on function public.create_car_order(text, jsonb, uuid) to authenticated;
revoke execute on function public.set_car_guest_mode(boolean, uuid) from public, anon;
grant execute on function public.set_car_guest_mode(boolean, uuid) to authenticated;
revoke execute on function public.cancel_car_guest_request(uuid) from public, anon;
grant execute on function public.cancel_car_guest_request(uuid) to authenticated;

revoke execute on function public.car_poll_orders(uuid, bigint, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.car_poll_orders(uuid, bigint, jsonb, jsonb, jsonb) to service_role;

comment on function public.claim_car_pairing(text, text, uuid) is
  'A signed-in member links the car that showed the code to their family. Screens of the family that report the same request code are '
  'unlinked first (a reinstall replaces its old screens), then the screen goes to its car (car_place_screen; p_car = the car the person '
  'chose). Returns {device_id, name, replaced}, null for a code that does not work, or {error: choose_car, cars}.';
