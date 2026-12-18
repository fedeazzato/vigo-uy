// specs/selling-a-car.md R2 (issue #211): what migration 0111 must keep. The rules themselves (30 days, the family's sets, the audit) run in
// PGlite (scripts/db-checks/installer_slot_release.mjs); this test reads the migration and holds the shape that keeps the allow list
// private, as installerActivationMigration.test.ts does for 0096.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0111_installer_slot_release.sql', {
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

describe('migration 0111 (a released car frees the installer slot)', () => {
  it('is found', () => {
    expect(SQL.length).toBeGreaterThan(1000)
  })

  it('keeps the audit private: row level security, no policy, no grant', () => {
    expect(LINES).toContain('alter table public.installer_activation_car_events enable row level security;')
    expect(LINES).toContain('revoke all on public.installer_activation_car_events from public, anon, authenticated;')
    expect(LINES).not.toMatch(/create policy/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\./i)
    expect(LINES).not.toMatch(/grant [^;]* to anon/i)
  })

  it('waits 30 days, in one place', () => {
    expect(body('installer_activation_car_counts')).toContain("interval '30 days'")
    expect(body('installer_activation_car_frees_at')).toContain("interval '30 days'")
    // the only other «days» is 0097's pruning of request rows older than 2 days, kept in begin
    expect([...LINES.matchAll(/interval '(\d+) days'/g)].map((m) => m[1]).sort()).toEqual(['2', '30', '30'])
  })

  it('counts with the rule wherever the allowance is counted', () => {
    for (const fn of ['installer_activation_begin', 'installer_activation_record', 'my_installer_activation']) {
      expect(body(fn), fn).toContain('installer_activation_car_counts(c.released_at)')
    }
    expect(body('installer_activation_record')).toContain('released_at = null')
  })

  it('never gives the account the hash, the tag, the note or anything about another account', () => {
    const mine = body('my_installer_activation')
    expect(mine).toMatch(/auth\.uid\(\)/)
    expect(mine).not.toMatch(/car_hash'|account_tag|\bnote\b|'other|other_/)
  })

  it('keeps the internal helpers away from every client and the moderators\' functions behind assert_moderator()', () => {
    expect(LINES).toContain(
      'revoke execute on function public.installer_activation_mark_released(uuid, bytea[], uuid, timestamptz) from public, anon, authenticated, service_role;'
    )
    expect(LINES).toContain('revoke all on function public.car_handovers_mark_installer() from public, anon, authenticated, service_role;')
    for (const fn of ['admin_installer_activation_list', 'admin_installer_activation_remove_car']) {
      expect(body(fn), fn).toMatch(/perform public\.assert_moderator\(\);/)
    }
    expect(body('admin_installer_activation_remove_car')).toContain("'removed'")
    for (const fn of ['installer_activation_mark_released', 'car_handovers_mark_installer', 'my_installer_activation', 'installer_activation_begin']) {
      expect(body(fn), fn).toMatch(/security definer/)
      expect(body(fn), fn).toMatch(/set search_path = public/)
    }
  })
})
