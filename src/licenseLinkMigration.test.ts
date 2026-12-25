// specs/licenses.md (issue #270): what migration 0148 must keep. The rules themselves run in PGlite (scripts/db-checks/license_link.mjs) and in a
// local Postgres (licenses_concurrent.mjs); this test holds that applying it switches nothing, that everything new asks for the switch first,
// that the flows that link and unlink are not touched, and that only the site's functions open to a signed-in person.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/{0145,0147,0148}_*.sql', { query: '?raw', import: 'default', eager: true })
const read = (n: string) => (Object.entries(FILES).find(([f]) => f.includes(`/${n}_`))?.[1] ?? '').replace(/\r/g, '')
const SQL = read('0148').replace(/--.*$/gm, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]
const code = (name: string) => FUNCTIONS.find((f) => f[1] === name)?.[3] ?? ''
const SITE = ['answer_license_claim', 'leave_license_on_car', 'my_car_license', 'my_license_notice', 'release_my_car_with_license']

describe('migration 0148 (linking and unlinking a car)', () => {
  it('switches nothing', () => {
    expect(FUNCTIONS.length).toBeGreaterThan(15)
    expect(SQL).not.toMatch(/(codes_on|calls_on)\s*=\s*true/)
    expect(SQL).not.toMatch(/license_codes_start|licenses_convert\(\)/)
  })

  it('leaves the functions that pair, unpair, disconnect and release as they are', () => {
    const names = FUNCTIONS.map((f) => f[1])
    for (const name of ['claim_car_pairing', 'request_car_pairing', 'car_unpair', 'revoke_car_device', 'release_my_car']) expect(names).not.toContain(name)
  })

  it('asks for the switch in every trigger and in every function of the site', () => {
    for (const name of [...SITE, 'license_screen_linked', 'license_screen_unlinked', 'license_family_left']) {
      expect(code(name), name).toMatch(/not public\.licenses_on\(\)|not coalesce\(\(select s\.codes_on |and public\.licenses_on\(\)/)
    }
  })

  it('fixes the search_path of every function and opens only those of the site to a signed-in person', () => {
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke (all|execute) on function public\\.${name}\\([^;]*\\) from public, anon`))
    }
    const open = [...SQL.matchAll(/grant execute on function public\.(\w+)\([^;]* to ([^;]+);/g)].filter((m) => m[2] !== 'service_role')
    expect(open.map((m) => m[2])).toEqual(SITE.map(() => 'authenticated'))
    expect(open.map((m) => m[1]).sort()).toEqual(SITE)
  })

  it('takes the person from the session, never from a parameter', () => {
    for (const name of SITE) {
      expect(code(name), name).toContain('auth.uid()')
      expect(FUNCTIONS.find((f) => f[1] === name)?.[2].split(')')[0], name).not.toMatch(/p_(user|account|holder|vehicle)/)
    }
  })
})
