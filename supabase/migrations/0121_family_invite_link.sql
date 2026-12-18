-- Family invites by a single-use link or QR, the permission chosen first (issue #214, specs/family-invite-link.md, study
-- specs/ux-account-car-lifecycle.md 3.4). Builds on 0082 (one-time codes, hash only, 24 h, one use, the latest voids the earlier)
-- and 0120 (the administrator cannot leave a family with other members).
--
-- Lead's decisions: 2026-12-16 Q10 «Link/QR, permission first» (the typed code goes away from the site; the link carries the same
-- one-time code); 2026-12-18 on #214 «Only the administrator» invites with «Ver y controlar»; a control member's invite is
-- «Solo ver».
--   * vehicle_invites.car_role: the permission the invitee gets, chosen before sharing. Default 'view'.
--   * create_family_invite(p_role default 'view'): 'control' only from the family's administrator (vehicles.created_by). The old
--     no-argument signature is replaced; a call without arguments still works and makes a «Solo ver» invite.
--   * join_vehicle_by_code applies the invite's permission, and 'control' only while the invite's creator still administers that
--     family (a handover in between turns it into 'view'). 0120's refusal stays.
--   * family_invite_preview(code): what the invitee's page needs before joining (who invites, the permission, until when, whether
--     the caller is already in that family or must hand theirs over first). It reads, never consumes, and a code that does not work
--     counts as a failed attempt of the same hourly limit as joining, so it is no faster way to guess codes.
--
-- NOT APPLIED. Applying it needs the lead's explicit OK (`npx supabase db push`), then `npm run gen:types`. Apply after 0120.
-- Checked end to end in PGlite by scripts/db-checks/family_invite_link.mjs.

-- 1. The permission rides with the invite ------------------------------------------------------------------------------------------
alter table public.vehicle_invites
  add column if not exists car_role text not null default 'view' check (car_role in ('view', 'control'));

comment on column public.vehicle_invites.car_role is
  'The permission the invitee gets on joining (0121): control only when the administrator made the invite.';

-- 2. create_family_invite(p_role) ---------------------------------------------------------------------------------------------------
drop function if exists public.create_family_invite();

create or replace function public.create_family_invite(p_role text default 'view')
returns table (code text, expires_at timestamptz, car_role text)
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  invite_ttl constant interval := interval '24 hours';   -- mirrored by INVITE_TTL_HOURS in src/lib/familyInvite.ts
  max_per_hour constant int := 10;
  v_vehicle uuid := public.current_user_vehicle_id();
  v_role text := coalesce(p_role, 'view');
  v_code text;
  v_expires timestamptz := now() + invite_ttl;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;
  if v_role not in ('view', 'control') then
    raise exception 'Permiso no válido.';
  end if;
  if v_vehicle is null or not public.can_control_car(v_vehicle) then
    raise exception 'Solo quien administra la familia o tiene permiso de control puede invitar.';
  end if;
  if v_role = 'control'
     and not exists (select 1 from public.vehicles v where v.id = v_vehicle and v.created_by = auth.uid()) then
    raise exception 'Solo quien administra la familia puede invitar con permiso de control.';
  end if;

  delete from public.vehicle_invites i
  where i.vehicle_id = v_vehicle and coalesce(i.used_at, i.expires_at) < now() - interval '30 days';

  if (select count(*) from public.vehicle_invites i
      where i.created_by = auth.uid() and i.created_at >= now() - interval '1 hour') >= max_per_hour then
    raise exception 'Creaste muchas invitaciones seguidas. Esperá una hora y probá de nuevo.';
  end if;
  -- Only the latest invite works (0082).
  update public.vehicle_invites i set expires_at = now()
  where i.vehicle_id = v_vehicle and i.used_at is null and i.expires_at > now();

  loop
    v_code := public.generate_family_invite_code();
    begin
      insert into public.vehicle_invites (vehicle_id, code_hash, created_by, expires_at, car_role)
      values (v_vehicle, public.family_invite_hash(v_code), auth.uid(), v_expires, v_role);
      exit;
    exception when unique_violation then
      -- astronomically rare collision: draw again
    end;
  end loop;

  return query select v_code, v_expires, v_role;
end;
$$;

revoke execute on function public.create_family_invite(text) from public, anon;
grant execute on function public.create_family_invite(text) to authenticated;

-- 3. The invite that a code opens (internal): unused, unexpired, its creator still in that family with control ------------------
create or replace function public.family_invite_open(p_code text)
returns public.vehicle_invites
language sql
stable
security definer
set search_path = public
as $$
  select i.*
  from public.vehicle_invites i
  where i.code_hash = public.family_invite_hash(p_code)
    and i.used_at is null
    and i.expires_at > now()
    and exists (
      select 1 from public.vehicle_members m
      join public.vehicles v on v.id = m.vehicle_id
      where m.vehicle_id = i.vehicle_id and m.user_id = i.created_by
        and (v.created_by = i.created_by or m.car_role = 'control'));
