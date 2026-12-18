-- Installer activation: a released car frees the seller's slot by itself after 30 days (specs/selling-a-car.md R2, issue #211;
-- specs/installer-activation.md rule 6; study specs/ux-account-car-lifecycle.md Q4 «Frees after a delay»; lead, 2026-12-18: 30 days).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. Needs 0096, 0097 and 0110
-- (car_handovers). No Edge Function change: `installer-activation` calls installer_activation_begin / _record by name, unchanged signatures.
--
-- What changes:
--   * installer_activation_cars.released_at: when the car left the account's family through «Liberar el auto» (0110). A released car still
--     counts in the account's distinct-cars allowance for 30 days, then no longer, with nobody acting: the rule is applied when the
--     allowance is counted (installer_activation_car_counts), so no scheduled job exists. Asking again for that car (a new install code for
--     it) clears released_at: the account has the car again.
--   * Marked by a trigger on car_handovers: every member of the releasing family whose set holds one of the hashes the released screens
--     reported. A later «Lo vendí o lo entregué» (issue #209) starts the period the same way, by recording a handover or by calling
--     installer_activation_mark_released.
--   * installer_activation_car_events: the audit of both ways a car leaves a set: 'released' (the family released it) and 'removed' (a
--     moderator took it out, as today, also inside the 30 days). Append-only, like the issued codes.
--   * my_installer_activation: lists the cars that still count, each with frees_at (null unless released); cars_used counts them.
--   * admin_installer_activation_list: per car also released_at, frees_at and freed (it no longer counts).
-- A car seen under two accounts stays information for moderators, never a block (rule 6, addendum #192): unchanged.
--
-- Anon surface added: none.

-- 1. The column, the audit, the rule ---------------------------------------------------------------------------------------------------------

alter table public.installer_activation_cars add column if not exists released_at timestamptz;

comment on column public.installer_activation_cars.released_at is
  'When the account''s family released this car (0110 «Liberar el auto»). It stops counting 30 days later (installer_activation_car_counts).';

create table if not exists public.installer_activation_car_events (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users (id) on delete set null,
  car_hash bytea not null check (octet_length(car_hash) = 10),
  event text not null check (event in ('released', 'removed')),
  at timestamptz not null default now(),
  by_user uuid references auth.users (id) on delete set null
);

create index if not exists installer_activation_car_events_user_idx on public.installer_activation_car_events (user_id, at desc);

comment on table public.installer_activation_car_events is
  'How a car left an account''s installer set: released by the family (0110) or removed by a moderator. Append-only. No client grant.';

alter table public.installer_activation_car_events enable row level security;
revoke all on public.installer_activation_car_events from public, anon, authenticated;

create or replace function public.installer_activation_car_events_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'el registro de autos liberados no se borra';
  end if;
  -- only what the foreign keys do themselves when an account is deleted
  if (new.id, new.car_hash, new.event, new.at) is not distinct from (old.id, old.car_hash, old.event, old.at)
     and (new.user_id is not distinct from old.user_id or new.user_id is null)
     and (new.by_user is not distinct from old.by_user or new.by_user is null) then
    return new;
  end if;
  raise exception 'el registro de autos liberados no se modifica';
end;
$$;

revoke all on function public.installer_activation_car_events_immutable() from public, anon, authenticated, service_role;

drop trigger if exists installer_activation_car_events_immutable on public.installer_activation_car_events;
create trigger installer_activation_car_events_immutable
  before update or delete on public.installer_activation_car_events
  for each row execute function public.installer_activation_car_events_immutable();

-- The rule: a car counts unless it was released 30 days ago or more.
create or replace function public.installer_activation_car_counts(p_released_at timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select p_released_at is null or p_released_at > now() - interval '30 days';
$$;

-- When a released car stops counting (null when it was not released).
create or replace function public.installer_activation_car_frees_at(p_released_at timestamptz)
returns timestamptz
language sql
immutable
set search_path = public
as $$
  select p_released_at + interval '30 days';
$$;

revoke execute on function public.installer_activation_car_counts(timestamptz) from public, anon, authenticated;
revoke execute on function public.installer_activation_car_frees_at(timestamptz) from public, anon, authenticated;

-- 2. Starting the period -----------------------------------------------------------------------------------------------------------------------

-- Marks the cars behind p_hashes as released in the set of every member of p_vehicle (and of its administrator), once: a car already
-- waiting keeps its first date. Returns how many sets were marked. Internal (the car_handovers trigger; #209's «Lo vendí o lo entregué»).
create or replace function public.installer_activation_mark_released(p_vehicle uuid, p_hashes bytea[], p_by uuid, p_at timestamptz default now())
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_rows integer;
begin
  if p_vehicle is null or p_hashes is null or cardinality(p_hashes) = 0 then
    return 0;
  end if;
  with marked as (
    update public.installer_activation_cars c
       set released_at = coalesce(p_at, now())
     where c.car_hash = any (p_hashes)
       and c.released_at is null
       and (c.user_id in (select m.user_id from public.vehicle_members m where m.vehicle_id = p_vehicle)
            or c.user_id in (select v.created_by from public.vehicles v where v.id = p_vehicle))
    returning c.user_id, c.car_hash
  )
  insert into public.installer_activation_car_events (user_id, car_hash, event, at, by_user)
  select user_id, car_hash, 'released', coalesce(p_at, now()), p_by from marked;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

revoke execute on function public.installer_activation_mark_released(uuid, bytea[], uuid, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.car_handovers_mark_installer()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.installer_activation_mark_released(new.vehicle_id, new.car_hashes, new.released_by, new.released_at);
  return null;
end;
$$;

revoke all on function public.car_handovers_mark_installer() from public, anon, authenticated, service_role;

drop trigger if exists car_handovers_mark_installer on public.car_handovers;
create trigger car_handovers_mark_installer
  after insert on public.car_handovers
  for each row execute function public.car_handovers_mark_installer();

-- 3. Counting: the Edge Function's two steps -----------------------------------------------------------------------------------------------------

-- 0097's begin; the only change is that a car counts (v_used, v_known) only while installer_activation_car_counts says so. A freed car asked
-- for again is a new car for the limit.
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

-- 0096's record; the changes: the same counting rule, and a car asked for again is back in the set (released_at cleared).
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

-- 4. What the account and the moderators read -------------------------------------------------------------------------------------------------

-- 0097's status of the caller's own account; the changes: only the cars that still count are listed and counted, each with frees_at (when a
-- released car stops counting; null when it was not released). The hash, the note, the tag and anything about another account stay out.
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

-- 0097's list for moderators; per car also released_at, frees_at and freed (no longer counts). Freed cars stay listed until removed.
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
                          'other_account', s.other,
                          'released_at', c.released_at,
                          'frees_at', public.installer_activation_car_frees_at(c.released_at),
                          'freed', not public.installer_activation_car_counts(c.released_at))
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

-- 0096's removal by a moderator (a sold car, a mistake, also inside the 30 days); the change: it is recorded in the audit.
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
  insert into public.installer_activation_car_events (user_id, car_hash, event, by_user)
  values (p_user, decode(p_car_hash, 'hex'), 'removed', auth.uid());
end;
$$;

-- 5. Privileges (create or replace keeps them; restated for the replaced functions) ---------------------------------------------------------------

revoke execute on function public.installer_activation_begin(uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.installer_activation_begin(uuid, text, text, boolean) to service_role;
revoke execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) from public, anon, authenticated;
grant execute on function public.installer_activation_record(uuid, text, integer, integer, integer, text) to service_role;
revoke execute on function public.my_installer_activation() from public, anon;
grant execute on function public.my_installer_activation() to authenticated;
revoke execute on function public.admin_installer_activation_list() from public, anon;
grant execute on function public.admin_installer_activation_list() to authenticated;
revoke execute on function public.admin_installer_activation_remove_car(uuid, text) from public, anon;
grant execute on function public.admin_installer_activation_remove_car(uuid, text) to authenticated;
