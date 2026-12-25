-- Licenses (5/6): the owner's view and moderation (specs/licenses.md, issue #271).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function change.
-- Needs 0096, 0111 and 0145 to 0148. Correct with and without 0144 (several cars per family): it replaces nothing that one defines and names
-- nothing of it.
--
-- APPLYING IT CHANGES NOTHING. Until license_settings.codes_on is true the list of accounts works as today, the new functions that read answer
-- {licenses: false} and the ones that act refuse. Neither switch is turned on here.
--
-- With codes_on:
--   * the allow list gives licenses: an account that is added gets its own, one whose maximum is raised gets the difference; an account that is
--     suspended has all of its licenses suspended, and lifting it restores those, not the ones a moderator suspended one by one;
--   * a moderator gives, suspends, lifts, withdraws («Desactivar ahora»), returns to the holder, hands over to the account that has the car, or
--     leaves waiting on the car. Each one is an event with who did it;
--   * the account reads its own licenses, and what deleting the account does to them.
--
-- Locks, in this order: the switch, the account's row, the families, their screens, then what license_lock takes (0148).
--
-- Anon surface added: none.

-- 1. Events --------------------------------------------------------------------------------------------------------------------------------------------

-- 0145's list plus: granted (a moderator gave it to an account) and moved_back (a moderator left it waiting on the car again).
alter table public.license_events drop constraint if exists license_events_kind_check;
alter table public.license_events add constraint license_events_kind_check
  check (kind in ('activated', 'linked', 'received', 'returned', 'taken', 'left', 'confirmed', 'freed',
                  'claim_opened', 'claim_ended', 'claim_lapsed', 'claim_left', 'claim_taken', 'claim_refused',
                  'claim_undone', 'claim_conflict', 'suspended', 'restored', 'deactivated', 'account_deleted',
                  'granted', 'moved_back'));

-- 2. Helpers (internal) --------------------------------------------------------------------------------------------------------------------------------

-- New licenses for an account, on no car.
create or replace function public.license_give_new(p_account uuid, p_count integer, p_moderator uuid)
returns integer
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  for i in 1..greatest(0, coalesce(p_count, 0)) loop
    insert into public.licenses (holder, tag) values (p_account, public.license_new_tag()) returning id into v_id;
    perform public.license_log(v_id, 'granted', 'moderator', p_moderator, null);
  end loop;
  return greatest(0, coalesce(p_count, 0));
end;
$$;

