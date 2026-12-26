-- Licenses (3/6): installation codes use a license (specs/licenses.md, issue #269).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. Needs 0111, 0130, 0145 and 0146.
-- Correct with and without 0144 (several cars per family): it replaces nothing that one defines.
--
-- APPLYING IT SWITCHES NOTHING. license_settings.codes_on is false: a code is given by today's rules (max_cars, the set of cars, the 30 days of
-- 0111) and every answer is today's. The switch is one statement, run by hand by the owner of the database, with the lead's OK:
--   select public.license_codes_start();
-- It makes the licenses again from the installer's tables and turns codes_on on, in one transaction. calls_on is another switch and stays off.
-- Back: update public.license_settings set codes_on = false;   the codes already given stay valid. Licenses are then not made again (section 2).
--
-- With codes_on, installer_activation_begin takes the license and writes its end day BEFORE the code is signed; installer_activation_record
-- notes the code. The names, the arguments and the fields of today stay, so the Edge Function of before this migration goes on working against it
-- and the new one against a database without it.
--
-- Also here: the far end day of a last code (off: null), and the licenses of a deleted account are settled when the account is really deleted,
-- in the same transaction, not in the step before.
--
-- Anon surface added: none.

-- 1. The settings ----------------------------------------------------------------------------------------------------------------------------------

alter table public.license_settings
  add column if not exists codes_on boolean not null default false,       -- installation codes use a license (license_codes_start turns it on)
  add column if not exists codes_day integer,                             -- the day it was turned on; it stays if codes_on goes back to false
  add column if not exists last_code_day integer check (last_code_day between 0 and 65535);   -- the far end day of a last code; null = 30 days

-- How long a code lasts from today: 30 days, or until the far end day when one is set.
create or replace function public.license_code_days()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(30, coalesce((select s.last_code_day from public.license_settings s), 0) - public.license_today());
$$;

-- 2. The switch --------------------------------------------------------------------------------------------------------------------------------------

-- 0145's, plus: from the switch on the licenses are the truth, also before the first event.
create or replace function public.licenses_used()
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.license_events e where e.kind <> 'account_deleted')
      or exists (select 1 from public.license_settings s where s.codes_day is not null);
$$;

-- Returns how many licenses it made. Already on: null, and nothing changes. It works once: afterwards licenses_convert refuses.
create or replace function public.license_codes_start()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_on boolean;
  v_made integer;
begin
  select s.codes_on into v_on from public.license_settings s for update;
  if v_on then
    return null;
  end if;
  v_made := public.licenses_convert();
  update public.license_settings set codes_on = true, codes_day = public.license_today() where only_row;
  return v_made;
end;
$$;

-- 3. Helpers (internal) ------------------------------------------------------------------------------------------------------------------------------

-- An account's licenses and how many are not free now. The suspended ones are left out.
create or replace function public.license_counts(p_account uuid)
returns table (total integer, used integer)
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer, (count(*) filter (where public.license_state(l) <> 'free'))::integer
    from public.licenses l where l.holder = p_account and l.suspended_at is null;
$$;

-- Can the license that frees on p_day free before it? Only when cars make the renewal call, and it is leaving another car of the account's.
create or replace function public.license_frees_sooner(p_account uuid, p_car_hash bytea, p_day integer)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case when p_day is not null then
    coalesce((select s.calls_on from public.license_settings s), false)
    and exists (select 1 from public.licenses l
                 where l.holder = p_account and l.car_hash <> p_car_hash and l.suspended_at is null
                   and public.license_state(l) = 'leaving' and l.expiry_day = p_day - 1) end;
$$;

-- 4. The Edge Function's two steps -------------------------------------------------------------------------------------------------------------------

