-- Signed data manifests for the cars (specs/car-data-manifests.md; car side: vigo-hack updater/DATA_FILES_STUDY.md, W6 of #524).
-- NOT APPLIED YET: needs the owner's explicit OK for `npx supabase db push` (and for deploying car-device).
--
-- Besides the APK release list (car_releases) WikiVigo now keeps a second, independent list: DATA manifests, the signed text whose
-- first line is "vigo-data 1". A car asks for one only when its update_check says it understands the format ("data" in
-- "formats"); every other car never sees one, and the APK flow is untouched: nothing of 0059, 0072, 0080, 0084-0088, 0091 is
-- replaced here, no existing table gains a column, car_update_check is not changed (the Edge Function calls car_data_candidates
-- next to it, only for a car that asks).
--
-- As for releases, the server never signs and cannot make a car install anything the maintainer did not sign: the moderator page
-- checks the signature in the browser, the car checks it again with its compiled-in keys (the real boundary). SQL checks the
-- structure of the header, the serial rule and the expiry. What a data manifest may CHANGE on a car is decided by the car, not by
-- anything stored here; the kit names in the text are opaque to the server.
--
-- A data manifest has its own serial series (not the APK serial), always lists the complete current set (no steps), may carry
-- "kill 1" (the way off: the car restores what it had), and is stable or beta like a release.
--
-- Anon surface added: none. Needs 0080 (is_car_release_publisher). Apply with `npx supabase db push`, deploy car-device, then
-- `npm run gen:types`.

-- 1. Tables ---------------------------------------------------------------------------------------------------------------------

create table if not exists public.car_data_manifests (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('stable', 'beta')),
  serial bigint not null unique check (serial > 0),
  manifest text not null check (octet_length(manifest) <= 65536
                                and left(manifest, 12) = E'vigo-data 1\n'
                                and right(manifest, 4) = E'end\n'),
  signature text not null check (signature ~ '^[A-Za-z0-9+/]{60,200}={0,2}$'),
  -- read from the signed text at publish (display + selection; the car re-parses the signed bytes)
  is_kill boolean not null,
  rollout_percent smallint not null check (rollout_percent between 0 and 100),
  rollout_salt text not null check (rollout_salt ~ '^[A-Za-z0-9._+-]{1,64}$'),
  expires_at timestamptz not null,
  note text check (char_length(note) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users (id) on delete set null
);

create index if not exists car_data_manifests_channel_serial_idx on public.car_data_manifests (channel, serial desc);

comment on table public.car_data_manifests is
  'Signed car data manifests, header "vigo-data 1" (specs/car-data-manifests.md). Inserted only by admin_publish_car_data.';
comment on column public.car_data_manifests.withdrawn_at is
  'Withdrawn: offered to no car. Set only by admin_withdraw_car_data; never cleared.';

alter table public.car_data_manifests enable row level security;
revoke all on public.car_data_manifests from anon, authenticated;
grant select on public.car_data_manifests to authenticated;

create policy "moderators read car data manifests"
  on public.car_data_manifests for select to authenticated
  using (public.is_active_moderator(auth.uid()));

-- The last time a car asked for data (its update_check carried "data" in "formats"): only to count the cars that understand it.
-- Written by car_data_candidates; read by admin_car_data_counts. No client policy.
create table if not exists public.car_data_status (
  vehicle_id uuid primary key references public.vehicles (id) on delete cascade,
  checked_at timestamptz not null default now()
);

alter table public.car_data_status enable row level security;
revoke all on public.car_data_status from public, anon, authenticated;

-- 2. Reading the signed text ----------------------------------------------------------------------------------------------------

-- The header of a data manifest, read strictly (the car refuses what this refuses, and more: it also checks the kit table, which
-- only the car has). Raises, in Spanish for the moderator, on anything that is not a well-formed data manifest.
create or replace function public.car_data_manifest_header(p_manifest text)
returns table (serial bigint, issued bigint, expires bigint, is_kill boolean, rollout_percent int, rollout_salt text,
               kits int, files int)
language plpgsql
immutable
set search_path = public
as $$
declare
  v_lines text[];
  v_n int;
  i int;
  l text;
  f text[];
  v_seen text[] := '{}';
  v_in_kit boolean := false;
  v_kit_files int := 0;
begin
  if p_manifest is null or left(p_manifest, 12) <> E'vigo-data 1\n' or right(p_manifest, 4) <> E'end\n' then
    raise exception 'manifiesto de datos inválido: tiene que empezar con "vigo-data 1" y terminar con una línea "end"';
  end if;
  if octet_length(p_manifest) > 65536 then
    raise exception 'manifiesto de datos inválido: supera 64 KB';
  end if;
  if p_manifest ~ E'[^\\n -~]' then
    raise exception 'manifiesto de datos inválido: solo texto ASCII con saltos de línea LF';
  end if;
  v_lines := string_to_array(p_manifest, E'\n');         -- header, records, "end", and an empty element after the last LF
  v_n := array_length(v_lines, 1);
  kits := 0;
  files := 0;
  for i in 2 .. v_n - 1 loop
    l := v_lines[i];
    if char_length(l) > 1024 then
      raise exception 'manifiesto de datos inválido: línea demasiado larga';
    end if;
    f := string_to_array(l, ' ');
    if f[1] in ('serial', 'issued', 'expires', 'kill', 'rollout', 'source') then
      if f[1] = any (v_seen) then
        raise exception 'manifiesto de datos inválido: la línea "%" está repetida', f[1];
      end if;
      v_seen := v_seen || f[1];
    end if;
    case f[1]
      when 'serial' then
        if array_length(f, 1) <> 2 or f[2] !~ '^[0-9]{1,18}$' then raise exception 'manifiesto de datos inválido: la línea "serial"'; end if;
        serial := f[2]::bigint;
      when 'issued' then
        if array_length(f, 1) <> 2 or f[2] !~ '^[0-9]{1,18}$' then raise exception 'manifiesto de datos inválido: la línea "issued"'; end if;
        issued := f[2]::bigint;
      when 'expires' then
        if array_length(f, 1) <> 2 or f[2] !~ '^[0-9]{1,18}$' then raise exception 'manifiesto de datos inválido: la línea "expires"'; end if;
        expires := f[2]::bigint;
      when 'kill' then
        if array_length(f, 1) <> 2 or f[2] not in ('0', '1') then raise exception 'manifiesto de datos inválido: la línea "kill"'; end if;
        is_kill := f[2] = '1';
      when 'rollout' then
        if array_length(f, 1) <> 3 or f[2] !~ '^[0-9]{1,3}$' or f[2]::int > 100 or f[3] !~ '^[A-Za-z0-9._+-]{1,64}$' then
          raise exception 'manifiesto de datos inválido: la línea "rollout"';
        end if;
        rollout_percent := f[2]::int;
        rollout_salt := f[3];
      when 'firmware' then
        if array_length(f, 1) <> 2 or f[2] !~ '^[A-Za-z0-9._+-]{1,64}$' then raise exception 'manifiesto de datos inválido: la línea "firmware"'; end if;
      when 'source' then
        if array_length(f, 1) <> 2
           or f[2] !~ '^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+/releases/download/[A-Za-z0-9_.+-]+/$'
           or position('..' in f[2]) > 0 then
          raise exception 'manifiesto de datos inválido: la línea "source" tiene que ser una carpeta de descarga de GitHub Releases';
        end if;
      when 'kit' then
        if array_length(f, 1) <> 3 or f[2] !~ '^[a-z][a-z0-9-]{0,31}$' or f[3] !~ '^[0-9]{1,6}$' or f[3]::int < 1 then
          raise exception 'manifiesto de datos inválido: la línea "kit"';
        end if;
        if v_in_kit and v_kit_files = 0 then
          raise exception 'manifiesto de datos inválido: un kit sin archivos';
        end if;
        v_in_kit := true;
        v_kit_files := 0;
        kits := kits + 1;
      when 'file' then
        if not v_in_kit then raise exception 'manifiesto de datos inválido: una línea "file" antes de un "kit"'; end if;
        if array_length(f, 1) < 7 or exists (select 1 from unnest(f) x where x = '') then
          raise exception 'manifiesto de datos inválido: la línea "file"';
        end if;
        v_kit_files := v_kit_files + 1;
        files := files + 1;
      when 'end' then
        if array_length(f, 1) <> 1 or i <> v_n - 1 then raise exception 'manifiesto de datos inválido: "end" solo va al final'; end if;
      else
        raise exception 'manifiesto de datos inválido: línea desconocida "%"', left(l, 40);
    end case;
  end loop;
  if v_lines[v_n - 1] <> 'end' or v_lines[v_n] <> '' then
    raise exception 'manifiesto de datos inválido: tiene que terminar con una línea "end" y un salto de línea';
  end if;
  if serial is null or issued is null or expires is null or is_kill is null or rollout_percent is null then
    raise exception 'manifiesto de datos inválido: faltan serial, issued, expires, kill o rollout';
  end if;
  if serial < 1 then raise exception 'manifiesto de datos inválido: el serial tiene que ser mayor que 0'; end if;
  if expires <= issued then raise exception 'manifiesto de datos inválido: vence antes de emitirse'; end if;
  if kits < 1 or files < 1 or v_kit_files = 0 then
    raise exception 'manifiesto de datos inválido: tiene que traer al menos un kit con archivos';
  end if;
  return next;
end;
$$;

revoke execute on function public.car_data_manifest_header(text) from public, anon, authenticated;

-- 3. Publish and withdraw (only the release publisher, 0080) ----------------------------------------------------------------------

-- Publishes a signed data manifest (the page verified the signature in the browser; the car verifies again). Refuses a serial that is
-- not above every published data serial, an expired manifest, a malformed one. A kill manifest is published the same way: it is
-- never held back. Returns the new row id.
create or replace function public.admin_publish_car_data(
  p_channel text, p_manifest text, p_signature text, p_note text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  h record;
  v_id uuid;
begin
  if not public.is_car_release_publisher(auth.uid()) then
    raise exception 'solo el responsable de las versiones puede publicar';
  end if;
  if p_channel not in ('stable', 'beta') then
    raise exception 'canal inválido';
  end if;
  -- a withdrawal (an update of this table) cannot slip in between the checks and the insert; reading is not blocked
  lock table public.car_data_manifests in share row exclusive mode;
  select * into h from public.car_data_manifest_header(p_manifest);
  if h.expires <= extract(epoch from now()) then
    raise exception 'manifiesto vencido';
  end if;
  if exists (select 1 from public.car_data_manifests m where m.serial >= h.serial) then
    raise exception 'el serial % no es mayor que el último manifiesto de datos publicado', h.serial;
  end if;
  insert into public.car_data_manifests
    (channel, serial, manifest, signature, is_kill, rollout_percent, rollout_salt, expires_at, note, created_by)
  values
    (p_channel, h.serial, p_manifest, p_signature, h.is_kill, h.rollout_percent, h.rollout_salt, to_timestamp(h.expires),
     nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.admin_publish_car_data(text, text, text, text) from public, anon;
grant execute on function public.admin_publish_car_data(text, text, text, text) to authenticated;

-- Withdraws a data manifest: offered to no car, beta cars included. It stops offers only (a car that already took it keeps what it
-- applied: publish a newer manifest, or the kill manifest, to change that). One way: no undo. A kill manifest cannot be
-- withdrawn (that would bring back what it stopped: publish a newer manifest instead). Withdrawing again changes nothing.
create or replace function public.admin_withdraw_car_data(p_id uuid)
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
    raise exception 'solo el responsable de las versiones puede retirar un manifiesto de datos';
  end if;
  select m.is_kill into v_kill from public.car_data_manifests m where m.id = p_id;
  if not found then
    raise exception 'ese manifiesto de datos no existe';
  end if;
  if v_kill then
    raise exception 'un kill switch no se retira: para volver a aplicar datos, publicá un manifiesto más nuevo';
  end if;
  update public.car_data_manifests
     set withdrawn_at = now(), withdrawn_by = auth.uid()
   where id = p_id and withdrawn_at is null;
end;
$$;

revoke execute on function public.admin_withdraw_car_data(uuid) from public, anon;
grant execute on function public.admin_withdraw_car_data(uuid) to authenticated;

-- 4. What a car that asks sees ---------------------------------------------------------------------------------------------------

-- Called by the Edge Function right after car_update_check, only for a car whose request says "data" in "formats" (the same signed
-- call already passed car_device_accept, so no second guard: like car_update_offered, it needs the device not revoked). Records that
-- the car asked, and returns the newest 5 unexpired, not withdrawn data manifests of the channels this car may take (beta cars
-- take both), newest first, kill manifests among them. The Edge Function picks the first whose rollout includes the car.
create or replace function public.car_data_candidates(p_device_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_vehicle uuid;
  v_beta boolean;
  v_out jsonb;
begin
  select cd.vehicle_id into v_vehicle from public.car_devices cd where cd.id = p_device_id and cd.revoked_at is null;
  if v_vehicle is null then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_beta := exists (select 1 from public.car_update_beta b where b.vehicle_id = v_vehicle);

  insert into public.car_data_status as s (vehicle_id, checked_at) values (v_vehicle, now())
  on conflict (vehicle_id) do update set checked_at = now();

  select coalesce(jsonb_agg(r order by r.serial desc), '[]'::jsonb) into v_out
    from (select m.serial, m.channel, m.manifest, m.signature, m.is_kill,
                 m.rollout_percent as percent, m.rollout_salt as salt
            from public.car_data_manifests m
           where m.expires_at > now() and (m.channel = 'stable' or v_beta) and m.withdrawn_at is null
           order by m.serial desc
           limit 5) r;

  return jsonb_build_object('ok', true, 'beta', v_beta, 'data', v_out);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

revoke execute on function public.car_data_candidates(uuid) from public, anon, authenticated;
grant execute on function public.car_data_candidates(uuid) to service_role;

-- 5. Moderator count of the cars that understand data ----------------------------------------------------------------------------

-- Every linked car (an active device) and how many of them asked for data on their latest update check: "with" = the latest check
-- of the car carried "data" (the data call follows the check within a moment; a car that stopped saying it falls out at its next
-- check). Cars that never checked count as without. Moderators only.
create or replace function public.admin_car_data_counts()
returns table (cars integer, with_data integer)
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
    select count(*)::integer,
           (count(*) filter (where ds.checked_at is not null and s.checked_at is not null
                                   and ds.checked_at >= s.checked_at - interval '1 minute'))::integer
      from (select distinct cd.vehicle_id from public.car_devices cd where cd.revoked_at is null) d
      left join public.car_update_status s on s.vehicle_id = d.vehicle_id
      left join public.car_data_status ds on ds.vehicle_id = d.vehicle_id;
end;
$$;

revoke execute on function public.admin_car_data_counts() from public, anon;
grant execute on function public.admin_car_data_counts() to authenticated;
