-- Installer activation (specs/installer-activation.md, issue #154; the other half is the installer, vigo-hack #722).
-- NOT APPLIED. Applying it needs the lead's explicit OK. Apply with `npx supabase db push`, then `npm run gen:types`.
--
-- What it is: a tester on an ALLOW LIST signs in, pastes the request code the installer shows for their car, and the Edge Function
-- `installer-activation` answers with a signed install code for that one car. This migration holds the rules that need a database:
-- who is on the list, how many DIFFERENT cars one account may ask for, how many requests per day, and one audit row per code.
-- The site never sees a car id: the request code is an opaque string that the Edge Function parses and reduces to a hash.
--
-- It is deterrence for a small group of people the project lead knows, not security (the installer is readable scripts).
--
-- Shape (same as 0085 / 0088): row level security on every table with NO policy and NO grant to anon or authenticated;
-- everything goes through SECURITY DEFINER functions.
--   * The Edge Function (service role) calls two functions: installer_activation_begin (allow list, revoked, rate limit, the car
--     limit as a read) and installer_activation_record (re-checks the car limit under a row lock, updates the car set and writes the
--     audit row in ONE transaction). The function signs between the two, so a failed signing writes nothing.
--   * A signed-in account reads only its OWN status, through my_installer_activation().
--   * Moderators manage the list through the admin_installer_activation_* functions (the caller is checked with assert_moderator()).
-- Both service functions RETURN an error object instead of raising, so the rate-limit row written by `begin` survives a refusal.
--
-- Anon surface added: none. Needs 0014 (assert_moderator) and the profiles table.

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

-- A random, opaque 32-bit number per account (never derived from the user id or an e-mail address): it goes into the signed code so
-- a leaked code can be traced to the account that asked for it, without the code naming anyone.
create or replace function public.installer_activation_new_tag()
returns bigint
language plpgsql
volatile
set search_path = public
as $$
declare
  t bigint;
begin
  for i in 1..20 loop
    t := ('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint;
    if not exists (select 1 from public.installer_activation_accounts a where a.account_tag = t) then
      return t;
    end if;
  end loop;
  raise exception 'no se pudo generar la etiqueta de la cuenta';
end;
$$;

-- The allow list. No row = not allowed. The `note` is the moderator's own text and is never shown to the account.
create table if not exists public.installer_activation_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  account_tag bigint not null unique check (account_tag between 0 and 4294967295),
  max_cars integer not null default 1 check (max_cars between 1 and 50),
  validity_days integer not null default 14 check (validity_days between 1 and 60),
  daily_limit integer not null default 10 check (daily_limit between 1 and 200),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,
  note text check (note is null or char_length(note) <= 300)
);

-- The distinct cars an account ever got a code for (the "car set"). A car is a 10-byte hash, never an id.
create table if not exists public.installer_activation_cars (
  user_id uuid not null references public.installer_activation_accounts (user_id) on delete cascade,
  car_hash bytea not null check (octet_length(car_hash) = 10),
  first_issued_at timestamptz not null default now(),
  last_issued_at timestamptz not null default now(),
  issue_count integer not null default 1 check (issue_count >= 1),
  primary key (user_id, car_hash)
);

create index if not exists installer_activation_cars_hash_idx on public.installer_activation_cars (car_hash);

-- One row per code issued. Immutable (trigger below), so the trail of who asked for what stays. `code_ref` is the first 8 hex
-- characters of the SHA-256 of the 85 code bytes: the value the installer logs. user_id turns null if the account is deleted;
-- account_tag stays.
create table if not exists public.installer_activation_issues (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  account_tag bigint not null check (account_tag between 0 and 4294967295),
  car_hash bytea not null check (octet_length(car_hash) = 10),
  key_id smallint not null check (key_id between 0 and 255),
  issue_day integer not null check (issue_day between 0 and 65535),
  expiry_day integer not null check (expiry_day between 0 and 65535 and expiry_day >= issue_day),
  code_ref text not null check (code_ref ~ '^[0-9a-f]{8}$'),
  created_at timestamptz not null default now()
);

create index if not exists installer_activation_issues_user_idx on public.installer_activation_issues (user_id, created_at desc);
create index if not exists installer_activation_issues_created_idx on public.installer_activation_issues (created_at desc);
create index if not exists installer_activation_issues_ref_idx on public.installer_activation_issues (code_ref);
create index if not exists installer_activation_issues_tag_idx on public.installer_activation_issues (account_tag);
create index if not exists installer_activation_issues_car_idx on public.installer_activation_issues (car_hash);

-- Requests, for the rate limit only. Pruned after 2 days by installer_activation_begin.
create table if not exists public.installer_activation_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.installer_activation_accounts (user_id) on delete cascade,
  requested_at timestamptz not null default now()
);