-- 0111's; the change is the block «if v_on». The order of the rules stays: allow list, revoked, daily limit, the request code, the license.
-- Refusals of the license: waiting | held | slot_leaving + day (+ sooner) | no_license, and revoked for a suspended one.
create or replace function public.installer_activation_begin(p_user uuid, p_car_hash text, p_parse_error text, p_linked boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  a public.installer_activation_accounts%rowtype;
  v_used integer;
  v_known boolean;
  v_hash bytea;
  v_on boolean;
  v_answer jsonb;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  -- first of all, and held to the end: the switch waits for the codes being given, and they for it
  select s.codes_on into v_on from public.license_settings s for share;
  -- the account row is locked for the whole transaction: two requests of one account are handled one after the other
  select * into a from public.installer_activation_accounts where user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if a.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'revoked');
  end if;

  delete from public.installer_activation_requests where requested_at < now() - interval '2 days';
  if (select count(*) from public.installer_activation_requests r
       where r.user_id = p_user and r.requested_at > now() - interval '24 hours') >= a.daily_limit then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  insert into public.installer_activation_requests (user_id) values (p_user);

  if coalesce(p_linked, false) then
    v_hash := public.installer_activation_linked_hash(p_user);
    if v_hash is null then
      return jsonb_build_object('ok', false, 'error', 'no_linked_car');
    end if;
  else
    if p_parse_error is not null then
      return jsonb_build_object('ok', false, 'error', case when p_parse_error = 'bad_check' then 'bad_check' else 'bad_request' end);
    end if;
    if p_car_hash is null or p_car_hash !~ '^[0-9a-f]{20}$' then
      return jsonb_build_object('ok', false, 'error', 'bad_request');
    end if;
    v_hash := decode(p_car_hash, 'hex');
  end if;

  if v_on then
    v_answer := public.license_activate(p_user, v_hash, public.license_code_days());
    if not (v_answer ->> 'ok')::boolean then
      return jsonb_strip_nulls(jsonb_build_object(
        'ok', false,
        'error', case when v_answer ->> 'error' = 'suspended' then 'revoked' else v_answer ->> 'error' end,
        'day', v_answer -> 'day',
        'sooner', public.license_frees_sooner(p_user, v_hash, (v_answer ->> 'day')::integer)));
    end if;
    select c.total, c.used into a.max_cars, v_used from public.license_counts(p_user) c;
    -- validity_days is for a function deployed before this migration: it signs today + 30, never later than the end written above
    return jsonb_build_object(
      'ok', true,
      'account_tag', v_answer -> 'tag',
      'validity_days', 30,
      'max_cars', a.max_cars,
      'cars_used', v_used,
      'known_car', true,
      'car_hash', encode(v_hash, 'hex'),
      'license', true,
      'issue_day', v_answer -> 'issue_day',
      'expiry_day', v_answer -> 'expiry_day');
  end if;

  select exists (select 1 from public.installer_activation_cars c
                  where c.user_id = p_user and c.car_hash = v_hash and public.installer_activation_car_counts(c.released_at)) into v_known;
  select count(*) into v_used from public.installer_activation_cars c
   where c.user_id = p_user and public.installer_activation_car_counts(c.released_at);
  if not v_known and v_used >= a.max_cars then
    return jsonb_build_object('ok', false, 'error', 'car_limit', 'max_cars', a.max_cars);
  end if;

  return jsonb_build_object(
    'ok', true,
    'account_tag', a.account_tag,
    'validity_days', a.validity_days,
    'max_cars', a.max_cars,
    'cars_used', v_used,
    'known_car', v_known,
    'car_hash', encode(v_hash, 'hex'));
end;
$$;

