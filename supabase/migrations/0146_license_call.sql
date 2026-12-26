-- Licenses (2/6): the signed renewal call (specs/licenses.md, issue #268).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then the Edge Function `car-device`, then `npm run gen:types`.
-- Needs 0045, 0097, 0142 (left_car_hash) and 0145. Correct with and without 0144 (several cars per family): it names nothing of it.
--
-- THE SWITCH IS OFF. car_license_call answers «not_ready» first of all, before it reads the screen, and writes nothing, until
-- license_settings.calls_on is true. Issue #269 turns it on in the transaction that runs licenses_convert(), because that conversion refuses to
-- run once a license has been used.
--
-- A call has its own guard, not car_device_accept: its own last time and its own 30 per hour, it does not move last_seen_at, and a screen that
-- was unlinked may still make it (and only it) until it has confirmed the signed notice. What a call leaves in the licenses, their events and
-- the notices is the day at most. The guard needs a time and an hourly count for as long as a call can be repeated: they are wiped after an
-- hour, by the next call of any other screen (there is no scheduled job).
--
-- Anon surface added: none. No client role reads or writes anything here.

-- 1. The switch, the guard's columns, the notices --------------------------------------------------------------------------------------------------

create table if not exists public.license_settings (
  only_row boolean primary key default true check (only_row),
  calls_on boolean not null default false                               -- the `license` action of car-device (#269 turns it on)
);
insert into public.license_settings (only_row) values (true) on conflict do nothing;

comment on table public.license_settings is 'One row: what of the licenses is switched on (0146, specs/licenses.md). No client grant.';

alter table public.car_devices
  add column if not exists license_ts bigint,                           -- the last accepted `license` call; null once it is an hour old
  add column if not exists license_window_at timestamptz,               -- and the hour its calls are counted in
  add column if not exists license_calls integer not null default 0,
  add column if not exists license_ack_day integer;                     -- the day this screen, already unlinked, confirmed: it is refused from then on

comment on column public.car_devices.license_ts is 'Replay guard of the `license` call only (0146). Never shown; wiped after an hour. Not granted to any client role.';

-- The last notice given to each screen: what a confirmation is checked against, and nothing else. No foreign key to the license: it may be
-- deleted before the car confirms.
create table if not exists public.license_notices (
  device_id uuid primary key references public.car_devices (id) on delete cascade,
  license uuid not null,
  event bigint not null,                                                -- the license's last event then: later changes make the notice an old one
  nonce bytea not null check (octet_length(nonce) = 16),
  confirmed boolean not null default false
);

comment on table public.license_notices is 'The last signed «deactivated» notice of each screen (0146, specs/licenses.md). Written only by car_license_call and car_license_notice. No client grant.';

alter table public.license_settings enable row level security;
alter table public.license_notices enable row level security;
revoke all on public.license_settings from public, anon, authenticated;
revoke all on public.license_notices from public, anon, authenticated;

-- 2. Helpers (internal) ------------------------------------------------------------------------------------------------------------------------------

create or replace function public.license_last_event(p_license uuid)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(max(e.id), 0) from public.license_events e where e.license = p_license;
$$;

-- The license a screen of this family must be told about: taken along from this car, or withdrawn by a moderator. For a linked screen, one that
-- left only because nobody answered another account's question is not told: license_renew takes it back, or a moderator settles it.
create or replace function public.license_to_notify(p_vehicle uuid, p_car_hash bytea, p_revoked boolean)
returns public.licenses
language sql
stable
security definer
set search_path = public
as $$
  select l.* from public.licenses l
   where l.car_hash = p_car_hash and l.vehicle_id = p_vehicle and public.license_state(l) <> 'free'
     and ((l.state = 'leaving' and (p_revoked or l.claim_at is null)) or (l.state = 'in_use' and l.deactivate_at is not null))
   order by (l.state = 'in_use') desc, l.expiry_day desc nulls last, l.id
   limit 1;
$$;

-- «None», with the reason. Only about the account that linked the screen, while it is in that family: a license of its own that is leaving
-- another car (and the day it frees), a suspended one, or no license.
create or replace function public.license_none(p_account uuid, p_vehicle uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_day integer;
begin
  if exists (select 1 from public.vehicle_members m where m.user_id = p_account and m.vehicle_id = p_vehicle) then
    select min(l.expiry_day) into v_day from public.licenses l
     where l.holder = p_account and l.suspended_at is null and public.license_state(l) = 'leaving';
    if v_day is not null then
      return jsonb_build_object('license', 'none', 'reason', 'slot_leaving', 'day', v_day + 1);
    end if;
    if exists (select 1 from public.licenses l where l.holder = p_account and l.suspended_at is not null) then
      return jsonb_build_object('license', 'none', 'reason', 'suspended');
    end if;
  end if;
  return jsonb_build_object('license', 'none', 'reason', 'no_license');
end;
$$;

-- 3. The call ------------------------------------------------------------------------------------------------------------------------------------------

-- After car-device verified the screen's signature. p_car: the request code the car shows. p_ack: the nonce (hex) of a notice the car has stored.
-- Returns {error} or
--   {license: 'active', id, tag, issue_day, expiry_day, car}      the end day is written; car-device signs the code, then calls license_signed
--   {license: 'deactivated', id, event, reason, day, car}         car-device signs the notice, then calls car_license_notice, then answers
--   {license: 'waiting'} | {license: 'none', reason, day?}
-- Errors: not_ready (the switch) | unknown | revoked | clock | replay | rate_limited | bad_request | other_car. An error changes nothing.
create or replace function public.car_license_call(p_device_id uuid, p_ts bigint, p_car text, p_ack text default null, p_choice text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_skew_ms constant bigint := 300000;
  max_per_hour constant integer := 30;
  window_days constant integer := 30;
  now_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
  v_dev public.car_devices;
  v_revoked boolean;
  v_hash bytea;
  v_known bytea;
  v_window timestamptz;
  v_calls integer;
  n public.license_notices;
  l public.licenses;
  v_acked boolean := false;
  r jsonb;
begin
  if not coalesce((select s.calls_on from public.license_settings s), false) then
    return jsonb_build_object('error', 'not_ready');
  end if;

  -- 3.1 the guard: 0052's checks, on this action's own columns
  select * into v_dev from public.car_devices d where d.id = p_device_id for update;
  if v_dev.id is null then
    return jsonb_build_object('error', 'unknown');
  end if;
  v_revoked := v_dev.revoked_at is not null or not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_dev.vehicle_id);
  if v_revoked and v_dev.license_ack_day is not null then
    return jsonb_build_object('error', 'revoked');
  end if;
  if p_ts is null or abs(p_ts - now_ms) > max_skew_ms then
    return jsonb_build_object('error', 'clock');
  end if;
  if p_ts <= v_dev.license_ts then
    return jsonb_build_object('error', 'replay');
  end if;
  v_window := v_dev.license_window_at;
  v_calls := v_dev.license_calls;
  if v_window is null or v_window < now() - interval '1 hour' then
    v_window := now();
    v_calls := 0;
  end if;
  if v_calls >= max_per_hour then
    return jsonb_build_object('error', 'rate_limited');
  end if;

  -- 3.2 the car, and the choice
  v_hash := public.installer_activation_parse_request(p_car);
  if v_hash is null or (p_ack is not null and p_ack !~ '^[0-9a-f]{32}$') or (p_choice is not null and p_choice not in ('take', 'leave')) then
    return jsonb_build_object('error', 'bad_request');
  end if;
  -- the code the screen reported while it was linked, when it reported one. Never written here: the orders poll and the pairing do that.
  v_known := case when v_dev.revoked_at is null then v_dev.act_car_hash else v_dev.left_car_hash end;
  if v_known <> v_hash then
    return jsonb_build_object('error', 'other_car');
  end if;
  -- THE LINE WITH #270: a choice is valid here and goes no further. It is refused whole, so the car keeps it and sends it again.
  if p_choice is not null then
    return jsonb_build_object('error', 'not_ready');
  end if;

  update public.car_devices d set license_ts = p_ts, license_window_at = v_window, license_calls = v_calls + 1 where d.id = v_dev.id;
  update public.car_devices d set license_ts = null, license_window_at = null, license_calls = 0
   where d.id in (select x.id from public.car_devices x
                   where x.license_ts < now_ms - 3600000 and x.id <> v_dev.id for update skip locked);

  perform public.license_lock(null, v_hash);

  -- 3.3 the confirmation: only of the notice this server gave this screen. Anything else is as if none was sent.
  if p_ack is not null then
    select * into n from public.license_notices x where x.device_id = v_dev.id and x.nonce = decode(p_ack, 'hex');
    if found then
      select * into l from public.licenses x where x.id = n.license and x.car_hash = v_hash;
      if n.confirmed or l.id is null or public.license_last_event(l.id) = n.event then
        if l.state = 'leaving' and not n.confirmed then
          perform public.license_confirm(l.id, v_hash);                -- a suspended one stays suspended; one still in use does not move
        end if;
        v_acked := true;
      else
        -- the license changed since: if it still is not this car's, the car gets a new notice below
        select * into l from public.license_to_notify(v_dev.vehicle_id, v_hash, v_revoked);
        v_acked := l.id is null;
      end if;
      if v_acked then
        update public.license_notices x set confirmed = true where x.device_id = v_dev.id;
      end if;
    end if;
  end if;

  -- 3.4 the answer
  if v_revoked then
    if v_acked then
      update public.car_devices d set license_ack_day = public.license_today() where d.id = v_dev.id;
      r := jsonb_build_object('license', 'none', 'reason', case when exists (
        select 1 from public.licenses x where x.id = n.license and x.car_hash = v_hash and x.suspended_at is not null) then 'suspended' else 'no_license' end);
    elsif exists (select 1 from public.car_devices x
                   where x.vehicle_id = v_dev.vehicle_id and x.id <> v_dev.id and x.created_at > v_dev.created_at
                     and coalesce(x.act_car_hash, x.left_car_hash) = v_hash) then
      r := jsonb_build_object('license', 'none', 'reason', 'no_license');   -- a later screen of the family has taken its place on this car
    end if;
  else
    r := public.license_renew(v_dev.vehicle_id, v_hash, window_days);
    if (r ->> 'ok')::boolean then
      r := jsonb_build_object('license', 'active', 'id', r -> 'license', 'tag', r -> 'tag', 'issue_day', r -> 'issue_day',
                              'expiry_day', r -> 'expiry_day', 'car', encode(v_hash, 'hex'));
    elsif r ->> 'error' = 'bad_request' then
      raise exception 'car_license_call: license_renew refused its arguments';
    end if;                                                                 -- any other refusal is turned into an answer below
  end if;

  if r is null or r ? 'error' then
    select * into l from public.license_to_notify(v_dev.vehicle_id, v_hash, v_revoked);
    if l.id is not null and not exists (select 1 from public.license_notices x where x.device_id = v_dev.id and x.confirmed
                                          and x.license = l.id and x.event = public.license_last_event(l.id)) then
      r := jsonb_build_object('license', 'deactivated', 'id', l.id, 'event', public.license_last_event(l.id),
                              'reason', case when l.deactivate_at is not null then 3 else 1 end,
                              'day', public.license_today(), 'car', encode(v_hash, 'hex'));
    elsif l.id is not null or r ->> 'error' = 'suspended'
          or (v_revoked and exists (select 1 from public.licenses x where x.car_hash = v_hash and x.vehicle_id = v_dev.vehicle_id
                                                                      and x.state = 'in_use' and x.suspended_at is not null)) then
      r := jsonb_build_object('license', 'none', 'reason', 'suspended');
    elsif r ->> 'error' = 'waiting'
          or (v_revoked and v_known is not null and exists (select 1 from public.licenses x where x.car_hash = v_hash and x.state = 'waiting')) then
      r := jsonb_build_object('license', 'waiting');
    elsif v_revoked then
      r := jsonb_build_object('license', 'none', 'reason', 'no_license');
    else
      r := public.license_none(v_dev.created_by, v_dev.vehicle_id);
    end if;
  end if;

  -- the state functions of 0145 write the time of a change of state: when the car's call caused it, only the day stays
  update public.licenses x set updated_at = date_trunc('day', now(), 'UTC')
   where x.updated_at = now() and (x.car_hash = v_hash or x.id = n.license);
  return r;
end;
$$;

-- Before the signed notice is answered: this screen may confirm it. False when the license changed since the call: then nothing is answered.
create or replace function public.car_license_notice(p_device_id uuid, p_license uuid, p_event bigint, p_nonce text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_nonce is null or p_nonce !~ '^[0-9a-f]{32}$' then
    return false;
  end if;
  perform 1 from public.car_devices d where d.id = p_device_id for update;
  perform 1 from public.licenses l where l.id = p_license for update;
  if not found or public.license_last_event(p_license) <> p_event then
    return false;
  end if;
  insert into public.license_notices (device_id, license, event, nonce) values (p_device_id, p_license, p_event, decode(p_nonce, 'hex'))
  on conflict (device_id) do update set license = excluded.license, event = excluded.event, nonce = excluded.nonce, confirmed = false;
  return true;
end;
$$;

-- 4. Privileges ----------------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.license_last_event(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_to_notify(uuid, bytea, boolean) from public, anon, authenticated, service_role;
revoke execute on function public.license_none(uuid, uuid) from public, anon, authenticated, service_role;

revoke execute on function public.car_license_call(uuid, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.car_license_call(uuid, bigint, text, text, text) to service_role;
revoke execute on function public.car_license_notice(uuid, uuid, bigint, text) from public, anon, authenticated;
grant execute on function public.car_license_notice(uuid, uuid, bigint, text) to service_role;