create index if not exists installer_activation_requests_user_idx on public.installer_activation_requests (user_id, requested_at desc);
create index if not exists installer_activation_requests_time_idx on public.installer_activation_requests (requested_at);

comment on table public.installer_activation_accounts is
  'Installer activation allow list (0096, specs/installer-activation.md). No row = not allowed. Read and written only by the functions of this migration.';
comment on table public.installer_activation_cars is
  'The distinct cars (10-byte hashes) an allow-listed account got install codes for. Counted over all time against max_cars.';
comment on table public.installer_activation_issues is
  'One immutable row per install code issued: who (account_tag), which car hash, which key, the days, and code_ref.';
comment on table public.installer_activation_requests is
  'Requests per account, for the daily rate limit only. Pruned after 2 days.';

alter table public.installer_activation_accounts enable row level security;
alter table public.installer_activation_cars enable row level security;
alter table public.installer_activation_issues enable row level security;
alter table public.installer_activation_requests enable row level security;
revoke all on public.installer_activation_accounts from public, anon, authenticated;
revoke all on public.installer_activation_cars from public, anon, authenticated;
revoke all on public.installer_activation_issues from public, anon, authenticated;
revoke all on public.installer_activation_requests from public, anon, authenticated;
-- No policies and no grants (like car_guest_state 0085, car_location 0083): everything goes through the functions below.

-- The audit trail cannot be edited or deleted. The only change allowed is the one the foreign key makes itself when an account is
-- deleted (user_id set to null).
create or replace function public.installer_activation_issues_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'el registro de códigos emitidos no se borra';
  end if;
  if new.user_id is null
     and (new.id, new.account_tag, new.car_hash, new.key_id, new.issue_day, new.expiry_day, new.code_ref, new.created_at)
         is not distinct from
         (old.id, old.account_tag, old.car_hash, old.key_id, old.issue_day, old.expiry_day, old.code_ref, old.created_at) then
    return new;
  end if;
  raise exception 'el registro de códigos emitidos no se modifica';
end;
$$;

drop trigger if exists installer_activation_issues_immutable on public.installer_activation_issues;
create trigger installer_activation_issues_immutable
  before update or delete on public.installer_activation_issues
  for each row execute function public.installer_activation_issues_immutable();

-- 2. The Edge Function's two steps (service role only) --------------------------------------------------------------------------

-- Step 1, before signing. The rules of the contract, in order (ACTIVATION.md 5.2):
--   signed in -> allow list -> not revoked -> rate limit (the request is counted from here on, also a bad one) -> the request code
--   was parsed by the function (p_parse_error: 'bad_request' or 'bad_check', else null) -> the car limit.
-- It writes only the request row (and prunes old ones); the car set and the audit row are written by step 3. Errors are RETURNED
-- (never raised) so that the request row commits with them. A request over the daily limit is refused and not counted again, so an
-- account that hit the limit can ask again exactly 24 hours after its first counted request left the window.
create or replace function public.installer_activation_begin(p_user uuid, p_car_hash text, p_parse_error text)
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

  if p_parse_error is not null then
    return jsonb_build_object('ok', false, 'error', case when p_parse_error = 'bad_check' then 'bad_check' else 'bad_request' end);
  end if;
  if p_car_hash is null or p_car_hash !~ '^[0-9a-f]{20}$' then
    return jsonb_build_object('ok', false, 'error', 'bad_request');
  end if;
  v_hash := decode(p_car_hash, 'hex');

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
    'known_car', v_known);
end;
$$;

-- Step 3, after signing: the authoritative check and the writes, in one transaction. The car limit is checked AGAIN under the
-- account lock, so two requests that arrive together cannot exceed max_cars. If this refuses, the signed code is thrown away by
-- the function and never reaches the person. Asking again for a car already in the set does not count twice (the row is updated).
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
  v_today integer := floor(extract(epoch from now()) / 86400)::integer;
