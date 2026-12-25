-- Licenses (4/6): linking and unlinking a car (specs/licenses.md, issue #270).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then the Edge Function `car-device`, then `npm run gen:types`.
-- Needs 0102, 0103, 0142, 0143 and 0145 to 0147. Correct with and without 0144 (several cars per family): it replaces nothing that one
-- defines and names nothing of it.
--
-- APPLYING IT CHANGES NOTHING. Until license_settings.codes_on is true, linking and unlinking a screen touch no license, answer as today and
-- notify as today, and the functions for the site say only that there are no licenses. codes_on goes on after this migration and #271 are
-- live; calls_on (the car's renewal call) after it.
--
-- Pairing and unlinking are not replaced. Two triggers on car_devices do the work, so every path of today and of tomorrow is covered:
--   * a screen that is linked, or that reports its car's code for the first time: its account's license goes on that car (license_link);
--   * a screen that is unlinked: when nobody chose, the license is TAKEN ALONG. It returns to its holder, whoever unlinked, and the holder is
--     told and may still leave it on the car. This is what happens with an installed car that knows nothing of licenses.
-- A choice is applied before the screen is unlinked, in the same transaction, so the trigger finds nothing left to do.
-- Neither ever keeps a car from being linked or unlinked: what fails is tried again at the car's next call (car_devices.license_link).
--
-- Locks, in this order: the family, its screens, then what license_lock takes.
--
-- Anon surface added: none.

-- 1. Columns and notices -----------------------------------------------------------------------------------------------------------------------------

alter table public.car_devices
  add column if not exists license_link text check (license_link in ('due', 'refused'));

comment on column public.car_devices.license_link is
  'The license of this link (0148): null = settled, or linked before the switch; due = not tried yet; refused = there was none, tried again at the car''s calls. Not granted to any client role.';

create index if not exists license_events_car_idx on public.license_events (car_hash) where car_hash is not null;

-- 0143's list plus the three kinds of this file.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring', 'car_vault_restore',
                  'family_admin_offer', 'family_admin_answer', 'car_released', 'car_disconnected', 'car_disconnect_report',
                  'license_claim', 'license_returned', 'license_left'));

-- No foreign key: a license may be deleted, or be somebody else's, while its notice stays. The page then says there is nothing to answer.
alter table public.notifications
  add column if not exists license_id uuid;

-- An account that is not on the allow list may now get the code of a car (section 5): its requests and its cars are kept like the others'.
alter table public.installer_activation_requests drop constraint if exists installer_activation_requests_user_id_fkey;
alter table public.installer_activation_requests
  add constraint installer_activation_requests_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;
alter table public.installer_activation_cars drop constraint if exists installer_activation_cars_user_id_fkey;
alter table public.installer_activation_cars
  add constraint installer_activation_cars_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade;

-- 2. Helpers (internal) --------------------------------------------------------------------------------------------------------------------------------

-- Are the licenses in use? Held to the end of the transaction: the switch waits for it.
create or replace function public.licenses_on()
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_on boolean;
begin
  select s.codes_on into v_on from public.license_settings s for share;
  return coalesce(v_on, false);
end;
$$;

-- A notice never keeps anything from happening.
create or replace function public.license_notify(p_user uuid, p_kind text, p_license uuid, p_title text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, kind, license_id, title) values (p_user, p_kind, p_license, p_title);
exception when others then
  null;
end;
$$;

-- «Tu auto se desconectó», to the whole family: what car_unpair (0143) does, for a car that unlinks with a choice.
create or replace function public.car_disconnected_notice(p_device uuid, p_vehicle uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, kind, car_device_id, title)
  select m.user_id, 'car_disconnected', p_device, 'Tu auto se desconectó'
    from public.vehicle_members m
   where m.vehicle_id = p_vehicle;
exception when others then
  null;
end;
$$;

