-- Car releases by steps (specs/car-updates-incremental.md; car side: vigo-hack updater/PLAN_INCREMENTAL.md). NOT APPLIED YET.
-- Numbered 0089 until 2026-11-29, when 0090 (car diagnostic issues) went live first.
--
-- A release whose signed manifest has the line "after N" is a STEP: only a car that applied release N or a newer one takes it,
-- and only a car that says it understands steps is ever offered one (a car built before them refuses the line). No line = a fully
-- contained release, as every release so far.
--
-- What changes:
--   1. car_releases.after_serial; car_update_status.applied / accepts_after.
--   2. Publishing checks the order rules (the same ones vigo-hack updater/tools/Release.java checks before signing), so a car can
--      never be led past a step it has not installed. p_confirm = the publisher states what the tool already asked for.
--   3. car_update_check: the newest 5 fully contained releases, as before, for every car; a car that declares steps also gets
--      the steps after the release it applied (at most 50, oldest first). The Edge Function chooses.
--
-- Withdrawn releases (0088) stay withdrawn: this uses its car_release_withdrawn() and car_manifest_apps(), and the functions
-- replaced here keep its rules.
--
-- Works with the car-device function deployed before or after it: the old function sends no "formats", so it gets no steps; the new
-- one reads "after" from the signed text, so it works on the old database too.
--
-- Anon surface added: none. Needs 0088. Apply with `npx supabase db push`, deploy car-device, then `npm run gen:types`.

-- 1. Columns -------------------------------------------------------------------------------------------------------------------

alter table public.car_releases add column if not exists after_serial bigint;
alter table public.car_releases drop constraint if exists car_releases_after_serial_check;
alter table public.car_releases add constraint car_releases_after_serial_check
  check (after_serial is null or (after_serial > 0 and after_serial < serial and not is_kill));

comment on column public.car_releases.after_serial is
  'Steps (0091): the signed "after N" line; null = a fully contained release.';

alter table public.car_update_status add column if not exists applied bigint;                                   -- the release the car applied
alter table public.car_update_status add column if not exists accepts_after boolean not null default false;     -- it understands steps

-- 2. Reading the signed text ---------------------------------------------------------------------------------------------------

-- The "after N" line of a manifest: null without one; an error when it is malformed or repeated (the car would refuse it).
create or replace function public.car_manifest_after(p_manifest text)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
  l text;
  v_lines integer := 0;
  v_after bigint;
begin
  for l in select unnest(string_to_array(p_manifest, E'\n')) loop
    if split_part(l, ' ', 1) = 'after' then
      v_lines := v_lines + 1;
      if l !~ '^after [0-9]{1,18}$' then
        raise exception 'manifiesto inválido: la línea "after"';
      end if;
      v_after := substr(l, 7)::bigint;
    end if;
  end loop;
  if v_lines > 1 then
    raise exception 'manifiesto inválido: la línea "after" está repetida';
  end if;
  if v_after < 1 then
    raise exception 'manifiesto inválido: la línea "after"';
  end if;
  return v_after;
end;
$$;

-- A release's chain: itself, the release it comes after, and so on back to a fully contained one.
create or replace function public.car_release_chain(p_serial bigint)
returns table (serial bigint, expires_at timestamptz)
language sql
stable
set search_path = public
as $$
  with recursive chain as (
    select c.serial, c.after_serial, c.expires_at from public.car_releases c where c.serial = p_serial
    union all
    select c.serial, c.after_serial, c.expires_at
      from public.car_releases c join chain k on c.serial = k.after_serial and c.serial < k.serial
  )
  select k.serial, k.expires_at from chain k;
$$;

-- What a car that applied a release is sure to have: for each package the highest version of its chain.
create or replace function public.car_release_content(p_serial bigint)
returns table (package text, version_code bigint)
language sql
stable
set search_path = public
as $$
  select a.package, max(a.version_code)
    from public.car_release_chain(p_serial) k
    join public.car_releases c on c.serial = k.serial
   cross join lateral public.car_manifest_apps(c.manifest) a
   group by a.package;
$$;

-- 3. The order rules -----------------------------------------------------------------------------------------------------------

-- Raises when publishing this manifest could lead a car past a step. Runs before the row is inserted.
--   p_after   what the page read in the manifest (must agree with the text)
--   p_confirm a fully contained release over apps that went out as steps: the publisher confirms it (release.sh --any-car /
--             --leave-behind)
create or replace function public.car_release_check(p_channel text, p_manifest text, p_after bigint, p_confirm boolean)
returns void
language plpgsql
stable
set search_path = public
as $$
declare
  h record;
  v_after bigint;
  v_base public.car_releases%rowtype;
  r record;
  m record;
  v_first record;
  v_step record;
  v_full bigint;
  v_newer bigint;
  v_kill bigint;
  v_reasons text[] := '{}';
