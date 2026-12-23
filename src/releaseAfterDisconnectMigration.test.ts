// specs/selling-a-car.md R4 (issue #262): what migration 0142 must keep. The rules themselves run in PGlite
// (scripts/db-checks/release_after_disconnect.mjs); this test reads the migration and holds its shape.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>(
  [
    '../supabase/migrations/0110_release_my_car.sql',
    '../supabase/migrations/0142_release_after_disconnect.sql',
  ],
  { query: '?raw', import: 'default', eager: true }
)
const sql = (n: string) =>
  (Object.entries(FILES).find(([f]) => f.includes(`/${n}_`))?.[1] ?? '')
    .replace(/\r/g, '')
    .replace(/--.*$/gm, '')
    .replace(/[ \t]+$/gm, '')
const NEW = sql('0142')

function body(src: string, name: string): string {
  const start = src.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = src.indexOf('$$', start)
  return src.slice(open, src.indexOf('$$;', open + 2))
}

describe('migration 0142 (a screen disconnected before «Liberar el auto»)', () => {
  it('changes nothing else in the release: without the new step it is 0110 word for word', () => {
    const release = body(NEW, 'release_my_car')
    const step = /\n+ {2}if v_screens = 0 then\n[\s\S]*?\n {2}end if;\n/
    expect(release).toMatch(step)
    const words = (s: string) => s.replace(/\s+/g, ' ')
    expect(words(release.replace(step, '\n').replace('v_last timestamptz;', ''))).toBe(
      words(body(sql('0110'), 'release_my_car'))
    )
  })

  it('still forgets the reported code when a screen is disconnected', () => {
    const forget = body(NEW, 'car_devices_forget_act')
    expect(forget).toContain('new.act_car_hash := null;')
    expect(forget).toContain('new.act_seen_at := null;')
  })

  it('counts and keeps for the same 30 days', () => {
    expect([...NEW.matchAll(/interval '([^']+)'/g)].map((m) => m[1])).toEqual(['30 days', '30 days'])
  })

  it('gives no client the kept code, and only signed-in people the release', () => {
    expect([...NEW.matchAll(/^grant .*$/gim)].map((m) => m[0])).toEqual([
      'grant execute on function public.release_my_car(boolean) to authenticated;',
    ])
    expect(NEW).toContain('revoke execute on function public.release_my_car(boolean) from public, anon;')
  })
})
