-- «Pasar la administración»: a family always has an administrator (issue #213, specs/family-admin-handover.md, study
-- specs/ux-account-car-lifecycle.md 3.4 and F2).
--
-- Before: vehicles.created_by (the family's administrator: roles, removing members) could never change (0070 pins it for client
-- sessions), yet the administrator could leave a family that still had other members, by joining another family
-- (join_vehicle_by_code, 0082) or with reset_my_vehicle (0015). The family was then left with an administrator who is no member:
-- nobody could change roles or remove anyone.
-- After (lead's decisions 2026-12-16 Q5 «Hand over + refuse», 2026-12-18 on #213):
--   * offer_family_admin(p_user, p_reason) proposes another member as administrator. The chosen member is told (notification
--     'family_admin_offer') and ACCEPTS first (answer_family_admin_offer); only then does created_by move. Nothing moves on the offer.
--   * The same function serves a moderator (behind assert_moderator()) when the administrator is gone and someone asks for it: the
--     moderator names the member, gives a reason, and that member accepts the same way. Every offer is a row of
--     family_admin_handovers (who offered, the moderator if any, the reason, the answer): that table is the log, rows are kept.
--   * The administrator cannot leave a family that still has other members (join_vehicle_by_code, reset_my_vehicle) until the
--     handover; family_admin_must_hand_over(uid) is the one test, for the future account deletion too (#216).
--   * A family of one is unaffected.
--
-- NOT APPLIED. Applying it needs the lead's explicit OK (`npx supabase db push`), then `npm run gen:types`.
-- Checked end to end in PGlite by scripts/db-checks/family_admin_handover.mjs.

-- 1. The offers (and the log) ------------------------------------------------------------------------------------------------------
create table if not exists public.family_admin_handovers (
  id uuid primary key default gen_random_uuid(),
  vehicle_id uuid not null references public.vehicles (id) on delete cascade,
  from_user uuid references auth.users (id) on delete set null,       -- the administrator when the offer was made (may be gone)
  to_user uuid not null references auth.users (id) on delete cascade, -- the member who is asked
  offered_by uuid references auth.users (id) on delete set null,      -- the administrator, or the moderator who made it
  by_moderator boolean not null default false,
  reason text check (reason is null or char_length(reason) <= 300),   -- required from a moderator
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz,
  accepted boolean,                                                   -- null while open; true / false once answered
  canceled_at timestamptz
);

create index if not exists family_admin_handovers_vehicle_idx on public.family_admin_handovers (vehicle_id, created_at desc);
create index if not exists family_admin_handovers_to_idx on public.family_admin_handovers (to_user, created_at desc);

alter table public.family_admin_handovers enable row level security;
revoke all on table public.family_admin_handovers from public, anon, authenticated;

-- The two people of an offer read it (the administrator to see it is waiting, the member to answer it). Writes only through the
-- SECURITY DEFINER functions below.
create policy "family admin handovers: own" on public.family_admin_handovers for select to authenticated
  using (auth.uid() = to_user or auth.uid() = from_user);
grant select (id, vehicle_id, from_user, to_user, by_moderator, created_at, expires_at, answered_at, accepted, canceled_at)
  on public.family_admin_handovers to authenticated;

comment on table public.family_admin_handovers is
  'Offers to administer a family (0120) and their answers; the log of every handover, moderators'' included. Written only by RPCs.';

-- 2. Notifications: two new kinds ---------------------------------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring', 'car_vault_restore',
                  'family_admin_offer', 'family_admin_answer'));

-- 3. Created_by may move, but only inside answer_family_admin_offer ---------------------------------------------------------------
-- 0070's pin stays for every client session; the transaction-local GUC vigo.family_handover is set only by the function below, after
-- its checks (the same pattern as vigo.admin_action for profiles, 0014). PostgREST clients cannot call set_config.
create or replace function public.prevent_join_code_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.join_code := old.join_code;
    if coalesce(current_setting('vigo.family_handover', true), '') <> 'on' then
      new.created_by := old.created_by;
    end if;
    new.id := old.id;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

-- 4. The one test: may this account leave its family? --------------------------------------------------------------------------------
-- True when p_uid administers its family and the family has other members: it must hand the family over first.
create or replace function public.family_admin_must_hand_over(p_uid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.vehicle_members m
    join public.vehicles v on v.id = m.vehicle_id
    where m.user_id = p_uid and v.created_by = p_uid
      and exists (select 1 from public.vehicle_members o where o.vehicle_id = m.vehicle_id and o.user_id <> p_uid));