begin
  select * into h from public.car_manifest_header(p_manifest);
  if h.serial is null then
    return;                                                        -- the publish function reports a malformed header
  end if;
  v_after := public.car_manifest_after(p_manifest);
  if v_after is distinct from p_after then
    raise exception 'el paso del manifiesto (la línea "after") no coincide con lo enviado: recargá la página';
  end if;
  if h.is_kill then
    if v_after is not null then
      raise exception 'un kill switch no puede ser un paso';
    end if;
    return;
  end if;

  -- a version that only ever went out in withdrawn releases does not come back
  select a.package, a.version_code, min(c.serial) as serial into r
    from public.car_manifest_apps(p_manifest) a
    join public.car_releases c on not c.is_kill and public.car_release_withdrawn(c.serial)
                              and exists (select 1 from public.car_manifest_apps(c.manifest) b
                                           where b.package = a.package and b.version_code = a.version_code)
   where not exists (select 1 from public.car_releases o
                      where not o.is_kill and not public.car_release_withdrawn(o.serial)
                        and exists (select 1 from public.car_manifest_apps(o.manifest) b
                                     where b.package = a.package and b.version_code = a.version_code))
   group by a.package, a.version_code
   order by a.package
   limit 1;
  if found then
    raise exception '% (versionCode %) salió en la versión %, que está retirada: no se puede volver a publicar. En la laptop anotá en updater/withdrawn.txt «release r%» y «release r%» (esta, que no salió) y prepará otra; una app arreglada necesita un versionCode más alto',
      r.package, r.version_code, r.serial, r.serial, h.serial;
  end if;

  if v_after is not null then
    -- A STEP. A car takes it when it applied release v_after or any newer one.
    if v_after >= h.serial then
      raise exception 'la versión % no es anterior a este paso', v_after;
    end if;
    select * into v_base from public.car_releases c where c.serial = v_after;
    if not found then
      raise exception 'la versión % no está publicada: publicala antes que este paso', v_after;
    end if;
    if v_base.is_kill then
      raise exception 'la versión % es un kill switch: ningún auto la instala', v_after;
    end if;
    if p_channel = 'stable' and v_base.channel <> 'stable' then
      raise exception 'la versión % es beta: los autos estables nunca la instalan, así que este paso no les llegaría', v_after;
    end if;
    -- cars can still get there. A car is never offered anything older than a kill switch (car_update_check, car-device), so a
    -- release of the chain below the newest live one cannot be reached any more, and the car would get nothing at all. A beta
    -- kill switch counts for a stable step too: beta cars take stable releases.
    select max(c.serial) into v_kill from public.car_releases c where c.is_kill and c.expires_at > now();
    for r in select * from public.car_release_chain(v_after) k order by k.serial desc loop
      if public.car_release_withdrawn(r.serial) then
        raise exception 'la versión % de la cadena está retirada', r.serial;
      end if;
      if r.serial < v_kill then
        raise exception 'la versión % es anterior al kill switch %: un auto que no la instaló ya no la recibe, así que se quedaría sin esa versión y sin este paso. Encadená después de una versión posterior al kill switch % (si no hay ninguna, publicá antes una completa)',
          r.serial, v_kill, v_kill;
      end if;
      if r.expires_at <= now() + interval '7 days' then
        raise exception 'la versión % de la cadena vence el %: publicá antes una versión completa y encadená después de ella',
          r.serial, to_char(r.expires_at at time zone 'America/Montevideo', 'DD/MM/YYYY');
      end if;
    end loop;
    -- v_after is the newest release the step's cars can take
    select max(c.serial) into v_newer from public.car_releases c
     where c.serial > v_after and not c.is_kill and not public.car_release_withdrawn(c.serial) and c.expires_at > now()
       and (p_channel = 'beta' or c.channel = 'stable');
    if v_newer is not null then
      raise exception 'la versión % es posterior a la %: el paso tiene que ir después de la % (--after %)',
        v_newer, v_after, v_newer, v_newer;
    end if;
    -- every release since then has all that v_after guarantees (a car that took one of them takes this step too)
    for r in select c.serial from public.car_releases c where c.serial > v_after and not c.is_kill order by c.serial loop
      select n.package, n.version_code into m
        from public.car_release_content(v_after) n
        left join public.car_release_content(r.serial) have on have.package = n.package
       where have.version_code is null or have.version_code < n.version_code
       order by n.package
       limit 1;
      if found then
        raise exception 'la versión % no trae % % de la %: un auto que la instaló recibiría este paso sin eso',
          r.serial, m.package, m.version_code, v_after;
      end if;
    end loop;
    if not exists (select 1 from public.car_manifest_apps(p_manifest) a
                    where a.version_code > coalesce((select n.version_code from public.car_release_content(v_after) n
                                                      where n.package = a.package), 0)) then
      raise exception 'este paso no trae nada nuevo para un auto con la versión %', v_after;
    end if;

    for m in select * from public.car_manifest_apps(p_manifest) loop
      -- where this very file version was published first
      v_first := null;
      select c.serial, c.after_serial into v_first from public.car_releases c
       where not c.is_kill and exists (select 1 from public.car_manifest_apps(c.manifest) b
                                        where b.package = m.package and b.version_code = m.version_code)
       order by c.serial
       limit 1;
      if v_first.serial is null then
        -- a new version: it must not jump over an earlier step of the same app that v_after does not include
        select b.version_code as version_code, c.serial as serial into v_step
          from public.car_releases c cross join lateral public.car_manifest_apps(c.manifest) b
         where c.after_serial is not null and not public.car_release_withdrawn(c.serial) and b.package = m.package
         order by b.version_code desc, c.serial desc
         limit 1;
        if found then
          select coalesce(max(b.version_code), 0) into v_full
            from public.car_releases c cross join lateral public.car_manifest_apps(c.manifest) b
           where c.after_serial is null and not c.is_kill and not public.car_release_withdrawn(c.serial) and b.package = m.package;
          if v_step.version_code > v_full
             and v_step.version_code > coalesce((select n.version_code from public.car_release_content(v_after) n
                                                  where n.package = m.package), 0) then
            raise exception '% % del paso % no está en la versión %: volvé a publicar primero ese paso',
              m.package, v_step.version_code, v_step.serial, v_after;
          end if;
        end if;
      elsif v_first.after_serial is not null then
        -- a step published again: it still needs what it needed the first time
        select need.package, need.version_code into r
          from public.car_release_content(v_first.after_serial) need
          left join public.car_release_content(v_after) have on have.package = need.package
         where have.version_code is null or have.version_code < need.version_code
         order by need.package
         limit 1;
        if found then
          raise exception '% % necesitaba % % (salió después de la versión %), que la versión % no trae: publicá antes ese paso',
            m.package, m.version_code, r.package, r.version_code, v_first.after_serial, v_after;
        end if;
      end if;
    end loop;
    return;
  end if;

  -- A FULLY CONTAINED release goes to any car. For every app that went out as a step and that no fully contained release has had
  -- since: installing it everywhere, or leaving the step's version behind, needs the publisher's confirmation.
  for r in
    with rel as (
      select c.after_serial, a.package, a.version_code, public.car_release_withdrawn(c.serial) as gone
        from public.car_releases c cross join lateral public.car_manifest_apps(c.manifest) a
       where not c.is_kill),
    steps as (
      select x.package, max(x.version_code) as step_max, max(x.version_code) filter (where not x.gone) as step_live
        from rel x where x.after_serial is not null group by x.package),
    fulls as (
      select x.package, max(x.version_code) as full_max from rel x where x.after_serial is null and not x.gone group by x.package)
    select s.package, coalesce(s.step_live, 0) as step_live, coalesce(f.full_max, 0) as safe, coalesce(n.version_code, 0) as carried
      from steps s
      left join fulls f on f.package = s.package
      left join public.car_manifest_apps(p_manifest) n on n.package = s.package
     where s.step_max > coalesce(f.full_max, 0)
     order by s.package
  loop
    if r.carried > r.safe then
      v_reasons := v_reasons || format('%s %s la instalaría en cualquier auto, también en uno que se salteó el paso', r.package, r.carried);
    elsif r.step_live > greatest(r.carried, r.safe) then
      v_reasons := v_reasons || format('no trae %s %s de un paso: un auto que la reciba antes de instalarlo se lo saltea', r.package, r.step_live);
    end if;
  end loop;
  if cardinality(v_reasons) > 0 and not coalesce(p_confirm, false) then
    raise exception 'Confirmación necesaria: %.', array_to_string(v_reasons, '; ');
  end if;