-- The cars this account linked that have no license take its free ones now, instead of at their next renewal call: the same cars that call would
-- try (0148), so what was taken along from a car is not put back.
create or replace function public.license_place(p_account uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d record;
  v_link text;
begin
  perform 1 from public.vehicles v join public.vehicle_members m on m.vehicle_id = v.id where m.user_id = p_account for key share of v;
  for d in
    select x.id, x.vehicle_id, x.act_car_hash from public.car_devices x
      join public.vehicle_members m on m.vehicle_id = x.vehicle_id and m.user_id = x.created_by
     where x.created_by = p_account and x.revoked_at is null and x.act_car_hash is not null
       and (x.license_link is not null or not exists (select 1 from public.license_events e where e.car_hash = x.act_car_hash))
     order by x.id for update of x
  loop
    if not exists (select 1 from public.licenses l where l.car_hash = d.act_car_hash and l.state in ('in_use', 'waiting')) then
      v_link := public.license_link_screen(p_account, d.vehicle_id, d.act_car_hash);
      update public.car_devices x set license_link = v_link where x.id = d.id;
    end if;
  end loop;
end;
$$;

-- Freezes one license or lifts it. The caller holds license_lock. 0145's license_suspend_account does the same for a whole account.
create or replace function public.license_set_suspended(p_license uuid, p_on boolean, p_moderator uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  select * into l from public.licenses x where x.id = p_license and (x.suspended_at is null) = p_on for update;
  if not found then
    return;
  end if;
  if p_on and l.state = 'in_use' and l.claim_at is not null then
    update public.licenses set claim_by = null, claim_vehicle = null, claim_at = null where id = l.id;
    perform public.license_log(l.id, 'claim_ended', 'moderator', p_moderator, l.car_hash);
  end if;
  update public.licenses set suspended_at = case when p_on then now() end, deactivate_at = null, updated_at = now() where id = l.id;
  perform public.license_log(l.id, case when p_on then 'suspended' else 'restored' end, 'moderator', p_moderator, l.car_hash);
end;
$$;

-- The family of this account that has the car of a license which is not its own: the one that was asking, or the one of a linked screen.
create or replace function public.license_other_vehicle(l public.licenses, p_account uuid)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.vehicle_id
    from public.vehicle_members m
   where m.user_id = p_account and m.vehicle_id is distinct from l.vehicle_id
     and ((l.claim_by = p_account and l.claim_vehicle = m.vehicle_id)
          or exists (select 1 from public.car_devices d
                      where d.vehicle_id = m.vehicle_id and d.revoked_at is null and d.act_car_hash = l.car_hash))
   limit 1;
$$;

-- The car on which this license waited when its present holder received it, while it has not moved to another one; null otherwise. It is what a
-- moderator may undo.
create or replace function public.license_received_on(l public.licenses)
returns bytea
language sql
stable
security definer
set search_path = public
as $$
  select e.car_hash from public.license_events e
   where e.license = l.id and l.holder is not null and e.kind = 'received' and e.car_hash = coalesce(l.car_hash, public.license_origin(l))
     and not exists (select 1 from public.license_events n
                      where n.license = l.id and n.id > e.id and n.kind in ('left', 'claim_left', 'moved_back', 'account_deleted'))
   order by e.id desc limit 1;
$$;

-- What deleting the account does to one of its licenses, by the rules of license_account_deleted (0145): family (to the administrator of the
-- family that has the car) | stays (waiting on the car) | ends (it was being freed) | withdrawn (suspended, on a car) | deleted.
create or replace function public.license_deletion_fate(l public.licenses)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.license_state(l) = 'free' then 'deleted'
    when l.suspended_at is not null then 'withdrawn'
    when public.license_state(l) = 'leaving' then 'ends'
    when exists (select 1 from public.vehicles v join public.vehicle_members m on m.vehicle_id = v.id and m.user_id = v.created_by
                  where v.id = l.vehicle_id and v.created_by <> l.holder) then 'family'
    else 'stays'
  end;
$$;

-- 3. What the account reads ----------------------------------------------------------------------------------------------------------------------------

-- The caller's licenses. state: free | in_use | leaving (frees_on: the first day it is free). car: mine (the family's) | unlinked (installed, no
-- screen linked yet) | other (a family the caller is not in). Nothing about another account, no tag and no car code.
create or replace function public.my_licenses()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_vehicle uuid;
begin
  if auth.uid() is null or not coalesce((select s.codes_on from public.license_settings s), false) then
    return jsonb_build_object('licenses', false);
  end if;
  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = auth.uid();
  return jsonb_build_object('licenses', true, 'items', coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'state', x.now,
             'suspended', x.suspended_at is not null,
             'car', case when x.now <> 'in_use' then null when x.vehicle_id is null then 'unlinked' when x.vehicle_id = v_vehicle then 'mine' else 'other' end,
             'frees_on', case when x.now = 'leaving' then to_char(date '1970-01-01' + x.expiry_day + 1, 'YYYY-MM-DD') end))
             order by array_position(array['in_use', 'leaving', 'free'], x.now), x.expiry_day, x.id)
      from (select l.*, public.license_state(l) as now from public.licenses l where l.holder = auth.uid()) x), '[]'::jsonb));
end;
$$;

