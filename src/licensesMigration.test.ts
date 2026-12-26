// specs/licenses.md (issue #267): what migration 0145 must keep. The rules themselves run in PGlite (scripts/db-checks/licenses.mjs) and in a
// local Postgres (licenses_concurrent.mjs); this test reads the migration and holds the shape that keeps the licenses private and unused.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0145_licenses.sql', { query: '?raw', import: 'default', eager: true })
const SQL = (Object.values(FILES)[0] ?? '').replace(/--.*$/gm, '').replace(/\r/g, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]

describe('migration 0145 (licenses)', () => {
  it('is found', () => {
    expect(FUNCTIONS.length).toBeGreaterThan(20)
  })

  it('keeps both tables private: row level security, no policy, no grant', () => {
    for (const table of ['licenses', 'license_events']) {
      expect(SQL).toContain(`alter table public.${table} enable row level security;`)
      expect(SQL).toContain(`revoke all on public.${table} from public, anon, authenticated;`)
    }
    expect(SQL).not.toMatch(/create policy/i)
    expect(SQL).not.toMatch(/grant [^;]* to (?!service_role;)/i)
  })

  it('fixes the search_path of every function and takes it from every client role', () => {
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke (all|execute) on function public\\.${name}\\([^;]*\\) from public, anon, authenticated`))
    }
  })

  it('replaces no function of today but account_delete_prepare', () => {
    const others = FUNCTIONS.map((m) => m[1]).filter((name) => !/^licenses?_/.test(name))
    expect(others).toEqual(['account_delete_prepare'])
    // and writes nothing in the installer's tables
    expect(SQL).not.toMatch(/(insert into|update|delete from|alter table) public\.(installer_activation|car_)/)
  })
})