end;
$$;

revoke execute on function public.car_manifest_after(text) from public, anon, authenticated;
revoke execute on function public.car_release_chain(bigint) from public, anon, authenticated;
revoke execute on function public.car_release_content(bigint) from public, anon, authenticated;
revoke execute on function public.car_release_check(text, text, bigint, boolean) from public, anon, authenticated;

-- 4. Publish -------------------------------------------------------------------------------------------------------------------

-- The 6-argument function goes (two overloads would be ambiguous); calls without p_after / p_confirm still work.
drop function if exists public.admin_publish_car_release(text, text, text, text, text, smallint);
drop function if exists public.admin_publish_car_release(text, text, text, text, text, smallint, bigint, boolean);

create function public.admin_publish_car_release(
  p_channel text, p_manifest text, p_signature text, p_download_base text, p_note text default null,
  p_cap smallint default null, p_after bigint default null, p_confirm boolean default false)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.is_car_release_publisher(auth.uid()) then
    raise exception 'solo el responsable de las versiones puede publicar';
  end if;
  if p_cap is not null and (p_cap < 0 or p_cap > 100) then
    raise exception 'porcentaje inválido';
  end if;
  lock table public.car_releases in share row exclusive mode;        -- the checks hold until the row is in
  perform public.car_release_check(p_channel, p_manifest, p_after, p_confirm);
  v_id := public.admin0059_publish_car_release(p_channel, p_manifest, p_signature, p_download_base, p_note);
  update public.car_releases set rollout_cap = p_cap, after_serial = p_after where id = v_id;
  return v_id;
