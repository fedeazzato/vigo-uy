// specs/car-pin-confirm.md (issue #272): what migration 0150 must keep. The rules themselves run in PGlite (scripts/db-checks/car_pin_confirm.mjs)
// and in a local Postgres (car_pin_concurrent.mjs); this test holds that it touches nothing that exists, asks for no switch, opens only the two
// functions of the page, and never sees a PIN.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0150_car_pin_confirm.sql', { query: '?raw', import: 'default', eager: true })
const SQL = (Object.values(FILES)[0] ?? '').replace(/--.*$/gm, '').replace(/\r/g, '')
const FUNCTIONS = [...SQL.matchAll(/create or replace function public\.(\w+)\(([\s\S]*?)\$\$([\s\S]*?)\$\$;/g)]
const SITE = ['my_pin_request', 'answer_pin_request']

describe('migration 0150 (a new PIN is confirmed on the phone)', () => {
  it('adds one table and its functions, and changes nothing that exists', () => {
    expect(FUNCTIONS.map((f) => f[1])).toEqual(['car_pin_guard', 'car_pin_request', 'car_pin_poll', 'car_pin_may_answer', ...SITE])
    expect(SQL.match(/create table[^(]*/g)).toEqual(['create table if not exists public.car_pin_requests '])
    expect(SQL).not.toMatch(/drop |create trigger|add column/i)
    expect(SQL.match(/alter table[^;]*/g)).toEqual(['alter table public.car_pin_requests enable row level security'])
    expect(SQL).not.toMatch(/(update|insert into|delete from) public\.(?!car_pin_requests)/)
  })

  it('does not depend on the licenses, nor on their switches', () => {
    expect(SQL).not.toMatch(/license|codes_on|calls_on/)
  })

  it('does not move when the car was last seen, nor the guard of the other actions', () => {
    expect(SQL).not.toMatch(/last_seen_at|last_request_ts|car_device_accept/)
  })

  it('keeps the table private and opens only the page to a signed-in person', () => {
    expect(SQL).toContain('revoke all on public.car_pin_requests from public, anon, authenticated;')
    expect(SQL).not.toMatch(/create policy/i)
    for (const [, name, head] of FUNCTIONS) {
      expect(head, name).toContain('set search_path = public')
      expect(SQL, name).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^;]*\\) from public, anon`))
    }
    const grants = [...SQL.matchAll(/grant execute on function public\.(\w+)\([^;]* to ([^;]+);/g)].map((m) => [m[1], m[2]])
    expect(grants).toEqual([['car_pin_request', 'service_role'], ['car_pin_poll', 'service_role'], ['my_pin_request', 'authenticated'], ['answer_pin_request', 'authenticated']])
  })

  it('takes the person from the session', () => {
    for (const [, name, head, code] of FUNCTIONS.filter((f) => SITE.includes(f[1]))) {
      expect(code, name).toMatch(/if auth\.uid\(\) is null then\s+raise exception/)
      expect(head.split(')')[0], name).toMatch(/^p_code text(, p_accept boolean)?$/)
    }
  })
})