begin
  if p_car_hash is null or p_car_hash !~ '^[0-9a-f]{20}$' or p_code_ref is null or p_code_ref !~ '^[0-9a-f]{8}$'
     or p_key_id is null or p_key_id not between 0 and 255
     or p_issue_day is null or p_expiry_day is null or p_expiry_day < p_issue_day
     or p_expiry_day - p_issue_day > 60 or p_issue_day not between v_today - 1 and v_today + 1 then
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

  select exists (select 1 from public.installer_activation_cars c where c.user_id = p_user and c.car_hash = v_hash) into v_known;
  select count(*) into v_used from public.installer_activation_cars c where c.user_id = p_user;
  if not v_known and v_used >= a.max_cars then
    return jsonb_build_object('ok', false, 'error', 'car_limit', 'max_cars', a.max_cars);
  end if;

  insert into public.installer_activation_cars (user_id, car_hash) values (p_user, v_hash)
  on conflict (user_id, car_hash) do update
    set last_issued_at = now(), issue_count = public.installer_activation_cars.issue_count + 1;
  insert into public.installer_activation_issues (user_id, account_tag, car_hash, key_id, issue_day, expiry_day, code_ref)
  values (p_user, a.account_tag, v_hash, p_key_id, p_issue_day, p_expiry_day, p_code_ref);

  return jsonb_build_object('ok', true, 'max_cars', a.max_cars, 'cars_used', case when v_known then v_used else v_used + 1 end);
end;
$$;

-- 3. What an account may read about itself ---------------------------------------------------------------------------------------

-- Only the caller's own row, so the page can say "your account is not on the list yet" or "you can ask for N more cars" without
-- spending a request. (The contract says an account reads nothing about its limit except what the answers say; this is the one
-- addition, listed in the spec as a deviation.) The note and the tag are never returned.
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
begin
  if auth.uid() is null then
    return jsonb_build_object('allowed', false);
  end if;
  select * into a from public.installer_activation_accounts where user_id = auth.uid();
  if not found then
    return jsonb_build_object('allowed', false);
  end if;
  select count(*) into v_used from public.installer_activation_cars c where c.user_id = auth.uid();
  return jsonb_build_object(
    'allowed', true,
    'revoked', a.revoked_at is not null,
    'max_cars', a.max_cars,
    'cars_used', v_used,
    'validity_days', a.validity_days);
end;
$$;

-- 4. Moderators -------------------------------------------------------------------------------------------------------------------

-- The accounts on the list, with their car sets. A car that appears under more than one account is flagged (information, not a
-- block). The e-mail is shown to moderators only, to tell the accounts apart.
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
                                             where o.car_hash = c.car_hash and o.user_id <> c.user_id))
                          order by c.first_issued_at)
                   from public.installer_activation_cars c where c.user_id = a.user_id), '[]'::jsonb) as cars
          from public.installer_activation_accounts a
          join auth.users u on u.id = a.user_id
          left join public.profiles p on p.id = a.user_id
      ) x), '[]'::jsonb);
end;
$$;

-- Add an account to the list by e-mail. The person must have signed in to WikiVigo at least once. Creates the random tag.
create or replace function public.admin_installer_activation_add(p_email text, p_note text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_tag bigint;
begin
  perform public.assert_moderator();
  select u.id into v_user from auth.users u where lower(u.email) = lower(btrim(coalesce(p_email, '')));
  if v_user is null then
    raise exception 'esa cuenta no existe: la persona tiene que haber iniciado sesión en WikiVigo al menos una vez';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_user and p.banned_at is not null) then
    raise exception 'esa cuenta está bloqueada';
  end if;
  if exists (select 1 from public.installer_activation_accounts a where a.user_id = v_user) then
    raise exception 'esa cuenta ya está en la lista';
  end if;
  if p_note is not null and char_length(p_note) > 300 then
    raise exception 'la nota es demasiado larga (máximo 300 caracteres)';
  end if;
  v_tag := public.installer_activation_new_tag();
  insert into public.installer_activation_accounts (user_id, account_tag, created_by, note)
  values (v_user, v_tag, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''));
  return jsonb_build_object('user_id', v_user, 'account_tag', v_tag);
end;
$$;

