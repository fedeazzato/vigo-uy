// specs/installer-activation.md test plan: what migration 0096 must never become. The rules themselves (limits, rate limit, audit) are
// run against a real Postgres by scripts/db-checks/installer_activation.mjs; this test reads the migration (like vaultAccess.test.ts) and
// holds the shape that keeps the allow list private: row level security on every table with no policy and no grant, definer functions
// with a fixed search_path, who may execute what, and every moderator function behind assert_moderator().
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0096_installer_activation.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

const TABLES = ['accounts', 'cars', 'issues', 'requests'].map((t) => `installer_activation_${t}`)
const SERVICE_ONLY = ['installer_activation_begin', 'installer_activation_record']
const ADMIN = [
  'admin_installer_activation_list',
  'admin_installer_activation_add',
  'admin_installer_activation_set_revoked',
  'admin_installer_activation_set_limits',
  'admin_installer_activation_remove_car',
  'admin_installer_activation_issues',
]
const OWN = ['my_installer_activation']
const INTERNAL = ['installer_activation_new_tag', 'installer_activation_issues_immutable']

/** The body of `create or replace function public.<name>(` up to its closing `$$;`. */
function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0096 (installer activation)', () => {
  it('is found', () => {
    expect(SQL.length).toBeGreaterThan(1000)
  })

  it('turns row level security on for every table and gives no client any access to it', () => {
    for (const t of TABLES) {
      expect(LINES, t).toContain(`alter table public.${t} enable row level security;`)
      expect(LINES, t).toMatch(new RegExp(`revoke all on public\\.${t} from public, anon, authenticated;`))
    }
    expect(LINES).not.toMatch(/create policy/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.installer_activation/i)
  })

  it('creates exactly these four tables and no view', () => {
    const created = [...LINES.matchAll(/create table (?:if not exists )?public\.([a-z_]+)/g)].map((m) => m[1])
    expect(created.sort()).toEqual([...TABLES].sort())
    expect(LINES).not.toMatch(/create (or replace )?view/i)
  })

  it('makes every function that touches the tables a security definer with a fixed search_path', () => {
    for (const name of [...SERVICE_ONLY, ...ADMIN, ...OWN]) {
      const b = body(name)
      expect(b, name).toMatch(/security definer/)
      expect(b, name).toMatch(/set search_path = public/)
    }
  })

  it('lets only the service role run the two issuing steps', () => {
    for (const name of SERVICE_ONLY) {
      expect(LINES).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`))
      expect(LINES).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to service_role;`))
      expect(LINES).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to (anon|authenticated|public)`))
    }
  })

  it('lets a signed-in account run its own status and the moderator functions, never anon', () => {
    for (const name of [...ADMIN, ...OWN]) {
      expect(LINES).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon;`))
      expect(LINES).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`))
      expect(LINES).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to (anon|public)`))
    }
  })

  it('keeps the internal helpers away from every role', () => {
    for (const name of INTERNAL) {
      expect(LINES).toMatch(new RegExp(`revoke all on function public\\.${name}\\(\\) from public, anon, authenticated, service_role;`))
    }
  })

  it('puts assert_moderator() first in every moderator function, and reads only the caller in the status one', () => {
    for (const name of ADMIN) expect(body(name), name).toMatch(/begin\s+perform public\.assert_moderator\(\);/)
    expect(body('my_installer_activation')).toContain('auth.uid()')
    expect(body('my_installer_activation')).not.toMatch(/account_tag|note/)
  })

  it('returns refusals instead of raising in the two issuing steps, so the request row of a refusal is kept', () => {
    for (const name of SERVICE_ONLY) expect(body(name), name).not.toMatch(/raise exception/)
  })

  it('writes the car set and the audit row in the same function (one transaction), under the account lock', () => {
    const record = body('installer_activation_record')
    expect(record).toMatch(/for update/)
    expect(record).toMatch(/insert into public\.installer_activation_cars/)
    expect(record).toMatch(/insert into public\.installer_activation_issues/)
    expect(body('installer_activation_begin')).not.toMatch(/insert into public\.installer_activation_(cars|issues)/)
  })

  it('keeps the audit table immutable', () => {
    expect(LINES).toMatch(/create trigger installer_activation_issues_immutable\s+before update or delete on public\.installer_activation_issues/)
  })

  it('does not mention anything about how a car is identified', () => {
    expect(SQL).not.toMatch(/persist\.|getprop|radio|\bimei\b|\bvin\b/i)
  })
})
