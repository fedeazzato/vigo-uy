-- Bóveda: a connected screen asks for the owner's saved privacy keys, the owner's browser answers, the screen collects the answer
-- once (specs/vault-restore.md, #175). Step 3 of fedeazzato/vigo-hack#336; follows 0092 (keys are kept) and 0093 (find the key).
--
--   screen ── restore_request (id, one-time public key, tag under the code on its screen) ──▶ row 'pending' (10 minutes)
--   owner's browser: finds the request the code makes, checks the tag, opens the vault, seals the keys for THAT request,
--                    answer_car_vault_restore ──▶ row 'answered' (the sealed answer is stored here, and only here)
--   screen ── restore_poll (the 'poll' budget) ──▶ gets the answer while it is 'answered'
--   screen ── restore_done ──▶ row 'done', the answer wiped, a notice for the owner
--
-- What the database holds is only what the screen and the browser already exchange in the open: ids, a public key, HMAC tags and
-- a ciphertext only the screen's one-time private key and the on-screen code can open. The code is never stored. The sealed answer
-- exists only while the state is 'answered': a constraint says so, and a trigger wipes it by whatever way a request ends.
--
-- The functions below read the vault tables only to ask whether a saved key or a waiting sending exists (car_vault_restore_request):
-- the narrow exception granted on 2026-12-01 (CLAUDE.md «Bóveda»), listed in src/test/vaultAccess.ts. The table itself holds the
-- sealed answer, so it is also named in the test (TRANSIT_TABLES) and has its own checks (src/vaultRestoreMigration.test.ts).
--
-- Apply with `npx supabase db push`, then run `npm run gen:types`, deploy car-device and only then the site (the car release
-- last). Owner steps and the way back: specs/vault-restore.md.

-- 1. The requests -----------------------------------------------------------------------------------------------------------

create table public.vault_restore_requests (
  -- Chosen by the screen (random UUID).
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null references public.car_devices (id) on delete cascade,
  -- The screen's one-time ECDH P-256 public key (SPKI base64) and the HMAC-SHA-256 of it (and of the request) under the code
  -- the screen shows: the browser checks the tag before it seals anything.
  car_epk text not null check (public.is_p256_spki(car_epk)),
  tag text not null check (tag ~ '^[A-Za-z0-9+/]{43}=$'),
  state text not null default 'pending'
    check (state in ('pending', 'answered', 'done', 'failed', 'cancelled', 'rejected', 'expired')),
  -- The answer, sealed for this request: present only while state = 'answered'.
  epk text check (epk is null or public.is_p256_spki(epk)),
  iv text check (iv ~ '^[A-Za-z0-9+/]{16}$'),
  ciphertext text check (
    ciphertext ~ '^[A-Za-z0-9+/]+={0,2}$'
    and char_length(ciphertext) between 24 and 1400
    and char_length(ciphertext) % 4 = 0
  ),
  -- What the screen reported when it finished.
  result text check (result in ('ok', 'cannot_open', 'bad_words', 'save_failed', 'cancelled')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz,
  finished_at timestamptz,
  constraint vault_restore_answer_only_while_answered check (
    case when state = 'answered'
      then epk is not null and iv is not null and ciphertext is not null and answered_at is not null
      else epk is null and iv is null and ciphertext is null
    end
  )
);

comment on table public.vault_restore_requests is
  'Bóveda: a car screen asks for the owner''s saved privacy keys; the owner''s browser answers with a ciphertext sealed for that one request (kept only while answered, then wiped). Own rows readable without the answer, written only through functions. specs/vault-restore.md';

-- One open request per screen; the screen's new one cancels the previous (car_vault_restore_request).
create unique index vault_restore_one_open_per_device
  on public.vault_restore_requests (device_id) where state in ('pending', 'answered');
create index vault_restore_user_time_idx on public.vault_restore_requests (user_id, created_at desc);
create index vault_restore_open_expiry_idx
  on public.vault_restore_requests (expires_at) where state in ('pending', 'answered');

alter table public.vault_restore_requests enable row level security;
revoke all on public.vault_restore_requests from anon, authenticated;
-- The page never needs the answer back, so epk / iv / ciphertext are not granted.
grant select (id, user_id, device_id, car_epk, tag, state, result, created_at, expires_at, answered_at, finished_at)
  on public.vault_restore_requests to authenticated;
create policy "owners can select their restore requests"
  on public.vault_restore_requests for select to authenticated using (user_id = auth.uid());

-- The answer lives only while it is 'answered': whatever the function that ends a request forgets, the row is cleaned here.
create function public.vault_restore_wipe_answer()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.state <> 'answered' then
    new.epk := null;
    new.iv := null;
    new.ciphertext := null;
  end if;
  return new;
end;
$$;

create trigger vault_restore_10_wipe_answer
  before update on public.vault_restore_requests
  for each row execute function public.vault_restore_wipe_answer();

-- An answer is a vault write: the same 20 a day as items, passkeys and the inbox key (0046). Triggers of one event fire in name
-- order, so the wipe runs first.
create trigger vault_restore_20_write_limit
  before update on public.vault_restore_requests
  for each row when (old.state = 'pending' and new.state = 'answered')
  execute function public.enforce_vault_write_limit();

revoke execute on function public.vault_restore_wipe_answer() from public, anon, authenticated, service_role;

-- 2. The owner's notice -----------------------------------------------------------------------------------------------------

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('station_failure', 'comment', 'reaction', 'vehicle_trip', 'vehicle_service', 'car_rollback', 'car_charge_draft',
                  'car_beta_request', 'car_beta', 'car_guest_mode', 'car_chain_expiring', 'car_vault_restore'));

-- 3. Internal: expire what ran out ------------------------------------------------------------------------------------------

-- Expiry wipes the answer too (the trigger above). Called by the car functions, never by a client.
create function public.vault_restore_sweep()
returns void
language sql
volatile
security definer
set search_path = public
as $$
  update public.vault_restore_requests
     set state = 'expired', finished_at = now()
   where state in ('pending', 'answered') and expires_at <= now();
$$;

revoke execute on function public.vault_restore_sweep() from public, anon, authenticated, service_role;

-- 4. Car side (service role only, after car-device verified the signature) --------------------------------------------------

create function public.car_vault_restore_request(
  p_device_id uuid,
  p_ts bigint,
  p_request_id uuid,
  p_car_epk text,
  p_tag text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  ttl constant interval := interval '10 minutes';
  max_per_device constant integer := 6;    -- requests per screen in 24 hours
  max_per_user constant integer := 10;     -- requests per owner in 24 hours
  g record;
  v_user uuid;
  v_row public.vault_restore_requests;
  v_owner text;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_request_id is null or p_car_epk is null or not public.is_p256_spki(p_car_epk)
     or p_tag is null or p_tag !~ '^[A-Za-z0-9+/]{43}=$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_user := public.car_vault_recipient(p_device_id);
  if v_user is null then
    return jsonb_build_object('error', 'no_owner');
  end if;
  perform pg_advisory_xact_lock(hashtext('vault_restore'), hashtext(v_user::text));
  perform public.vault_restore_sweep();
  -- A request is of no use after its minutes; a month is kept for the owner's history and the daily limits.
  delete from public.vault_restore_requests r where r.created_at < now() - interval '30 days';
  select p.display_name into v_owner from public.profiles p where p.id = v_user;

  select * into v_row from public.vault_restore_requests r where r.id = p_request_id;
  if v_row.id is not null then
    -- The same request sent again after a lost reply (it may have been answered meanwhile).
    if v_row.device_id = p_device_id and v_row.user_id = v_user and v_row.car_epk = p_car_epk
       and v_row.tag = p_tag and v_row.state in ('pending', 'answered') then
      return jsonb_build_object('user_id', v_user, 'owner', v_owner,
        'expires_in', greatest(0, floor(extract(epoch from (v_row.expires_at - now()))))::integer);
    end if;
    return jsonb_build_object('error', 'bad_request');
  end if;

  -- Nothing to bring back: no saved key and no sending that can still be opened (the same rule as 0093's «waiting»).
  if not exists (select 1 from public.vault_items i where i.user_id = v_user and i.kind = 'dashcam_recovery')
     and not exists (select 1 from public.vault_inbox x
                     join public.vault_inbox_keys k on k.user_id = x.user_id and k.key_id = x.key_id
                     where x.user_id = v_user and x.kind = 'dashcam_recovery') then
    return jsonb_build_object('error', 'no_secret');
  end if;

  if (select count(*) from public.vault_restore_requests r
      where r.device_id = p_device_id and r.created_at > now() - interval '1 day') >= max_per_device
     or (select count(*) from public.vault_restore_requests r
         where r.user_id = v_user and r.created_at > now() - interval '1 day') >= max_per_user then
    return jsonb_build_object('error', 'restore_limit');
  end if;

  -- One open request per screen: a new one cancels the earlier one.
  update public.vault_restore_requests
     set state = 'cancelled', finished_at = now()
   where device_id = p_device_id and state in ('pending', 'answered');
  insert into public.vault_restore_requests (id, user_id, device_id, car_epk, tag, expires_at)
  values (p_request_id, v_user, p_device_id, p_car_epk, p_tag, now() + ttl);

  return jsonb_build_object('user_id', v_user, 'owner', v_owner, 'expires_in', extract(epoch from ttl)::integer);
end;
$$;

create function public.car_vault_restore_poll(p_device_id uuid, p_ts bigint, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_state text;
  v_expires timestamptz;
  v_user uuid;
  v_epk text;
  v_iv text;
  v_ct text;
  v_left integer;
begin
  -- The 'poll' budget (600 an hour, 0052), so waiting does not use up the 120 of the other calls.
  select * into g from public.car_device_accept(p_device_id, p_ts, 'poll');
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_request_id is null then
    return jsonb_build_object('error', 'bad_request');
  end if;
  perform public.vault_restore_sweep();
  select r.state, r.expires_at, r.user_id, r.epk, r.iv, r.ciphertext
    into v_state, v_expires, v_user, v_epk, v_iv, v_ct
    from public.vault_restore_requests r
    where r.id = p_request_id and r.device_id = p_device_id;
  if v_state is null then
    return jsonb_build_object('error', 'no_request');
  end if;
  if v_user is distinct from public.car_vault_recipient(p_device_id) then
    return jsonb_build_object('error', 'no_owner');
  end if;
  v_left := greatest(0, floor(extract(epoch from (v_expires - now()))))::integer;
  -- The answer leaves the database only here, only to the screen that asked, only while it is 'answered'.
  if v_state = 'answered' then
    return jsonb_build_object('state', v_state, 'expires_in', v_left, 'epk', v_epk, 'iv', v_iv, 'ciphertext', v_ct);
  end if;
  return jsonb_build_object('state', v_state, 'expires_in', v_left);
end;
$$;

create function public.car_vault_restore_finish(p_device_id uuid, p_ts bigint, p_request_id uuid, p_result text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_row public.vault_restore_requests;
  v_name text;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_request_id is null or p_result is null
     or p_result not in ('ok', 'cannot_open', 'bad_words', 'save_failed', 'cancelled') then
    return jsonb_build_object('error', 'bad_request');
  end if;
  select * into v_row from public.vault_restore_requests r
  where r.id = p_request_id and r.device_id = p_device_id for update;
  if v_row.id is null then
    return jsonb_build_object('error', 'no_request');
  end if;
  if v_row.result = p_result then
    return jsonb_build_object('ok', true);                 -- repeated after a lost reply
  end if;
  -- 'cancelled' closes any open request; the other results only one that was answered. An expired row also accepts 'ok': the
  -- answer was collected in time and the confirmation arrived late.
  if not ((p_result = 'cancelled' and v_row.state in ('pending', 'answered'))
          or (p_result <> 'cancelled' and v_row.state = 'answered')
          or (p_result = 'ok' and v_row.state = 'expired' and v_row.answered_at is not null)) then
    return jsonb_build_object('error', 'no_request');
  end if;
  update public.vault_restore_requests
     set state = case p_result when 'ok' then 'done' when 'cancelled' then 'cancelled' else 'failed' end,
         result = p_result, finished_at = now()
   where id = v_row.id;
  if p_result = 'ok' then
    select d.name into v_name from public.car_devices d where d.id = p_device_id;
    insert into public.notifications (user_id, kind, title)
    values (v_row.user_id, 'car_vault_restore',
            left('La pantalla «' || coalesce(v_name, 'del auto') || '» recibió tu clave de privacidad. Si no fuiste vos, desconectala.', 200));
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 5. Web side (the signed-in owner) -----------------------------------------------------------------------------------------

-- Only the account that connected the screen (car_vault_recipient) can answer, and only a request that is still pending.
create function public.answer_car_vault_restore(p_request_id uuid, p_epk text, p_iv text, p_ciphertext text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.vault_restore_requests;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  select * into v_row from public.vault_restore_requests r
  where r.id = p_request_id and r.user_id = auth.uid() for update;
  if v_row.id is null or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'Ese pedido ya no está disponible. Pedí la clave de nuevo en el auto.';
  end if;
  if not exists (select 1 from public.car_devices d where d.id = v_row.device_id and d.revoked_at is null)
     or public.car_vault_recipient(v_row.device_id) is distinct from auth.uid() then
    raise exception 'Esa pantalla ya no está conectada a tu cuenta.';
  end if;
  if p_epk is null or not public.is_p256_spki(p_epk) or p_iv is null or p_iv !~ '^[A-Za-z0-9+/]{16}$'
     or p_ciphertext is null or p_ciphertext !~ '^[A-Za-z0-9+/]+={0,2}$'
     or char_length(p_ciphertext) not between 24 and 1400 or char_length(p_ciphertext) % 4 <> 0 then
    raise exception 'No se pudo enviar la respuesta. Pedí la clave de nuevo en el auto.';
  end if;
  update public.vault_restore_requests
     set state = 'answered', epk = p_epk, iv = p_iv, ciphertext = p_ciphertext, answered_at = now(),
         expires_at = greatest(expires_at, now() + interval '3 minutes')
   where id = v_row.id;
end;
$$;

-- «No fui yo»: no passkey needed, nothing is sent.
create function public.reject_car_vault_restore(p_request_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  update public.vault_restore_requests
     set state = 'rejected', finished_at = now()
   where id = p_request_id and user_id = auth.uid() and state in ('pending', 'answered');
end;
$$;

revoke execute on function public.car_vault_restore_request(uuid, bigint, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.car_vault_restore_poll(uuid, bigint, uuid) from public, anon, authenticated;
revoke execute on function public.car_vault_restore_finish(uuid, bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.car_vault_restore_request(uuid, bigint, uuid, text, text) to service_role;
grant execute on function public.car_vault_restore_poll(uuid, bigint, uuid) to service_role;
grant execute on function public.car_vault_restore_finish(uuid, bigint, uuid, text) to service_role;
revoke execute on function public.answer_car_vault_restore(uuid, text, text, text) from public, anon;
revoke execute on function public.reject_car_vault_restore(uuid) from public, anon;
grant execute on function public.answer_car_vault_restore(uuid, text, text, text) to authenticated;
grant execute on function public.reject_car_vault_restore(uuid) to authenticated;
