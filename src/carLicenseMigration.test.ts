// specs/licenses.md (issue #268): what migration 0146 must keep. The rules themselves run in PGlite (scripts/db-checks/car_license.mjs); this
// test reads the migration and holds that nothing is switched on, nothing is readable by a client, and no function of today changes.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0146_license_call.sql', { query: '?raw', import: 'default', eager: true })
const SQL = (Object.values(FILES)[0] ?? '').replace(/--.*$/gm, '').replace(/\r/g, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]
const CALL = FUNCTIONS.find((f) => f[1] === 'car_license_call')?.[3] ?? ''

describe('migration 0146 (the renewal call)', () => {
  it('is off, and asks the switch before anything else', () => {
    expect(SQL).toContain('calls_on boolean not null default false')
    expect(SQL).not.toMatch(/calls_on\s*=|calls_on\)\s*values/)
    expect(CALL.slice(CALL.indexOf('begin')).trim()).toMatch(/^begin\s+if not coalesce\(\(select s\.calls_on from public\.license_settings s\), false\) then\s+return jsonb_build_object\('error', 'not_ready'\);/)
  })

  it('keeps its tables private, and gives no client a column', () => {
    for (const table of ['license_settings', 'license_notices']) {
      expect(SQL).toContain(`alter table public.${table} enable row level security;`)
      expect(SQL).toContain(`revoke all on public.${table} from public, anon, authenticated;`)
    }
    expect(SQL).not.toMatch(/create policy/i)
    expect(SQL).not.toMatch(/grant [^;]* to (?!service_role;)/i)
  })

  it('adds functions only, each with a fixed search_path and closed to the clients', () => {
    expect(FUNCTIONS.map((f) => f[1])).toEqual(['license_last_event', 'license_to_notify', 'license_none', 'car_license_call', 'car_license_notice'])
    expect(SQL).not.toMatch(/drop |create trigger/i)
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^;]*\\) from public, anon, authenticated`))
    }
  })

  it('never touches when the car was last seen, nor the guard of the other actions', () => {
    expect(SQL).not.toMatch(/last_seen_at|last_request_ts|car_device_accept|(?<!license_)window_(started|count)/)
  })
})
