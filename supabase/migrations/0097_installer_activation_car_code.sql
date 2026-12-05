-- The car reports its own request code (specs/installer-activation.md, issue #159; the contract is the private car repository's, #734, section 12).
-- NOT APPLIED. Applying it needs the lead's explicit OK. Apply with `npx supabase db push`, deploy `car-device` and `installer-activation`,
-- then `npm run gen:types`.
--
-- What it is: Mi Vigo sends the OPAQUE request code of its car (20 base32 characters = an 80-bit hash + 20 check bits; the site never sees how
-- it is made, nor a car id) in two places the owner or the car already uses:
--   * the orders poll (every 10 s while the car is awake, linked and online): an optional `act` object, {"req": "<code>"};
--   * «Enviar diagnóstico»: an optional `car` string in the first part of a report.
-- It lets WikiVigo (1) show moderators, for each car an allow-listed account asked a code for, whether that car is linked and seen,
-- not seen, or seen under ANOTHER account (a flag, never a block), (2) let a tester re-issue a code for the car that is linked to their own
-- account in one click, with nothing pasted, and (3) match a report to its car (and, later, target a release to it: not built).
--
-- Rules (all in the database, which is the boundary):
--   * A malformed code NEVER refuses a poll or a report: it is ignored.
--   * Stored per linked car SCREEN (car_devices), written only when it CHANGES (plus its timestamp at most once an hour), cleared when
--     the screen is unlinked (revoked_at set), gone with the row.
--   * The reply of car_poll_orders is byte-identical with or without `act` (and without it, to 0085's).
--   * Nobody reads the new columns directly (no grant to anon or authenticated); the status functions below answer. A tester sees the status
--     of their OWN cars only; the "seen under another account" flag is for moderators.
--   * The re-issue follows the same rules as a pasted code (allow list, not revoked, daily limit counts, distinct-car limit; the same car
--     does not count twice): installer_activation_begin gains p_linked.
--
-- Anon surface added: none. Needs 0045 (car_devices), 0052/0085 (car_poll_orders), 0051 (diagnostics), 0090 (diagnostic issues), 0096.

-- 1. Columns and the unlink rule ---------------------------------------------------------------------------------------------------

alter table public.car_devices
  add column if not exists act_car_hash bytea check (act_car_hash is null or octet_length(act_car_hash) = 10),
  add column if not exists act_seen_at timestamptz;

create index if not exists car_devices_act_car_hash_idx on public.car_devices (act_car_hash) where act_car_hash is not null;

comment on column public.car_devices.act_car_hash is
  'The 10-byte hash behind the request code this screen reported in its orders poll (specs/installer-activation.md). Cleared when the screen is unlinked. Not granted to any client role.';
comment on column public.car_devices.act_seen_at is
  'When act_car_hash was stored or last refreshed (at most hourly while unchanged).';

-- Unlinking a screen forgets what it reported, like the other per-device state.
create or replace function public.car_devices_forget_act()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.revoked_at is not null and old.revoked_at is null then
    new.act_car_hash := null;
    new.act_seen_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists car_devices_forget_act on public.car_devices;
create trigger car_devices_forget_act
  before update of revoked_at on public.car_devices
  for each row execute function public.car_devices_forget_act();

-- 2. The request code, checked here too ------------------------------------------------------------------------------------------------

-- ACTIVATION.md 2.3: 20 base32 characters (RFC 4648, whitespace, hyphens and case ignored); the first 16 are the 80-bit hash and the last 4 are
-- the first 20 bits of SHA-256("vigo-activation-v1/request-check" || 0x00 || hash), five bits per character. Returns the 10-byte hash, or
-- null for anything else (a typo included). It never raises.
create or replace function public.installer_activation_parse_request(p_text text)
returns bytea
language plpgsql
immutable
set search_path = public
as $$
declare
  c_alpha constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  s text;
  bits text := '';
  hex text := '';
  chk text := '';
  b24 text;
  v integer;
  i integer;
  hash bytea;
  d bytea;
begin
  if p_text is null or char_length(p_text) > 200 then
    return null;
  end if;
  s := upper(regexp_replace(p_text, '[[:space:]-]+', '', 'g'));
  if s !~ '^[A-Z2-7]{20}$' then
    return null;
  end if;
  for i in 1..16 loop
    v := position(substr(s, i, 1) in c_alpha) - 1;
    bits := bits || (v::bit(5))::text;
  end loop;
  for i in 0..9 loop
    hex := hex || lpad(to_hex((substring(bits from i * 8 + 1 for 8))::bit(8)::integer), 2, '0');
  end loop;
  hash := decode(hex, 'hex');
  d := sha256(convert_to('vigo-activation-v1/request-check', 'UTF8') || decode('00', 'hex') || hash);
  b24 := (get_byte(d, 0)::bit(8))::text || (get_byte(d, 1)::bit(8))::text || (get_byte(d, 2)::bit(8))::text;
  for i in 0..3 loop
    chk := chk || substr(c_alpha, (substring(b24 from i * 5 + 1 for 5))::bit(5)::integer + 1, 1);
  end loop;
  if chk <> substr(s, 17, 4) then
    return null;
  end if;
  return hash;
end;
$$;

-- The car's "act" object from an orders poll: {"req": "<code>"} and nothing else. Anything else, or a code that does not pass its check
-- bits, is ignored (the poll goes on). Writes only when the hash differs from the stored one, or the stored timestamp is over an hour old.
create or replace function public.car_act_store(p_device uuid, p_act jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_hash bytea;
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
  update public.car_devices d
     set act_car_hash = v_hash, act_seen_at = now()
   where d.id = p_device and d.revoked_at is null
     and (d.act_car_hash is distinct from v_hash or d.act_seen_at is null or d.act_seen_at < now() - interval '1 hour');
end;
$$;

-- 3. What is linked, and how a car is doing ----------------------------------------------------------------------------------------------

-- The car hash that a linked screen of the user's own vehicle reports (the user created the vehicle or has the control role): the car the
-- «one click» re-issue is for. The most recently seen screen wins. Null when none.
create or replace function public.installer_activation_linked_hash(p_user uuid)
returns bytea
language sql
stable
security definer
set search_path = public
as $$
  select d.act_car_hash
    from public.car_devices d
   where d.revoked_at is null
     and d.act_car_hash is not null
     and (exists (select 1 from public.vehicles v where v.id = d.vehicle_id and v.created_by = p_user)
          or exists (select 1 from public.vehicle_members m
                      where m.vehicle_id = d.vehicle_id and m.user_id = p_user and m.car_role = 'control'))
   order by d.act_seen_at desc nulls last, d.last_seen_at desc nulls last
   limit 1;
$$;

-- For one account and one car hash, from the screens that are linked NOW: does a screen of one of the account's own vehicles (any member
-- role) report it (own), and does a screen of a vehicle the account does not belong to report it (other)? With the last time each was seen.
create or replace function public.installer_activation_car_status(p_user uuid, p_hash bytea)
returns table (own boolean, own_seen timestamptz, other boolean, other_seen timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with devs as (
    select d.last_seen_at,
           (exists (select 1 from public.vehicles v where v.id = d.vehicle_id and v.created_by = p_user)
            or exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id and m.user_id = p_user)) as is_own
      from public.car_devices d
     where d.revoked_at is null and d.act_car_hash = p_hash
  )
  select exists (select 1 from devs where is_own),
         (select max(last_seen_at) from devs where is_own),
         exists (select 1 from devs where not is_own),
         (select max(last_seen_at) from devs where not is_own);
$$;

-- 4. The Edge Function's first step, with the re-issue ------------------------------------------------------------------------------------

-- 0096's begin, plus p_linked: the car is the one a linked screen of the caller's vehicle reports (no request code was pasted). The order of the
-- rules is the contract's: allow list, revoked, rate limit (the request counts), then the car (parse verdict, or the linked car), then the car
-- limit. A linked re-issue with no linked car answers no_linked_car (after the request was counted). One overload only: the 3-argument one is
-- dropped, and the function calls of 0096 (three named arguments) resolve to this one (p_linked defaults to false).
drop function if exists public.installer_activation_begin(uuid, text, text);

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
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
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

  select exists (select 1 from public.installer_activation_cars c where c.user_id = p_user and c.car_hash = v_hash) into v_known;
  select count(*) into v_used from public.installer_activation_cars c where c.user_id = p_user;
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

-- 5. What an account and the moderators read -----------------------------------------------------------------------------------------------

-- 0096's status of the caller's own account, plus: `cars` (the status of each car in the set: linked now or not seen; the hash is never
-- returned, and nothing about any other account) and `linked_car` (null, or whether the car a linked screen of the caller's vehicle reports
-- is already in the set, and when it was last seen). The note and the tag stay private.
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
begin
  if auth.uid() is null then
    return jsonb_build_object('allowed', false);
  end if;
  select * into a from public.installer_activation_accounts where user_id = auth.uid();
  if not found then
    return jsonb_build_object('allowed', false);
  end if;
  select count(*) into v_used from public.installer_activation_cars c where c.user_id = auth.uid();

  select coalesce(jsonb_agg(jsonb_build_object(
           'status', case when s.own then 'linked' else 'not_seen' end,
           'last_seen_at', s.own_seen,
           'last_issued_at', c.last_issued_at) order by c.first_issued_at), '[]'::jsonb)
    into v_cars
    from public.installer_activation_cars c
    cross join lateral public.installer_activation_car_status(c.user_id, c.car_hash) s
   where c.user_id = auth.uid();

  v_linked := public.installer_activation_linked_hash(auth.uid());
  if v_linked is not null then
    select jsonb_build_object(
             'known', exists (select 1 from public.installer_activation_cars c where c.user_id = auth.uid() and c.car_hash = v_linked),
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

-- 0096's list for moderators, plus per car: `status` ('linked' = a screen of the account's own vehicle reports it, 'other_account' = only
-- a screen of a vehicle the account does not belong to reports it, 'not_seen' = no linked screen does: never, or it was unlinked, which
-- clears the code), `last_seen_at` (of the screen that decided the status) and `other_account` (a flag, also set when the account's own
-- screen reports it too: information, never a block).
create or replace function public.admin_installer_activation_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc)
      from (
        select a.user_id, u.email, p.display_name, a.account_tag, a.max_cars, a.validity_days, a.daily_limit,
               a.revoked_at, a.created_at, a.note,
               (select count(*) from public.installer_activation_requests r
                 where r.user_id = a.user_id and r.requested_at > now() - interval '24 hours') as requests_24h,
               coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'car_hash', encode(c.car_hash, 'hex'),
                          'first_issued_at', c.first_issued_at,
                          'last_issued_at', c.last_issued_at,
                          'issue_count', c.issue_count,
                          'shared', exists (select 1 from public.installer_activation_cars o
                                             where o.car_hash = c.car_hash and o.user_id <> c.user_id),
                          'status', case when s.own then 'linked' when s.other then 'other_account' else 'not_seen' end,
                          'last_seen_at', coalesce(s.own_seen, s.other_seen),
                          'other_account', s.other)
                          order by c.first_issued_at)
                   from public.installer_activation_cars c
                   cross join lateral public.installer_activation_car_status(c.user_id, c.car_hash) s
                  where c.user_id = a.user_id), '[]'::jsonb) as cars
          from public.installer_activation_accounts a
          join auth.users u on u.id = a.user_id
          left join public.profiles p on p.id = a.user_id
      ) x), '[]'::jsonb);