-- The car a license was taken from: the one it is leaving, or the last one it was on when it is free.
create or replace function public.license_origin(l public.licenses)
returns bytea
language sql
stable
security definer
set search_path = public
as $$
  select case l.state
    when 'leaving' then l.car_hash
    when 'free' then (select case when e.kind in ('confirmed', 'freed') then e.car_hash end
                        from public.license_events e
                       where e.license = l.id and e.kind not in ('suspended', 'restored', 'deactivated')
                       order by e.id desc limit 1)
  end;
$$;

-- May this account ask for the code of this car without being on the allow list? The car has a license that waits for whoever comes next, or
-- one of the account's own in use.
create or replace function public.license_on_car_usable(p_account uuid, p_car_hash bytea)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.licenses l
                  where l.car_hash = p_car_hash and l.suspended_at is null
                    and (l.state = 'waiting' or (l.holder = p_account and public.license_state(l) = 'in_use')));
$$;

-- license_link for a screen, and the holder is asked when another account's license is on the car. Returns car_devices.license_link: null when
-- the car has its license. It never raises: a link does not fail because of a license.
create or replace function public.license_link_screen(p_account uuid, p_vehicle uuid, p_car_hash bytea)
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  r jsonb;
begin
  for i in 1..3 loop
    begin
      perform public.license_lock(p_account, p_car_hash);
      select * into l from public.licenses x where x.car_hash = p_car_hash and x.state = 'in_use';
      r := public.license_link(p_account, p_vehicle, p_car_hash);
      if (r ->> 'ok')::boolean then
        return null;
      end if;
      if r ->> 'error' = 'claim' and l.claim_by is null then                -- opened now: once for each claim
        perform public.license_notify(l.holder, 'license_claim', l.id, 'Otra cuenta se conectó a tu auto');
      end if;
      return 'refused';
    exception
      when deadlock_detected then null;                                     -- its locks are gone: again
      when others then
        raise warning 'license_link_screen: %', sqlstate;                  -- the log is its only trace
        return 'due';
    end;
  end loop;
  return 'due';
end;
$$;

-- 3. Unlinking the license of a car --------------------------------------------------------------------------------------------------------------------

-- 0145's; the change: a suspended license of a car that is unlinked leaves it, still suspended, whatever was chosen. Before, it stayed in use
-- on a car nobody is linked to, and kept it from any other license. It is never left for somebody else.
-- Refusals: bad_request | none (no license of this family is in use on the car).
create or replace function public.license_unlink(p_vehicle uuid, p_car_hash bytea, p_choice text, p_actor uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_kind text := case when p_actor is null then 'car' else 'account' end;
begin
  if p_vehicle is null or p_car_hash is null or octet_length(p_car_hash) <> 10 or p_choice is null or p_choice not in ('take', 'leave') then
    return public.license_refusal('bad_request');
  end if;
  perform public.license_lock(null, p_car_hash);

  select * into l from public.licenses x where x.car_hash = p_car_hash and x.state = 'in_use';
  if l.claim_vehicle = p_vehicle then
    -- the account that was waiting for the holder's answer unlinks: nothing to ask any more
    update public.licenses set claim_by = null, claim_vehicle = null, claim_at = null, updated_at = now() where id = l.id;
    perform public.license_log(l.id, 'claim_ended', v_kind, p_actor, p_car_hash);
    return public.license_refusal('none');
  end if;
  if l.id is null or l.vehicle_id <> p_vehicle then
    -- the same choice sent again
    select * into l from public.licenses x
     where p_choice = 'take' and x.car_hash = p_car_hash and x.state = 'leaving' and x.vehicle_id = p_vehicle and x.holder is not null limit 1;
    return case when found then public.license_answer(l) else public.license_refusal('none') end;
  end if;
  if p_choice = 'take' or l.suspended_at is not null then
    update public.licenses set state = 'leaving', vehicle_id = p_vehicle, claim_by = null, claim_vehicle = null, claim_at = null,
           claim_refused = null, updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, 'taken', v_kind, p_actor, p_car_hash);
  else
    update public.licenses set state = 'waiting', holder = null, vehicle_id = null, claim_by = null, claim_vehicle = null, claim_at = null,
           claim_refused = null, updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, 'left', v_kind, p_actor, p_car_hash);
  end if;
  return public.license_answer(l);
