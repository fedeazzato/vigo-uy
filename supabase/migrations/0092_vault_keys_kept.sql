-- Bóveda: the vault keeps every Dashcam key (specs/vault-keys.md, #37).
--
-- Before this migration the vault held one 'dashcam_recovery' item per account, every save rewrote it, and a car's new
-- sending deleted the one still waiting. A car that is reset gets a new key, so either step could destroy the only copy of
-- the key that opens its earlier recordings. Now:
--   - one row per Dashcam key, told apart by `ref`; at most 6;
--   - a saved Dashcam key is never changed (only its missing `ref` can be added) and goes away only when it is deleted;
--   - a car's sending is added next to the waiting ones; with 6 waiting, the next one is refused.
--
-- It holds for the page and the Edge Function deployed before it: the old page's update of a saved key is refused with the
-- message below, it reads only the columns it names, and car_vault_inbox_put keeps its signature.
--
-- Apply with `npx supabase db push`, then run `npm run gen:types`, deploy car-device and only then deploy the site (the new
-- page reads `ref`). Owner steps and the way back: specs/vault-keys.md.

-- 1. One row per Dashcam key ------------------------------------------------------------------------------------------------

-- ref = first 32 hex characters of SHA-256(utf8("vigo-vault/dashcam-key-ref/v1") 0x00 utf8(canonical 24 words)), computed by
-- the browser. '' = saved before this migration (or by the page deployed before it); the page fills it in the next time it
-- opens that key. Always '' for the other kinds, so each of them stays one item per user.
-- The CHECK is a plain pattern: it runs as `authenticated`, which may not execute helper functions (see 0086).
alter table public.vault_items add column ref text not null default '';
alter table public.vault_items add constraint vault_items_ref_check
  check (ref ~ '^([0-9a-f]{32})?$' and (ref = '' or kind = 'dashcam_recovery'));
alter table public.vault_items drop constraint vault_items_pkey;
alter table public.vault_items add constraint vault_items_pkey primary key (user_id, kind, ref);

grant insert (ref), update (ref) on public.vault_items to authenticated;

-- 2. A saved key is never rewritten, whoever asks ---------------------------------------------------------------------------

create function public.vault_keep_dashcam_key()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.user_id <> old.user_id or new.kind <> old.kind or new.version <> old.version or new.iv <> old.iv
     or new.ciphertext <> old.ciphertext or (old.ref <> '' and new.ref <> old.ref) then
    raise exception 'Las claves de la dashcam no se reemplazan. Actualizá la página y guardala de nuevo.';
  end if;
  -- Adding the ref is not a new save: the page shows this date.
  new.updated_at := old.updated_at;
  return new;
end;
$$;

-- Triggers of one event fire in name order: after vault_items_10_touch, before vault_items_20_write_limit.
create trigger vault_items_15_keep_dashcam_key
  before update on public.vault_items
  for each row when (old.kind = 'dashcam_recovery')
  execute function public.vault_keep_dashcam_key();

-- 3. At most 6 keys ---------------------------------------------------------------------------------------------------------

create function public.enforce_vault_dashcam_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  max_keys constant integer := 6;
begin
  -- Serialises one user's concurrent saves, so two of them cannot both pass at the limit.
  perform pg_advisory_xact_lock(hashtext('vault_dashcam_cap'), hashtext(new.user_id::text));
  if (select count(*) from public.vault_items i where i.user_id = new.user_id and i.kind = 'dashcam_recovery') >= max_keys then
    raise exception 'Tu bóveda ya tiene % claves de la dashcam. Borrá una antes de guardar otra.', max_keys;
  end if;
  return new;
end;
$$;

-- Before vault_items_20_write_limit: a refused key does not use up one of the day's writes.
create trigger vault_items_05_dashcam_cap
  before insert on public.vault_items
  for each row when (new.kind = 'dashcam_recovery')
  execute function public.enforce_vault_dashcam_cap();

-- Trigger functions run regardless of EXECUTE; nobody needs to call them directly (0015 section 5).
revoke execute on function public.vault_keep_dashcam_key() from public, anon, authenticated, service_role;
revoke execute on function public.enforce_vault_dashcam_cap() from public, anon, authenticated, service_role;

-- 4. A car's sending never deletes a waiting one ----------------------------------------------------------------------------

alter table public.vault_inbox drop constraint vault_inbox_user_id_kind_key;
create index vault_inbox_user_kind_idx on public.vault_inbox (user_id, kind);

comment on table public.vault_inbox is
  'Bóveda inbox: ECIES ciphertext sent by a linked car (never plaintext), kept until the owner saves or discards it. Clients may read/delete their own rows; only car_vault_inbox_put inserts. specs/vault-keys.md';

-- car_vault_inbox_put as in 0049, without the delete and with a cap. Same signature (the deployed Edge Function and its
-- grants are untouched). Cars send nothing that identifies a key, so the same key sent twice waits twice; the page removes
-- the repeats when one of them is saved.
create or replace function public.car_vault_inbox_put(
  p_device_id uuid,
  p_ts bigint,
  p_kind text,
  p_key_id uuid,
  p_epk text,
  p_iv text,
  p_ciphertext text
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
  insert into public.vault_inbox (user_id, device_id, kind, key_id, epk, iv, ciphertext)
  values (v_user, p_device_id, p_kind, p_key_id, p_epk, p_iv, p_ciphertext);
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.car_vault_inbox_put(uuid, bigint, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.car_vault_inbox_put(uuid, bigint, text, uuid, text, text, text) to service_role;