-- «Borrar mi cuenta»: how many of the caller's licenses end in each way (license_deletion_fate).
create or replace function public.my_licenses_on_delete()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not coalesce((select s.codes_on from public.license_settings s), false) then
    return jsonb_build_object('licenses', false);
  end if;
  return jsonb_build_object('licenses', true) || coalesce((
    select jsonb_object_agg(x.fate, x.n)
      from (select public.license_deletion_fate(l) as fate, count(*) as n from public.licenses l where l.holder = auth.uid() group by 1) x), '{}'::jsonb);
end;
$$;

-- 4. The allow list, with licenses ----------------------------------------------------------------------------------------------------------------------

-- 0096's; with codes_on the account gets its licenses: its maximum, less the ones it already holds (a car it bought with one).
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
  v_max integer;
  v_on boolean;
begin
  perform public.assert_moderator();
  v_on := public.licenses_on();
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
  values (v_user, v_tag, auth.uid(), nullif(btrim(coalesce(p_note, '')), ''))
  returning max_cars into v_max;
  if v_on then
    perform public.license_give_new(v_user, v_max - (select count(*)::integer from public.licenses l where l.holder = v_user), auth.uid());
    perform public.license_place(v_user);
  end if;
  return jsonb_build_object('user_id', v_user, 'account_tag', v_tag);
end;
$$;

