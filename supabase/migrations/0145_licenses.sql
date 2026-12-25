-- Licenses (1/6): the tables, the states and the conversion of the existing cars (specs/licenses.md, issue #267).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function change, no site
-- change. Needs 0096, 0097, 0111, 0130. Correct with and without 0144 (several cars per family): it touches nothing that one defines.
--
-- An activation becomes a renewable license: one license is one car in use.
--   free     in an account, on no car
--   in_use   on a car, held by an account; the only state that is renewed
--   leaving  taken along: the old car has not confirmed and its last code still runs
--   waiting  left on a car, held by nobody
-- «Suspended» is a mark on a license in any state: a frozen license is not renewed, left, taken, claimed or used elsewhere.
--
-- NOTHING USES THEM YET. The 30 days of 0111 and max_cars go on deciding who gets a code, with no change, until issue #269 switches. Until
-- then this table is a copy, and a stale one after any change in the installer's tables: licenses_convert() makes it again, and #269 runs it
-- in the same transaction that switches. The only existing function changed here is account_delete_prepare (0130): same answers, and it also
-- settles the person's licenses.
--
-- Whether a license is free is computed when it is read (license_state): there is no scheduled job.
-- Dates are days since 1970-01-01 UTC, as in 0096. A renewal keeps nothing more precise than the day.
--
-- Locks: a function that can put a license on a car takes an advisory lock on the car's hash, then every row involved in the order of the
-- id (license_lock); the others lock the rows of one license or of one account, in that order too.
--
-- Anon surface added: none. No client role reads or writes anything here.

-- 1. Tables ----------------------------------------------------------------------------------------------------------------------------------

create table if not exists public.licenses (
  id uuid primary key default gen_random_uuid(),
  holder uuid references auth.users (id) on delete cascade,             -- account_delete_prepare settles it before; see section 8
  tag bigint not null unique check (tag between 0 and 4294967295),      -- opaque; goes into the code, names nobody
  state text not null default 'free' check (state in ('free', 'in_use', 'leaving', 'waiting')),
  car_hash bytea check (car_hash is null or octet_length(car_hash) = 10),
  vehicle_id uuid references public.vehicles (id) on delete set null,   -- the family whose screen uses it; null = no screen linked yet
  issue_day integer check (issue_day between 0 and 65535),
  expiry_day integer check (expiry_day between 0 and 65535),            -- the latest end any code of this license has on this car
  code_ref text check (code_ref ~ '^[0-9a-f]{8}$'),
  renewals integer not null default 0 check (renewals >= 0),
  -- another account linked the car while this license is in use on it (section 6). On a leaving license, claim_at says the holder never answered.
  claim_by uuid references auth.users (id) on delete set null,
  claim_vehicle uuid references public.vehicles (id) on delete set null,
  claim_at timestamptz,
  claim_refused uuid references auth.users (id) on delete set null,     -- the last account the holder said «No fui yo» about
  suspended_at timestamptz,
  deactivate_at timestamptz,                                            -- a moderator asked for the signed notice («Desactivar ahora»)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),                        -- the last change of state; a renewal does not move it
  check (expiry_day >= issue_day),
  check ((state = 'free') = (car_hash is null)),
  check (state = 'leaving' or (state = 'waiting') = (holder is null)),  -- a leaving license loses its holder when the account is deleted
  check (deactivate_at is null or suspended_at is not null),
  check (suspended_at is null or state = 'leaving' or claim_at is null)
);

-- Never two licenses in use on one car. A leaving one keeps its car until the last code ends, so it may be next to the license of the
-- account that has the car now.
create unique index if not exists licenses_one_per_car_idx on public.licenses (car_hash) where state in ('in_use', 'waiting');
create index if not exists licenses_car_idx on public.licenses (car_hash) where car_hash is not null;
create index if not exists licenses_holder_idx on public.licenses (holder);
create index if not exists licenses_vehicle_idx on public.licenses (vehicle_id) where vehicle_id is not null;

comment on table public.licenses is
  'One row per license: one car in use (0145, specs/licenses.md). Written only by the functions of that migration. Not used by the site or the Edge Functions until #269.';

