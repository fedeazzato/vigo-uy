// specs/several-cars-per-family.md step S1 (issue #233): what migration 0151 must never become. The rules are run against a real Postgres by
// scripts/db-checks/car_record.mjs (and car_record_concurrent.mjs); this test holds its shape: an order and a guest mode request are handed
// over by car and never by family, the code of a car is granted to nobody, and signed-out callers gain nothing.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0151_car_record.sql', { query: '?raw', import: 'default', eager: true })
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  return LINES.slice(start, LINES.indexOf('$$;', start))
}

describe('migration 0151 (the car record)', () => {
  it("is found and says it is not applied without the lead's OK", () => {
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it("the poll hands over only its own car's orders and guest mode request", () => {
    const poll = body('car_poll_orders')
    expect(poll).toMatch(/where o\.car_id = g\.accepted_car and o\.state = 'queued'/)
    expect(poll).toMatch(/where r\.car_id = g\.accepted_car and r\.state = 'pending'/)
    expect(poll).not.toMatch(/[or]\.vehicle_id/)
  })

  it('every order and every request is written with its car, and the database asks for it', () => {
    expect(LINES).toMatch(/insert into public\.car_orders \(vehicle_id, car_id,/)
    expect(LINES).toMatch(/insert into public\.car_guest_requests \(vehicle_id, car_id,/)
    expect(LINES.match(/alter column car_id set not null/g)).toHaveLength(3)
    expect(LINES.match(/foreign key \(car_id, vehicle_id\) references public\.cars \(id, vehicle_id\)/g)).toHaveLength(3)
  })

  it('with the licenses: a car whose screen reports another code is not taken for this one, and a poll never waits for a family', () => {
    expect(body('car_place_screen')).toMatch(/d\.car_id = car and d\.revoked_at is null and d\.act_car_hash <> p_hash/)
    const store = body('car_act_store')
    expect(store).toMatch(/from public\.vehicles v where v\.id = v_vehicle for key share skip locked;\s*if not found then\s*return;/)
    expect(store.indexOf('skip locked')).toBeLessThan(store.indexOf('update public.car_devices'))
    expect(LINES).not.toMatch(/licenses?_/) // it names nothing of them: they follow the screens with their own triggers (0148)
  })

  it('the code of a car is granted to nobody, and signed-out callers get only the pairing code, as before', () => {
    expect(LINES).toMatch(/revoke all on public\.cars from public, anon, authenticated;/)
    expect(LINES.match(/grant [^;]* on public\.cars to [^;]*;/g)).toEqual([
      'grant select (id, vehicle_id, name, created_at, released_at) on public.cars to authenticated;',
    ])
    const toAnon = [...LINES.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to ([^;]*);/g)].filter((m) => /\banon\b/.test(m[2]))
    expect(toAnon.map((m) => m[1])).toEqual(['request_car_pairing'])
  })
})