-- 0096's; with codes_on the account's licenses are suspended with it, all with the time of the account's suspension, and lifting the account
-- restores exactly those. Licenses that already belong to somebody else are not touched.
create or replace function public.admin_installer_activation_set_revoked(p_user uuid, p_revoked boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_on boolean;
  v_since timestamptz;
  v_license uuid;
begin
  perform public.assert_moderator();
  v_on := public.licenses_on();
  select a.revoked_at into v_since from public.installer_activation_accounts a where a.user_id = p_user for update;
  if not found then
    raise exception 'esa cuenta no está en la lista';
  end if;
  update public.installer_activation_accounts
     set revoked_at = case when p_revoked then coalesce(revoked_at, now()) else null end
   where user_id = p_user;
  if v_on and p_revoked and v_since is null then
    perform public.license_suspend_account(p_user, true, auth.uid());
  elsif v_on and not p_revoked and v_since is not null then
    for v_license in select l.id from public.licenses l where l.holder = p_user and l.suspended_at = v_since order by l.id for update loop
      perform public.license_set_suspended(v_license, false, auth.uid());
    end loop;
  end if;
end;
$$;

-- 0096's; with codes_on, raising the maximum gives licenses up to it, counting the ones the account holds. Lowering it takes none away.
create or replace function public.admin_installer_activation_set_limits(
  p_user uuid, p_max_cars integer, p_validity_days integer, p_daily_limit integer)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_on boolean;
  a public.installer_activation_accounts;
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
  v_on := public.licenses_on();
  select * into a from public.installer_activation_accounts x where x.user_id = p_user for update;
  if not found then
    raise exception 'esa cuenta no está en la lista';
  end if;
  if v_on and p_max_cars > a.max_cars and a.revoked_at is not null then
    raise exception 'la cuenta está suspendida: restablecela antes de darle licencias';
  end if;
  update public.installer_activation_accounts
     set max_cars = p_max_cars, validity_days = p_validity_days, daily_limit = p_daily_limit
   where user_id = p_user;
  if v_on and p_max_cars > a.max_cars then
    perform public.license_give_new(
      p_user, p_max_cars - greatest(a.max_cars, (select count(*)::integer from public.licenses l where l.holder = p_user)), auth.uid());
    perform public.license_place(p_user);
  end if;
end;
$$;

-- 5. Moderators: one license ------------------------------------------------------------------------------------------------------------------------------

-- The first step of every action below: the caller is a moderator, the licenses are in use, and the license is held with its car and its screens.
-- It fails when the license changed hands or car meanwhile, so nobody acts on what a page showed a while ago.
create or replace function public.license_moderate(p_license uuid)
returns public.licenses
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  was public.licenses;
  l public.licenses;
  v_hash bytea;
begin
  perform public.assert_moderator();
  if not public.licenses_on() then
    raise exception 'las licencias todavía no están en uso';
  end if;
  select * into was from public.licenses x where x.id = p_license;
  if not found then
    raise exception 'esa licencia ya no existe';
  end if;
  v_hash := coalesce(was.car_hash, public.license_origin(was));
  perform 1 from public.vehicles v
   where v.id in (was.vehicle_id, was.claim_vehicle)
      or v.id in (select d.vehicle_id from public.car_devices d where d.act_car_hash = v_hash and d.revoked_at is null)
   order by v.id for key share;
  perform 1 from public.car_devices d where d.act_car_hash = v_hash and d.revoked_at is null order by d.id for update;
  perform public.license_lock(was.holder, v_hash);
  select * into l from public.licenses x where x.id = p_license;
  if not found or (l.holder, l.car_hash) is distinct from (was.holder, was.car_hash) then
    raise exception 'esa licencia cambió recién: actualizá la página y fijate de nuevo';
  end if;
  return l;
end;
$$;

-- «Dar una licencia». One more for an account of the list; its maximum goes up with it, so the two agree. With p_car (the code of a linked car
-- of the account's family that has no license): that car gets one, a free one of the account when there is one, else a new one.
create or replace function public.admin_license_grant(p_user uuid, p_car text default null)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  a public.installer_activation_accounts;
  v_hash bytea;
  v_vehicle uuid;
begin
  perform public.assert_moderator();
  if not public.licenses_on() then
    raise exception 'las licencias todavía no están en uso';
  end if;
  select * into a from public.installer_activation_accounts x where x.user_id = p_user for update;

  if p_car is not null then
    if p_car !~ '^[0-9a-f]{20}$' then
      raise exception 'ese auto no es válido';
    end if;
    v_hash := decode(p_car, 'hex');
    select m.vehicle_id into v_vehicle from public.vehicle_members m join public.vehicles v on v.id = m.vehicle_id where m.user_id = p_user for key share of v;
    perform 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.act_car_hash = v_hash and d.revoked_at is null order by d.id for update;
    if not found then
      raise exception 'ese auto ya no está conectado a la familia de esa cuenta';
    end if;
    perform public.license_lock(p_user, v_hash);
    if exists (select 1 from public.licenses l where l.car_hash = v_hash and l.state in ('in_use', 'waiting') and public.license_state(l) <> 'free') then
      raise exception 'ese auto ya tiene una licencia';
    end if;
  end if;

  if v_hash is null or not exists (select 1 from public.licenses l where l.holder = p_user and l.suspended_at is null
                                     and (public.license_state(l) = 'free' or (l.state = 'leaving' and l.car_hash = v_hash))) then
    if a.user_id is null then
      raise exception 'esa cuenta no está en la lista: agregala y recibe su licencia';
    elsif a.revoked_at is not null then
      raise exception 'la cuenta está suspendida: restablecela antes de darle licencias';
    elsif a.max_cars >= 50 then
      raise exception 'el máximo de autos va de 1 a 50';
    end if;
    update public.installer_activation_accounts set max_cars = max_cars + 1 where user_id = p_user;
    perform public.license_give_new(p_user, 1, auth.uid());
  end if;

  if v_hash is null then
    perform public.license_place(p_user);
  elsif public.license_link_screen(p_user, v_vehicle, v_hash) is null then
    update public.car_devices d set license_link = null where d.vehicle_id = v_vehicle and d.act_car_hash = v_hash and d.revoked_at is null;
  else
    raise exception 'no se pudo poner la licencia en ese auto: probá de nuevo en unos días';
  end if;
end;
$$;

-- «Suspender» / «Levantar la suspensión», of one license. The car is told nothing: its last code runs out.
create or replace function public.admin_license_suspend(p_license uuid, p_on boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  l := public.license_moderate(p_license);
  if p_on is null then
    raise exception 'falta decir si se suspende o se levanta';
  end if;
  if not p_on and exists (select 1 from public.installer_activation_accounts a where a.user_id = l.holder and a.revoked_at is not null) then
    raise exception 'la cuenta está suspendida: restablecé la cuenta y vuelven sus licencias';
  end if;
  perform public.license_set_suspended(l.id, p_on, auth.uid());
end;
$$;

-- «Desactivar ahora»: a suspended license whose car has a screen to tell. The car stops at its next start, after it stored the signed notice.
create or replace function public.admin_license_deactivate(p_license uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
begin
  l := public.license_moderate(p_license);
  if l.suspended_at is null then
    raise exception 'primero hay que suspender la licencia';
  elsif l.vehicle_id is null or public.license_state(l) = 'free' then
    raise exception 'no hay ninguna pantalla conectada con esa licencia a la que avisarle';
  end if;
  perform public.license_deactivate(l.id, auth.uid());
end;
$$;

-- «Devolver a su cuenta»: a license in use leaves the car and goes back to its holder, as if the car had been unlinked with «Me llevo la
-- licencia»: its holder left the family, no screen of it reports the car, or a question about it is settled this way. Also for one that left
-- because nobody answered: from then on the old screen cannot take it back. The accounts that have the car may use a license of theirs on it.
create or replace function public.admin_license_return(p_license uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_asked boolean;
begin
  l := public.license_moderate(p_license);
  if not (l.state = 'in_use' or (l.state = 'leaving' and l.claim_at is not null and l.holder is not null)) then
    raise exception 'esa licencia ya no está en uso en un auto';
  end if;
  v_asked := l.claim_at is not null or l.claim_refused is not null;
  update public.licenses set state = 'leaving', claim_by = null, claim_vehicle = null, claim_at = null, claim_refused = null, updated_at = now()
   where id = l.id;
  perform public.license_log(l.id, case when v_asked then 'claim_taken' else 'taken' end, 'moderator', auth.uid(), l.car_hash);
  update public.car_devices d set license_link = 'due'
   where d.act_car_hash = l.car_hash and d.revoked_at is null and d.created_by is distinct from l.holder;
  if l.suspended_at is null then
    perform public.license_notify(l.holder, 'license_returned', l.id, 'La licencia volvió a tu cuenta');
  end if;
end;
$$;

-- «Dejarla a la otra cuenta»: the license goes, on the same car, to an account of another family that has that car linked, or that was asking for
-- it. p_account is the one the moderator saw. A suspended license is lifted by this: it leaves the account it was suspended for.
create or replace function public.admin_license_give(p_license uuid, p_account uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_vehicle uuid;
begin
  l := public.license_moderate(p_license);
  if not (l.state = 'in_use' or (l.state = 'leaving' and l.claim_at is not null)) then
    raise exception 'esa licencia ya no está en uso en un auto';
  end if;
  v_vehicle := public.license_other_vehicle(l, p_account);
  if v_vehicle is null or p_account = l.holder then
    raise exception 'esa cuenta ya no tiene el auto conectado';
  elsif exists (select 1 from public.licenses x where x.car_hash = l.car_hash and x.id <> l.id and x.state in ('in_use', 'waiting')) then
    raise exception 'ese auto ya tiene otra licencia';
  end if;
  if l.suspended_at is not null then
    perform public.license_set_suspended(l.id, false, auth.uid());
  end if;
  update public.licenses set state = 'in_use', holder = p_account, vehicle_id = v_vehicle, claim_by = null, claim_vehicle = null, claim_at = null,
         claim_refused = null, updated_at = now()
   where id = l.id;
  perform public.license_log(l.id, 'claim_left', 'moderator', auth.uid(), l.car_hash);
  update public.car_devices d set license_link = null where d.vehicle_id = v_vehicle and d.act_car_hash = l.car_hash and d.revoked_at is null;
  perform public.license_notify(l.holder, 'license_left', l.id, 'Tu licencia quedó en el auto');
end;
$$;

-- «Volver a dejarla en el auto»: a license that was waiting on a car and was received by the wrong account waits there again, for the next one
-- that links it. While it is on that car, or came off it and is on no other. Suspended: lifted, as above.
create or replace function public.admin_license_move_back(p_license uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  l public.licenses;
  v_hash bytea;
begin
  l := public.license_moderate(p_license);
  v_hash := public.license_received_on(l);
  if v_hash is null then
    raise exception 'esa licencia no estaba esperando en un auto antes de esta cuenta';
  elsif exists (select 1 from public.licenses x where x.car_hash = v_hash and x.id <> l.id and x.state in ('in_use', 'waiting')) then
    raise exception 'ese auto ya tiene otra licencia';
  end if;
  if l.suspended_at is not null then
    perform public.license_set_suspended(l.id, false, auth.uid());
  end if;
  update public.licenses set state = 'waiting', holder = null, vehicle_id = null, car_hash = v_hash, claim_by = null, claim_vehicle = null,
         claim_at = null, claim_refused = null, updated_at = now()
   where id = l.id;
  perform public.license_log(l.id, 'moved_back', 'moderator', auth.uid(), v_hash);
  perform public.license_notify(l.holder, 'license_left', l.id, 'Tu licencia quedó en el auto');
end;
$$;

-- 6. Moderators: the list -----------------------------------------------------------------------------------------------------------------------------------

-- What today's list shows of an account, and no more.
create or replace function public.license_person(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('user_id', u.id, 'email', u.email, 'name', p.display_name, 'listed', a.user_id is not null, 'revoked', a.revoked_at is not null)
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.installer_activation_accounts a on a.user_id = u.id
   where u.id = p_user;
$$;

-- {licenses: false} until the switch, else:
--   calls: do cars renew (calls_on) · cars_linked, cars_licensed, screens_unknown (screens that have not said which car they are on yet)
--   cars_without: linked cars with no license {car_hash, account, has_free}
--   items: every license, with its car, its holder, the last events, and review: why somebody should look at it
--     claim (another account asked; claim_until) | unanswered (it asked, nobody answered, and it still has no license) | refused («No fui yo») |
--     conflict (the old screen came back after the 7 days, with another license on the car) | other_account (another account has the car linked) |
--     holder_left (the holder is not in the family that has the car) | not_reported (no screen of that family reports the car) |
--     not_renewed (never since it is on that car, or its last code ended; only while calls is on) | many_moves (more than 4 in 30 days)
create or replace function public.admin_license_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.license_settings;
  v_today integer := public.license_today();
  v_cars jsonb;
  v_items jsonb;
begin
  perform public.assert_moderator();
  select * into s from public.license_settings;
  if not coalesce(s.codes_on, false) then
    return jsonb_build_object('licenses', false);
  end if;

  with linked as (
    select distinct on (d.act_car_hash) d.act_car_hash as car, coalesce(
             (select m.user_id from public.vehicle_members m where m.vehicle_id = d.vehicle_id and m.user_id = d.created_by),
             (select m.user_id from public.vehicle_members m join public.vehicles v on v.id = m.vehicle_id and v.created_by = m.user_id where m.vehicle_id = d.vehicle_id),
             (select m.user_id from public.vehicle_members m where m.vehicle_id = d.vehicle_id order by m.joined_at, m.user_id limit 1)) as account
      from public.car_devices d
     where d.revoked_at is null and d.act_car_hash is not null and exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id)
     order by d.act_car_hash, d.act_seen_at desc nulls last, d.id
  ), checked as (
    select k.*, exists (select 1 from public.licenses l where l.car_hash = k.car and public.license_state(l) in ('in_use', 'waiting')) as has from linked k
  )
  select jsonb_build_object(
           'cars_linked', count(*), 'cars_licensed', count(*) filter (where c.has),
           'cars_without', coalesce(jsonb_agg(jsonb_build_object(
              'car_hash', encode(c.car, 'hex'), 'account', public.license_person(c.account),
              'has_free', exists (select 1 from public.licenses l where l.holder = c.account and l.suspended_at is null and public.license_state(l) = 'free'))
              order by c.car) filter (where not c.has), '[]'::jsonb))
    into v_cars from checked c;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'state', x.now, 'holder', public.license_person(x.holder), 'car_hash', encode(x.car_hash, 'hex'),
           'linked', x.vehicle_id is not null,
           'expires', to_char(date '1970-01-01' + x.expiry_day, 'YYYY-MM-DD'),
           'suspended', x.suspended_at is not null, 'deactivated', x.deactivate_at is not null,
           'claim_until', case when 'claim' = any (x.review) then to_char((x.claim_at + interval '7 days') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
           'other', case when x.review && array['claim', 'unanswered', 'refused', 'conflict', 'other_account'] then public.license_person(x.other) end,
           'can_give', x.can_give and x.review && array['claim', 'unanswered', 'refused', 'other_account'],
           'can_return', x.now <> 'free' and (x.state = 'in_use' or (x.state = 'leaving' and x.claim_at is not null and x.holder is not null)),
           'can_move_back', x.can_move_back,
           'review', to_jsonb(x.review),
           'events', x.events)
           order by x.id), '[]'::jsonb)
    into v_items
    from (
      select l.*, z.now, o.account as other, f.can_give, f.can_move_back, ev.events,
             array_remove(array[
               case when z.now = 'in_use' and l.claim_by is not null then 'claim' end,
               case when z.now = 'leaving' and l.claim_at is not null and f.can_give then 'unanswered' end,
               case when l.claim_refused is not null then 'refused' end,
               case when z.now <> 'free' and l.claim_at is not null and l.state = 'leaving' and exists (
                      select 1 from public.license_events e where e.license = l.id and e.kind = 'claim_conflict' and e.car_hash = l.car_hash) then 'conflict' end,
               case when z.now = 'in_use' and l.claim_by is null and l.claim_refused is null and o.account is not null then 'other_account' end,
               case when z.now = 'in_use' and l.vehicle_id is not null
                         and not exists (select 1 from public.vehicle_members m where m.vehicle_id = l.vehicle_id and m.user_id = l.holder) then 'holder_left' end,
               case when z.now = 'in_use' and l.vehicle_id is not null
                         and not exists (select 1 from public.car_devices d where d.vehicle_id = l.vehicle_id and d.revoked_at is null
                                            and coalesce(d.act_car_hash, l.car_hash) = l.car_hash
                                            and exists (select 1 from public.vehicle_members m where m.vehicle_id = l.vehicle_id)) then 'not_reported' end,
               case when s.calls_on and z.now = 'in_use' and l.vehicle_id is not null and l.suspended_at is null
                         and ((l.renewals = 0 and l.updated_at < now() - interval '3 days') or l.expiry_day < v_today) then 'not_renewed' end,
               case when (select count(*) from public.license_events e where e.license = l.id and e.day > v_today - 30
                             and e.kind in ('taken', 'left', 'claim_taken', 'claim_left', 'claim_lapsed')) > 4 then 'many_moves' end], null) as review
        from public.licenses l
       cross join lateral (select public.license_state(l) as now) z
        left join lateral (
          select c.account from (
            select l.claim_by as account, 0 as first, null::timestamptz as at where l.claim_by is not null
            union all select l.claim_refused, 1, null where l.claim_refused is not null
            union all select d.created_by, 2, d.created_at
                        from public.car_devices d join public.vehicle_members m on m.vehicle_id = d.vehicle_id and m.user_id = d.created_by
                       where d.revoked_at is null and d.act_car_hash = l.car_hash and d.vehicle_id is distinct from l.vehicle_id
                         and d.created_by is distinct from l.holder) c
           where l.state = 'in_use' or l.claim_at is not null
           order by c.first, c.at desc limit 1) o on true
       cross join lateral (
          select o.account is not null and public.license_other_vehicle(l, o.account) is not null
                 and not exists (select 1 from public.licenses y where y.car_hash = l.car_hash and y.id <> l.id and y.state in ('in_use', 'waiting')) as can_give,
                 coalesce((select not exists (select 1 from public.licenses y where y.car_hash = r.car and y.id <> l.id and y.state in ('in_use', 'waiting'))
                             from (select public.license_received_on(l) as car) r where r.car is not null), false) as can_move_back) f
       cross join lateral (
          select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'by', e.actor_kind, 'email', u.email,
                                                       'day', to_char(date '1970-01-01' + e.day, 'YYYY-MM-DD')) order by e.id desc), '[]'::jsonb) as events
            from (select * from public.license_events y where y.license = l.id order by y.id desc limit 10) e
            left join auth.users u on u.id = e.actor) ev
    ) x;

  return jsonb_build_object('licenses', true, 'calls', s.calls_on, 'items', v_items, 'screens_unknown',
    (select count(*) from public.car_devices d where d.revoked_at is null and d.act_car_hash is null
        and exists (select 1 from public.vehicle_members m where m.vehicle_id = d.vehicle_id))) || v_cars;
end;
$$;

-- 7. Privileges ------------------------------------------------------------------------------------------------------------------------------------------------

revoke execute on function public.license_give_new(uuid, integer, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_place(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_set_suspended(uuid, boolean, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_other_vehicle(public.licenses, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_received_on(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_deletion_fate(public.licenses) from public, anon, authenticated, service_role;
revoke execute on function public.license_moderate(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.license_person(uuid) from public, anon, authenticated, service_role;

-- A signed-in account reads its own.
revoke execute on function public.my_licenses() from public, anon;
grant execute on function public.my_licenses() to authenticated;
revoke execute on function public.my_licenses_on_delete() from public, anon;
grant execute on function public.my_licenses_on_delete() to authenticated;

-- Moderators (each function checks assert_moderator() itself, or through license_moderate).
revoke execute on function public.admin_installer_activation_add(text, text) from public, anon;
grant execute on function public.admin_installer_activation_add(text, text) to authenticated;
revoke execute on function public.admin_installer_activation_set_revoked(uuid, boolean) from public, anon;
grant execute on function public.admin_installer_activation_set_revoked(uuid, boolean) to authenticated;
revoke execute on function public.admin_installer_activation_set_limits(uuid, integer, integer, integer) from public, anon;
grant execute on function public.admin_installer_activation_set_limits(uuid, integer, integer, integer) to authenticated;
revoke execute on function public.admin_license_list() from public, anon;
grant execute on function public.admin_license_list() to authenticated;
revoke execute on function public.admin_license_grant(uuid, text) from public, anon;
grant execute on function public.admin_license_grant(uuid, text) to authenticated;
revoke execute on function public.admin_license_suspend(uuid, boolean) from public, anon;
grant execute on function public.admin_license_suspend(uuid, boolean) to authenticated;
revoke execute on function public.admin_license_deactivate(uuid) from public, anon;
grant execute on function public.admin_license_deactivate(uuid) to authenticated;
revoke execute on function public.admin_license_return(uuid) from public, anon;
grant execute on function public.admin_license_return(uuid) to authenticated;
revoke execute on function public.admin_license_give(uuid, uuid) from public, anon;
grant execute on function public.admin_license_give(uuid, uuid) to authenticated;
revoke execute on function public.admin_license_move_back(uuid) from public, anon;
grant execute on function public.admin_license_move_back(uuid) to authenticated;