end;
$$;

-- 6. The orders poll with the car's code -------------------------------------------------------------------------------------------------

-- 0085's body plus one step: p_act, validated and stored by car_act_store. The 4-argument version is dropped (two overloads would make the
-- Edge Function's named-argument call ambiguous); p_act defaults to null, so a car-device build that does not pass it, an older car, and a
-- poll with no `act` all behave exactly as before. The reply is the same with or without p_act.
drop function if exists public.car_poll_orders(uuid, bigint, jsonb, jsonb);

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
     where o.vehicle_id = g.accepted_vehicle and o.state = 'queued' and o.expires_at >= now()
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
     where r.vehicle_id = g.accepted_vehicle and r.state = 'pending'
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

-- 7. Diagnostics carry the same code -----------------------------------------------------------------------------------------------------------

-- The code of a report, in a table of its own with no grant to any client role (the report table is readable by members and moderators; this
-- code is not). Goes with the report when it is deleted. The only reader is car_claim_diag_issue, for the private issue's header block.
create table if not exists public.car_diagnostic_cars (
  diagnostic_id uuid primary key references public.car_diagnostics (id) on delete cascade,
  car_hash bytea not null check (octet_length(car_hash) = 10)
);

create index if not exists car_diagnostic_cars_hash_idx on public.car_diagnostic_cars (car_hash);

