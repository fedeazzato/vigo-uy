import { describe, it, expect, vi } from 'vitest'

// The client is a recorder of the query chain, so the reader's filters can be checked without a database.
const calls = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./supabaseClient', () => {
  const chain = {
    select: (c: string) => (calls.log.push(`select ${c}`), chain),
    eq: (c: string, v: string) => (calls.log.push(`eq ${c}=${v}`), chain),
    order: (c: string) => (calls.log.push(`order ${c}`), chain),
    range: (a: number, b: number) => (calls.log.push(`range ${a}-${b}`), Promise.resolve({ data: [], error: null })),
  }
  return { supabase: { from: (t: string) => (calls.log.push(`from ${t}`), chain) } }
})

import {
  EXPORT_SOURCES,
  MAX_ROWS,
  PAGE_SIZE,
  carChargesCsv,
  carTripsCsv,
  collectAccountData,
  exportFileName,
  exportFiles,
  localDateTime,
  readSource,
  supabasePageReader,
  type ExportSource,
  type PageReader,
} from './accountExport'

const source = (table: string, extra: Partial<ExportSource> = {}): ExportSource => ({ table, scope: 'family', order: ['id'], ...extra })
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `r${from + i}` }))

describe('readSource', () => {
  it('reads page after page until a short page', async () => {
    const reader = vi.fn<PageReader>(async (_s, _c, from) => ({ data: rows(from === 0 ? PAGE_SIZE : 3, from), error: null }))
    const read = await readSource(source('car_drive_samples'), 'u1', reader)
    expect(read).toMatchObject({ truncated: false, missing: false })
    expect(read.rows).toHaveLength(PAGE_SIZE + 3)
    expect(reader.mock.calls.map((c) => [c[2], c[3]])).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, 2 * PAGE_SIZE - 1],
    ])
  })

  it('gives an empty table as no rows', async () => {
    const read = await readSource(source('car_orders'), 'u1', async () => ({ data: [], error: null }))
    expect(read).toEqual({ rows: [], truncated: false, missing: false })
  })

  it('marks a table the database does not have yet as missing (a migration not applied)', async () => {
    for (const code of ['42P01', 'PGRST205']) {
      const read = await readSource(source('car_fault_events'), 'u1', async () => ({ data: null, error: { code, message: 'x' } }))
      expect(read.missing).toBe(true)
    }
  })

  it('asks again with the next column set when a column is missing, and is missing only when none works', async () => {
    const asked: string[] = []
    const reader: PageReader = async (_s, columns) => {
      asked.push(columns)
      return columns === 'a, b' ? { data: null, error: { code: '42703', message: 'no b' } } : { data: rows(1), error: null }
    }
    const read = await readSource(source('car_devices', { columns: ['a, b', 'a'] }), 'u1', reader)
    expect(asked).toEqual(['a, b', 'a'])
    expect(read.rows).toHaveLength(1)
    const none = await readSource(source('car_devices', { columns: ['a, b', 'a'] }), 'u1', async () => ({
      data: null,
      error: { code: '42703', message: 'x' },
    }))
    expect(none.missing).toBe(true)
  })

  it('throws on any other failure: a file that silently lacks a table is worse than none', async () => {
    await expect(
      readSource(source('trip_logs'), 'u1', async () => ({ data: null, error: { code: '57014', message: 'timeout' } }))
    ).rejects.toThrow('trip_logs: timeout')
  })

  it('stops at the cap and says the table was cut', async () => {
    const reader = vi.fn<PageReader>(async (_s, _c, from) => ({ data: rows(PAGE_SIZE, from), error: null }))
    const read = await readSource(source('car_drive_samples'), 'u1', reader)
    expect(read).toMatchObject({ truncated: true, missing: false })
    expect(read.rows).toHaveLength(MAX_ROWS)
    expect(reader).toHaveBeenCalledTimes(MAX_ROWS / PAGE_SIZE)
  })
})

describe('supabasePageReader', () => {
  it('filters the person-keyed tables by the person and orders by the key', async () => {
    calls.log = []
    await supabasePageReader(EXPORT_SOURCES.find((s) => s.table === 'trip_logs')!, '*', 0, 999, 'u1')
    expect(calls.log).toEqual(['from trip_logs', 'select *', 'eq user_id=u1', 'order id', 'range 0-999'])
    calls.log = []
    await supabasePageReader(EXPORT_SOURCES.find((s) => s.table === 'profiles')!, '*', 0, 999, 'u1')
    expect(calls.log).toContain('eq id=u1')
  })

  it('leaves the family tables to Row Level Security (no person filter)', async () => {
    calls.log = []
    await supabasePageReader(EXPORT_SOURCES.find((s) => s.table === 'car_battery_samples')!, '*', 0, 999, 'u1')
    expect(calls.log.some((l) => l.startsWith('eq '))).toBe(false)
  })
})

