-- Bóveda: what the account holds, and the owner's confirmation of the inbox key (specs/vault-find-key.md, #41).
--
-- Before a connected screen sends a dashcam key it now asks two things:
--   1. What does the account of the member who connected it hold? car_vault_key_status answers counts, a date and one state
--      per key reference. It is the NARROW EXCEPTION to the vault rule (CLAUDE.md, «Bóveda»): a SECURITY DEFINER read of the
--      vault tables that returns only counts, dates and facts about key hashes, never ciphertext, an IV or a key.
--      src/vaultAccess.test.ts enforces it.
--   2. Is the inbox public key the owner's? The screen shows a one-time code; the owner's browser, after the passkey, answers
--      with an HMAC under that code over the public key it derives from the private half (vault_inbox_confirms). The database
--      keeps the two tags and never the code. These functions read no vault table.
-- A sending may also carry its key's reference. Sendings stay append-only: none is replaced or deleted (0092).
--
-- It holds for the page and the car-device function deployed before it: car_vault_inbox_put still takes their seven arguments
-- (the eighth has a default), and they read neither the new column nor the new table.
--
-- Apply with `npx supabase db push`, then run `npm run gen:types`, deploy car-device and only then deploy the site. Owner
-- steps and the way back: specs/vault-find-key.md.

-- 1. A sending says which key it is ------------------------------------------------------------------------------------------

-- ref = the key reference of specs/vault-keys.md, as the screen computed it; '' = a car that sends none. The database cannot
-- check it against the ciphertext: it only helps to recognise a waiting sending. The page still compares the opened words.
alter table public.vault_inbox add column ref text not null default ''
  check (ref ~ '^([0-9a-f]{32})?$');

-- car_vault_inbox_put as in 0092, plus the reference. A new argument needs a new signature, so the old one is dropped; the
-- default keeps the seven-argument calls of the deployed Edge Function working.
drop function public.car_vault_inbox_put(uuid, bigint, text, uuid, text, text, text);