-- What happened to a license. The license may be gone (an account deleted), so its id is not a foreign key.
create table if not exists public.license_events (
  id bigint generated always as identity primary key,
  license uuid not null,
  day integer not null,
  kind text not null check (kind in ('activated', 'linked', 'received', 'returned', 'taken', 'left', 'confirmed', 'freed',
                                     'claim_opened', 'claim_ended', 'claim_lapsed', 'claim_left', 'claim_taken', 'claim_refused',
                                     'claim_undone', 'claim_conflict', 'suspended', 'restored', 'deactivated', 'account_deleted')),
  actor_kind text not null check (actor_kind in ('account', 'car', 'moderator', 'server')),
  actor uuid references auth.users (id) on delete set null,
  car_hash bytea check (car_hash is null or octet_length(car_hash) = 10)
);

create index if not exists license_events_license_idx on public.license_events (license, id);

comment on table public.license_events is
  'Append-only: the changes of each license, by day. Renewals and the conversion are not events. No client grant.';

alter table public.licenses enable row level security;
alter table public.license_events enable row level security;
revoke all on public.licenses from public, anon, authenticated;
revoke all on public.license_events from public, anon, authenticated;

create or replace function public.license_events_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'el registro de licencias no se borra';
  end if;
  -- only what the foreign key does itself when an account is deleted
  if new.actor is null and (new.id, new.license, new.day, new.kind, new.actor_kind, new.car_hash)
     is not distinct from (old.id, old.license, old.day, old.kind, old.actor_kind, old.car_hash) then
    return new;
  end if;
  raise exception 'el registro de licencias no se modifica';
end;
$$;

drop trigger if exists license_events_immutable on public.license_events;
create trigger license_events_immutable
  before update or delete on public.license_events
  for each row execute function public.license_events_immutable();

-- 2. Reading a license -------------------------------------------------------------------------------------------------------------------------

create or replace function public.license_today()
returns integer
language sql
stable
set search_path = public
as $$
  select floor(extract(epoch from now()) / 86400)::integer;
$$;

-- A random tag that no license and no account of the allow list has.
create or replace function public.license_new_tag()
returns bigint
language plpgsql
volatile
set search_path = public
as $$
declare
  t bigint;
begin
  loop
    t := public.installer_activation_new_tag();
    exit when not exists (select 1 from public.licenses l where l.tag = t);
  end loop;
  return t;
end;
$$;

-- The holder did not answer in 7 days, and the old screen did not call (a call closes the claim).
create or replace function public.license_claim_lapsed(l public.licenses)
returns boolean
language sql
stable
set search_path = public
as $$
  select l.state = 'in_use' and l.claim_by is not null and l.claim_at <= now() - interval '7 days';
$$;

-- The state a license is in now. The last day of a code counts. A license activated by the installer and linked by nobody before its code
-- ended is free too; it stays on the car while the holder does not use it elsewhere, so linking the car brings it back.
create or replace function public.license_state(l public.licenses)
returns text
language sql
stable
set search_path = public
as $$
  select case
    when coalesce(l.expiry_day, -1) < public.license_today()
         and (l.state = 'leaving' or public.license_claim_lapsed(l) or (l.state = 'in_use' and l.vehicle_id is null)) then 'free'
    when public.license_claim_lapsed(l) then 'leaving'
    else l.state
  end;
$$;

-- What every function answers: this, or {ok: false, error} with the day (the first one on which it can change), when there is one.
create or replace function public.license_answer(l public.licenses)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object('ok', true, 'license', l.id, 'state', public.license_state(l), 'holder', l.holder, 'tag', l.tag,
                            'issue_day', l.issue_day, 'expiry_day', l.expiry_day);
$$;

create or replace function public.license_refusal(p_error text, p_day integer default null)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object('ok', false, 'error', p_error)
         || case when p_day is null then '{}'::jsonb else jsonb_build_object('day', p_day) end;
$$;

-- 3. Helpers that write (internal) ---------------------------------------------------------------------------------------------------------------

