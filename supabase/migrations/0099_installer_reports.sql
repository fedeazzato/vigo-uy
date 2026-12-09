-- Installer problem reports (specs/installer-reports.md, issue #180). The Windows installer signs in to WikiVigo without a password, and
-- the owner who presses its «Enviar informe» button sends the installation logs (redacted on the computer) and a short note. The reports
-- are readable by their owner and by non-banned moderators; a completed report also opens ONE issue in the private reports repository
-- (as the car diagnostics do, 0090): the issue holds the report code, the package, step, result, Windows version and the masked note,
-- never a log, a name or a user id.
--
-- NOT APPLIED. Applying it needs the lead's explicit OK. Apply with `npx supabase db push`, deploy the Edge Function
-- `installer-report` (--no-verify-jwt), then `npm run gen:types`.
--
-- Sign-in (like a TV login): the installer makes a random 32-byte secret and sends only its SHA-256. The function answers with a
-- 6-character code. The owner, signed in on the website, enters / confirms the code («Permitir»): claim_installer_sign_in. From then on
-- the secret is the credential for uploading reports (and nothing else) for 30 days; the owner can revoke it at any time.
--
-- Anon / authenticated surface added: authenticated may call claim_installer_sign_in, revoke_installer_sign_in and my_installer_sign_ins
-- (their own rows only), and may select / delete their own reports (and moderators everyone's) and read their parts. Every other function
-- is for the service role (the Edge Function) only; the tables of sign-ins and attempts have no grants and no policies.
-- Needs 0001 (profiles), 0045 (generate_car_pairing_code stays untouched), 0090 (car_diagnostic_issue_closures, closed by `diag-issues`).
-- The 0090 table is checked first below: without it the migration stops with a clear message and changes nothing.
--
-- Limits (the lead's, 2026-12-01): a sign-in lasts 30 days, 3 new reports per user per day, reports are kept 90 days. The daily count is
-- kept in its own append-only table (installer_report_starts) that no grant reaches: the owner's «Borrar» removes a report, never its
-- place in the day's count. Two sign-ins of one user cannot start reports at the same moment and both pass (advisory lock per user).

do $$
begin
  if to_regclass('public.car_diagnostic_issue_closures') is null then
    raise exception 'migration 0099 needs 0090 first (public.car_diagnostic_issue_closures is missing): apply the earlier migrations';
  end if;
end;
$$;

-- 1. Tables ------------------------------------------------------------------------------------------------------------------------

create table if not exists public.installer_sign_ins (
  secret_hash text primary key check (secret_hash ~ '^[0-9a-f]{64}$'),
  code text not null unique check (code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',   -- how long the code can be confirmed
  claimed_at timestamptz,
  claimed_by uuid references auth.users (id) on delete cascade,
  token_expires_at timestamptz,                                              -- how long the secret uploads reports (30 days)
  revoked_at timestamptz,
  window_started_at timestamptz not null default now(),                      -- the hourly call counter of this sign-in
  window_count integer not null default 0 check (window_count >= 0)
);

create table if not exists public.installer_claim_attempts (
  user_id uuid not null references auth.users (id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index if not exists installer_claim_attempts_idx on public.installer_claim_attempts (user_id, attempted_at desc);

create table if not exists public.installer_reports (
  id uuid primary key,                                                       -- the upload id chosen by the installer
  user_id uuid not null references auth.users (id) on delete cascade,
  parts integer not null check (parts between 1 and 40),
  received integer not null default 0 check (received between 0 and 40),
  bundle text not null default '' check (char_length(bundle) <= 80),
  step text not null default '' check (char_length(step) <= 40),
  ok boolean not null default false,
  windows text not null default '' check (char_length(windows) <= 40),
  note text not null default '' check (char_length(note) <= 500),
  complete boolean not null default false,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  issue_claimed_at timestamptz,
  issue_number integer
);

create index if not exists installer_reports_user_idx on public.installer_reports (user_id, created_at desc);
create index if not exists installer_reports_created_idx on public.installer_reports (created_at);   -- the global 90-day clean-up

-- One row for every report ever started, kept for two days only to count the day. Nobody can touch it but the functions below: a deleted
-- report does not lower the count. (user_id cascades with the account: a new account has a new budget, as a new account always has.)
create table if not exists public.installer_report_starts (
  user_id uuid not null references auth.users (id) on delete cascade,
  started_at timestamptz not null default now()
);

create index if not exists installer_report_starts_idx on public.installer_report_starts (user_id, started_at desc);

create table if not exists public.installer_report_parts (
  report_id uuid not null references public.installer_reports (id) on delete cascade,
  part integer not null check (part between 0 and 39),
  data text not null check (char_length(data) between 4 and 24000 and data ~ '^[A-Za-z0-9+/]*={0,2}$'),
  primary key (report_id, part)
);

comment on table public.installer_sign_ins is
  'Sign-ins of the Windows installer (a secret hash and a 6-character code). Service role and the claim functions only.';
comment on table public.installer_reports is
  'Problem reports sent by the Windows installer (specs/installer-reports.md). Written only by installer_submit_report_part; the owner and moderators read.';
comment on table public.installer_report_starts is
  'Append-only count of the reports started per user in the last two days: the daily limit counts here, so deleting a report does not free a place.';
comment on table public.installer_report_parts is
  'base64 slices of gzip(report JSON) of an installer report, in order (part 0..parts-1).';

alter table public.installer_sign_ins enable row level security;
alter table public.installer_claim_attempts enable row level security;
alter table public.installer_reports enable row level security;
alter table public.installer_report_parts enable row level security;
alter table public.installer_report_starts enable row level security;

revoke all on public.installer_sign_ins from public, anon, authenticated;
revoke all on public.installer_claim_attempts from public, anon, authenticated;
revoke all on public.installer_reports from public, anon, authenticated;
revoke all on public.installer_report_parts from public, anon, authenticated;
revoke all on public.installer_report_starts from public, anon, authenticated;
grant select, delete on public.installer_reports to authenticated;
grant select on public.installer_report_parts to authenticated;

-- 2. Who reads ---------------------------------------------------------------------------------------------------------------------

-- The owner of the report, and non-banned moderators (who maintain the installer).
create or replace function public.can_read_installer_report(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_user_id = auth.uid()
      or exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_moderator and p.banned_at is null);
$$;

revoke execute on function public.can_read_installer_report(uuid) from public, anon;
grant execute on function public.can_read_installer_report(uuid) to authenticated;

create policy "owner and moderators read installer reports" on public.installer_reports
  for select to authenticated using (public.can_read_installer_report(user_id));
create policy "owner and moderators delete installer reports" on public.installer_reports
  for delete to authenticated using (public.can_read_installer_report(user_id));
create policy "owner and moderators read installer report parts" on public.installer_report_parts
  for select to authenticated
  using (exists (select 1 from public.installer_reports r where r.id = report_id and public.can_read_installer_report(r.user_id)));

-- No insert / update policy: writes only through installer_submit_report_part.

-- 3. The sign-in -------------------------------------------------------------------------------------------------------------------

-- Service role. A new sign-in for a secret hash: housekeeping, then a 6-character code (CSPRNG, no bias, as generate_car_pairing_code).
-- At most 200 codes per hour in total (an advisory lock keeps the count honest). {"code":..,"expires_in":600} or {"error":..}.
-- The global housekeeping of the feature lives here too, so it runs without any user having to send a report: reports older than 90
-- days (the queue of 0090 closes their issues), stale incomplete uploads, the day's count after two days, old failed claims.
create or replace function public.request_installer_sign_in(p_secret_hash text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_code text;
  b bytea;
  v integer;
begin
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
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
  if (select count(*) from public.installer_sign_ins where created_at > now() - interval '1 hour') >= 200 then
    return jsonb_build_object('error', 'rate_limited', 'limit', 'hour');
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
  return jsonb_build_object('code', v_code, 'expires_in', 600);
end;
$$;

-- Authenticated. The signed-in owner confirms a code. Returns false (not an error) for anything wrong, so the failed attempt survives
-- (a raise would roll it back): at most 10 failed claims per user per hour. Not banned. The row is locked: a code is used once.
create or replace function public.claim_installer_sign_in(p_code text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_failures constant integer := 10;
  uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  s public.installer_sign_ins;
begin
  if uid is null then
    return false;
  end if;
  if exists (select 1 from public.profiles p where p.id = uid and p.banned_at is not null) then
    return false;
  end if;
  delete from public.installer_claim_attempts where attempted_at < now() - interval '1 day';
  if (select count(*) from public.installer_claim_attempts a
       where a.user_id = uid and a.attempted_at > now() - interval '1 hour') >= max_failures then
    return false;
  end if;
  select * into s from public.installer_sign_ins
   where installer_sign_ins.code = v_code
     and claimed_at is null and revoked_at is null and expires_at > now()
   for update;
  if s.secret_hash is null then
    insert into public.installer_claim_attempts (user_id) values (uid);
    return false;
  end if;
  update public.installer_sign_ins
     set claimed_at = now(), claimed_by = uid, token_expires_at = now() + interval '30 days'
   where secret_hash = s.secret_hash;
  return true;
end;
$$;

-- Authenticated. Ends the caller's OWN sign-in (the installer then gets 410 and asks for a new one). false when it is not theirs.
create or replace function public.revoke_installer_sign_in(p_code text)
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  update public.installer_sign_ins
     set revoked_at = now()
   where installer_sign_ins.code = upper(btrim(coalesce(p_code, ''))) and claimed_by = auth.uid() and revoked_at is null;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

-- Authenticated. The caller's own connected installers: code, dates. Never the hash.
create or replace function public.my_installer_sign_ins()
returns table (code text, claimed_at timestamptz, token_expires_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select s.code, s.claimed_at, s.token_expires_at
    from public.installer_sign_ins s
   where s.claimed_by = auth.uid() and s.revoked_at is null and s.token_expires_at > now()
   order by s.claimed_at desc;
$$;

-- Service role. What the installer polls: pending / claimed (with the expiry) / expired. The code and the hash must belong together; a
-- wrong pair answers `expired` (no way to probe codes).
create or replace function public.installer_sign_in_status(p_code text, p_secret_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  s public.installer_sign_ins;
begin
  select * into s from public.installer_sign_ins
   where secret_hash = p_secret_hash and installer_sign_ins.code = upper(btrim(coalesce(p_code, '')));
  if s.secret_hash is null or s.revoked_at is not null then
    return jsonb_build_object('status', 'expired');
  end if;
  if s.claimed_at is null then
    return jsonb_build_object('status', case when s.expires_at > now() then 'pending' else 'expired' end);
  end if;
  if s.token_expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  return jsonb_build_object('status', 'claimed', 'token_expires_at', s.token_expires_at);
end;
$$;

-- 4. One part of a report ---------------------------------------------------------------------------------------------------------

-- Service role. p_summary is given with part 0 only (null otherwise). {"ok":true,"received":n,"parts":m,"complete":bool} or {"error":..}
-- (unauthorized | expired | rate_limited | bad_request; a rate_limited answer says "limit":"hour" or "day"). A repeated part (a retry
-- after a lost reply, with the SAME upload id) replaces its slice and is never a new report: it does not count again.
create or replace function public.installer_submit_report_part(
  p_secret_hash text,
  p_upload_id uuid,
  p_part integer,
  p_parts integer,
  p_summary jsonb,
  p_data text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  max_calls_per_hour constant integer := 120;
  max_reports_per_day constant integer := 3;
  keep_per_user constant integer := 20;
  s public.installer_sign_ins;
  r public.installer_reports;
  v_received integer;
  v_bundle text;
  v_step text;
  v_windows text;
  v_note text;
  v_ok boolean;
begin
  if p_secret_hash is null or p_secret_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('error', 'unauthorized');
  end if;
  select * into s from public.installer_sign_ins where secret_hash = p_secret_hash for update;
  if s.secret_hash is null or s.claimed_at is null then
    return jsonb_build_object('error', 'unauthorized');
  end if;
  if s.revoked_at is not null or s.token_expires_at <= now() then
    return jsonb_build_object('error', 'expired');
  end if;
  if exists (select 1 from public.profiles p where p.id = s.claimed_by and p.banned_at is not null) then
    return jsonb_build_object('error', 'unauthorized');
  end if;

  -- the hourly call counter of this sign-in (a refusal below that is a plain return keeps it)
  if s.window_started_at < now() - interval '1 hour' then
    update public.installer_sign_ins set window_started_at = now(), window_count = 1 where secret_hash = s.secret_hash;
  elsif s.window_count >= max_calls_per_hour then
    return jsonb_build_object('error', 'rate_limited', 'limit', 'hour');
  else
    update public.installer_sign_ins set window_count = window_count + 1 where secret_hash = s.secret_hash;
  end if;

  if p_upload_id is null or p_parts is null or p_parts < 1 or p_parts > 40
     or p_part is null or p_part < 0 or p_part >= p_parts
     or p_data is null or char_length(p_data) < 4 or char_length(p_data) > 24000 or p_data !~ '^[A-Za-z0-9+/]*={0,2}$' then
    return jsonb_build_object('error', 'bad_request');
  end if;

  select * into r from public.installer_reports where id = p_upload_id for update;

  if r.id is null then
    -- a new report: part 0 with its summary
    if p_part <> 0 or p_summary is null or jsonb_typeof(p_summary) <> 'object' then
      return jsonb_build_object('error', 'bad_request');
    end if;
    if jsonb_typeof(p_summary -> 'bundle') is distinct from 'string' or jsonb_typeof(p_summary -> 'step') is distinct from 'string'
       or jsonb_typeof(p_summary -> 'windows') is distinct from 'string' or jsonb_typeof(p_summary -> 'note') is distinct from 'string'
       or jsonb_typeof(p_summary -> 'ok') is distinct from 'boolean' then
      return jsonb_build_object('error', 'bad_request');
    end if;
    v_bundle := p_summary ->> 'bundle';
    v_step := p_summary ->> 'step';
    v_windows := p_summary ->> 'windows';
    v_note := p_summary ->> 'note';
    v_ok := (p_summary ->> 'ok')::boolean;
    if char_length(v_bundle) > 80 or char_length(v_step) > 40 or char_length(v_windows) > 40 or char_length(v_note) > 500 then
      return jsonb_build_object('error', 'bad_request');
    end if;
    -- One new report of this user at a time: two sign-ins of the same owner cannot both read "2 so far" and both pass.
    perform pg_advisory_xact_lock(hashtext(s.claimed_by::text));
    -- housekeeping for this user: stale incomplete uploads and old reports (the global one is in request_installer_sign_in)
    delete from public.installer_reports x
     where x.user_id = s.claimed_by
       and ((not x.complete and x.created_at < now() - interval '24 hours') or x.created_at < now() - interval '90 days');
    -- The day's count is the append-only ledger, not the live reports: «Borrar» cannot lower it.
    if (select count(*) from public.installer_report_starts x
         where x.user_id = s.claimed_by and x.started_at > now() - interval '24 hours') >= max_reports_per_day then
      return jsonb_build_object('error', 'rate_limited', 'limit', 'day');
    end if;
    insert into public.installer_report_starts (user_id) values (s.claimed_by);
    insert into public.installer_reports (id, user_id, parts, bundle, step, ok, windows, note)
    values (p_upload_id, s.claimed_by, p_parts, v_bundle, v_step, v_ok, v_windows, v_note)
    returning * into r;
    delete from public.installer_reports x
     where x.user_id = s.claimed_by
       and x.id in (select id from public.installer_reports
                     where user_id = s.claimed_by order by created_at desc offset keep_per_user);
  elsif r.user_id <> s.claimed_by or r.parts <> p_parts or r.created_at < now() - interval '24 hours'
        or (p_part > 0 and p_summary is not null) then
    return jsonb_build_object('error', 'bad_request');
  end if;

  insert into public.installer_report_parts (report_id, part, data)
  values (r.id, p_part, p_data)
  on conflict (report_id, part) do update set data = excluded.data;

  select count(*) into v_received from public.installer_report_parts where report_id = r.id;
  update public.installer_reports
     set received = v_received,
         complete = v_received = r.parts,
         completed_at = case when v_received = r.parts then coalesce(completed_at, now()) else null end
   where id = r.id;

  return jsonb_build_object('ok', true, 'received', v_received, 'parts', r.parts, 'complete', v_received = r.parts);
exception when others then
  return jsonb_build_object('error', 'bad_request');
end;
$$;

-- 5. The private issue (as car diagnostics, 0090) ---------------------------------------------------------------------------------

-- A removed report, however it goes (the page's «Borrar», the clean-up above, a deleted account), queues its issue number in the table
-- of 0090: `diag-issues` already closes that queue.
create or replace function public.installer_report_queue_issue_close()
returns trigger
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if old.issue_number is not null then
    insert into public.car_diagnostic_issue_closures (issue_number) values (old.issue_number)
    on conflict (issue_number) do nothing;
  end if;
  return old;
end;
$$;

revoke execute on function public.installer_report_queue_issue_close() from public, anon, authenticated;

drop trigger if exists installer_reports_queue_issue_close on public.installer_reports;
create trigger installer_reports_queue_issue_close
  after delete on public.installer_reports
  for each row execute function public.installer_report_queue_issue_close();

-- Claims a complete report for its issue, once. {"claimed":true,"bundle":..,"step":..,"ok":..,"windows":..,"note":..} or {"claimed":false}.
create or replace function public.installer_claim_report_issue(p_upload_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d public.installer_reports;
begin
  update public.installer_reports set issue_claimed_at = now()
   where id = p_upload_id and complete and issue_claimed_at is null
  returning * into d;
  if d.id is null then
    return jsonb_build_object('claimed', false);
  end if;
  return jsonb_build_object('claimed', true, 'bundle', d.bundle, 'step', d.step, 'ok', d.ok, 'windows', d.windows, 'note', d.note);
end;
$$;

-- The issue was not created (GitHub refused it): the report may be claimed again.
create or replace function public.installer_release_report_issue(p_upload_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = public
as $$
  update public.installer_reports set issue_claimed_at = null where id = p_upload_id and issue_number is null;
  select jsonb_build_object('ok', true);
$$;

-- Records the issue of a report. A report removed meanwhile cannot hold it: the number goes straight to the queue.
create or replace function public.installer_set_report_issue(p_upload_id uuid, p_issue_number integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update public.installer_reports set issue_number = p_issue_number where id = p_upload_id;
  if not found then
    insert into public.car_diagnostic_issue_closures (issue_number) values (p_issue_number)
    on conflict (issue_number) do nothing;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- 6. Privileges -------------------------------------------------------------------------------------------------------------------

revoke execute on function public.request_installer_sign_in(text) from public, anon, authenticated;
revoke execute on function public.claim_installer_sign_in(text) from public, anon;
revoke execute on function public.revoke_installer_sign_in(text) from public, anon;
revoke execute on function public.my_installer_sign_ins() from public, anon;
revoke execute on function public.installer_sign_in_status(text, text) from public, anon, authenticated;
revoke execute on function public.installer_submit_report_part(text, uuid, integer, integer, jsonb, text) from public, anon, authenticated;
revoke execute on function public.installer_claim_report_issue(uuid) from public, anon, authenticated;
revoke execute on function public.installer_release_report_issue(uuid) from public, anon, authenticated;
revoke execute on function public.installer_set_report_issue(uuid, integer) from public, anon, authenticated;

grant execute on function public.claim_installer_sign_in(text) to authenticated;
grant execute on function public.revoke_installer_sign_in(text) to authenticated;
grant execute on function public.my_installer_sign_ins() to authenticated;
grant execute on function public.request_installer_sign_in(text) to service_role;
grant execute on function public.installer_sign_in_status(text, text) to service_role;
grant execute on function public.installer_submit_report_part(text, uuid, integer, integer, jsonb, text) to service_role;
grant execute on function public.installer_claim_report_issue(uuid) to service_role;
grant execute on function public.installer_release_report_issue(uuid) to service_role;
grant execute on function public.installer_set_report_issue(uuid, integer) to service_role;