-- Revoke or restore an account. Revoking stops NEW codes from then on; codes already issued keep working until they expire,
-- because the installer checks offline (the issues list says which they are).
create or replace function public.admin_installer_activation_set_revoked(p_user uuid, p_revoked boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  update public.installer_activation_accounts
     set revoked_at = case when p_revoked then coalesce(revoked_at, now()) else null end
   where user_id = p_user;
  if not found then
    raise exception 'esa cuenta no está en la lista';
  end if;
end;
$$;

-- Change the limits of one account. Lowering max_cars below the cars it already has keeps those cars working (asking again for
-- them stays free) and refuses new ones.
create or replace function public.admin_installer_activation_set_limits(
  p_user uuid, p_max_cars integer, p_validity_days integer, p_daily_limit integer)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  if p_max_cars is null or p_max_cars not between 1 and 50 then
    raise exception 'el máximo de autos va de 1 a 50';
  end if;
  if p_validity_days is null or p_validity_days not between 1 and 60 then
    raise exception 'la validez va de 1 a 60 días';
  end if;
  if p_daily_limit is null or p_daily_limit not between 1 and 200 then
    raise exception 'el límite diario va de 1 a 200';
  end if;
  update public.installer_activation_accounts
     set max_cars = p_max_cars, validity_days = p_validity_days, daily_limit = p_daily_limit
   where user_id = p_user;
  if not found then
    raise exception 'esa cuenta no está en la lista';
  end if;
end;
$$;

-- Take one car out of an account's set (a sold car, a mistake). The codes already issued for it keep working until they expire.
create or replace function public.admin_installer_activation_remove_car(p_user uuid, p_car_hash text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  perform public.assert_moderator();
  if p_car_hash is null or p_car_hash !~ '^[0-9a-f]{20}$' then
    raise exception 'ese auto no es válido';
  end if;
  -- the account row is locked like in the issuing functions, so a removal does not cross a request in flight
  perform 1 from public.installer_activation_accounts a where a.user_id = p_user for update;
  delete from public.installer_activation_cars where user_id = p_user and car_hash = decode(p_car_hash, 'hex');
  if not found then
    raise exception 'ese auto no está en la cuenta';
  end if;
end;
$$;

-- The issued codes, newest first. Every filter is optional: an account, a code_ref (8 hex), a car hash (hex, the start of it is
-- enough) or an account tag. `active` = the code can still be accepted today (the last day counts).
create or replace function public.admin_installer_activation_issues(
  p_user uuid default null, p_code_ref text default null, p_car_hash text default null, p_account_tag bigint default null,
  p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today integer := floor(extract(epoch from now()) / 86400)::integer;
  v_car text := lower(btrim(coalesce(p_car_hash, '')));
begin
  perform public.assert_moderator();
  if v_car <> '' and v_car !~ '^[0-9a-f]{1,20}$' then
    raise exception 'el auto se busca con letras de la a a la f y números';
  end if;
  return coalesce((
    select jsonb_agg(row_to_json(x)::jsonb order by x.id desc)
      from (
        select i.id, i.user_id, u.email, i.account_tag, encode(i.car_hash, 'hex') as car_hash, i.key_id, i.code_ref,
               to_char(date '1970-01-01' + i.issue_day, 'YYYY-MM-DD') as issued,
               to_char(date '1970-01-01' + i.expiry_day, 'YYYY-MM-DD') as expires,
               (i.expiry_day >= v_today) as active, i.created_at
          from public.installer_activation_issues i
          left join auth.users u on u.id = i.user_id
         where (p_user is null or i.user_id = p_user)
           and (p_code_ref is null or p_code_ref = '' or i.code_ref = lower(btrim(p_code_ref)))
           and (v_car = '' or encode(i.car_hash, 'hex') like v_car || '%')
           and (p_account_tag is null or i.account_tag = p_account_tag)
         order by i.id desc
         limit greatest(1, least(coalesce(p_limit, 100), 500))
      ) x), '[]'::jsonb);
end;
$$;

-- 5. Privileges ---------------------------------------------------------------------------------------------------------------------
-- Supabase's default privileges grant EXECUTE to anon / authenticated / service_role independently of PUBLIC: revoke from each.

revoke all on function public.installer_activation_new_tag() from public, anon, authenticated, service_role;
revoke all on function public.installer_activation_issues_immutable() from public, anon, authenticated, service_role;

-- The Edge Function only (service role).
revoke execute on function public.installer_activation_begin(uuid, text, text) from public, anon, authenticated;
grant execute on function public.installer_activation_begin(uuid, text, text) to service_role;
revoke execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) to service_role;

-- A signed-in account reads its own status.
revoke execute on function public.my_installer_activation() from public, anon;
grant execute on function public.my_installer_activation() to authenticated;

-- Moderators (each function checks assert_moderator() itself).
revoke execute on function public.admin_installer_activation_list() from public, anon;
grant execute on function public.admin_installer_activation_list() to authenticated;
revoke execute on function public.admin_installer_activation_add(text, text) from public, anon;
grant execute on function public.admin_installer_activation_add(text, text) to authenticated;
revoke execute on function public.admin_installer_activation_set_revoked(uuid, boolean) from public, anon;
grant execute on function public.admin_installer_activation_set_revoked(uuid, boolean) to authenticated;
revoke execute on function public.admin_installer_activation_set_limits(uuid, integer, integer, integer) from public, anon;
grant execute on function public.admin_installer_activation_set_limits(uuid, integer, integer, integer) to authenticated;
revoke execute on function public.admin_installer_activation_remove_car(uuid, text) from public, anon;
grant execute on function public.admin_installer_activation_remove_car(uuid, text) to authenticated;
revoke execute on function public.admin_installer_activation_issues(uuid, text, text, bigint, integer) from public, anon;
grant execute on function public.admin_installer_activation_issues(uuid, text, text, bigint, integer) to authenticated;
