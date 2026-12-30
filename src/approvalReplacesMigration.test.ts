// specs/car-link-phase0.md R9 (issue #283): what migration 0152 must never become. The rules are run against a real Postgres by
// scripts/db-checks/car_approval_replaces.mjs; this test holds the shape: the two functions are the ones of 0103 and 0151 but for the lines of
// #283, an earlier screen gives way only when it has been silent since the consent, and signed-out callers gain nothing.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/{0103,0151,0152}_*.sql', { query: '?raw', import: 'default', eager: true })
const raw = (n: string) => Object.entries(FILES).find(([f]) => f.includes(`/${n}_`))?.[1] ?? ''
const code = (n: string) => raw(n).replace(/--.*$/gm, '').replace(/\r/g, '')

function body(n: string, name: string): string {
  const sql = code(n)
  const start = sql.indexOf(`function public.${name}(`)
  expect(start, `${n} ${name}`).toBeGreaterThanOrEqual(0)
  return sql.slice(start, sql.indexOf('\n$$;', start))
}
const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
/** The lines of `was` that are not in `now`, in order of appearance. */
const gone = (was: string, now: string) => {
  const left = lines(now)
  return lines(was).filter((l) => {
    const i = left.indexOf(l)
    if (i >= 0) left.splice(i, 1)
    return i < 0
  })
}

describe('migration 0152 (the approval replaces the earlier screen)', () => {
  it("is found and says it is not applied without the lead's OK", () => {
    expect(raw('0152')).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('installer_link_consent only loses the «linked» refusal', () => {
    expect(gone(body('0103', 'installer_link_consent'), body('0152', 'installer_link_consent'))).toEqual([
      'elsif exists (',
      'select 1 from public.car_devices d where d.vehicle_id = v_vehicle and d.revoked_at is null and d.act_car_hash = v_hash',
      ') then',
      "v_reason := 'linked';",
    ])
  })

  it('one open consent per car: a new one withdraws those of other accounts, once it is accepted', () => {
    const b = body('0152', 'installer_link_consent')
    const refused = b.indexOf("'reason', v_reason")
    const withdraw = b.indexOf('c.car_hash = v_hash and c.user_id <> v_uid and c.used_at is null')
    expect(refused).toBeGreaterThan(0)
    expect(withdraw).toBeGreaterThan(refused)
    expect(b.indexOf('insert into public.car_link_consents')).toBeGreaterThan(withdraw)
  })

  it('request_car_pairing loses only the lines that change, and its answer is the same', () => {
    expect(gone(body('0151', 'request_car_pairing'), body('0152', 'request_car_pairing'))).toEqual(['if v_place.refused is null then'])
    const answer = (n: string) => body(n, 'request_car_pairing').split('return jsonb_build_object(')[1]
    expect(answer('0152')).toBe(answer('0151'))
  })

  it('a screen that was connected or called after the consent is never replaced, and the approver is who ends the old one', () => {
    const b = body('0152', 'request_car_pairing')
    expect(b).toMatch(/and \(d\.created_at >= v_consent\.created_at or d\.last_seen_at > v_consent\.created_at\)/)
    expect(b.match(/revoked_at = now\(\)/g)).toHaveLength(1)
    expect(b).toMatch(
      /set revoked_at = now\(\), revoked_by = v_consent\.user_id\s+where d\.vehicle_id = v_consent\.vehicle_id and d\.revoked_at is null and d\.act_car_hash = v_hash;/
    )
  })

  it('a car disconnected from its own screen withdraws its family’s open consent, and only that', () => {
    expect(code('0152')).toMatch(/new\.revoked_by is null and old\.act_car_hash is not null\)/)
    expect(body('0152', 'car_link_consent_withdraw')).toMatch(/c\.vehicle_id = old\.vehicle_id and c\.car_hash = old\.act_car_hash and c\.used_at is null/)
  })

  it('adds nothing to what a signed-out caller may do', () => {
    const grants = code('0152').match(/grant [^;]+;/g)
    expect(grants).toEqual([
      'grant execute on function public.installer_link_consent(text, boolean) to authenticated;',
      'grant execute on function public.request_car_pairing(text, text, text) to anon, authenticated;',
    ])
  })
})