create function public.car_vault_inbox_put(
  p_device_id uuid,
  p_ts bigint,
  p_kind text,
  p_key_id uuid,
  p_epk text,
  p_iv text,
  p_ciphertext text,
  p_ref text default ''
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_waiting constant integer := 6;
  g record;
  v_user uuid;
  v_key uuid;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  v_user := public.car_vault_recipient(p_device_id);
  if v_user is null then
    return jsonb_build_object('error', 'no_inbox');
  end if;
  select k.key_id into v_key from public.vault_inbox_keys k where k.user_id = v_user;
  if v_key is null then
    return jsonb_build_object('error', 'no_inbox');
  end if;
  -- Encrypted to a rotated (old) key: the browser could not open it.
  if v_key <> p_key_id then
    return jsonb_build_object('error', 'stale_key');
  end if;
  -- Two screens of one owner cannot both take the last place.
  perform pg_advisory_xact_lock(hashtext('vault_inbox'), hashtext(v_user::text));
  -- Sendings to a rotated key cannot be opened any more: they are left for the owner to discard and hold no place.
  if (select count(*) from public.vault_inbox i
      where i.user_id = v_user and i.kind = p_kind and i.key_id = v_key) >= max_waiting then
    return jsonb_build_object('error', 'inbox_full');
  end if;
  insert into public.vault_inbox (user_id, device_id, kind, key_id, epk, iv, ciphertext, ref)
  values (v_user, p_device_id, p_kind, p_key_id, p_epk, p_iv, p_ciphertext, coalesce(p_ref, ''));
  return jsonb_build_object('ok', true);
end;
$$;

-- 2. What the account holds (the narrow exception) ---------------------------------------------------------------------------

-- Answered only for the account of the member who connected the screen (car_vault_recipient). From the vault tables it reads
-- user_id, kind, ref, key_id and updated_at, and nothing else; it answers counts, the newest save date (ms) and, for each
-- reference the screen asked about, 'saved', 'waiting', 'no' or 'unknown' (some stored key has no reference yet). The owner's
-- display name comes from profiles, so the screen can say whose account it looked at.
create function public.car_vault_key_status(p_device_id uuid, p_ts bigint, p_refs text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_user uuid;
  v_owner text;
  v_key uuid;
  v_saved integer;
  v_saved_unnamed integer;
  v_saved_at timestamptz;
  v_waiting integer;
  v_waiting_unnamed integer;
  v_states jsonb;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_refs is null or cardinality(p_refs) > 8
     or exists (select 1 from unnest(p_refs) u(r) where u.r is null or u.r !~ '^[0-9a-f]{32}$') then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_user := public.car_vault_recipient(p_device_id);
  if v_user is null then
    return jsonb_build_object('error', 'no_owner');
  end if;
  select p.display_name into v_owner from public.profiles p where p.id = v_user;
  select k.key_id into v_key from public.vault_inbox_keys k where k.user_id = v_user;

  select count(*), count(*) filter (where i.ref = ''), max(i.updated_at)
    into v_saved, v_saved_unnamed, v_saved_at
    from public.vault_items i
    where i.user_id = v_user and i.kind = 'dashcam_recovery';
  -- Only sendings to the current inbox key can still be opened.
  select count(*), count(*) filter (where x.ref = '')
    into v_waiting, v_waiting_unnamed
    from public.vault_inbox x
    where x.user_id = v_user and x.kind = 'dashcam_recovery' and x.key_id = v_key;

  select coalesce(jsonb_agg(
           case
             when exists (select 1 from public.vault_items i
                          where i.user_id = v_user and i.kind = 'dashcam_recovery' and i.ref = u.r) then 'saved'
             when exists (select 1 from public.vault_inbox x
                          where x.user_id = v_user and x.kind = 'dashcam_recovery' and x.key_id = v_key and x.ref = u.r)
               then 'waiting'
             when v_saved_unnamed + v_waiting_unnamed > 0 then 'unknown'
             else 'no'
           end order by u.n), '[]'::jsonb)
    into v_states
    from unnest(p_refs) with ordinality u(r, n);

  return jsonb_build_object(
    'owner', v_owner,
    'saved', v_saved,
    'saved_at', floor(extract(epoch from v_saved_at) * 1000)::bigint,
    'waiting', v_waiting,
    'refs', v_states
  );
end;
$$;

-- 3. The owner confirms the inbox key for a screen ---------------------------------------------------------------------------

create table public.vault_inbox_confirms (
  -- Chosen by the screen (random UUID).
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id uuid not null references public.car_devices (id) on delete cascade,
  -- HMAC-SHA-256 under the one-time code over the request id: the page finds the request a code belongs to.
  car_tag text not null check (car_tag ~ '^[A-Za-z0-9+/]{43}=$'),
  state text not null default 'pending' check (state in ('pending', 'answered', 'rejected', 'cancelled')),
  -- The answer: the inbox key the owner's browser vouches for and its HMAC under the code.
  key_id uuid,
  tag text check (tag ~ '^[A-Za-z0-9+/]{43}=$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answered_at timestamptz,
  constraint vault_inbox_confirm_answer_only_while_answered check (
    case when state = 'answered'
      then key_id is not null and tag is not null and answered_at is not null
      else key_id is null and tag is null and answered_at is null
    end
  )
);

comment on table public.vault_inbox_confirms is
  'Bóveda: a car asks the owner to confirm the inbox key (HMAC tags under a one-time code; never the code or a secret). Own rows readable, written only through functions. specs/vault-find-key.md';

create unique index vault_inbox_confirms_one_open_per_device
  on public.vault_inbox_confirms (device_id) where state in ('pending', 'answered');
create index vault_inbox_confirms_user_time_idx on public.vault_inbox_confirms (user_id, created_at desc);

alter table public.vault_inbox_confirms enable row level security;
revoke all on public.vault_inbox_confirms from anon, authenticated;
-- The page never needs the answer back, so key_id and tag are not granted.
grant select (id, user_id, device_id, car_tag, state, created_at, expires_at)
  on public.vault_inbox_confirms to authenticated;
create policy "owners can select their inbox confirmations"
  on public.vault_inbox_confirms for select to authenticated using (user_id = auth.uid());

-- Car side (service role only, after car-device verified the signature).
create function public.car_vault_confirm_request(p_device_id uuid, p_ts bigint, p_request_id uuid, p_car_tag text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  ttl constant interval := interval '10 minutes';
  max_per_day constant integer := 20;     -- requests per screen in 24 h
  g record;
  v_user uuid;
  v_row public.vault_inbox_confirms;
begin
  select * into g from public.car_device_accept(p_device_id, p_ts);
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  if p_request_id is null or p_car_tag is null or p_car_tag !~ '^[A-Za-z0-9+/]{43}=$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  v_user := public.car_vault_recipient(p_device_id);
  if v_user is null then
    return jsonb_build_object('error', 'no_owner');
  end if;
  perform pg_advisory_xact_lock(hashtext('vault_inbox_confirm'), hashtext(v_user::text));
  -- A request is of no use after its minutes; a day is kept for the daily limit.
  delete from public.vault_inbox_confirms c where c.created_at < now() - interval '1 day';

  select * into v_row from public.vault_inbox_confirms c where c.id = p_request_id;
  if v_row.id is not null then
    -- The same request sent again after a lost reply.
    if v_row.device_id = p_device_id and v_row.user_id = v_user and v_row.car_tag = p_car_tag
       and v_row.state = 'pending' and v_row.expires_at > now() then
      return jsonb_build_object('expires_in', floor(extract(epoch from (v_row.expires_at - now())))::integer);
    end if;
    return jsonb_build_object('error', 'bad_request');
  end if;

  if (select count(*) from public.vault_inbox_confirms c where c.device_id = p_device_id) >= max_per_day then
    return jsonb_build_object('error', 'confirm_limit');
  end if;
  -- One open request per screen: a new one cancels the earlier one.
  update public.vault_inbox_confirms
     set state = 'cancelled', key_id = null, tag = null, answered_at = null
   where device_id = p_device_id and state in ('pending', 'answered');
  insert into public.vault_inbox_confirms (id, user_id, device_id, car_tag, expires_at)
  values (p_request_id, v_user, p_device_id, p_car_tag, now() + ttl);
  return jsonb_build_object('expires_in', extract(epoch from ttl)::integer);
end;
$$;

create function public.car_vault_confirm_poll(p_device_id uuid, p_ts bigint, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  g record;
  v_row public.vault_inbox_confirms;
  v_state text;
begin
  -- The 'poll' budget (600 an hour, 0052), so waiting does not use up the 120 of the other calls.
  select * into g from public.car_device_accept(p_device_id, p_ts, 'poll');
  if g.reject_reason is not null then
    return jsonb_build_object('error', g.reject_reason);
  end if;
  select * into v_row from public.vault_inbox_confirms c where c.id = p_request_id and c.device_id = p_device_id;
  if v_row.id is null then
    return jsonb_build_object('error', 'no_request');
  end if;
  if v_row.user_id is distinct from public.car_vault_recipient(p_device_id) then
    return jsonb_build_object('error', 'no_owner');
  end if;
  v_state := case
    when v_row.state in ('pending', 'answered') and v_row.expires_at <= now() then 'expired'
    else v_row.state
  end;
  return jsonb_strip_nulls(jsonb_build_object(
    'state', v_state,
    'expires_in', greatest(0, floor(extract(epoch from (v_row.expires_at - now()))))::integer,
    'key_id', case when v_state = 'answered' then v_row.key_id end,
    'tag', case when v_state = 'answered' then v_row.tag end
  ));
end;
$$;

-- Web side (the signed-in owner).
create function public.answer_car_vault_confirm(p_request_id uuid, p_key_id uuid, p_tag text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_row public.vault_inbox_confirms;
begin
  if auth.uid() is null then
    raise exception 'No autorizado.';
  end if;
  select * into v_row from public.vault_inbox_confirms c
  where c.id = p_request_id and c.user_id = auth.uid() for update;
  if v_row.id is null or v_row.state <> 'pending' or v_row.expires_at <= now() then
    raise exception 'Ese pedido ya no está disponible. Pedí un código nuevo en el auto.';
  end if;
  if not exists (select 1 from public.car_devices d where d.id = v_row.device_id and d.revoked_at is null)
     or public.car_vault_recipient(v_row.device_id) is distinct from auth.uid() then
    raise exception 'Esa pantalla ya no está conectada a tu cuenta.';
  end if;
  update public.vault_inbox_confirms
     set state = 'answered', key_id = p_key_id, tag = p_tag, answered_at = now(),
         expires_at = greatest(expires_at, now() + interval '3 minutes')
   where id = v_row.id;
end;
$$;

create function public.reject_car_vault_confirm(p_request_id uuid)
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
  update public.vault_inbox_confirms
     set state = 'rejected', key_id = null, tag = null, answered_at = null
   where id = p_request_id and user_id = auth.uid() and state in ('pending', 'answered');
end;
$$;

revoke execute on function public.car_vault_inbox_put(uuid, bigint, text, uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.car_vault_key_status(uuid, bigint, text[]) from public, anon, authenticated;
revoke execute on function public.car_vault_confirm_request(uuid, bigint, uuid, text) from public, anon, authenticated;
revoke execute on function public.car_vault_confirm_poll(uuid, bigint, uuid) from public, anon, authenticated;
grant execute on function public.car_vault_inbox_put(uuid, bigint, text, uuid, text, text, text, text) to service_role;
grant execute on function public.car_vault_key_status(uuid, bigint, text[]) to service_role;
grant execute on function public.car_vault_confirm_request(uuid, bigint, uuid, text) to service_role;
grant execute on function public.car_vault_confirm_poll(uuid, bigint, uuid) to service_role;
revoke execute on function public.answer_car_vault_confirm(uuid, uuid, text) from public, anon;
revoke execute on function public.reject_car_vault_confirm(uuid) from public, anon;
grant execute on function public.answer_car_vault_confirm(uuid, uuid, text) to authenticated;
grant execute on function public.reject_car_vault_confirm(uuid) to authenticated;