comment on table public.car_diagnostic_cars is
  'The car''s request code (as its 10-byte hash) that came with a diagnostic report, when the car had one. Service role only (specs/installer-activation.md).';

alter table public.car_diagnostic_cars enable row level security;
revoke all on public.car_diagnostic_cars from public, anon, authenticated;

-- 0051's car_submit_diag_part plus p_car: a request code, read from part 0 only; a code that does not pass its check bits is ignored and the
-- upload goes on. One overload (the 8-argument version is dropped; the Edge Function names its arguments and omits p_car when the car sent none).
drop function if exists public.car_submit_diag_part(uuid, bigint, uuid, integer, integer, text, jsonb, text);

create or replace function public.car_submit_diag_part(
  p_device_id uuid,
  p_ts bigint,
  p_upload_id uuid,
  p_part integer,
  p_parts integer,
  p_note text,
  p_apps jsonb,
  p_data text,
  p_car text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_per_day constant integer := 5;
  keep_per_vehicle constant integer := 20;
  g record;
  d public.car_diagnostics;
  v_received integer;
  v_car bytea;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;

  if p_upload_id is null or p_parts is null or p_parts < 1 or p_parts > 40
     or p_part is null or p_part < 0 or p_part >= p_parts
     or p_data is null or char_length(p_data) < 4 or char_length(p_data) > 24000 or p_data !~ '^[A-Za-z0-9+/]*={0,2}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;

  select * into d from public.car_diagnostics where id = p_upload_id for update;

  if d.id is null then
    if p_part <> 0 or p_note is null or char_length(p_note) > 600
       or p_apps is null or jsonb_typeof(p_apps) <> 'array' or jsonb_array_length(p_apps) > 16 then
      return jsonb_build_object('error', 'bad_request');
    end if;
    -- housekeeping for this vehicle: stale incomplete uploads and old reports
    delete from public.car_diagnostics x
     where x.vehicle_id = g.accepted_vehicle
       and ((not x.complete and x.created_at < now() - interval '24 hours') or x.created_at < now() - interval '90 days');
    if (select count(*) from public.car_diagnostics x
         where x.vehicle_id = g.accepted_vehicle and x.created_at > now() - interval '24 hours') >= max_per_day then
      return jsonb_build_object('error', 'rate_limited');
    end if;
    insert into public.car_diagnostics (id, vehicle_id, device_id, parts, note, apps)
    values (p_upload_id, g.accepted_vehicle, p_device_id, p_parts, p_note, p_apps)
    returning * into d;
    delete from public.car_diagnostics x
     where x.vehicle_id = g.accepted_vehicle
       and x.id in (select id from public.car_diagnostics
                     where vehicle_id = g.accepted_vehicle order by created_at desc offset keep_per_vehicle);
  elsif d.vehicle_id <> g.accepted_vehicle or d.parts <> p_parts or d.created_at < now() - interval '24 hours'
        or (p_part > 0 and (p_note is not null or p_apps is not null)) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- The car's code comes with part 0 only; a retry of part 0 replaces it. Not valid = not stored; never a refusal.
  if p_part = 0 and p_car is not null then
    v_car := public.installer_activation_parse_request(p_car);
    if v_car is not null then
      insert into public.car_diagnostic_cars (diagnostic_id, car_hash) values (d.id, v_car)
      on conflict (diagnostic_id) do update set car_hash = excluded.car_hash;
    end if;
  end if;

  insert into public.car_diagnostic_parts (diagnostic_id, part, data)
  values (d.id, p_part, p_data)
  on conflict (diagnostic_id, part) do update set data = excluded.data;

  select count(*) into v_received from public.car_diagnostic_parts where diagnostic_id = d.id;
  update public.car_diagnostics
     set received = v_received,
         complete = v_received = d.parts,
         completed_at = case when v_received = d.parts then coalesce(completed_at, now()) else null end
   where id = d.id;

  return jsonb_build_object('ok', true, 'received', v_received, 'parts', d.parts, 'complete', v_received = d.parts);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

-- 0090's claim, plus the code of the report (hex of its 10-byte hash, or null): the Edge Function turns it into the request code for the
-- header block of the private issue. Nothing else reads it.
create or replace function public.car_claim_diag_issue(p_upload_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d public.car_diagnostics;
begin
  update public.car_diagnostics set issue_claimed_at = now()
   where id = p_upload_id and complete and issue_claimed_at is null
  returning * into d;
  if d.id is null then
    return jsonb_build_object('claimed', false);
  end if;
  return jsonb_build_object(
    'claimed', true,
    'note', d.note,
    'apps', d.apps,
    'car_hash', (select encode(c.car_hash, 'hex') from public.car_diagnostic_cars c where c.diagnostic_id = d.id));
end;
$$;

-- 8. Privileges ----------------------------------------------------------------------------------------------------------------------------------
-- Supabase's default privileges grant EXECUTE to anon / authenticated / service_role independently of PUBLIC: revoke from each.

revoke all on function public.car_devices_forget_act() from public, anon, authenticated, service_role;
revoke execute on function public.installer_activation_parse_request(text) from public, anon, authenticated, service_role;
revoke execute on function public.car_act_store(uuid, jsonb) from public, anon, authenticated, service_role;
revoke execute on function public.installer_activation_linked_hash(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.installer_activation_car_status(uuid, bytea) from public, anon, authenticated, service_role;

-- The Edge Function only (service role).
revoke execute on function public.installer_activation_begin(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.installer_activation_begin(uuid, text, text, boolean) to service_role;
revoke execute on function public.car_poll_orders(uuid, bigint, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.car_poll_orders(uuid, bigint, jsonb, jsonb, jsonb) to service_role;
revoke execute on function public.car_submit_diag_part(uuid, bigint, uuid, integer, integer, text, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.car_submit_diag_part(uuid, bigint, uuid, integer, integer, text, jsonb, text, text) to service_role;
revoke execute on function public.car_claim_diag_issue(uuid) from public, anon, authenticated;
grant execute on function public.car_claim_diag_issue(uuid) to service_role;

-- A signed-in account and the moderators: the functions replaced above keep their signatures, so their grants (0096) stand; stated again so
-- this file is complete on its own.
revoke execute on function public.my_installer_activation() from public, anon;
grant execute on function public.my_installer_activation() to authenticated;
revoke execute on function public.admin_installer_activation_list() from public, anon;
grant execute on function public.admin_installer_activation_list() to authenticated;
