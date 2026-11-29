-- Car diagnostics -> a private GitHub issue (specs/car-diagnostics.md D8-D12, issue #10). When a report completes, the Edge
-- Function `car-device` claims it once and opens an issue with a summary; when a report is removed, however it is removed, its issue
-- number is queued and the function closes the issue.
--
-- Anon / authenticated surface added: none. Every function here is for the service role only; the queue table has no grants and no
-- policies. Apply with `npx supabase db push`, deploy `car-device` and `diag-issues`, then `npm run gen:types`.
-- (0089 is taken by the step-releases branch, not merged yet: if that one is applied after this, its push needs --include-all.)

-- 1. The report remembers its issue ---------------------------------------------------

alter table public.car_diagnostics add column if not exists issue_claimed_at timestamptz;
alter table public.car_diagnostics add column if not exists issue_number integer;

-- Reports that were already complete get no issue: only new ones.
update public.car_diagnostics set issue_claimed_at = now() where complete and issue_claimed_at is null;

-- 2. Issues to close ------------------------------------------------------------------

create table if not exists public.car_diagnostic_issue_closures (
  issue_number integer primary key,
  queued_at timestamptz not null default now()
);

comment on table public.car_diagnostic_issue_closures is
  'Issue numbers of removed car diagnostics, waiting for the Edge Function to close them. Service role only.';

alter table public.car_diagnostic_issue_closures enable row level security;
revoke all on public.car_diagnostic_issue_closures from public, anon, authenticated;

create or replace function public.car_diagnostic_queue_issue_close()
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

revoke execute on function public.car_diagnostic_queue_issue_close() from public, anon, authenticated;

drop trigger if exists car_diagnostics_queue_issue_close on public.car_diagnostics;
create trigger car_diagnostics_queue_issue_close
  after delete on public.car_diagnostics
  for each row execute function public.car_diagnostic_queue_issue_close();

-- 3. The calls of the Edge Function ---------------------------------------------------

-- Claims a complete report for its issue, once. {"claimed":true,"note":...,"apps":[...]} or {"claimed":false}.
create or replace function public.car_claim_diag_issue(p_upload_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  d public.car_diagnostics;
begin
  update public.car_diagnostics set issue_claimed_at = now()
   where id = p_upload_id and complete and issue_claimed_at is null
  returning * into d;
  if d.id is null then
    return jsonb_build_object('claimed', false);
  end if;
  return jsonb_build_object('claimed', true, 'note', d.note, 'apps', d.apps);
end;
$$;

-- The issue was not created (GitHub refused it): the report may be claimed again.
create or replace function public.car_release_diag_issue(p_upload_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = public
as $$
  update public.car_diagnostics set issue_claimed_at = null where id = p_upload_id and issue_number is null;
  select jsonb_build_object('ok', true);
$$;

-- Records the issue of a report. A report removed meanwhile cannot hold it: the number goes straight to the queue.
create or replace function public.car_set_diag_issue(p_upload_id uuid, p_issue_number integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  update public.car_diagnostics set issue_number = p_issue_number where id = p_upload_id;
  if not found then
    insert into public.car_diagnostic_issue_closures (issue_number) values (p_issue_number)
    on conflict (issue_number) do nothing;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Takes up to 10 queued issue numbers (they leave the queue; a failed close puts its number back).
create or replace function public.car_take_diag_issue_closures()
returns jsonb
language sql
volatile
security definer
set search_path = public
as $$
  with taken as (
    delete from public.car_diagnostic_issue_closures
     where issue_number in (select issue_number from public.car_diagnostic_issue_closures
                             order by queued_at limit 10 for update skip locked)
    returning issue_number
  )
  select jsonb_build_object('issues', coalesce(jsonb_agg(issue_number order by issue_number), '[]'::jsonb)) from taken;
$$;

create or replace function public.car_requeue_diag_issue_closure(p_issue_number integer)
returns jsonb
language sql
volatile
security definer
set search_path = public
as $$
  insert into public.car_diagnostic_issue_closures (issue_number) values (p_issue_number)
  on conflict (issue_number) do nothing;
  select jsonb_build_object('ok', true);
$$;

revoke execute on function public.car_claim_diag_issue(uuid) from public, anon, authenticated;
revoke execute on function public.car_release_diag_issue(uuid) from public, anon, authenticated;
revoke execute on function public.car_set_diag_issue(uuid, integer) from public, anon, authenticated;
revoke execute on function public.car_take_diag_issue_closures() from public, anon, authenticated;
revoke execute on function public.car_requeue_diag_issue_closure(integer) from public, anon, authenticated;
grant execute on function public.car_claim_diag_issue(uuid) to service_role;
grant execute on function public.car_release_diag_issue(uuid) to service_role;
grant execute on function public.car_set_diag_issue(uuid, integer) to service_role;
grant execute on function public.car_take_diag_issue_closures() to service_role;
grant execute on function public.car_requeue_diag_issue_closure(integer) to service_role;