end;
$$;

revoke execute on function public.admin_publish_car_release(text, text, text, text, text, smallint, bigint, boolean) from public, anon;
grant execute on function public.admin_publish_car_release(text, text, text, text, text, smallint, bigint, boolean) to authenticated;

-- An expiring release that a chain still needs tells the release publishers, so a chain never strands cars silently: called by
-- update_check (the cars ask every few hours), at most one notification per release per week.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring'));

create or replace function public.car_notify_expiring_chains()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  r record;
begin
  -- the releases of a live step's chain that expire within 30 days, unless a later fully contained release replaces the step, or
  -- a later kill switch that all its cars see stopped it (the step is then offered to none)
  for r in
    select distinct k.serial, k.expires_at
      from public.car_releases s
     cross join lateral public.car_release_chain(s.serial) k
     where s.after_serial is not null and s.expires_at > now()
       and not public.car_release_withdrawn(s.serial)
       and not exists (select 1 from public.car_release_chain(s.serial) w where public.car_release_withdrawn(w.serial))
       and not exists (select 1 from public.car_releases x
                        where x.is_kill and x.serial > s.serial and x.expires_at > now()
                          and (s.channel = 'beta' or x.channel = 'stable'))
       and k.expires_at < now() + interval '30 days'
       and not exists (select 1 from public.car_releases f
                        where f.serial > s.serial and f.after_serial is null and not f.is_kill and f.expires_at > now()
                          and not public.car_release_withdrawn(f.serial) and (s.channel = 'beta' or f.channel = 'stable'))
  loop
    insert into public.notifications (user_id, kind, title)
    select p.user_id, 'car_chain_expiring',
           left(format('La versión %s del auto %s el %s y hay pasos que la necesitan: publicá una versión completa (serial %s)',
                       r.serial, case when r.expires_at <= now() then 'venció' else 'vence' end,
                       to_char(r.expires_at at time zone 'America/Montevideo', 'DD/MM'), r.serial), 200)
      from public.car_release_publishers p
     where public.is_active_moderator(p.user_id)
       and not exists (select 1 from public.notifications n
                        where n.user_id = p.user_id and n.kind = 'car_chain_expiring'
                          and n.title like '%(serial ' || r.serial || ')' and n.created_at > now() - interval '7 days');
  end loop;
end;
$$;

revoke execute on function public.car_notify_expiring_chains() from public, anon, authenticated;

-- 5. update_check ----------------------------------------------------------------------------------------------------------------