create or replace function public.license_log(p_license uuid, p_kind text, p_actor_kind text, p_actor uuid, p_car_hash bytea)
returns void
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.license_events (license, day, kind, actor_kind, actor, car_hash)
  values (p_license, public.license_today(), p_kind, p_actor_kind, p_actor, p_car_hash);
$$;

-- Off its car, back in its account. The caller holds the row.
create or replace function public.license_set_free(p_license uuid)
returns public.licenses
language sql
volatile
security definer
set search_path = public
as $$
  update public.licenses
     set state = 'free', car_hash = null, vehicle_id = null, issue_day = null, expiry_day = null, code_ref = null, renewals = 0,
         claim_by = null, claim_vehicle = null, claim_at = null, claim_refused = null, updated_at = now()
   where id = p_license
  returning *;
$$;

-- Writes down the claims whose 7 days are over: the license leaves the car. Its end day stays, so it is not free any earlier.
create or replace function public.license_settle(p_account uuid, p_car_hash bytea)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  for l in
    select * from public.licenses x
     where (x.holder = p_account or x.car_hash = p_car_hash) and public.license_claim_lapsed(x)
     order by x.id for update
  loop
    update public.licenses set state = 'leaving', updated_at = now() where id = l.id;
    perform public.license_log(l.id, 'claim_lapsed', 'server', null, l.car_hash);
  end loop;
end;
$$;

-- Before anything that can put a license on a car: one call at a time per car, and per license of the account.
create or replace function public.license_lock(p_account uuid, p_car_hash bytea)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('public.licenses:' || encode(p_car_hash, 'hex'), 0));
  perform 1 from public.licenses l where l.holder = p_account or l.car_hash = p_car_hash order by l.id for update;
  -- what deleted accounts left until a last code ended
  delete from public.licenses where id in (
    select l.id from public.licenses l
     where l.state = 'leaving' and l.holder is null and public.license_state(l) = 'free' for update skip locked);
  perform public.license_settle(p_account, p_car_hash);
end;
$$;

-- Puts a license of the account on a car that has none in use: the one that was leaving this same car, else a free one. The caller holds
-- license_lock. The end day starts empty on a new car: no code of this license was signed for it yet.
create or replace function public.license_put(p_account uuid, p_car_hash bytea, p_vehicle uuid, p_kind text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_day integer;
begin
  select * into l from public.licenses x
   where x.holder = p_account and x.car_hash = p_car_hash and x.state = 'leaving' and x.suspended_at is null
   order by x.expiry_day desc nulls last limit 1;
  if found then
    update public.licenses
       set state = 'in_use', vehicle_id = p_vehicle, claim_by = null, claim_vehicle = null, claim_at = null, claim_refused = null, updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, 'returned', 'account', p_account, p_car_hash);
    return public.license_answer(l);
  end if;

  -- an account was deleted while its license was leaving this car
  select max(x.expiry_day) into v_day from public.licenses x
   where x.car_hash = p_car_hash and x.holder is null and x.state = 'leaving';
  if v_day is not null then
    return public.license_refusal('slot_leaving', v_day + 1);
  end if;

  select * into l from public.licenses x
   where x.holder = p_account and x.suspended_at is null and public.license_state(x) = 'free'
   order by (x.state = 'free') desc, x.expiry_day, x.id limit 1;
  if found then
    if l.state <> 'free' then
      perform public.license_set_free(l.id);
      perform public.license_log(l.id, 'freed', 'server', null, l.car_hash);
    end if;
    update public.licenses set state = 'in_use', car_hash = p_car_hash, vehicle_id = p_vehicle, updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, p_kind, 'account', p_account, p_car_hash);
    return public.license_answer(l);
  end if;

  -- why not: the day the next one frees, a suspended account, or no license at all
  select min(x.expiry_day) into v_day from public.licenses x
   where x.holder = p_account and x.suspended_at is null and public.license_state(x) = 'leaving';
  if v_day is not null then
    return public.license_refusal('slot_leaving', v_day + 1);
  end if;
  if exists (select 1 from public.licenses x where x.holder = p_account and x.suspended_at is not null) then
    return public.license_refusal('suspended');
  end if;
  return public.license_refusal('no_license');