$$;

revoke execute on function public.family_admin_must_hand_over(uuid) from public, anon, authenticated;

-- 5. offer_family_admin -------------------------------------------------------------------------------------------------------------
-- The administrator proposes another member of their family; or a moderator (assert_moderator) proposes a member of any family, with
-- a reason, when the administrator is gone. Replaces the family's earlier open offer. Returns the offer's id.
create or replace function public.offer_family_admin(p_user uuid, p_reason text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  offer_ttl constant interval := interval '7 days';   -- lead may change; mirrored by HANDOVER_TTL_DAYS in src/lib/familyAdmin.ts
  v_vehicle uuid;
  v_admin uuid;
  v_moderator boolean := false;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_id uuid;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;
  if p_user is null or p_user = auth.uid() then
    raise exception 'Elegí a otra persona de la familia.';
  end if;

  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = p_user;
  if v_vehicle is null then
    raise exception 'Esa persona no integra tu familia.';
  end if;
  -- Serialize with answers, joins and removals of this family.
  select v.created_by into v_admin from public.vehicles v where v.id = v_vehicle for update;

  if v_admin is distinct from auth.uid()
     or not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_vehicle and m.user_id = auth.uid()) then
    -- Not this family's administrator: only a moderator, with a reason.
    perform public.assert_moderator();
    if v_reason is null then
      raise exception 'Escribí por qué pasás la administración (quién lo pidió).';
    end if;
    v_moderator := true;
  end if;

  if v_admin = p_user then
    raise exception 'Esa persona ya administra la familia.';
  end if;
  if public.is_user_banned(p_user) then
    raise exception 'Esa cuenta está suspendida.';
  end if;

  update public.family_admin_handovers h set canceled_at = now()
  where h.vehicle_id = v_vehicle and h.answered_at is null and h.canceled_at is null;

  insert into public.family_admin_handovers (vehicle_id, from_user, to_user, offered_by, by_moderator, reason, expires_at)
  values (v_vehicle, v_admin, p_user, auth.uid(), v_moderator, v_reason, now() + offer_ttl)
  returning id into v_id;

  if v_moderator then
    v_name := 'WikiVigo';
  else
    select coalesce(nullif(btrim(p.display_name), ''), 'Alguien') into v_name from public.profiles p where p.id = auth.uid();
  end if;
  begin
    insert into public.notifications (user_id, kind, actor_id, title)
    values (p_user, 'family_admin_offer', auth.uid(),
            left(coalesce(v_name, 'Alguien') || ' te propone que administres la familia', 200));
  exception when others then
    null; -- a notice never blocks the offer; the Familia page shows it anyway
  end;

  return v_id;
end;
$$;

revoke execute on function public.offer_family_admin(uuid, text) from public, anon;
grant execute on function public.offer_family_admin(uuid, text) to authenticated;

-- 6. cancel_family_admin_offer: whoever made the open offer of the caller's family, or its administrator --------------------------------
create or replace function public.cancel_family_admin_offer()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if v_vehicle is null or not exists (select 1 from public.vehicles v where v.id = v_vehicle and v.created_by = auth.uid()) then
    raise exception 'Solo quien administra la familia puede cancelar el pedido.';
  end if;
  update public.family_admin_handovers h set canceled_at = now()
  where h.vehicle_id = v_vehicle and h.answered_at is null and h.canceled_at is null;
end;
$$;

revoke execute on function public.cancel_family_admin_offer() from public, anon;
grant execute on function public.cancel_family_admin_offer() to authenticated;

