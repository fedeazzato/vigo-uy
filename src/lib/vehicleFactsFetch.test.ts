// fetchVehicleFacts: the per-card reads grouped behind one function (specs/my-vigo-ia.md W2; #48 will replace them).
import { describe, it, expect, vi, beforeEach } from 'vitest'

interface Result {
  data: unknown
  error: unknown
}
interface Db {
  devices: Result
  status: Result
  log: Result
  update: { serial: number | null } | null
  tables: string[]
}
const db = vi.hoisted(
  (): Db => ({
    devices: { data: [], error: null },
    status: { data: null, error: null },
    log: { data: null, error: null },
    update: null,
    tables: [],
  })
)

vi.mock('./supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      db.tables.push(table)
      const result = () =>
        table === 'car_devices' ? db.devices : table === 'car_status' ? db.status : db.log
      const builder = {
        select: () => builder,
        order: () => builder,
        limit: () => builder,
        maybeSingle: () => Promise.resolve(result()),
        then: (resolve: (v: unknown) => void) => resolve(result()),
      }
      return builder
    },
  },
}))
vi.mock('./carReleases', () => ({ fetchMyCarUpdate: () => Promise.resolve(db.update) }))

import { NO_REPORT, fetchReportedCar, fetchVehicleFacts, resetReportedCarCache, resetVehicleFactsCache } from './vehicleFacts'
import { resetCarDeviceReportedColumns } from './carLink'

const device = (over: Record<string, unknown>) => ({
  id: 'd',
  name: 'Vigo',
  app_version: null,
  last_seen_at: null,
  revoked_at: null,
  ...over,
})

describe('fetchVehicleFacts', () => {
  beforeEach(() => {
    resetVehicleFactsCache()
    resetReportedCarCache()
    resetCarDeviceReportedColumns()
    db.tables = []
    db.devices = { data: [], error: null }
    db.status = { data: null, error: null }
    db.log = { data: null, error: null }
    db.update = null
  })

  it('takes the newest active screen for «visto» and the app version, and ignores revoked ones', async () => {
    db.devices = {
      data: [
        device({ id: 'old', app_version: '2.0', last_seen_at: '2026-12-01T10:00:00Z' }),
        device({ id: 'new', app_version: '2.38', last_seen_at: '2026-12-02T10:00:00Z' }),
        device({ id: 'gone', app_version: '9.9', last_seen_at: '2026-12-03T10:00:00Z', revoked_at: '2026-12-03T11:00:00Z' }),
      ],
      error: null,
    }
    db.status = { data: { odometer_km: 18420, observed_at: '2026-12-02T09:59:00Z', fw_version: '1.4.2' }, error: null }
    db.update = { serial: 12 }
    const f = await fetchVehicleFacts()
    expect(f).toEqual({
      hasCar: true,
      odometer: { km: 18420, at: '2026-12-02T09:59:00Z' },
      lastSeenAt: '2026-12-02T10:00:00Z',
      firmware: '1.4.2',
      appVersion: '2.38',
      updateSerial: 12,
      reportedModel: null, // nothing reported: nothing is invented
      reportedColor: null,
      reported: NO_REPORT,
    })
    expect(db.tables).not.toContain('car_odometer_log') // the status had the odometer
  })

  it("reports the car's model and color from the newest active screen", async () => {
    db.devices = {
      data: [
        device({ id: 'a', last_seen_at: '2026-12-02T10:00:00Z', reported_model: 'E2', reported_trim: 2, reported_at: '2026-12-01T10:00:00Z' }),
        device({
          id: 'b',
          reported_model: 'E2+',
          reported_trim: 3,
          reported_color: 'Verde',
          reported_color_index: 8,
          reported_at: '2026-12-02T08:00:00Z',
        }),
        device({ id: 'gone', reported_model: 'E2', reported_trim: 2, reported_at: '2026-12-03T08:00:00Z', revoked_at: '2026-12-03T09:00:00Z' }),
      ],
      error: null,
    }
    const f = await fetchVehicleFacts()
    expect(f.reportedModel).toBe('E2+')
    expect(f.reportedColor).toBe('Verde')
    expect(f.reported).toMatchObject({ trim: 3, colorIndex: 8, modelConflict: true, colorConflict: false })
    // The report alone, for the rule that applies it once.
    expect(await fetchReportedCar()).toMatchObject({ model: 'E2+', color: 'Verde' })
  })

  it('a failed devices read is «nothing reported»', async () => {
    db.devices = { data: null, error: { message: 'boom' } }
    expect(await fetchReportedCar()).toEqual(NO_REPORT)
  })

  it('falls back to the newest daily odometer reading when the status has none', async () => {
    db.devices = { data: [device({})], error: null }
    db.status = { data: { odometer_km: null, observed_at: 'x', fw_version: null }, error: null }
    db.log = { data: { day: '2026-12-01', odometer_km: 17520 }, error: null }
    const f = await fetchVehicleFacts()
    expect(f.odometer).toEqual({ km: 17520, at: null })
  })

  it('has no car without an active screen, and a failed read only leaves its facts out', async () => {
    db.devices = { data: [device({ revoked_at: '2026-12-01T00:00:00Z' })], error: null }
    db.status = { data: null, error: { message: 'no such table' } }
    const f = await fetchVehicleFacts()
    expect(f.hasCar).toBe(false)
    expect(f.odometer).toBeNull()
    expect(f.firmware).toBeNull()
    expect(f.updateSerial).toBeNull()
  })

  it('shares one read between cards mounted together', async () => {
    db.devices = { data: [device({})], error: null }
    const [a, b] = [fetchVehicleFacts(1000), fetchVehicleFacts(2000)]
    expect(a).toBe(b)
    expect(db.tables.filter((t) => t === 'car_devices')).toHaveLength(1)
  })
})