end;
$$;

-- 4. Using a license: activate, link, renew ------------------------------------------------------------------------------------------------------

-- The holder asks for the installer's code. The end day is written here, before anything is signed. The same car again keeps its license.
-- Refusals: bad_request | suspended | held (another account's) | waiting (link the car and it is yours) | slot_leaving + day | no_license.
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
  elsif l.state = 'waiting' then
    return public.license_refusal('waiting');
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

-- An account linked the car's screen to its family. In order: a license waiting on the car; the one in use on it (same family, same account,
-- or activated by the installer and linked by nobody yet: its holder does not change); a license of the account.
-- When another account's license is in use on the car, the holder is asked: {ok: false, error: 'claim', day: when the 7 days end}.
-- Other refusals: bad_request | suspended | held (the holder already refused this account, or is being asked about another one) |
-- slot_leaving + day | no_license.
create or replace function public.license_link(p_account uuid, p_vehicle uuid, p_car_hash bytea)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  if p_account is null or p_vehicle is null or p_car_hash is null or octet_length(p_car_hash) <> 10 then
    return public.license_refusal('bad_request');
  end if;
  perform public.license_lock(p_account, p_car_hash);

  select * into l from public.licenses x where x.car_hash = p_car_hash and x.state in ('in_use', 'waiting');
  if not found then
    return public.license_put(p_account, p_car_hash, p_vehicle, 'linked');
  end if;
  if l.suspended_at is not null then
    return public.license_refusal('suspended');
  end if;

  if l.state = 'waiting' then
    update public.licenses set state = 'in_use', holder = p_account, vehicle_id = p_vehicle, updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, 'received', 'account', p_account, p_car_hash);
    return public.license_answer(l);
  end if;

  if l.vehicle_id is null or l.vehicle_id = p_vehicle or l.holder = p_account then
    if l.claim_at is not null then
      perform public.license_log(l.id, 'claim_ended', 'account', p_account, p_car_hash);
    end if;
    if l.vehicle_id is distinct from p_vehicle then
      perform public.license_log(l.id, 'linked', 'account', p_account, p_car_hash);
    end if;
    update public.licenses set vehicle_id = p_vehicle, claim_by = null, claim_vehicle = null, claim_at = null, updated_at = now()
     where id = l.id returning * into l;
    return public.license_answer(l);
  end if;

  if l.claim_by is null and l.claim_refused is distinct from p_account then
    update public.licenses set claim_by = p_account, claim_vehicle = p_vehicle, claim_at = now(), updated_at = now()
     where id = l.id returning * into l;
    perform public.license_log(l.id, 'claim_opened', 'account', p_account, p_car_hash);
  end if;
  if l.claim_by = p_account then
    return public.license_refusal('claim', floor(extract(epoch from l.claim_at + interval '7 days') / 86400)::integer);
  end if;
  return public.license_refusal('held');
end;
$$;