-- 7. answer_family_admin_offer: the chosen member accepts (the role moves) or declines -------------------------------------------------
create or replace function public.answer_family_admin_offer(p_id uuid, p_accept boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_offer public.family_admin_handovers%rowtype;
  v_admin uuid;
  v_name text;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  if public.is_user_banned(auth.uid()) then
    raise exception 'Tu cuenta está suspendida.';
  end if;

  select * into v_offer from public.family_admin_handovers h where h.id = p_id and h.to_user = auth.uid() for update;
  if v_offer.id is null or v_offer.answered_at is not null or v_offer.canceled_at is not null or v_offer.expires_at <= now() then
    raise exception 'Ese pedido ya no está vigente.';
  end if;

  select v.created_by into v_admin from public.vehicles v where v.id = v_offer.vehicle_id for update;
  -- Still a member of that family, and nobody else took over since the offer.
  if not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_offer.vehicle_id and m.user_id = auth.uid())
     or v_admin is distinct from v_offer.from_user then
    update public.family_admin_handovers set canceled_at = now() where id = v_offer.id;
    raise exception 'Ese pedido ya no está vigente.';
  end if;

  update public.family_admin_handovers set answered_at = now(), accepted = coalesce(p_accept, false) where id = v_offer.id;

  if coalesce(p_accept, false) then
    perform set_config('vigo.family_handover', 'on', true);
    update public.vehicles set created_by = auth.uid() where id = v_offer.vehicle_id;
    perform set_config('vigo.family_handover', 'off', true);
    -- The new administrator has control by being the administrator; the row says so too. The one who handed it over stays a member
    -- with control (they had every right until now); the new administrator may lower it.
    update public.vehicle_members set car_role = 'control'
    where vehicle_id = v_offer.vehicle_id and user_id in (auth.uid(), v_offer.from_user);
  end if;

  -- Tell whoever made the offer (the old administrator; a moderator reads the log).
  if v_offer.from_user is not null and not v_offer.by_moderator then
    select coalesce(nullif(btrim(p.display_name), ''), 'Alguien') into v_name from public.profiles p where p.id = auth.uid();
    begin
      insert into public.notifications (user_id, kind, actor_id, title)
      values (v_offer.from_user, 'family_admin_answer', auth.uid(),
              left(coalesce(v_name, 'Alguien') ||
                   case when coalesce(p_accept, false) then ' aceptó administrar la familia'
                        else ' prefirió no administrar la familia' end, 200));
    exception when others then
      null;
    end;
  end if;
end;
$$;

revoke execute on function public.answer_family_admin_offer(uuid, boolean) from public, anon;
grant execute on function public.answer_family_admin_offer(uuid, boolean) to authenticated;

-- 8. The administrator cannot leave a family with other members --------------------------------------------------------------------
-- reset_my_vehicle: 0015's body, with the refusal first.
create or replace function public.reset_my_vehicle()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles;
  old_vehicle_id uuid;
  new_vehicle_id uuid;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;

  select * into me from public.profiles where id = auth.uid();
  if me.id is null then
    raise exception 'No autorizado.';
  end if;

  if public.family_admin_must_hand_over(auth.uid()) then
    raise exception 'Antes de irte, pasale la administración a alguien de tu familia.';
  end if;

  select vehicle_id into old_vehicle_id
  from public.vehicle_members
  where user_id = auth.uid();

  delete from public.vehicle_members where user_id = auth.uid();

  insert into public.vehicles (model, color, join_code, created_by)
  values (me.model, me.color, public.generate_join_code(), auth.uid())
  returning id into new_vehicle_id;

  insert into public.vehicle_members (vehicle_id, user_id)
  values (new_vehicle_id, auth.uid());

  perform public.cleanup_orphan_vehicle(old_vehicle_id);
  return new_vehicle_id;
end;
$$;

revoke execute on function public.reset_my_vehicle() from public, anon;
grant execute on function public.reset_my_vehicle() to authenticated;

-- join_vehicle_by_code: 0082's body, with the refusal before the invite is consumed (a refused join spends nothing and is no failed
-- attempt).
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
    return null; -- "Código no válido." — mapped by the frontend
  end if;

  select vehicle_id into old_vehicle_id from public.vehicle_members where user_id = auth.uid();

  if old_vehicle_id = v_invite.vehicle_id then
    return v_invite.vehicle_id;
  end if;

  if public.family_admin_must_hand_over(auth.uid()) then
    raise exception 'Antes de irte, pasale la administración a alguien de tu familia.';
  end if;

  update public.vehicle_invites set used_at = now(), used_by = auth.uid() where id = v_invite.id;

  delete from public.vehicle_members where user_id = auth.uid();
  insert into public.vehicle_members (vehicle_id, user_id) values (v_invite.vehicle_id, auth.uid());  -- car_role defaults to 'view'

  perform public.cleanup_orphan_vehicle(old_vehicle_id);

  delete from public.join_code_attempts where user_id = auth.uid();
  return v_invite.vehicle_id;
end;
$$;

revoke execute on function public.join_vehicle_by_code(text) from public, anon;
grant execute on function public.join_vehicle_by_code(text) to authenticated;