-- 0111's; the change is the block «if v_on», and that the 60 days are the limit only without it.
create or replace function public.installer_activation_record(
  p_user uuid, p_car_hash text, p_key_id integer, p_issue_day integer, p_expiry_day integer, p_code_ref text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  a public.installer_activation_accounts%rowtype;
  v_hash bytea;
  v_used integer;
  v_known boolean;
  v_on boolean;
  l public.licenses;
  v_today integer := floor(extract(epoch from now()) / 86400)::integer;
begin
  select s.codes_on into v_on from public.license_settings s for share;
  if p_car_hash is null or p_car_hash !~ '^[0-9a-f]{20}$' or p_code_ref is null or p_code_ref !~ '^[0-9a-f]{8}$'
     or p_key_id is null or p_key_id not between 0 and 255
     or p_issue_day is null or p_expiry_day is null or p_expiry_day < p_issue_day
     or (p_expiry_day - p_issue_day > 60 and v_on is not true) or p_issue_day not between v_today - 1 and v_today + 1 then
    return jsonb_build_object('ok', false, 'error', 'bad_request');
  end if;
  v_hash := decode(p_car_hash, 'hex');

  select * into a from public.installer_activation_accounts where user_id = p_user for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_allowed');
  end if;
  if a.revoked_at is not null then
    return jsonb_build_object('ok', false, 'error', 'revoked');
  end if;

  if v_on then
    -- the license the first step put on this car, and no code that ends after the end day written there: this is the limit instead of the 60 days
    select * into l from public.licenses x where x.holder = p_user and x.car_hash = v_hash and x.state = 'in_use' for update;
    if l.id is null then
      return jsonb_build_object('ok', false, 'error', 'server');              -- it left the car meanwhile: asking again gives the reason
    elsif l.suspended_at is not null then
      return jsonb_build_object('ok', false, 'error', 'revoked');
    elsif p_expiry_day > l.expiry_day then
      return jsonb_build_object('ok', false, 'error', 'bad_request');
    end if;
    perform public.license_signed(l.id, p_expiry_day, p_code_ref);
    insert into public.installer_activation_cars (user_id, car_hash) values (p_user, v_hash)
    on conflict (user_id, car_hash) do update
      set last_issued_at = now(), issue_count = public.installer_activation_cars.issue_count + 1, released_at = null;
    insert into public.installer_activation_issues (user_id, account_tag, car_hash, key_id, issue_day, expiry_day, code_ref)
    values (p_user, l.tag, v_hash, p_key_id, p_issue_day, p_expiry_day, p_code_ref);
    return (select jsonb_build_object('ok', true, 'max_cars', c.total, 'cars_used', c.used) from public.license_counts(p_user) c);
  end if;

  select exists (select 1 from public.installer_activation_cars c
                  where c.user_id = p_user and c.car_hash = v_hash and public.installer_activation_car_counts(c.released_at)) into v_known;
  select count(*) into v_used from public.installer_activation_cars c
   where c.user_id = p_user and public.installer_activation_car_counts(c.released_at);
  if not v_known and v_used >= a.max_cars then
    return jsonb_build_object('ok', false, 'error', 'car_limit', 'max_cars', a.max_cars);
  end if;

  insert into public.installer_activation_cars (user_id, car_hash) values (p_user, v_hash)
  on conflict (user_id, car_hash) do update
    set last_issued_at = now(), issue_count = public.installer_activation_cars.issue_count + 1, released_at = null;
  insert into public.installer_activation_issues (user_id, account_tag, car_hash, key_id, issue_day, expiry_day, code_ref)
  values (p_user, a.account_tag, v_hash, p_key_id, p_issue_day, p_expiry_day, p_code_ref);

  return jsonb_build_object('ok', true, 'max_cars', a.max_cars, 'cars_used', case when v_known then v_used else v_used + 1 end);
end;
$$;

-- 5. What the account reads ----------------------------------------------------------------------------------------------------------------------------

-- 0111's; with codes_on: licenses (true), which is how the page knows it, and the numbers and the cars are those of the account's licenses.
create or replace function public.my_installer_activation()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  a public.installer_activation_accounts%rowtype;
  v_used integer;
  v_cars jsonb;
  v_linked bytea;
  v_linked_json jsonb;
  v_on boolean := coalesce((select s.codes_on from public.license_settings s), false);
  v_mode jsonb := case when v_on then '{"licenses": true}'::jsonb else '{}'::jsonb end;
begin
  if auth.uid() is null then
    return jsonb_build_object('allowed', false);
  end if;
  select * into a from public.installer_activation_accounts where user_id = auth.uid();
  if not found then
    return jsonb_build_object('allowed', false) || v_mode;
  end if;
  if v_on then
    select c.total, c.used into a.max_cars, v_used from public.license_counts(auth.uid()) c;
    -- frees_at is a day: noon UTC, so it reads as the same day in Uruguay
    select coalesce(jsonb_agg(jsonb_build_object(
             'status', case when s.own then 'linked' else 'not_seen' end,
             'last_seen_at', s.own_seen,
             'last_issued_at', timestamptz '1970-01-01 12:00:00+00' + make_interval(days => l.issue_day),
             'frees_at', case when public.license_state(l) = 'leaving'
                              then timestamptz '1970-01-01 12:00:00+00' + make_interval(days => l.expiry_day + 1) end) order by l.expiry_day, l.id), '[]'::jsonb)
      into v_cars
      from public.licenses l
      cross join lateral public.installer_activation_car_status(l.holder, l.car_hash) s
     where l.holder = auth.uid() and l.suspended_at is null and public.license_state(l) <> 'free';
    v_linked := public.installer_activation_linked_hash(auth.uid());
    if v_linked is not null then
      select jsonb_build_object(
               'known', exists (select 1 from public.licenses l
                                 where l.holder = auth.uid() and l.car_hash = v_linked and l.suspended_at is null and public.license_state(l) = 'in_use'),
               'last_seen_at', s.own_seen)
        into v_linked_json
        from public.installer_activation_car_status(auth.uid(), v_linked) s;
    end if;
    return jsonb_build_object(
      'allowed', true,
      'revoked', a.revoked_at is not null,
      'max_cars', a.max_cars,
      'cars_used', v_used,
      'validity_days', 30,
      'cars', v_cars,
      'linked_car', v_linked_json) || v_mode;
  end if;

  select count(*) into v_used from public.installer_activation_cars c
   where c.user_id = auth.uid() and public.installer_activation_car_counts(c.released_at);

  select coalesce(jsonb_agg(jsonb_build_object(
           'status', case when s.own then 'linked' else 'not_seen' end,
           'last_seen_at', s.own_seen,
           'last_issued_at', c.last_issued_at,
           'frees_at', public.installer_activation_car_frees_at(c.released_at)) order by c.first_issued_at), '[]'::jsonb)
    into v_cars
    from public.installer_activation_cars c
    cross join lateral public.installer_activation_car_status(c.user_id, c.car_hash) s
   where c.user_id = auth.uid() and public.installer_activation_car_counts(c.released_at);

  v_linked := public.installer_activation_linked_hash(auth.uid());
  if v_linked is not null then
    select jsonb_build_object(
             'known', exists (select 1 from public.installer_activation_cars c
                               where c.user_id = auth.uid() and c.car_hash = v_linked
                                 and public.installer_activation_car_counts(c.released_at)),
             'last_seen_at', s.own_seen)
      into v_linked_json
      from public.installer_activation_car_status(auth.uid(), v_linked) s;
  end if;

  return jsonb_build_object(
    'allowed', true,
    'revoked', a.revoked_at is not null,
    'max_cars', a.max_cars,
    'cars_used', v_used,
    'validity_days', a.validity_days,
    'cars', v_cars,
    'linked_car', v_linked_json);
end;
$$;

-- 6. The renewal call: 0146's, and a renewal lasts license_code_days() ----------------------------------------------------------------------------------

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
    r := public.license_renew(v_dev.vehicle_id, v_hash, public.license_code_days());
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

-- 7. The holder deletes the account --------------------------------------------------------------------------------------------------------------------

-- 0130's again: this step only checks and prepares. The account may still not be deleted after it.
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

-- The licenses are settled by the deletion itself: if it fails, nothing moved. Before the families go, so it knows who stays on each car.
create or replace function public.license_holder_deleted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.licenses_used() and exists (select 1 from public.installer_activation_accounts a where a.user_id = old.id) then
    perform public.licenses_convert();                                      -- before the switch: the person's present cars, as 0145 did
  end if;
  perform public.license_account_deleted(old.id);
  return old;
end;
$$;

drop trigger if exists license_holder_deleted on auth.users;
create trigger license_holder_deleted
  before delete on auth.users
  for each row execute function public.license_holder_deleted();

-- 8. Privileges ----------------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.license_code_days() from public, anon, authenticated, service_role;
revoke execute on function public.licenses_used() from public, anon, authenticated, service_role;
revoke execute on function public.license_codes_start() from public, anon, authenticated, service_role;
revoke execute on function public.license_counts(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_frees_sooner(uuid, bytea, integer) from public, anon, authenticated, service_role;
revoke all on function public.license_holder_deleted() from public, anon, authenticated, service_role;

revoke execute on function public.installer_activation_begin(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.installer_activation_begin(uuid, text, text, boolean) to service_role;
revoke execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) to service_role;
revoke execute on function public.my_installer_activation() from public, anon;
grant execute on function public.my_installer_activation() to authenticated;
revoke execute on function public.car_license_call(uuid, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.car_license_call(uuid, bigint, text, text, text) to service_role;
revoke all on function public.account_delete_prepare(uuid) from public, anon, authenticated;
grant execute on function public.account_delete_prepare(uuid) to service_role;