-- A linked screen asks for the next code. The new end day is written here, BEFORE the code is signed: if the signature then fails, the
-- license is held a little too long, never freed too early. The end never goes back, and the same day gives the same end.
-- The call also closes a claim (the old screen is alive), and takes back a license that left because nobody answered.
-- Refusals: bad_request | suspended | leaving (taken along) | waiting | held (another account's license is on the car) | none.
create or replace function public.license_renew(p_vehicle uuid, p_car_hash bytea, p_days integer default 30)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;          -- the one on the car
  o public.licenses;          -- the one this screen had, now leaving
  v_today integer := public.license_today();
begin
  if p_vehicle is null or p_car_hash is null or octet_length(p_car_hash) <> 10 or p_days is null or p_days not between 1 and 65535 - v_today then
    return public.license_refusal('bad_request');
  end if;
  perform public.license_lock(null, p_car_hash);

  select * into l from public.licenses x where x.car_hash = p_car_hash and x.state in ('in_use', 'waiting');
  if l.id is null or l.state = 'waiting' or l.vehicle_id <> p_vehicle then
    select * into o from public.licenses x
     where x.car_hash = p_car_hash and x.state = 'leaving' and x.vehicle_id = p_vehicle and x.holder is not null
     order by (x.claim_at is not null) desc, x.expiry_day desc nulls last limit 1;
    if l.id is null and o.claim_at is not null and o.suspended_at is null then
      update public.licenses set state = 'in_use', claim_by = null, claim_vehicle = null, claim_at = null, updated_at = now()
       where id = o.id returning * into l;
      perform public.license_log(l.id, 'claim_undone', 'car', null, p_car_hash);
    else
      if l.id is not null and o.claim_at is not null
         and not exists (select 1 from public.license_events e where e.license = o.id and e.kind = 'claim_conflict' and e.car_hash = p_car_hash) then
        perform public.license_log(o.id, 'claim_conflict', 'car', null, p_car_hash);   -- once, for a moderator
      end if;
      return public.license_refusal(case when l.state = 'in_use' then 'held' when l.state = 'waiting' then 'waiting'
                                         when o.suspended_at is not null then 'suspended' when o.id is not null then 'leaving' else 'none' end);
    end if;
  end if;
  if l.suspended_at is not null then
    return public.license_refusal('suspended');
  end if;

  if l.vehicle_id is null then
    perform public.license_log(l.id, 'linked', 'car', null, p_car_hash);
  end if;
  if l.claim_at is not null then
    perform public.license_log(l.id, 'claim_ended', 'car', null, p_car_hash);
  end if;
  update public.licenses
     set vehicle_id = p_vehicle, claim_by = null, claim_vehicle = null, claim_at = null,
         renewals = renewals + case when issue_day is distinct from v_today then 1 else 0 end,
         issue_day = v_today, expiry_day = greatest(expiry_day, v_today + p_days)
   where id = l.id returning * into l;
  return public.license_answer(l);
end;
$$;

-- After signing: which code it was. False when the license has moved on meanwhile.
create or replace function public.license_signed(p_license uuid, p_expiry_day integer, p_code_ref text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update public.licenses set code_ref = p_code_ref
   where id = p_license and state in ('in_use', 'leaving') and expiry_day = p_expiry_day;
  return found;
end;
$$;

-- 5. Unlinking the car ----------------------------------------------------------------------------------------------------------------------------

-- p_choice: 'take' («Me llevo la licencia», and «No tengo el PIN»: it goes back to its holder, whoever pressed) or 'leave' («La dejo en el
-- auto»). p_actor is null when the car sent the choice. A suspended license does not move: the caller unlinks the screen all the same.
-- Refusals: bad_request | suspended | none (no license of this family is in use on the car).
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
  if l.suspended_at is not null then
    return public.license_refusal('suspended');
  end if;

  if p_choice = 'take' then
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

-- The car confirmed that it stored the notice: a leaving license is free at once. Refusal: not_leaving (linked again meanwhile, for example).
-- A suspended one becomes free and stays suspended. One without a holder is deleted.
create or replace function public.license_confirm(p_license uuid, p_car_hash bytea)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  select * into l from public.licenses x where x.id = p_license and x.car_hash = p_car_hash and x.state = 'leaving' for update;
  if not found then
    return public.license_refusal('not_leaving');
  end if;
  perform public.license_log(l.id, 'confirmed', 'car', null, l.car_hash);
  if l.holder is null then
    delete from public.licenses where id = l.id;
    return jsonb_build_object('ok', true, 'license', l.id, 'state', null);
  end if;
  return public.license_answer(public.license_set_free(l.id));
end;
$$;

-- 6. «Otra cuenta se conectó a tu auto» ------------------------------------------------------------------------------------------------------------

-- The holder's answer: 'leave' (it goes to the other account), 'take' (leaving) or 'not_me' (nothing moves and that account cannot ask again;
-- the event is for a moderator). Refusals: bad_request | no_claim (none open, or the 7 days are over). A claim cannot be open on a
-- suspended license.
create or replace function public.license_claim_answer(p_license uuid, p_holder uuid, p_answer text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  if p_answer is null or p_answer not in ('leave', 'take', 'not_me') then
    return public.license_refusal('bad_request');
  end if;
  select * into l from public.licenses x where x.id = p_license and x.holder = p_holder for update;
  if not found or l.state <> 'in_use' or l.claim_by is null or public.license_claim_lapsed(l) then
    return public.license_refusal('no_claim');
  end if;

  if p_answer = 'leave' then
    -- to the account that asked; when its family is gone meanwhile, it waits on the car for the next one
    update public.licenses
       set state = case when l.claim_vehicle is null then 'waiting' else 'in_use' end,
           holder = case when l.claim_vehicle is not null then l.claim_by end,
           vehicle_id = l.claim_vehicle, claim_by = null, claim_vehicle = null, claim_at = null, claim_refused = null, updated_at = now()
     where id = l.id returning * into l;
  elsif p_answer = 'take' then
    update public.licenses set state = 'leaving', claim_by = null, claim_vehicle = null, claim_at = null, claim_refused = null, updated_at = now()
     where id = l.id returning * into l;
  else
    update public.licenses set claim_refused = l.claim_by, claim_by = null, claim_vehicle = null, claim_at = null, updated_at = now()
     where id = l.id returning * into l;
  end if;
  perform public.license_log(l.id, case p_answer when 'leave' then 'claim_left' when 'take' then 'claim_taken' else 'claim_refused' end,
                             'account', p_holder, l.car_hash);
  return public.license_answer(l);
end;
$$;

-- 7. Suspended --------------------------------------------------------------------------------------------------------------------------------------

-- Freezes every license an account holds, or lifts it: they go on in the state they were in. Licenses somebody else holds are not touched. An
-- open claim ends with the freeze; one whose 7 days are over is written down first. Returns how many changed.
create or replace function public.license_suspend_account(p_account uuid, p_on boolean, p_moderator uuid default null)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_changed integer := 0;
begin
  perform 1 from public.licenses x where x.holder = p_account order by x.id for update;
  perform public.license_settle(p_account, null);
  for l in select * from public.licenses x where x.holder = p_account and (x.suspended_at is null) = p_on order by x.id loop
    if p_on and l.state = 'in_use' and l.claim_at is not null then
      update public.licenses set claim_by = null, claim_vehicle = null, claim_at = null where id = l.id;
      perform public.license_log(l.id, 'claim_ended', 'moderator', p_moderator, l.car_hash);
    end if;
    update public.licenses
       set suspended_at = case when p_on then now() end, deactivate_at = null, updated_at = now()
     where id = l.id;
    perform public.license_log(l.id, case when p_on then 'suspended' else 'restored' end, 'moderator', p_moderator, l.car_hash);
    v_changed := v_changed + 1;
  end loop;
  return v_changed;
end;
$$;

-- «Desactivar ahora»: the car gets the signed notice at its next call. The license must be suspended, and does not move.
-- Refusals: not_suspended | no_car.
create or replace function public.license_deactivate(p_license uuid, p_moderator uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  select * into l from public.licenses x where x.id = p_license for update;
  if l.suspended_at is null then
    return public.license_refusal('not_suspended');
  elsif l.car_hash is null then
    return public.license_refusal('no_car');
  end if;
  if l.deactivate_at is null then
    update public.licenses set deactivate_at = now(), updated_at = now() where id = l.id returning * into l;
    perform public.license_log(l.id, 'deactivated', 'moderator', p_moderator, l.car_hash);
  end if;
  return public.license_answer(l);
end;
$$;

-- 8. The holder deletes the account ------------------------------------------------------------------------------------------------------------------

-- In use, and the car stays with a family: to its administrator. In use, and the holder was alone: waiting on the car. Leaving: kept without a
-- holder until its last code ends (license_lock deletes it then). Free or suspended: deleted. An account deleted without
-- account_delete_prepare takes its licenses with it (the foreign key).
create or replace function public.license_account_deleted(p_account uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_admin uuid;
begin
  perform 1 from public.licenses x where x.holder = p_account order by x.id for update;
  perform public.license_settle(p_account, null);
  for l in select * from public.licenses x where x.holder = p_account order by x.id loop
    perform public.license_log(l.id, 'account_deleted', 'account', p_account, l.car_hash);
    if l.suspended_at is not null or public.license_state(l) = 'free' then
      delete from public.licenses where id = l.id;
    elsif l.state = 'leaving' then
      update public.licenses set holder = null, updated_at = now() where id = l.id;
    else
      select v.created_by into v_admin
        from public.vehicles v join public.vehicle_members m on m.vehicle_id = v.id and m.user_id = v.created_by
       where v.id = l.vehicle_id and v.created_by <> p_account;
      if v_admin is not null then
        update public.licenses set holder = v_admin, updated_at = now() where id = l.id;
      else
        update public.licenses set state = 'waiting', holder = null, vehicle_id = null, claim_by = null, claim_vehicle = null, claim_at = null,
               claim_refused = null, updated_at = now()
         where id = l.id;
      end if;
    end if;
  end loop;
end;
$$;

-- 9. The conversion ----------------------------------------------------------------------------------------------------------------------------------

-- True once a license has been used: from then on the licenses are the truth and are never made again from the installer's tables. The only
-- events possible before the switch (#269) are those of deleted accounts.
create or replace function public.licenses_used()
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.license_events e where e.kind <> 'account_deleted');
$$;

-- Makes the licenses from the installer's tables, or makes them again. Returns how many it made.
--   * Per account of the list: max_cars licenses, or as many as it has counting cars if that is more. A revoked account: all suspended.
--   * A counting car: in_use, with the family whose screen reports it (the account's own first), ending 30 days from today. With no linked
--     screen: no family, so the license frees that day if nobody links the car.
--   * A car released less than 30 days ago (0111): leaving, free on the day 0111 promised.
--   * One car in two accounts: the account whose family has the live screen, else the latest code; the other one gets a free license.
--   * A linked car no account asked a code for: nothing (a moderator grants one).
-- Made again: what a deleted account left stays, except for a car an account of the list has now.
create or replace function public.licenses_convert()
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_end integer := public.license_today() + 30;
  v_made integer;
begin
  if public.licenses_used() then
    raise exception 'las licencias ya se usan: no se convierten de nuevo';
  end if;
  lock table public.installer_activation_accounts, public.installer_activation_cars in share mode;
  lock table public.licenses in exclusive mode;

  delete from public.licenses l
   where not exists (select 1 from public.license_events e where e.license = l.id)
      or (l.state in ('in_use', 'waiting')
          and l.car_hash in (select c.car_hash from public.installer_activation_cars c where c.released_at is null))
      or (l.holder is null and public.license_state(l) = 'free');

  with counting as (
    select c.user_id, c.car_hash, c.released_at, c.last_issued_at, s.vehicle_id, coalesce(s.own, false) as own, i.issue_day, i.code_ref
      from public.installer_activation_cars c
      left join lateral (
        select d.vehicle_id,
               (exists (select 1 from public.vehicles v where v.id = d.vehicle_id and v.created_by = c.user_id)
                or exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id and m.user_id = c.user_id)) as own
          from public.car_devices d
         where d.revoked_at is null and d.act_car_hash = c.car_hash
         order by own desc, d.act_seen_at desc nulls last, d.id
         limit 1) s on true
      left join lateral (
        select x.issue_day, x.code_ref from public.installer_activation_issues x
         where x.user_id = c.user_id and x.car_hash = c.car_hash order by x.id desc limit 1) i on true
     where public.installer_activation_car_counts(c.released_at)
  ), placed as (
    select k.user_id, 'in_use' as state, k.car_hash, k.vehicle_id, k.issue_day, v_end as expiry_day, k.code_ref
      from (select x.*, row_number() over (partition by x.car_hash order by x.own desc, x.last_issued_at desc, x.user_id) as n
              from counting x where x.released_at is null) k
     where k.n = 1
    union all
    select x.user_id, 'leaving', x.car_hash, null::uuid, x.issue_day,
           floor(extract(epoch from public.installer_activation_car_frees_at(x.released_at)) / 86400)::integer - 1, x.code_ref
      from counting x where x.released_at is not null
  ), wanted as (
    select p.* from placed p
    union all
    select a.user_id, 'free', null::bytea, null::uuid, null::integer, null::integer, null::text
      from public.installer_activation_accounts a
     cross join lateral generate_series(1, greatest(a.max_cars, (select count(*) from counting x where x.user_id = a.user_id))
                                           - (select count(*) from placed p where p.user_id = a.user_id))
  )
  insert into public.licenses (holder, tag, state, car_hash, vehicle_id, issue_day, expiry_day, code_ref, suspended_at)
  select w.user_id, public.license_new_tag(), w.state, w.car_hash, w.vehicle_id, w.issue_day, w.expiry_day, w.code_ref, a.revoked_at
    from wanted w join public.installer_activation_accounts a on a.user_id = w.user_id;
  get diagnostics v_made = row_count;
  return v_made;
end;
$$;

select public.licenses_convert();

-- 10. account_delete_prepare: 0130's, plus the licenses -----------------------------------------------------------------------------------------------
-- Same arguments, same answers, same refusals. Before the switch the copy is made again first, so it is this person's present cars that are
-- settled; that step ends by itself with the first use of a license.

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

  -- 0145: the licenses, before the rows of the person go
  if exists (select 1 from public.installer_activation_accounts a where a.user_id = p_user) and not public.licenses_used() then
    perform public.licenses_convert();
  end if;
  perform public.license_account_deleted(p_user);

  return jsonb_build_object('ok', true, 'vehicles', to_jsonb(v_vehicles));
end;
$$;

-- 11. Privileges --------------------------------------------------------------------------------------------------------------------------------------
-- Supabase's default privileges grant EXECUTE to anon / authenticated / service_role independently of PUBLIC: revoke from each.

revoke all on function public.license_events_immutable() from public, anon, authenticated, service_role;
revoke execute on function public.license_today() from public, anon, authenticated, service_role;
revoke execute on function public.license_new_tag() from public, anon, authenticated, service_role;
revoke execute on function public.license_claim_lapsed(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_state(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_answer(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_refusal(text, integer) from public, anon, authenticated, service_role;
revoke execute on function public.license_log(uuid, text, text, uuid, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.license_set_free(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_settle(uuid, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.license_lock(uuid, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.license_put(uuid, bytea, uuid, text) from public, anon, authenticated, service_role;
revoke execute on function public.license_account_deleted(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.licenses_used() from public, anon, authenticated, service_role;
revoke execute on function public.licenses_convert() from public, anon, authenticated, service_role;

-- For the Edge Functions of the next issues (service role).
revoke execute on function public.license_activate(uuid, bytea, integer) from public, anon, authenticated;
grant execute on function public.license_activate(uuid, bytea, integer) to service_role;
revoke execute on function public.license_link(uuid, uuid, bytea) from public, anon, authenticated;
grant execute on function public.license_link(uuid, uuid, bytea) to service_role;
revoke execute on function public.license_renew(uuid, bytea, integer) from public, anon, authenticated;
grant execute on function public.license_renew(uuid, bytea, integer) to service_role;
revoke execute on function public.license_signed(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.license_signed(uuid, integer, text) to service_role;
revoke execute on function public.license_unlink(uuid, bytea, text, uuid) from public, anon, authenticated;
grant execute on function public.license_unlink(uuid, bytea, text, uuid) to service_role;
revoke execute on function public.license_confirm(uuid, bytea) from public, anon, authenticated;
grant execute on function public.license_confirm(uuid, bytea) to service_role;
revoke execute on function public.license_claim_answer(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.license_claim_answer(uuid, uuid, text) to service_role;
revoke execute on function public.license_suspend_account(uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.license_suspend_account(uuid, boolean, uuid) to service_role;
revoke execute on function public.license_deactivate(uuid, uuid) from public, anon, authenticated;
grant execute on function public.license_deactivate(uuid, uuid) to service_role;

revoke all on function public.account_delete_prepare(uuid) from public, anon, authenticated;
grant execute on function public.account_delete_prepare(uuid) to service_role;
