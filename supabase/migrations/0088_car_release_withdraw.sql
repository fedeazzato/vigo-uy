-- Withdraw a published car release (specs/car-release-withdraw.md). Applied 2026-11-28.
--
-- Until now a published release could only be paused (rollout cap 0), and a beta car takes any percent: nothing could take a
-- bad release back from the beta cars. A withdrawn release is offered to no car at all, beta cars included, and is left out of
-- "Novedades" and of the Google notices. A file version that only ever went out in withdrawn releases cannot be published
-- again. One way: there is no "undo"; publish a new release instead. A car that already downloaded or installed it is not
-- reached by this: publish a newer release, or the kill switch.
--
-- The four functions replaced below are the ones of 0059 / 0087 with only the withdrawn rule added: with nothing withdrawn they
-- answer exactly as before. No Edge Function change: car-device only chooses among the releases car_update_check returns.
--
-- Anon surface added: none (car_release_notes stays executable by anon, as since 0072). Needs 0087.
-- Apply with `npx supabase db push`, then `npm run gen:types`.

-- 1. Columns -------------------------------------------------------------------------------------------------------------------

alter table public.car_releases add column if not exists withdrawn_at timestamptz;
alter table public.car_releases add column if not exists withdrawn_by uuid references auth.users (id) on delete set null;

comment on column public.car_releases.withdrawn_at is
  'Withdrawn (0088): offered to no car. Set only by admin_withdraw_car_release; never cleared.';

-- 2. Helpers (internal: only the definer functions below call them) ------------------------------------------------------------

-- The "app" lines of a signed manifest: package and versionCode.
create or replace function public.car_manifest_apps(p_manifest text)
returns table (package text, version_code bigint)
language sql
immutable
set search_path = public
as $$
  select f[2], f[3]::bigint
    from (select string_to_array(l, ' ') as f from unnest(string_to_array(p_manifest, E'\n')) as l) x
   where f[1] = 'app' and array_length(f, 1) = 5 and f[3] ~ '^[0-9]{1,18}$';
$$;

revoke execute on function public.car_manifest_apps(text) from public, anon, authenticated;

-- Is a release withdrawn? A later migration must not replace this with a stub: the parameter is named so that a
-- `create or replace` written with another name fails instead of silently offering withdrawn releases again.
create or replace function public.car_release_withdrawn(p_release_serial bigint)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from public.car_releases c where c.serial = p_release_serial and c.withdrawn_at is not null);
$$;

revoke execute on function public.car_release_withdrawn(bigint) from public, anon, authenticated;

-- 3. Withdraw ------------------------------------------------------------------------------------------------------------------

