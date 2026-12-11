-- Activation flags: record (never refuse) a car whose request code looks cloned (specs/installer-activation.md, "Addendum (#192): activation flags";
-- the car side is the private repository's #1127). NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`.
-- No Edge Function changes and none has to be deployed: `car-device` already passes the poll's `act` to car_poll_orders (0097).
--
-- Lead's decisions (2026-12-11, #1127): FLAG ONLY at first. Nothing is refused, nothing is shown to the owner, and a flagged car triggers NOTHING
-- on any account or other car: the flag is a record for the lead to review by hand in Moderación › Instalador. Refusal is NOT built here (see the
-- spec: where it would plug in).
--
-- Three flags per screen (car_devices row), from the request code it reports in its orders poll (0097: car_devices.act_car_hash):
--   never_issued  no install code was ever issued for that car (the hash is in no account's set, installer_activation_cars)
--   shared_code   the same request code is reported by two different linked screens
--   changed_code  one screen reports a different request code than before (its screen moved to another car, or a code that is not stable)
--
-- What is stored: the 10-byte hash behind the request code, which is already a pseudonym (installer_activation_cars and the issues table keep the
-- same value) and never the raw serial the car's code is made from (the site never sees it). The device id is a random uuid. Nothing is logged.
-- Nobody but moderators reads the flags (a function; no grant, no policy), and an account owner sees nothing.
--
-- Cost on the orders poll (every ~10 s per car): car_act_store reads the screen's row by primary key (as the update it replaces did) and returns
-- when the code is unchanged and was stored less than an hour ago. The check runs only when the code CHANGES, or at the hourly refresh of an
-- unchanged code (so a car that was already reporting when this is applied, or a car whose installer record was removed, is evaluated within an
-- hour). One check = at most three indexed lookups. Writing a flag is an upsert: the same finding again only moves its last_flagged_at.
--
-- Needs 0045 (car_devices, vehicles), 0097 (act_car_hash, car_act_store), 0096 (installer_activation_cars), 0014 (assert_moderator).

-- 1. The table -------------------------------------------------------------------------------------------------------------------------------

create table if not exists public.car_activation_flags (
  id bigint generated always as identity primary key,
  device_id uuid not null references public.car_devices (id) on delete cascade,
  kind text not null check (kind in ('never_issued', 'shared_code', 'changed_code')),
  car_hash bytea not null check (octet_length(car_hash) = 10),     -- the code the screen reported when it was flagged (for changed_code: the NEW one)
  prev_hash bytea check (prev_hash is null or octet_length(prev_hash) = 10),   -- changed_code only: the one it reported before
  first_flagged_at timestamptz not null default now(),
  last_flagged_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users (id) on delete set null,
  review_note text check (review_note is null or char_length(review_note) <= 300),
  check (kind = 'changed_code' or prev_hash is null),
  unique (device_id, kind, car_hash)
);

create index if not exists car_activation_flags_hash_idx on public.car_activation_flags (car_hash);
create index if not exists car_activation_flags_open_idx on public.car_activation_flags (last_flagged_at desc) where reviewed_at is null;

comment on table public.car_activation_flags is
  'Activation flags (specs/installer-activation.md, #192): a record for moderators, never a block and never shown to an owner. Holds the 10-byte hash behind a request code (a pseudonym), never a serial. Service role and moderator functions only.';

alter table public.car_activation_flags enable row level security;
revoke all on public.car_activation_flags from public, anon, authenticated;

-- 2. The check ---------------------------------------------------------------------------------------------------------------------------------

-- Evaluates one screen that reports p_hash (p_prev = what it reported before, null for the first report) and records what it finds. Idempotent.
-- Called only by car_act_store, with the screen's row already updated.
create or replace function public.car_activation_check(p_device uuid, p_hash bytea, p_prev bytea)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  o record;
begin
  -- (1) the request code of a car no install code was issued for
  if not exists (select 1 from public.installer_activation_cars c where c.car_hash = p_hash) then
    insert into public.car_activation_flags (device_id, kind, car_hash)
    values (p_device, 'never_issued', p_hash)
    on conflict (device_id, kind, car_hash) do update set last_flagged_at = now();
  end if;

  -- (2) the same code reported by another screen that is linked now: both screens are flagged
  for o in
    select d.id from public.car_devices d
     where d.act_car_hash = p_hash and d.revoked_at is null and d.id <> p_device
  loop
    insert into public.car_activation_flags (device_id, kind, car_hash)
    values (p_device, 'shared_code', p_hash), (o.id, 'shared_code', p_hash)
    on conflict (device_id, kind, car_hash) do update set last_flagged_at = now();
  end loop;

  -- (3) one screen, a different code than before
  if p_prev is not null and p_prev <> p_hash then
    insert into public.car_activation_flags (device_id, kind, car_hash, prev_hash)
    values (p_device, 'changed_code', p_hash, p_prev)
    on conflict (device_id, kind, car_hash) do update set last_flagged_at = now();
  end if;
end;
$$;

-- 0097's car_act_store, with the check. The shape rules are unchanged (exactly one key, a code that passes its check bits, anything else ignored,
-- never a refusal). The common poll (unchanged code, stored less than an hour ago) reads one row by primary key and returns.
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

  select d.act_car_hash, d.act_seen_at into v_old, v_seen
    from public.car_devices d
   where d.id = p_device and d.revoked_at is null;
  if not found then
    return;
  end if;
  if v_old is not distinct from v_hash and v_seen is not null and v_seen >= now() - interval '1 hour' then
    return;   -- the common poll: nothing changed, nothing written, nothing compared
  end if;

  update public.car_devices d set act_car_hash = v_hash, act_seen_at = now() where d.id = p_device;
  perform public.car_activation_check(p_device, v_hash, v_old);
end;
$$;

-- 3. What moderators read and do -----------------------------------------------------------------------------------------------------------------

-- The flags, open first and then the newest, with what a moderator needs to look at one by hand: the screen (linked now or not, last seen), the
-- account that owns its vehicle (a moderator already sees e-mails in this tab), and whether the finding STILL applies (never_issued: no install
-- code exists for it now, for example because the owner has since got one; shared_code: another screen reports it now; changed_code: the screen
-- still reports the new code), with the other screens' owners for shared_code. Never the raw code of a car (the site has none): the hash only.
create or replace function public.admin_car_activation_flags()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by (x.reviewed_at is not null), x.last_flagged_at desc)
      from (
        select f.id, f.kind, encode(f.car_hash, 'hex') as car_hash, encode(f.prev_hash, 'hex') as prev_hash,
               f.first_flagged_at, f.last_flagged_at, f.reviewed_at, f.review_note,
               d.id as device_id, (d.revoked_at is null) as linked, d.last_seen_at,
               ou.email as owner_email, op.display_name as owner_name,
               case f.kind
                 when 'never_issued' then d.revoked_at is null and d.act_car_hash = f.car_hash
                                          and not exists (select 1 from public.installer_activation_cars c where c.car_hash = f.car_hash)
                 when 'shared_code' then d.revoked_at is null and d.act_car_hash = f.car_hash
                                         and exists (select 1 from public.car_devices p
                                                      where p.id <> d.id and p.revoked_at is null and p.act_car_hash = f.car_hash)
                 else d.revoked_at is null and d.act_car_hash = f.car_hash
               end as applies_now,
               case when f.kind = 'shared_code' then coalesce((
                 select jsonb_agg(jsonb_build_object('email', pu.email, 'name', pp.display_name, 'last_seen_at', p.last_seen_at)
                                  order by p.last_seen_at desc nulls last)
                   from public.car_devices p
                   left join public.vehicles pv on pv.id = p.vehicle_id
                   left join auth.users pu on pu.id = pv.created_by
                   left join public.profiles pp on pp.id = pv.created_by
                  where p.id <> d.id and p.revoked_at is null and p.act_car_hash = f.car_hash), '[]'::jsonb) end as peers
          from public.car_activation_flags f
          join public.car_devices d on d.id = f.device_id
          left join public.vehicles v on v.id = d.vehicle_id
          left join auth.users ou on ou.id = v.created_by
          left join public.profiles op on op.id = v.created_by
         order by (f.reviewed_at is not null), f.last_flagged_at desc
         limit 200
      ) x), '[]'::jsonb);
