// specs/licenses.md (issue #269): what migration 0147 must keep. The rules themselves run in PGlite (scripts/db-checks/license_codes.mjs) and in a
// local Postgres (licenses_concurrent.mjs); this test holds that applying it switches nothing, that the replaced functions are those of
// before outside the new block, and that nothing opens to a client.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/{0111,0130,0146,0147}_*.sql', { query: '?raw', import: 'default', eager: true })
const read = (n: string) => (Object.entries(FILES).find(([f]) => f.includes(`/${n}_`))?.[1] ?? '').replace(/\r/g, '')
const SQL = read('0147').replace(/--.*$/gm, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]
const body = (sql: string, name: string) => {
  const from = sql.indexOf(`create or replace function public.${name}(`)
  return sql.slice(from, sql.indexOf('\n$$;', from)).split('\n')
}

describe('migration 0147 (codes that use a license)', () => {
  it('switches nothing by being applied: codes_on is off, only license_codes_start sets it, and nothing sets calls_on', () => {
    expect(SQL).toContain('add column if not exists codes_on boolean not null default false')
    expect([...SQL.matchAll(/codes_on = true/g)]).toHaveLength(1)
    expect(FUNCTIONS.find((f) => f[1] === 'license_codes_start')?.[3]).toMatch(/licenses_convert\(\);\s+update public\.license_settings set codes_on = true/)
    expect(SQL).not.toMatch(/(select|perform) public\.license_codes_start/)
    expect(SQL).not.toMatch(/calls_on\s*=/)
  })

  it('fixes the search_path of every function, closes each to the clients, and gives nobody the switch', () => {
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke (all|execute) on function public\\.${name}\\([^;]*\\) from public, anon`))
    }
    expect(SQL).toContain('revoke execute on function public.license_codes_start() from public, anon, authenticated, service_role;')
    expect([...SQL.matchAll(/grant [^;]* to (\w+);/g)].filter((m) => m[1] !== 'service_role').map((m) => m[0])).toEqual([
      'grant execute on function public.my_installer_activation() to authenticated;',
    ])
  })

  it('keeps the functions it replaces: no line of before is lost but the two it means to change', () => {
    const lost = (from: string, name: string) => {
      const now = new Set(body(read('0147'), name))
      return body(read(from), name).filter((line) => !now.has(line)).map((line) => line.trim())
    }
    expect(lost('0111', 'installer_activation_begin')).toEqual([])
    expect(lost('0111', 'installer_activation_record')).toEqual(['or p_expiry_day - p_issue_day > 60 or p_issue_day not between v_today - 1 and v_today + 1 then'])
    expect(lost('0111', 'my_installer_activation')).toEqual([])
    expect(lost('0146', 'car_license_call')).toEqual(['window_days constant integer := 30;', 'r := public.license_renew(v_dev.vehicle_id, v_hash, window_days);'])
    expect(body(read('0147'), 'account_delete_prepare')).toEqual(body(read('0130'), 'account_delete_prepare'))
  })
})
