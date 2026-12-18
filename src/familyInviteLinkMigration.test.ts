// specs/family-invite-link.md (issue #214): what migration 0121 must never become. The rules themselves are run against a real Postgres by
// scripts/db-checks/family_invite_link.mjs; this test reads the migration and holds its shape: control only from the administrator, the
// invite's permission applied on joining and only while its creator still administers, the preview behind the same hourly limit as
// joining, 0120's refusal kept, nothing granted to anon, the lookup internal.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0121_family_invite_link.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0121 (family invites by a link, the permission first)', () => {
  it('is found and says it is not applied without the lead\'s OK', () => {
    expect(SQL.length).toBeGreaterThan(1000)
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('the permission rides with the invite, «view» by default', () => {
    expect(LINES).toMatch(/add column if not exists car_role text not null default 'view' check \(car_role in \('view', 'control'\)\)/)
  })

  it('create_family_invite: control only from the administrator; the old signature is replaced', () => {
    expect(LINES).toMatch(/drop function if exists public\.create_family_invite\(\);/)
    const b = body('create_family_invite')
    expect(b).toMatch(/p_role text default 'view'/)
    expect(b).toMatch(
      /if v_role = 'control'\s+and not exists \(select 1 from public\.vehicles v where v\.id = v_vehicle and v\.created_by = auth\.uid\(\)\) then/
    )
    expect(b).toMatch(/public\.can_control_car\(v_vehicle\)/)
  })

  it('join_vehicle_by_code: the invite\'s permission, control only while its creator administers, 0120\'s refusal kept', () => {
    const b = body('join_vehicle_by_code')
    expect(b).toMatch(/if public\.family_admin_must_hand_over\(auth\.uid\(\)\) then/)
    expect(b).toMatch(/when v_invite\.car_role = 'control'\s+and exists \(select 1 from public\.vehicles v where v\.id = v_invite\.vehicle_id and v\.created_by = v_invite\.created_by\)/)
    expect(b).toMatch(/insert into public\.vehicle_members \(vehicle_id, user_id, car_role\) values \(v_invite\.vehicle_id, auth\.uid\(\), v_role\)/)
    expect(b.indexOf('family_admin_must_hand_over')).toBeLessThan(b.indexOf('update public.vehicle_invites set used_at'))
  })

  it('the preview: signed in, the joining limit, a wrong code counted, nothing consumed', () => {
    const b = body('family_invite_preview')
    expect(b).toMatch(/if recent_failures >= 10 then/)
    expect(b).toMatch(/insert into public\.join_code_attempts \(user_id\) values \(auth\.uid\(\)\);\s+return jsonb_build_object\('ok', false\);/)
    expect(b).not.toMatch(/update public\.vehicle_invites/)
    expect(LINES).toMatch(/revoke execute on function public\.family_invite_preview\(text\) from public, anon;/)
    expect(LINES).toMatch(/revoke execute on function public\.family_invite_open\(text\) from public, anon, authenticated;/)
    expect(LINES).not.toMatch(/grant [^;]*vehicle_invites/i)
  })
})
