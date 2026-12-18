-- «Empezar con tu Vigo»: what the setup checklist of the Mi Vigo hub needs from the server, in one read (specs/setup-checklist.md R6,
-- issue #217; study specs/ux-account-car-lifecycle.md §3.2).
-- NOT APPLIED. Applying it needs the lead's explicit OK: `npx supabase db push`, then `npm run gen:types`. No Edge Function changes. The site
-- works before it: a missing function falls back to my_installer_activation() and shows no waiting state.
--
-- my_setup_progress() answers, for the CALLER ONLY:
--   installer: { allowed, cars }   on the installer allow list and not revoked (0096); how many cars the account got an install code for.
--   consent:   null | { expires_at, used }   the caller's newest consent to connect the screen by itself (0103), and only one bound to the
--              vehicle the caller belongs to now (a consent for a family the caller left says nothing about this one).
-- It never returns another account's row, a car hash, a device id or a vehicle id, and it reads no vault table. Signed out: null.
-- Folding the installer status in keeps the hub at one new request (the hub's request budget, specs/my-vigo-ia.md W5).
--
-- Anon surface: unchanged (authenticated only). Needs 0012 (vehicle_members), 0096 (installer_activation_*), 0103 (car_link_consents).

create or replace function public.my_setup_progress()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_allowed boolean;
  v_cars integer;
  v_vehicle uuid;
  v_expires timestamptz;
  v_used timestamptz;
  v_found boolean := false;
begin
  if v_uid is null then
    return null;
  end if;

  select exists (
    select 1 from public.installer_activation_accounts a where a.user_id = v_uid and a.revoked_at is null
  ) into v_allowed;
  select count(*)::integer into v_cars from public.installer_activation_cars c where c.user_id = v_uid;

  select m.vehicle_id into v_vehicle from public.vehicle_members m where m.user_id = v_uid;

  select c.expires_at, c.used_at into v_expires, v_used
  from public.car_link_consents c
  where c.user_id = v_uid and c.vehicle_id = v_vehicle
  order by c.created_at desc
  limit 1;
  v_found := found;

  return jsonb_build_object(
    'installer', jsonb_build_object('allowed', v_allowed, 'cars', v_cars),
    'consent', case
      when v_found then jsonb_build_object('expires_at', v_expires, 'used', v_used is not null)
      else null
    end
  );
end;
$$;

revoke execute on function public.my_setup_progress() from public, anon;
grant execute on function public.my_setup_progress() to authenticated;

comment on function public.my_setup_progress() is
  'The setup checklist of Mi Vigo (0140): the caller''s own installer status (allowed, cars) and newest consent to connect the screen for '
  'their current vehicle (expires_at, used). Caller only; no ids, no car hash, no vault table.';