end;
$$;

-- The same, and its holder is told when it was somebody else: that it is back in the account, or that it stayed on the car. p_device: the
-- screen that unlinked itself, whose family already has «Tu auto se desconectó»: that notice's page tells the holder.
create or replace function public.license_unlink_car(p_vehicle uuid, p_car_hash bytea, p_choice text, p_actor uuid, p_device uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  r jsonb;
begin
  perform public.license_lock(null, p_car_hash);
  select * into l from public.licenses x where x.car_hash = p_car_hash and x.state = 'in_use' and x.vehicle_id = p_vehicle;
  r := public.license_unlink(p_vehicle, p_car_hash, p_choice, p_actor);
  if l.id is not null and (r ->> 'ok')::boolean and l.suspended_at is null and l.holder is distinct from p_actor then
    if r ->> 'state' = 'waiting' then
      perform public.license_notify(l.holder, 'license_left', l.id, 'Tu licencia quedó en el auto');
    elsif not exists (select 1 from public.notifications n where n.user_id = l.holder and n.kind = 'car_disconnected' and n.car_device_id = p_device) then
      perform public.license_notify(l.holder, 'license_returned', l.id, 'La licencia volvió a tu cuenta');
    end if;
  end if;
  return r;
end;
$$;

-- «Dejarla en el auto»: the holder leaves on the car a license that was taken from it, while it is not in use elsewhere.
-- Refusals: none (not this account's, or it was not taken from a car) | suspended | in_use (on a car now) | car_taken (the car has another one).
create or replace function public.license_leave_taken(p_license uuid, p_holder uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_hash bytea;
begin
  select * into l from public.licenses x where x.id = p_license and x.holder = p_holder;
  if not found then
    return public.license_refusal('none');
  end if;
  v_hash := coalesce(public.license_origin(l), l.car_hash);
  if v_hash is null then
    return public.license_refusal('none');
  end if;
  perform public.license_lock(p_holder, v_hash);

  select * into l from public.licenses x where x.id = p_license and x.holder = p_holder;
  if not found then
    return public.license_refusal('none');
  elsif l.suspended_at is not null then
    return public.license_refusal('suspended');
  elsif l.state = 'in_use' then
    return public.license_refusal('in_use');
  elsif public.license_origin(l) is distinct from v_hash then
    return public.license_refusal('none');
  elsif exists (select 1 from public.licenses x where x.car_hash = v_hash and x.state in ('in_use', 'waiting')) then
    return public.license_refusal('car_taken');
  end if;
  update public.licenses set state = 'waiting', holder = null, vehicle_id = null, car_hash = v_hash, claim_by = null, claim_vehicle = null,
         claim_at = null, claim_refused = null, updated_at = now()
   where id = l.id returning * into l;
  perform public.license_log(l.id, 'left', 'account', p_holder, v_hash);
  return public.license_answer(l);
end;
$$;

-- 4. The triggers -----------------------------------------------------------------------------------------------------------------------------------------

-- A screen is linked, or reports for the first time (or anew) which car it is on. After car_role_guard, whose name comes first: who may not
-- link gets that refusal and no license moves.
create or replace function public.license_screen_linked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.revoked_at is not null or not public.licenses_on() then
    return new;
  end if;
  new.license_link := 'due';
  if new.act_car_hash is not null
     and exists (select 1 from public.vehicle_members m where m.vehicle_id = new.vehicle_id and m.user_id = new.created_by) then
    new.license_link := public.license_link_screen(new.created_by, new.vehicle_id, new.act_car_hash);
  end if;
  return new;
end;
$$;

drop trigger if exists license_screen_linked on public.car_devices;
create trigger license_screen_linked
  before insert on public.car_devices
  for each row execute function public.license_screen_linked();

drop trigger if exists license_screen_reports on public.car_devices;
create trigger license_screen_reports
  before update of act_car_hash on public.car_devices
  for each row when (new.act_car_hash is not null and new.act_car_hash is distinct from old.act_car_hash)
  execute function public.license_screen_linked();

-- The licenses of this family that no active screen of it reports any more: of one car, or of every car when p_car_hash is null. Taken along.
-- The screens of a family with nobody in it do not count.
create or replace function public.license_take_unlinked(p_vehicle uuid, p_car_hash bytea, p_actor uuid, p_device uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_hash bytea;
begin
  for v_hash in
    select l.car_hash from public.licenses l
     where l.state = 'in_use' and (l.vehicle_id = p_vehicle or l.claim_vehicle = p_vehicle) and (p_car_hash is null or l.car_hash = p_car_hash)
       and not exists (select 1 from public.car_devices d where d.vehicle_id = p_vehicle and d.revoked_at is null and d.act_car_hash = l.car_hash
                          and exists (select 1 from public.vehicle_members m where m.vehicle_id = p_vehicle))
     order by l.car_hash
  loop
    for i in 1..3 loop
      begin
        perform public.license_unlink_car(p_vehicle, v_hash, 'take', p_actor, p_device);
        exit;
      exception
        when deadlock_detected then null;
        when others then
          raise warning 'license_take_unlinked: %', sqlstate;              -- the same; the license stays where it was
          exit;
      end;
    end loop;
  end loop;
end;
$$;

-- A screen was unlinked, or is on another car now. At the end of the transaction: a screen that only took the place of an older one of the same
-- car (0102) unlinks nothing, and a choice made in the same transaction has been applied.
create or replace function public.license_screen_unlinked()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_last boolean;
begin
  if not public.licenses_on() then
    return null;
  end if;
  v_last := not exists (select 1 from public.car_devices d where d.vehicle_id = old.vehicle_id and d.revoked_at is null);
  if v_last or old.act_car_hash is not null then
    perform public.license_take_unlinked(old.vehicle_id, case when not v_last then old.act_car_hash end,
                                         case when new.revoked_at is not null then new.revoked_by end, new.id);
  end if;
  return null;
end;
$$;

drop trigger if exists license_screen_unlinked on public.car_devices;
create constraint trigger license_screen_unlinked
  after update of revoked_at, act_car_hash on public.car_devices
  deferrable initially deferred
  for each row when (old.revoked_at is null
                     and (new.revoked_at is not null
                          or (old.act_car_hash is not null and new.act_car_hash is not null and new.act_car_hash <> old.act_car_hash)))
  execute function public.license_screen_unlinked();

-- The last person left the family: nobody can release its cars any more, and its screens stop answering (0052). Before the family itself goes.
create or replace function public.license_family_left()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.vehicle_members m where m.vehicle_id = old.vehicle_id) or not public.licenses_on() then
    return null;
  end if;
  perform public.license_take_unlinked(old.vehicle_id, null, auth.uid(), null);
  return null;
end;
$$;

drop trigger if exists license_family_left on public.vehicle_members;
create trigger license_family_left
  after delete or update of vehicle_id on public.vehicle_members
  for each row execute function public.license_family_left();

-- 5. The installation code ---------------------------------------------------------------------------------------------------------------------------------

-- 0145's; the change: a license waiting on the car becomes this account's, as if it had linked the car.
-- Refusals: bad_request | suspended | held (another account's) | slot_leaving + day | no_license.
create or replace function public.license_activate(p_account uuid, p_car_hash bytea, p_days integer default 30)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_answer jsonb;
  v_today integer := public.license_today();
begin
  if p_account is null or p_car_hash is null or octet_length(p_car_hash) <> 10 or p_days is null or p_days not between 1 and 65535 - v_today then
    return public.license_refusal('bad_request');
  end if;
  perform public.license_lock(p_account, p_car_hash);

  select * into l from public.licenses x where x.car_hash = p_car_hash and x.state in ('in_use', 'waiting');
  if l.holder <> p_account and public.license_state(l) = 'free' then
    -- another account activated the car, nobody linked it and its code ended
    perform public.license_set_free(l.id);
    perform public.license_log(l.id, 'freed', 'server', null, p_car_hash);
    l := null;
  end if;
  if l.id is null then
    v_answer := public.license_put(p_account, p_car_hash, null, 'activated');
    if not (v_answer ->> 'ok')::boolean then
      return v_answer;
    end if;
    select * into l from public.licenses x where x.id = (v_answer ->> 'license')::uuid;
  elsif l.state = 'waiting' and l.suspended_at is null then
    -- as linking the car does (license_link): it is this account's from now on; the screen is linked later
    update public.licenses set state = 'in_use', holder = p_account, vehicle_id = null, updated_at = now() where id = l.id returning * into l;
    perform public.license_log(l.id, 'received', 'account', p_account, p_car_hash);
  elsif l.state = 'waiting' then
    return public.license_refusal('suspended');
  elsif l.holder <> p_account then
    return public.license_refusal('held');
  elsif l.suspended_at is not null then
    return public.license_refusal('suspended');
  end if;

  update public.licenses
     set issue_day = v_today, expiry_day = greatest(expiry_day, v_today + p_days)
   where id = l.id returning * into l;
  return public.license_answer(l);
end;
$$;

-- 0147's; the change, only with codes_on: an account that is not on the allow list gets the code of a car whose license waits for the next
-- account, or is the account's own. Of that car only, and with the daily limit. An account taken off the list stays refused.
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
  v_listed boolean;
begin
  if p_user is null then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  -- first of all, and held to the end: the switch waits for the codes being given, and they for it
  select s.codes_on into v_on from public.license_settings s for share;
  -- the account row is locked for the whole transaction: two requests of one account are handled one after the other
  select * into a from public.installer_activation_accounts where user_id = p_user for update;
  v_listed := found;
  if not v_listed and v_on then
    -- 0148: only for a car that already has a license this account may use. Its requests are handled one after the other too
    perform pg_advisory_xact_lock(hashtextextended('public.installer_activation:' || p_user::text, 0));
    v_hash := case when coalesce(p_linked, false) then public.installer_activation_linked_hash(p_user)
                   when p_parse_error is null and p_car_hash ~ '^[0-9a-f]{20}$' then decode(p_car_hash, 'hex') end;
    if not public.license_on_car_usable(p_user, v_hash) then
      return jsonb_build_object('ok', false, 'error', 'not_allowed');
    end if;
    a.daily_limit := 10;                                                    -- the column's default (0096)
  elsif not v_listed then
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
    -- what was allowed above may have changed hands since: license_activate must not then take a license of the account's for this car
    if not v_listed then
      perform public.license_lock(p_user, v_hash);
      if not public.license_on_car_usable(p_user, v_hash) then
        return jsonb_build_object('ok', false, 'error', 'not_allowed');
      end if;
    end if;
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
  if not found and (v_on is not true or not public.license_on_car_usable(p_user, v_hash)) then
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

-- 6. The renewal call ------------------------------------------------------------------------------------------------------------------------------------------

-- 0147's; the changes: a choice unlinks the screen and moves the license; a link that got no license is tried again; and the reason `held`
-- (another account's license is on the car). After a choice the answer is the one of an unlinked screen: the signed notice when the license was
-- taken along, `waiting` when it was left.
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
  v_chosen boolean := false;       -- this call unlinks the screen
  v_try boolean := false;          -- the link of this screen may still get a license
  v_link text;
  r jsonb;
begin
  if not coalesce((select s.calls_on from public.license_settings s), false) then
    return jsonb_build_object('error', 'not_ready');
  end if;

  -- the family first, as linking a screen does (claim_car_pairing locks it before the screens)
  perform 1 from public.vehicles v where v.id = (select d.vehicle_id from public.car_devices d where d.id = p_device_id) for key share;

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
  -- a choice unlinks a linked screen. On one that is already unlinked it is ignored: what was settled first stays
  v_chosen := p_choice is not null and not v_revoked;
  -- a link that got no license is tried again: the account may have one now. Never one that had a license: what was taken along stays taken
  v_try := not v_revoked and not v_chosen
           and coalesce((select s.codes_on from public.license_settings s), false)
           and (v_dev.license_link is not null or not exists (select 1 from public.license_events e where e.car_hash = v_hash))
           and exists (select 1 from public.vehicle_members m where m.user_id = v_dev.created_by and m.vehicle_id = v_dev.vehicle_id);

  update public.car_devices d set license_ts = p_ts, license_window_at = v_window, license_calls = v_calls + 1 where d.id = v_dev.id;
  update public.car_devices d set license_ts = null, license_window_at = null, license_calls = 0
   where d.id in (select x.id from public.car_devices x
                   where x.license_ts < now_ms - 3600000 and x.id <> v_dev.id for update skip locked);

  perform public.license_lock(case when v_try then v_dev.created_by end, v_hash);

  if v_chosen then
    perform public.car_disconnected_notice(v_dev.id, v_dev.vehicle_id);
    perform public.license_unlink_car(v_dev.vehicle_id, v_hash, p_choice, null, v_dev.id);
    update public.car_devices d set revoked_at = now(), revoked_by = null where d.id = v_dev.id;
    v_revoked := true;
  end if;

  -- 3.3 the confirmation: only of the notice this server gave this screen. Anything else is as if none was sent.
  if p_ack is not null and not v_chosen then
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
    elsif not v_chosen and exists (select 1 from public.car_devices x
                   where x.vehicle_id = v_dev.vehicle_id and x.id <> v_dev.id and x.created_at > v_dev.created_at
                     and coalesce(x.act_car_hash, x.left_car_hash) = v_hash) then
      r := jsonb_build_object('license', 'none', 'reason', 'no_license');   -- a later screen of the family has taken its place on this car
    end if;
  else
    r := public.license_renew(v_dev.vehicle_id, v_hash, public.license_code_days());
    if v_try and (r ->> 'error' in ('none', 'waiting') or (r ->> 'error' = 'held' and v_dev.license_link = 'due')) then
      v_link := public.license_link_screen(v_dev.created_by, v_dev.vehicle_id, v_hash);
      update public.car_devices d set license_link = v_link where d.id = v_dev.id;
      if v_link is null then
        r := public.license_renew(v_dev.vehicle_id, v_hash, public.license_code_days());
      end if;
    elsif (r ->> 'ok')::boolean and v_dev.license_link is not null then
      update public.car_devices d set license_link = null where d.id = v_dev.id;
    end if;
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
          or (v_revoked and (v_known is not null or v_chosen) and exists (select 1 from public.licenses x where x.car_hash = v_hash and x.state = 'waiting')) then
      r := jsonb_build_object('license', 'waiting');
    elsif r ->> 'error' = 'held' then
      r := jsonb_build_object('license', 'none', 'reason', 'held');         -- another account's license is on the car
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

-- 7. What the site reads and does -----------------------------------------------------------------------------------------------------------------------------------
-- Each one answers {licenses: false} (or a refusal) until the switch. No tag, no car code, and nothing about another account.

-- «Liberar el auto»: the license of the caller's car, for whoever may release it.
-- state: on_car (mine: is the caller the holder?) | suspended (the caller's, on the car) | taken (off it already: the caller may leave it) |
-- elsewhere (it is on another car by now) | none.
create or replace function public.my_car_license()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  l public.licenses;
begin
  if auth.uid() is null or not coalesce((select s.codes_on from public.license_settings s), false) then
    return jsonb_build_object('licenses', false);
  end if;
  if not public.can_control_car(v_vehicle) then
    return jsonb_build_object('licenses', true, 'state', 'none');
  end if;
  select * into l from public.licenses x
   where x.vehicle_id = v_vehicle and x.state = 'in_use' and public.license_state(x) = 'in_use'
   order by (x.holder = auth.uid()) desc, x.id limit 1;
  if found then
    return jsonb_build_object('licenses', true, 'mine', l.holder = auth.uid(),
                              'state', case when l.suspended_at is null then 'on_car' when l.holder = auth.uid() then 'suspended' else 'none' end);
  end if;
  if not exists (select 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null) then
    l := public.license_taken_from(v_vehicle, auth.uid());
    if l.id is not null then
      return jsonb_build_object('licenses', true, 'state', case when l.state = 'in_use' then 'elsewhere' else 'taken' end, 'mine', true);
    end if;
  end if;
  return jsonb_build_object('licenses', true, 'state', 'none');
end;
$$;

-- The caller's license that was taken last from a car this family unlinked in the last 30 days (0142 keeps the code that long), wherever it is
-- now; null when it is back on that car or suspended. p_device: only from the car of that screen.
create or replace function public.license_taken_from(p_vehicle uuid, p_holder uuid, p_device uuid default null)
returns public.licenses
language sql
stable
security definer
set search_path = public
as $$
  select l.*
    from public.car_devices d
    join public.license_events e on e.car_hash = d.left_car_hash and e.kind in ('taken', 'claim_taken', 'claim_lapsed')
    join public.licenses l on l.id = e.license and l.holder = p_holder and l.suspended_at is null
   where d.vehicle_id = p_vehicle and d.revoked_at > now() - interval '30 days' and (p_device is null or d.id = p_device)
     and ((l.state = 'in_use' and l.car_hash <> d.left_car_hash) or public.license_origin(l) = d.left_car_hash)
   order by e.id desc
   limit 1;
$$;

-- The page of a notice: of a license (license_claim, license_returned, license_left), or of a screen that disconnected (car_disconnected).
-- state: claim (another account linked the car; until: the last day to answer) | returned (it may be left on the car) | elsewhere (it is on
-- another car by now) | in_use (nothing to answer) | left (it stayed on the car) | none.
create or replace function public.my_license_notice(p_license uuid default null, p_device uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_state text := 'none';
begin
  if auth.uid() is null or not coalesce((select s.codes_on from public.license_settings s), false) then
    return jsonb_build_object('licenses', false);
  end if;

  if p_device is not null then
    l := public.license_taken_from((select d.vehicle_id from public.car_devices d
                                      join public.vehicle_members m on m.vehicle_id = d.vehicle_id and m.user_id = auth.uid()
                                     where d.id = p_device), auth.uid(), p_device);
    v_state := case when l.id is null then 'none' when l.state = 'in_use' then 'elsewhere' else 'returned' end;
  else
    select * into l from public.licenses x where x.id = p_license and x.holder = auth.uid();
    if not found then
      if exists (select 1 from public.license_events e where e.license = p_license and e.actor = auth.uid() and e.kind in ('left', 'claim_left'))
         or exists (select 1 from public.notifications n where n.user_id = auth.uid() and n.license_id = p_license and n.kind = 'license_left') then
        v_state := 'left';
      end if;
    elsif l.suspended_at is not null then
      v_state := 'none';
    elsif public.license_state(l) = 'in_use' and l.claim_by is not null then
      return jsonb_build_object('licenses', true, 'state', 'claim', 'license', l.id,
                                'until', to_char((l.claim_at + interval '7 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'));
    elsif public.license_origin(l) is not null or public.license_claim_lapsed(l) then
      v_state := 'returned';
    elsif l.state = 'in_use' then
      v_state := case when (select e.kind from public.license_events e
                             where e.license = l.id and e.kind not in ('suspended', 'restored', 'deactivated') order by e.id desc limit 1) like 'claim%'
                      then 'in_use' else 'elsewhere' end;
    end if;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('licenses', true, 'state', v_state, 'license', l.id));
end;
$$;

-- «¿Lo vendiste?»: leave | take | not_me. Refusals: bad_request | no_claim.
create or replace function public.answer_license_claim(p_license uuid, p_answer text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  if auth.uid() is null or not public.licenses_on() then
    return public.license_refusal('no_claim');
  end if;
  -- the other account's family before the license, as linking a screen does
  perform 1 from public.vehicles v
   where v.id = (select l.claim_vehicle from public.licenses l where l.id = p_license and l.holder = auth.uid()) for key share;
  r := public.license_claim_answer(p_license, auth.uid(), p_answer);
  return case when (r ->> 'ok')::boolean then jsonb_build_object('ok', true) else r end;
end;
$$;

-- «Dejarla en el auto». Refusals: license_leave_taken's.
create or replace function public.leave_license_on_car(p_license uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  r jsonb;
begin
  if auth.uid() is null or not public.licenses_on() then
    return public.license_refusal('none');
  end if;
  r := public.license_leave_taken(p_license, auth.uid());
  return case when (r ->> 'ok')::boolean then jsonb_build_object('ok', true) else r end;
end;
$$;

-- «Liberar el auto» with the choice: the license first, then release_my_car, in one transaction. Same answer, plus license: left | taken | none,
-- or in_use / car_taken when the car was unlinked before and its license can no longer be left on it.
create or replace function public.release_my_car_with_license(p_delete_data boolean, p_license text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  v_hash bytea;
  v_done text := 'none';
  l public.licenses;
  r jsonb;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if p_license is null or p_license not in ('take', 'leave') then
    return jsonb_build_object('ok', false, 'reason', 'bad_request');
  end if;
  if public.can_control_car(v_vehicle) and public.licenses_on() then
    -- release_my_car's own lock, then the family and its screens, then the licenses
    perform pg_advisory_xact_lock(hashtext('public.car_orders:' || v_vehicle::text));
    perform 1 from public.vehicles v where v.id = v_vehicle for key share;
    perform 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null order by d.id for update;
    for v_hash in select x.car_hash from public.licenses x where x.vehicle_id = v_vehicle and x.state = 'in_use' order by x.car_hash loop
      r := public.license_unlink_car(v_vehicle, v_hash, p_license, auth.uid());
      if (r ->> 'ok')::boolean then
        v_done := case r ->> 'state' when 'waiting' then 'left' else 'taken' end;
      end if;
    end loop;
    if v_done = 'none' and not exists (select 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null) then
      l := public.license_taken_from(v_vehicle, auth.uid());
      if l.id is not null then
        r := case when p_license = 'leave' then public.license_leave_taken(l.id, auth.uid()) end;
        v_done := case when r is null then 'taken' when (r ->> 'ok')::boolean then 'left' else r ->> 'error' end;
      end if;
    end if;
  end if;
  r := public.release_my_car(p_delete_data);
  return case when (r ->> 'ok')::boolean then r || jsonb_build_object('license', v_done) else r end;
end;
$$;

-- 8. Privileges ----------------------------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.licenses_on() from public, anon, authenticated, service_role;
revoke execute on function public.license_notify(uuid, text, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.car_disconnected_notice(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_origin(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_on_car_usable(uuid, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.license_link_screen(uuid, uuid, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.license_unlink_car(uuid, bytea, text, uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_leave_taken(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_take_unlinked(uuid, bytea, uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_taken_from(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.license_screen_linked() from public, anon, authenticated, service_role;
revoke all on function public.license_screen_unlinked() from public, anon, authenticated, service_role;
revoke all on function public.license_family_left() from public, anon, authenticated, service_role;

revoke execute on function public.license_unlink(uuid, bytea, text, uuid) from public, anon, authenticated;
grant execute on function public.license_unlink(uuid, bytea, text, uuid) to service_role;
revoke execute on function public.license_activate(uuid, bytea, integer) from public, anon, authenticated;
grant execute on function public.license_activate(uuid, bytea, integer) to service_role;
revoke execute on function public.installer_activation_begin(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.installer_activation_begin(uuid, text, text, boolean) to service_role;
revoke execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) to service_role;
revoke execute on function public.car_license_call(uuid, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.car_license_call(uuid, bigint, text, text, text) to service_role;

revoke execute on function public.my_car_license() from public, anon;
grant execute on function public.my_car_license() to authenticated;
revoke execute on function public.my_license_notice(uuid, uuid) from public, anon;
grant execute on function public.my_license_notice(uuid, uuid) to authenticated;
revoke execute on function public.answer_license_claim(uuid, text) from public, anon;
grant execute on function public.answer_license_claim(uuid, text) to authenticated;
revoke execute on function public.leave_license_on_car(uuid) from public, anon;
grant execute on function public.leave_license_on_car(uuid) to authenticated;
revoke execute on function public.release_my_car_with_license(boolean, text) from public, anon;
grant execute on function public.release_my_car_with_license(boolean, text) to authenticated;
