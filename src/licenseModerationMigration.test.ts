// specs/licenses.md (issue #271): what migration 0149 must keep. The rules themselves run in PGlite (scripts/db-checks/license_moderation.mjs) and
// in a local Postgres (licenses_concurrent.mjs); this test holds that applying it switches nothing, that every action checks the moderator and
// the switch before anything else, and that a signed-in person opens only the site's functions.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0149_*.sql', { query: '?raw', import: 'default', eager: true })
const RAW = (Object.values(FILES)[0] ?? '').replace(/\r/g, '')
const SQL = RAW.replace(/--.*$/gm, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]
const code = (name: string) => FUNCTIONS.find((f) => f[1] === name)?.[3] ?? ''
const LIST = ['admin_installer_activation_add', 'admin_installer_activation_set_limits', 'admin_installer_activation_set_revoked']
const ONE = ['admin_license_deactivate', 'admin_license_give', 'admin_license_move_back', 'admin_license_return', 'admin_license_suspend']
const MINE = ['my_licenses', 'my_licenses_on_delete']
const firstStep = (name: string) => /\bbegin\s+([^;]+);/.exec(code(name))?.[1]

describe('migration 0149 (the owner’s view and moderation)', () => {
  it('switches nothing, and says that it is not applied', () => {
    expect(FUNCTIONS.length).toBeGreaterThan(15)
    expect(SQL).not.toMatch(/update public\.license_settings/)
    expect(SQL).not.toMatch(/license_codes_start|licenses_convert\(\)/)
    expect(RAW).toContain('NOT APPLIED')
  })

  it('checks the moderator before anything else', () => {
    for (const name of [...LIST, 'admin_license_grant', 'admin_license_list', 'license_moderate']) expect(firstStep(name), name).toBe('perform public.assert_moderator()')
    for (const name of ONE) expect(firstStep(name), name).toBe('l := public.license_moderate(p_license)')
  })

  it('asks for the switch before a license moves or is mentioned', () => {
    for (const name of ['license_moderate', 'admin_license_grant']) expect(code(name), name).toMatch(/if not public\.licenses_on\(\) then\s+raise exception/)
    for (const name of LIST) expect(code(name), name).toContain('v_on := public.licenses_on()')
    for (const name of [...MINE, 'admin_license_list']) expect(code(name), name).toMatch(/codes_on[\s\S]*?'licenses', false/)
  })

  it('writes down every action with the moderator who did it', () => {
    for (const name of [...ONE, 'admin_license_grant']) expect(code(name), name).toContain('auth.uid()')
    expect(SQL).toMatch(/'granted', 'moved_back'\)\)/)
  })

  it('fixes the search_path of every function and opens only those of the site to a signed-in person', () => {
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^;]*\\) from public, anon`))
    }
    const open = [...SQL.matchAll(/grant execute on function public\.(\w+)\([^;]* to ([^;]+);/g)]
    expect(new Set(open.map((m) => m[2]))).toEqual(new Set(['authenticated']))
    expect(open.map((m) => m[1]).sort()).toEqual([...LIST, ...ONE, ...MINE, 'admin_license_grant', 'admin_license_list'].sort())
  })

  it('reads the person’s own licenses from the session, with no parameter', () => {
    for (const name of MINE) {
      expect(SQL).toContain(`function public.${name}()`)
      expect(code(name), name).toContain('l.holder = auth.uid()')
    }
  })
})