end;
$$;

-- «Revisado»: the moderator has looked at it (and may say what they found). A review is a mark on the record: it does nothing to any account or car,
-- and the same finding coming again does not reopen it. p_reviewed = false reopens it.
create or replace function public.admin_car_activation_flag_review(p_flag bigint, p_reviewed boolean default true, p_note text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'la nota es demasiado larga';
  end if;
  update public.car_activation_flags f
     set reviewed_at = case when coalesce(p_reviewed, true) then now() else null end,
         reviewed_by = case when coalesce(p_reviewed, true) then auth.uid() else null end,
         review_note = case when coalesce(p_reviewed, true) then nullif(btrim(p_note), '') else null end
   where f.id = p_flag;
  if not found then
    raise exception 'esa marca no existe';
  end if;
end;
$$;

-- 4. Privileges ----------------------------------------------------------------------------------------------------------------------------------
-- Supabase's default privileges grant EXECUTE to anon / authenticated / service_role independently of PUBLIC: revoke from each.

revoke execute on function public.car_activation_check(uuid, bytea, bytea) from public, anon, authenticated, service_role;
revoke execute on function public.car_act_store(uuid, jsonb) from public, anon, authenticated, service_role;

revoke execute on function public.admin_car_activation_flags() from public, anon;
grant execute on function public.admin_car_activation_flags() to authenticated;
revoke execute on function public.admin_car_activation_flag_review(bigint, boolean, text) from public, anon;
grant execute on function public.admin_car_activation_flag_review(bigint, boolean, text) to authenticated;