describe('EXPORT_SOURCES', () => {
  it('never reads the Bóveda, and reads the screens with the granted columns only', () => {
    expect(EXPORT_SOURCES.some((s) => s.table.startsWith('vault'))).toBe(false)
    const devices = EXPORT_SOURCES.find((s) => s.table === 'car_devices')!
    expect(devices.columns?.every((c) => !c.includes('*') && !c.includes('public_key'))).toBe(true)
    expect(new Set(EXPORT_SOURCES.map((s) => s.table)).size).toBe(EXPORT_SOURCES.length)
  })
})

describe('collectAccountData', () => {
  it('holds every source, the missing ones and the left-out ones in `omitted`, and the members with their public names', async () => {
    const reader: PageReader = async (s) => {
      if (s.table === 'car_fault_events') return { data: null, error: { code: 'PGRST205', message: 'no table' } }
      if (s.table === 'vehicle_members') return { data: [{ user_id: 'u1' }, { user_id: 'u2' }], error: null }
      return { data: [], error: null }
    }
    const data = await collectAccountData(
      { id: 'u1', email: 'ana@example.com' },
      { reader, names: async () => ({ u1: 'Ana' }), now: new Date('2026-12-18T12:00:00Z') }
    )
    expect(data).toMatchObject({ format: 'wikivigo-mis-datos', version: 1, created_at: '2026-12-18T12:00:00.000Z' })
    expect(Object.keys(data.tables)).toHaveLength(EXPORT_SOURCES.length - 1)
    expect(data.omitted[0]).toEqual({ table: 'car_fault_events', reason: 'no_disponible' })
    expect(data.omitted.some((o) => o.table === 'vault_*')).toBe(true)
    expect(data.tables.vehicle_members).toEqual([
      { user_id: 'u1', display_name: 'Ana' },
      { user_id: 'u2', display_name: null },
    ])
  })
})

describe('the CSV files', () => {
  const header = (csv: string) => csv.split('\r\n')[0]

  it('an empty set gives the header only', () => {
    expect(carTripsCsv([])).toBe(header(carTripsCsv([])))
    expect(carChargesCsv([])).toBe(header(carChargesCsv([])))
    expect(header(carChargesCsv([]))).toContain('Energía cargada (kWh)')
  })

  it('writes the car trips oldest first, numbers as numbers and missing values empty', () => {
    const csv = carTripsCsv([
      { started_at: '2026-12-02T10:00:00Z', ended_at: '2026-12-02T11:00:00Z', distance_km: 40.5, energy_kwh: 6.2 },
      { started_at: '2026-12-01T10:00:00Z', ended_at: '2026-12-01T10:30:00Z', distance_km: 12, energy_kwh: null, temp_c: -2 },
    ]).split('\r\n')
    expect(csv).toHaveLength(3)
    expect(csv[1]).toContain(',12,,')
    expect(csv[1]).toContain(',-2,') // a negative number is not a formula
    expect(csv[2]).toContain(',40.5,6.2,')
  })

  it('writes the charges with the estimated capacity', () => {
    const [, line] = carChargesCsv([
      { started_at: '2026-12-01T01:00:00Z', ended_at: '2026-12-01T05:00:00Z', energy_kwh: 30, start_soc: 20, end_soc: 80, capacity_kwh: 50 },
    ]).split('\r\n')
    expect(line.endsWith(',30,20,80,,,50')).toBe(true)
  })

  it('dates are local «AAAA-MM-DD HH:MM», empty when absent', () => {
    expect(localDateTime(new Date(2026, 11, 18, 9, 5).toISOString())).toBe('2026-12-18 09:05')
    expect(localDateTime(null)).toBe('')
    expect(localDateTime('no es fecha')).toBe('no es fecha')
  })
})

describe('the ZIP contents', () => {
  it('has datos.json and the three CSV files with the BOM, the trips quoted and guarded', () => {
    const files = exportFiles({
      format: 'wikivigo-mis-datos',
      version: 1,
      created_at: '2026-12-18T12:00:00.000Z',
      account: { id: 'u1', email: null },
      tables: {
        trip_logs: [
          { trip_date: '2026-12-02', title: '=HYPERLINK("x")', notes: 'con, coma', charging_stops: [], is_public: true },
          { trip_date: '2026-12-01', title: 'Primero', notes: 'línea\notra', charging_stops: [], is_public: false },
        ],
      },
      truncated: [],
      omitted: [],
    })
    expect(files.map((f) => f.name)).toEqual(['datos.json', 'viajes.csv', 'viajes-del-auto.csv', 'cargas-del-auto.csv'])
    expect((JSON.parse(files[0].data) as { account: { id: string } }).account.id).toBe('u1')
    const trips = files[1].data
    expect(trips.startsWith('\ufeffFecha,Título')).toBe(true)
    expect(trips.indexOf('Primero')).toBeLessThan(trips.indexOf('HYPERLINK'))
    expect(trips).toContain(`"'=HYPERLINK(""x"")"`)
    expect(trips).toContain('"con, coma"')
    expect(trips).toContain('"línea\notra"')
    expect(files[2].data.startsWith('\ufeffInicio,Fin')).toBe(true)
  })

  it('is named with the local date', () => {
    expect(exportFileName(new Date(2026, 0, 5, 23, 59))).toBe('wikivigo-mis-datos-2026-01-05.zip')
  })
})