-- As 0088, and: records applied / accepts_after, adds "after_serial". Every car gets the newest 5 fully contained releases
-- (kill switches among them), exactly as before steps; a car whose report says it takes them (format "after" AND the release
-- it applied) also gets the steps after that release and after the newest kill switch, at most 50, oldest first (it installs
-- them one at a time, so the oldest ones are the ones it needs). The Edge Function chooses.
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
  v_steps boolean;
  v_applied bigint;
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
  v_steps := coalesce(jsonb_typeof(p_report -> 'formats') = 'array' and (p_report -> 'formats') ? 'after', false);
  if jsonb_typeof(p_report -> 'applied') = 'number' and p_report ->> 'applied' ~ '^[0-9]{1,18}$' then
    v_applied := (p_report ->> 'applied')::bigint;
  end if;

  if jsonb_typeof(p_report -> 'installed') = 'object' then
    for v_k, v_v in select key, value from jsonb_each(p_report -> 'installed') limit 32 loop
      if v_k ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(v_k) <= 128 and jsonb_typeof(v_v) = 'number' then
        v_installed := v_installed || jsonb_build_object(v_k, v_v);
      end if;
    end loop;
  end if;

  insert into public.car_update_status as s
    (vehicle_id, device_id, channel, firmware, installed, phase, last_line, serial, applied, accepts_after, checked_at, updated_at)
  values
    (g.accepted_vehicle, p_device_id, case when v_beta then 'beta' else 'stable' end,
     left(nullif(p_report ->> 'firmware', ''), 64), v_installed,
     case when p_report ->> 'phase' in ('IDLE', 'STAGING', 'STAGED', 'APPLYING', 'TRIAL', 'ROLLING_BACK') then p_report ->> 'phase' end,
     left(nullif(p_report ->> 'last', ''), 300),
     case when jsonb_typeof(p_report -> 'serial') = 'number' then (p_report ->> 'serial')::bigint end,
     v_applied, v_steps, now(), now())
  on conflict (vehicle_id) do update
     set device_id = excluded.device_id, channel = excluded.channel, firmware = excluded.firmware,
         installed = excluded.installed, phase = coalesce(excluded.phase, s.phase),
         last_line = coalesce(excluded.last_line, s.last_line), serial = coalesce(excluded.serial, s.serial),
         applied = excluded.applied, accepts_after = excluded.accepts_after,
         checked_at = now(), updated_at = now();

  begin
    perform public.car_notify_expiring_chains();
  exception when others then
    null;                                                          -- a notification problem never blocks the check
  end;

  with live as (
    select c.serial, c.channel, c.manifest, c.signature, c.download_base, c.is_kill,
           least(c.rollout_percent, coalesce(c.rollout_cap, 100)) as percent, c.rollout_salt as salt, c.after_serial
      from public.car_releases c
     where c.expires_at > now() and (c.channel = 'stable' or v_beta)
       and not public.car_release_withdrawn(c.serial)),
  contained as (
    select * from live l where l.after_serial is null order by l.serial desc limit 5),
  steps as (
    select * from live l
     where v_steps and v_applied is not null and l.after_serial is not null
       and l.serial > greatest(v_applied, (select max(k.serial) from live k where k.is_kill))
       and not exists (select 1 from public.car_release_chain(l.serial) k where public.car_release_withdrawn(k.serial))
     order by l.serial limit 50)
  select coalesce(jsonb_agg(r order by r.serial desc), '[]'::jsonb) into v_out
    from (select * from contained union all select * from steps) r;

  return jsonb_build_object('ok', true, 'beta', v_beta, 'releases', v_out);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

revoke execute on function public.car_update_check(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.car_update_check(uuid, bigint, jsonb) to service_role;

-- 6. Moderator view of the cars: the applied release and whether the car takes steps --------------------------------------------

drop function if exists public.admin_list_car_updates();              -- the return type gains two columns

create function public.admin_list_car_updates()
returns table (vehicle_id uuid, members text, beta boolean, channel text, firmware text, installed jsonb, phase text,
               last_line text, serial bigint, offered_serial bigint, checked_at timestamptz, reported_at timestamptz,
               applied bigint, accepts_after boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_active_moderator(auth.uid()) then
    raise exception 'not a moderator';
  end if;
  return query
    select d.vehicle_id,
           (select string_agg(coalesce(p.display_name, '?'), ', ' order by p.display_name)
              from public.vehicle_members m left join public.profiles p on p.id = m.user_id
             where m.vehicle_id = d.vehicle_id),
           exists (select 1 from public.car_update_beta b where b.vehicle_id = d.vehicle_id),
           s.channel, s.firmware, coalesce(s.installed, '{}'::jsonb), s.phase, s.last_line, s.serial, s.offered_serial,
           s.checked_at, s.reported_at, s.applied, coalesce(s.accepts_after, false)
      from (select distinct cd.vehicle_id from public.car_devices cd where cd.revoked_at is null) d
      left join public.car_update_status s on s.vehicle_id = d.vehicle_id
     order by s.checked_at desc nulls last;
end;
$$;

revoke execute on function public.admin_list_car_updates() from public, anon;
grant execute on function public.admin_list_car_updates() to authenticated;

-- 7. What members and the public see ---------------------------------------------------------------------------------------------

-- "Estado del auto": Google notices come from the newest FULLY CONTAINED release (a step carries none).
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
     and c.after_serial is null and not public.car_release_withdrawn(c.serial)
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