$$;

revoke execute on function public.family_invite_open(text) from public, anon, authenticated;

-- 4. family_invite_preview: what the invitee's page shows before «Sumarme» -------------------------------------------------------
create or replace function public.family_invite_preview(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_invite public.vehicle_invites%rowtype;
  v_mine uuid;
  v_role text;
  v_name text;
  recent_failures int;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;

  delete from public.join_code_attempts where user_id = auth.uid() and attempted_at < now() - interval '1 hour';
  select count(*) into recent_failures
  from public.join_code_attempts where user_id = auth.uid() and attempted_at >= now() - interval '1 hour';
  if recent_failures >= 10 then
    raise exception 'Demasiados intentos. Esperá una hora e intentá de nuevo.';
  end if;

  select * into v_invite from public.family_invite_open(p_code);
  if v_invite.id is null then
    insert into public.join_code_attempts (user_id) values (auth.uid());
    return jsonb_build_object('ok', false);
  end if;

  select m.vehicle_id into v_mine from public.vehicle_members m where m.user_id = auth.uid();
  v_role := case
              when v_invite.car_role = 'control'
                   and exists (select 1 from public.vehicles v where v.id = v_invite.vehicle_id and v.created_by = v_invite.created_by)
                then 'control'
              else 'view'
            end;
  select coalesce(nullif(btrim(p.display_name), ''), 'Alguien') into v_name from public.profiles p where p.id = v_invite.created_by;

  return jsonb_build_object(
    'ok', true,
    'inviter', coalesce(v_name, 'Alguien'),
    'car_role', v_role,
    'expires_at', v_invite.expires_at,
    'already_member', v_mine is not distinct from v_invite.vehicle_id,
    'must_hand_over', public.family_admin_must_hand_over(auth.uid()),
    'others_in_my_family', (select count(*) from public.vehicle_members m where m.vehicle_id = v_mine and m.user_id <> auth.uid())
  );
end;
$$;

revoke execute on function public.family_invite_preview(text) from public, anon;
grant execute on function public.family_invite_preview(text) to authenticated;

-- 5. join_vehicle_by_code: 0120's body, the invite's permission applied -------------------------------------------------------------
create or replace function public.join_vehicle_by_code(code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite public.vehicle_invites%rowtype;
  old_vehicle_id uuid;
  recent_failures int;
  v_role text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;

  delete from public.join_code_attempts
  where user_id = auth.uid() and attempted_at < now() - interval '1 hour';

  select count(*) into recent_failures
  from public.join_code_attempts
  where user_id = auth.uid() and attempted_at >= now() - interval '1 hour';

  if recent_failures >= 10 then
    raise exception 'Demasiados intentos. Esperá una hora e intentá de nuevo.';
  end if;

  -- Lock the invite row: two people racing with the same code serialize here; the second sees used_at set.
  select * into v_invite
  from public.vehicle_invites i
  where i.code_hash = public.family_invite_hash(code)
    and i.used_at is null
    and i.expires_at > now()
  for update;

  if v_invite.id is null
     or not exists (
       select 1 from public.vehicle_members m
       join public.vehicles v on v.id = m.vehicle_id
       where m.vehicle_id = v_invite.vehicle_id and m.user_id = v_invite.created_by
         and (v.created_by = v_invite.created_by or m.car_role = 'control')) then
    insert into public.join_code_attempts (user_id) values (auth.uid());
    return null; -- "Este enlace ya no sirve." — mapped by the frontend
  end if;

  select vehicle_id into old_vehicle_id from public.vehicle_members where user_id = auth.uid();

  if old_vehicle_id = v_invite.vehicle_id then
    return v_invite.vehicle_id; -- already a member: no-op, the invite stays usable for the person it was meant for
  end if;

  if public.family_admin_must_hand_over(auth.uid()) then
    raise exception 'Antes de irte, pasale la administración a alguien de tu familia.';
  end if;

  -- Control only while the invite's creator still administers the family (0121).
  v_role := case
              when v_invite.car_role = 'control'
                   and exists (select 1 from public.vehicles v where v.id = v_invite.vehicle_id and v.created_by = v_invite.created_by)
                then 'control'
              else 'view'
            end;

  update public.vehicle_invites set used_at = now(), used_by = auth.uid() where id = v_invite.id;

  delete from public.vehicle_members where user_id = auth.uid();
  insert into public.vehicle_members (vehicle_id, user_id, car_role) values (v_invite.vehicle_id, auth.uid(), v_role);

  perform public.cleanup_orphan_vehicle(old_vehicle_id);

  delete from public.join_code_attempts where user_id = auth.uid();
  return v_invite.vehicle_id;
end;
$$;

revoke execute on function public.join_vehicle_by_code(text) from public, anon;
grant execute on function public.join_vehicle_by_code(text) to authenticated;
