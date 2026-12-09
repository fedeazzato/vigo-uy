-- Installer reports: a per-source limit on the unauthenticated `pair` call (specs/installer-reports.md R10, issue #189).
--
-- Before this, `pair` allowed 200 codes an hour in total and nothing per caller, so one caller could keep every other installer from
-- getting a code. Now one source gets at most 20 codes an hour. The Edge Function sends `p_source`: a keyed hash (HMAC-SHA256, 32 hex)
-- of the caller's address, as the OCM proxy's counters do (0047). The database never sees an address.
--
-- NOT APPLIED. Applying it needs the lead's explicit OK. Apply with `npx supabase db push` (after 0099), THEN redeploy the Edge
-- Function `installer-report` (--no-verify-jwt). The order matters one way only: the new function sends `p_source`, which the old
-- database function does not know. The old function against the new database is fine (`p_source` defaults to null = no per-source limit).
--
-- Anon / authenticated surface added: none (the table has RLS and no grants and no policies; the function is for the service role).
-- Needs 0099.

do $$
begin
  if to_regclass('public.installer_sign_ins') is null then
    raise exception 'migration 0100 needs 0099 first (public.installer_sign_ins is missing): apply the earlier migrations';
  end if;
end;
$$;

-- 1. The table ---------------------------------------------------------------------------------------------------------------------

-- One row for every code issued, with the keyed hash of the source that asked for it. Only a code that was really issued is recorded
-- (never a refused call), so the table cannot grow faster than the global 200 an hour, whatever a flood sends. Rows older than two hours
-- are removed by the housekeeping of request_installer_sign_in (the last hour's rows wait for the next `pair`: a few keyed hashes).
create table if not exists public.installer_pair_sources (
  source text not null check (source ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);

create index if not exists installer_pair_sources_idx on public.installer_pair_sources (source, created_at desc);

comment on table public.installer_pair_sources is
  'Codes issued to the Windows installer per source in the last hour: a keyed hash of the caller address, never the address. Service role only.';

alter table public.installer_pair_sources enable row level security;
revoke all on public.installer_pair_sources from public, anon, authenticated;

-- 2. The sign-in, now with the source -----------------------------------------------------------------------------------------------

-- The argument list changes, so the old function goes (create or replace would leave two). `p_source` has a default: a call without it
-- (the function deployed before this migration) works as before, without a per-source limit.
drop function if exists public.request_installer_sign_in(text);

-- Service role. Same as 0099 plus: per source at most 20 codes an hour (a refusal is the same {"error":"rate_limited","limit":"hour"}
-- with `retry_after`, the seconds until a place frees), then the global 200 an hour (now with `retry_after` too).
create or replace function public.request_installer_sign_in(p_secret_hash text, p_source text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  per_source_limit constant integer := 20;      -- codes per source per hour
  global_limit constant integer := 200;         -- codes per hour, everyone
  v_code text;
  b bytea;
  v integer;
  v_count integer;
  v_oldest timestamptz;
begin
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  if p_source is not null and p_source !~ '^[0-9a-f]{32}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;
  perform pg_advisory_xact_lock(hashtext('installer_sign_in'));
  -- housekeeping: codes nobody confirmed, and sign-ins that ended long ago
  delete from public.installer_sign_ins
   where (claimed_at is null and created_at < now() - interval '1 day')
      or (claimed_at is not null and coalesce(revoked_at, token_expires_at) < now() - interval '90 days');
  delete from public.installer_reports
   where created_at < now() - interval '90 days'
      or (not complete and created_at < now() - interval '24 hours');
  delete from public.installer_report_starts where started_at < now() - interval '2 days';
  delete from public.installer_claim_attempts where attempted_at < now() - interval '1 day';
  delete from public.installer_pair_sources where created_at < now() - interval '2 hours';
  -- one source: at most per_source_limit codes in the last hour; the place frees when its oldest code is an hour old
  if p_source is not null then
    select count(*), min(created_at) into v_count, v_oldest
      from public.installer_pair_sources where source = p_source and created_at > now() - interval '1 hour';
    if v_count >= per_source_limit then
      return jsonb_build_object(
        'error', 'rate_limited',
        'limit', 'hour',
        'retry_after', least(3600, greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - now())))::integer))
      );
    end if;
  end if;
  -- everyone: at most global_limit codes in the last hour
  select count(*), min(created_at) into v_count, v_oldest
    from public.installer_sign_ins where created_at > now() - interval '1 hour';
  if v_count >= global_limit then
    return jsonb_build_object(
      'error', 'rate_limited',
      'limit', 'hour',
      'retry_after', least(3600, greatest(1, ceil(extract(epoch from (v_oldest + interval '1 hour' - now())))::integer))
    );
  end if;
  if exists (select 1 from public.installer_sign_ins where secret_hash = p_secret_hash) then
    return jsonb_build_object('error', 'bad_request');
  end if;
  loop
    v_code := '';
    while length(v_code) < 6 loop
      b := uuid_send(gen_random_uuid());
      for i in 0..15 loop
        continue when i = 6 or i = 8;          -- the version and variant bytes are not random
        v := get_byte(b, i);
        continue when v >= 248;                -- 248 = 8 * 31: no modulo bias
        v_code := v_code || substr(alphabet, 1 + (v % 31), 1);
        exit when length(v_code) = 6;
      end loop;
    end loop;
    exit when not exists (select 1 from public.installer_sign_ins s where s.code = v_code);
  end loop;
  insert into public.installer_sign_ins (secret_hash, code) values (p_secret_hash, v_code);
  if p_source is not null then
    insert into public.installer_pair_sources (source) values (p_source);
  end if;
  return jsonb_build_object('code', v_code, 'expires_in', 600);
end;
$$;

-- 3. Privileges --------------------------------------------------------------------------------------------------------------------

revoke execute on function public.request_installer_sign_in(text, text) from public, anon, authenticated;
grant execute on function public.request_installer_sign_in(text, text) to service_role;
