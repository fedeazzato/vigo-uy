// Issue #48: inside Mi Vigo the car facts are worked out from the shared car link (one read of devices and status) plus two extras.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { carDevice } from '../test/carLinkFixtures'

interface Db {
  log: { data: unknown; error: unknown }
  update: { serial: number | null } | null
  tables: string[]
}
const db = vi.hoisted((): Db => ({ log: { data: null, error: null }, update: null, tables: [] }))

vi.mock('./supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      db.tables.push(table)
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => Promise.resolve(db.log),
      }
      return builder
    },
  },
}))
vi.mock('./carReleases', () => ({ fetchMyCarUpdate: () => Promise.resolve(db.update) }))

import { NO_REPORT, factsFromLink, fetchFactsExtras, resetFactsExtrasCache } from './vehicleFacts'

const NO_EXTRAS = { updateSerial: null, odometerLog: null }
const status = (over: Record<string, unknown> = {}) =>
  ({ vehicle_id: 'v1', observed_at: '2026-12-02T10:00:00Z', odometer_km: 18420, fw_version: '1.4.2', ...over }) as never

beforeEach(() => {
  resetFactsExtrasCache()
  db.log = { data: null, error: null }
  db.update = null
  db.tables = []
})

describe('factsFromLink', () => {
  it('takes the newest active screen for «visto» and the app version, and ignores revoked ones', () => {
    const facts = factsFromLink(
      {
        devices: [
          carDevice({ id: 'a', last_seen_at: '2026-12-02T09:00:00Z', app_version: '2.37' }),
          carDevice({ id: 'b', last_seen_at: '2026-12-02T09:59:00Z', app_version: '2.38' }),
          carDevice({ id: 'c', last_seen_at: '2026-12-02T09:59:59Z', app_version: '9.9', revoked_at: '2026-12-02T09:59:59Z' }),
        ],
        status: status(),
      },
      { updateSerial: 12, odometerLog: null }
    )
    expect(facts).toEqual({
      hasCar: true,
      odometer: { km: 18420, at: '2026-12-02T10:00:00Z' },
      lastSeenAt: '2026-12-02T09:59:00Z',
      firmware: '1.4.2',
      appVersion: '2.38',
      updateSerial: 12,
      reportedModel: null,
      reportedColor: null,
      reported: NO_REPORT,
    })
  })

  it('falls back to the daily odometer reading when the status has none, only with a screen', () => {
    const noOdometer = status({ odometer_km: null })
    expect(factsFromLink({ devices: [carDevice()], status: noOdometer }, { ...NO_EXTRAS, odometerLog: 17000 }).odometer).toEqual({
      km: 17000,
      at: null,
    })
    expect(factsFromLink({ devices: [], status: noOdometer }, { ...NO_EXTRAS, odometerLog: 17000 }).odometer).toBeNull()
  })

  it('no active screen = no car; nothing known yet is no car either', () => {
    expect(factsFromLink({ devices: [carDevice({ revoked_at: '2026-12-01T00:00:00Z' })], status: null }, NO_EXTRAS).hasCar).toBe(false)
    expect(factsFromLink({ devices: null, status: null }, NO_EXTRAS)).toMatchObject({ hasCar: false, firmware: null })
  })
})

describe('fetchFactsExtras', () => {
  it('reads the updater serial; the odometer log only when asked', async () => {
    db.update = { serial: 12 }
    db.log = { data: { day: '2026-12-01', odometer_km: 17000 }, error: null }
    expect(await fetchFactsExtras(false)).toEqual({ updateSerial: 12, odometerLog: null })
    expect(db.tables).toEqual([])
    resetFactsExtrasCache()
    expect(await fetchFactsExtras(true)).toEqual({ updateSerial: 12, odometerLog: 17000 })
    expect(db.tables).toEqual(['car_odometer_log'])
  })

  it('a failed read only leaves its fact out, and cards mounted together share one read', async () => {
    db.log = { data: null, error: { message: 'boom' } }
    const a = fetchFactsExtras(true)
    const b = fetchFactsExtras(true)
    expect(a).toBe(b)
    expect(await a).toEqual({ updateSerial: null, odometerLog: null })
    expect(db.tables).toEqual(['car_odometer_log'])
  })
})