-- Only the release publisher (0080). A kill switch cannot be withdrawn: that would bring back what it stopped (to end a kill
-- switch, publish a newer release). Withdrawing again changes nothing.
create or replace function public.admin_withdraw_car_release(p_release uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_kill boolean;
begin
  if not public.is_car_release_publisher(auth.uid()) then
    raise exception 'solo el responsable de las versiones puede retirar una versión';
  end if;
  select c.is_kill into v_kill from public.car_releases c where c.id = p_release;
  if not found then
    raise exception 'esa versión no existe';
  end if;
  if v_kill then
    raise exception 'un kill switch no se retira: para volver a actualizar, publicá una versión más nueva';
  end if;
  update public.car_releases
     set withdrawn_at = now(), withdrawn_by = auth.uid()
   where id = p_release and withdrawn_at is null;
end;
$$;

revoke execute on function public.admin_withdraw_car_release(uuid) from public, anon;
grant execute on function public.admin_withdraw_car_release(uuid) to authenticated;

-- 4. Publish: as 0087, plus "a withdrawn file does not come back" -------------------------------------------------------------

create or replace function public.admin_publish_car_release(
  p_channel text, p_manifest text, p_signature text, p_download_base text, p_note text default null,
  p_cap smallint default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  r record;
  h record;
begin
  if not public.is_car_release_publisher(auth.uid()) then
    raise exception 'solo el responsable de las versiones puede publicar';
  end if;
  if p_cap is not null and (p_cap < 0 or p_cap > 100) then
    raise exception 'porcentaje inválido';
  end if;
  -- a withdrawal (an update of this table) cannot slip in between the check and the insert; reading is not blocked
  lock table public.car_releases in share row exclusive mode;
  select * into h from public.car_manifest_header(p_manifest);
  -- a kill switch is never held back (and carries no apps); a malformed header is reported below, as before
  if h.is_kill is false then
    select a.package, a.version_code, min(c.serial) as serial into r
      from public.car_manifest_apps(p_manifest) a
      join public.car_releases c
        on not c.is_kill and c.withdrawn_at is not null
       and exists (select 1 from public.car_manifest_apps(c.manifest) b
                    where b.package = a.package and b.version_code = a.version_code)
     where not exists (select 1 from public.car_releases o
                        where not o.is_kill and o.withdrawn_at is null
                          and exists (select 1 from public.car_manifest_apps(o.manifest) b
                                       where b.package = a.package and b.version_code = a.version_code))
     group by a.package, a.version_code
     order by a.package
     limit 1;
    if found then
      raise exception '% (versionCode %) salió en la versión %, que está retirada: no se puede volver a publicar. En la laptop anotá en updater/withdrawn.txt «release r%» y «release r%» (esta, que no salió) y prepará otra; una app arreglada necesita un versionCode más alto',
        r.package, r.version_code, r.serial, r.serial, h.serial;
    end if;
  end if;
  v_id := public.admin0059_publish_car_release(p_channel, p_manifest, p_signature, p_download_base, p_note);
  if p_cap is not null then
    update public.car_releases set rollout_cap = p_cap where id = v_id;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.admin_publish_car_release(text, text, text, text, text, smallint) from public, anon;
grant execute on function public.admin_publish_car_release(text, text, text, text, text, smallint) to authenticated;

-- 5. update_check: as 0059, withdrawn releases left out (before "at most 5", so older ones take their place) ------------------

create or replace function public.car_update_check(p_device_id uuid, p_ts bigint, p_report jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_beta boolean;
  v_installed jsonb := '{}'::jsonb;
  v_k text;
  v_v jsonb;
  v_out jsonb;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_beta := exists (select 1 from public.car_update_beta b where b.vehicle_id = g.accepted_vehicle);

  if jsonb_typeof(p_report -> 'installed') = 'object' then
    for v_k, v_v in select key, value from jsonb_each(p_report -> 'installed') limit 32 loop
      if v_k ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(v_k) <= 128 and jsonb_typeof(v_v) = 'number' then
        v_installed := v_installed || jsonb_build_object(v_k, v_v);
      end if;
    end loop;
  end if;

  insert into public.car_update_status as s
    (vehicle_id, device_id, channel, firmware, installed, phase, last_line, serial, checked_at, updated_at)
  values
    (g.accepted_vehicle, p_device_id, case when v_beta then 'beta' else 'stable' end,
     left(nullif(p_report ->> 'firmware', ''), 64), v_installed,
     case when p_report ->> 'phase' in ('IDLE', 'STAGING', 'STAGED', 'APPLYING', 'TRIAL', 'ROLLING_BACK') then p_report ->> 'phase' end,
     left(nullif(p_report ->> 'last', ''), 300),
     case when jsonb_typeof(p_report -> 'serial') = 'number' then (p_report ->> 'serial')::bigint end,
     now(), now())
  on conflict (vehicle_id) do update
     set device_id = excluded.device_id, channel = excluded.channel, firmware = excluded.firmware,
         installed = excluded.installed, phase = coalesce(excluded.phase, s.phase),
         last_line = coalesce(excluded.last_line, s.last_line), serial = coalesce(excluded.serial, s.serial),
         checked_at = now(), updated_at = now();

  select coalesce(jsonb_agg(r order by r.serial desc), '[]'::jsonb) into v_out
    from (select c.serial, c.channel, c.manifest, c.signature, c.download_base, c.is_kill,
                 least(c.rollout_percent, coalesce(c.rollout_cap, 100)) as percent, c.rollout_salt as salt
            from public.car_releases c
           where c.expires_at > now() and (c.channel = 'stable' or v_beta)
             and not public.car_release_withdrawn(c.serial)
           order by c.serial desc
           limit 5) r;

  return jsonb_build_object('ok', true, 'beta', v_beta, 'releases', v_out);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

revoke execute on function public.car_update_check(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.car_update_check(uuid, bigint, jsonb) to service_role;

-- 6. What members and the public see ------------------------------------------------------------------------------------------

-- "Estado del auto" Google notices: as 0059, from the newest release that is not withdrawn.
create or replace function public.car_update_notices()
returns table (package text, version_code bigint, label text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_vehicle uuid := public.current_user_vehicle_id();
  v_beta boolean;
  v_manifest text;
  l text;
  f text[];
begin
  if auth.uid() is null or v_vehicle is null then
    return;
  end if;
  v_beta := exists (select 1 from public.car_update_beta b where b.vehicle_id = v_vehicle);
  select c.manifest into v_manifest from public.car_releases c
   where c.expires_at > now() and not c.is_kill and (c.channel = 'stable' or v_beta)
     and not public.car_release_withdrawn(c.serial)
   order by c.serial desc limit 1;
  if v_manifest is null then
    return;
  end if;
  for l in select unnest(string_to_array(v_manifest, E'\n')) loop
    f := string_to_array(l, ' ');
    if f[1] = 'notice' and array_length(f, 1) = 4 and f[3] ~ '^[0-9]{1,18}$' then
      package := f[2];
      version_code := f[3]::bigint;
      label := replace(f[4], '_', ' ');
      return next;
    end if;
  end loop;
end;
$$;

revoke execute on function public.car_update_notices() from public, anon;
grant execute on function public.car_update_notices() to authenticated;

-- "Novedades": as 0087 (same columns, same anon surface), withdrawn releases left out.
create or replace function public.car_release_notes(p_limit integer default 30)
returns table (serial bigint, published_at timestamptz, note text, apps jsonb, notices jsonb, channel text)
language sql
stable
security definer
set search_path = public
as $$
  select r.serial,
         r.created_at as published_at,
         r.note,
         coalesce((select jsonb_agg(jsonb_build_object('package', f[2], 'version', f[4]) order by f[2])
                   from (select string_to_array(l, ' ') as f
                         from unnest(string_to_array(r.manifest, E'\n')) as l) x
                   where f[1] = 'app' and array_length(f, 1) = 5), '[]'::jsonb) as apps,
         coalesce((select jsonb_agg(jsonb_build_object('package', f[2], 'label', replace(f[4], '_', ' ')) order by f[2])
                   from (select string_to_array(l, ' ') as f
                         from unnest(string_to_array(r.manifest, E'\n')) as l) x
                   where f[1] = 'notice' and array_length(f, 1) = 4), '[]'::jsonb) as notices,
         r.channel
  from public.car_releases r
  where not r.is_kill
    and not public.car_release_withdrawn(r.serial)
    and (r.channel = 'stable'
         or (auth.uid() is not null
             and (public.is_active_moderator(auth.uid())
                  or exists (select 1 from public.car_update_beta b
                             where b.vehicle_id = public.current_user_vehicle_id()))))
  order by r.serial desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;

revoke execute on function public.car_release_notes(integer) from public;
grant execute on function public.car_release_notes(integer) to anon, authenticated;
