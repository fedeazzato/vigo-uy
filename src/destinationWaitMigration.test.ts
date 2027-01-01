// specs/car-navigate-b2.md R1 (issue #290): migration 0153 is 0151's create_car_order with the two waiting times and nothing else. The
// behaviour runs in scripts/db-checks/car_destination_wait.mjs; this test holds the shape.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/{0151_car_record,0153_destination_wait}.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const sql = (n: string) => (Object.entries(FILES).find(([name]) => name.includes(`/${n}_`))?.[1] ?? '').replace(/\r/g, '')

function body(text: string): string {
  const start = text.indexOf('function public.create_car_order(p_kind')
  expect(start).toBeGreaterThanOrEqual(0)
  return text.slice(start, text.indexOf('$$;', start))
}

describe('migration 0153 (a destination waits 15 minutes)', () => {
  it('gives 15 minutes to navigate and 2 to every other order, from the server clock', () => {
    const b = body(sql('0153'))
    expect(b).toContain("order_wait constant interval := interval '2 minutes';")
    expect(b).toContain("destination_wait constant interval := interval '15 minutes';")
    expect(b).toContain("now() + case when p_kind = 'navigate' then destination_wait else order_wait end)")
  })

  it('changes nothing else of the function of 0151', () => {
    const undone = body(sql('0153'))
      .replace(/ {2}(order|destination)_wait constant interval := [^\n]*\n/g, '')
      .replace('kind, args, expires_at)', 'kind, args)')
      .replace(/p_kind, v_args,\n\s+now\(\) \+ case [^\n]* end\)/, 'p_kind, v_args)')
    expect(undone).toBe(body(sql('0151')))
  })

  it('grants nothing to anon', () => {
    expect(sql('0153').replace(/--.*$/gm, '')).not.toMatch(/grant [^;]* to [^;]*anon/)
  })
})
