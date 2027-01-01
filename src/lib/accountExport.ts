// «Descargar mis datos» (specs/account-data-export.md, issue #215): everything the account and its family's car sent, read in the
// browser through Row Level Security (nothing new becomes readable), as one ZIP with datos.json and three CSV files. Account deletion
// (#216) offers this same download first.
import { supabase } from './supabaseClient'
import { fetchAuthorNames } from './communityData'
import { CAR_DEVICE_COLUMN_SETS } from './carLink'
import { csvFileText, toCsv, tripLogsCsv } from './csvExport'
import { zipStore } from './zipStore'
import type { TripLog } from '../types'

/** A row as the database returns it. */
export type ExportRow = Record<string, unknown>

export interface ExportSource {
  table: string
  /** `own`: the person's rows (`ownColumn = me`); `family`: the family car's rows, which RLS limits to the caller's family. */
  scope: 'own' | 'family'
  ownColumn?: string
  /** Column lists to try in order: the next one is asked only when the database lacks a column of the previous one (42703). */
  columns?: string[]
  /** The key the pages are read in (unique, so no row is read twice or missed). */
  order: string[]
}

/** Every table of the file (E4); the left-out ones are in OMITTED with the reason. */
export const EXPORT_SOURCES: ExportSource[] = [
  { table: 'profiles', scope: 'own', ownColumn: 'id', order: ['id'] },
  { table: 'service_entries', scope: 'own', order: ['id'] },
  { table: 'trip_logs', scope: 'own', order: ['id'] },
  { table: 'part_purchases', scope: 'own', order: ['id'] },
  { table: 'insurance_quotes', scope: 'own', columns: ['*, insurance_quote_addons(*)', '*'], order: ['id'] },
  { table: 'charging_stations', scope: 'own', order: ['id'] },
  { table: 'station_reports', scope: 'own', order: ['id'] },
  { table: 'content_comments', scope: 'own', order: ['id'] },
  { table: 'content_reactions', scope: 'own', order: ['id'] },
  { table: 'content_follows', scope: 'own', order: ['id'] },
  { table: 'notifications', scope: 'own', order: ['id'] },
  { table: 'route_plans', scope: 'own', order: ['id'] },
  { table: 'vehicle_config_snapshots', scope: 'own', order: ['id'] },
  { table: 'installer_reports', scope: 'own', order: ['id'] },
  { table: 'vehicles', scope: 'family', order: ['id'] },
  { table: 'vehicle_members', scope: 'family', order: ['user_id'] },
  { table: 'vehicle_data_sharing', scope: 'family', order: ['vehicle_id'] },
  // 0151. Explicit columns: the car's request-code hash is not granted.
  { table: 'cars', scope: 'family', columns: ['id, vehicle_id, name, created_at, released_at'], order: ['id'] },
  {
    table: 'car_devices',
    scope: 'family',
    // Explicit columns only: the public key and the counters are not granted (0045); the reported ones exist from 0094, the car from 0151.
    columns: CAR_DEVICE_COLUMN_SETS,
    order: ['id'],
  },
  { table: 'car_status', scope: 'family', order: ['vehicle_id'] },
  { table: 'car_orders', scope: 'family', order: ['id'] },
  { table: 'car_trip_drafts', scope: 'family', order: ['id'] },
  // 0154: the routes of one's own trips as published (what anyone reads), and the places the family hides.
  { table: 'trip_routes', scope: 'own', ownColumn: 'trip_logs.user_id', columns: ['*, trip_logs!inner(user_id)'], order: ['trip_id'] },
  { table: 'trip_hidden_places', scope: 'family', order: ['id'] },
  { table: 'trip_hidden_uses', scope: 'family', order: ['trip_id', 'place_id'] },
  { table: 'car_charge_drafts', scope: 'family', order: ['id'] },
  { table: 'car_odometer_log', scope: 'family', order: ['day'] },
  { table: 'car_battery_samples', scope: 'family', order: ['id'] },
  { table: 'car_drive_samples', scope: 'family', order: ['id'] },
  { table: 'car_fault_events', scope: 'family', order: ['id'] },
  { table: 'car_diagnostics', scope: 'family', order: ['id'] },
  { table: 'car_update_status', scope: 'family', order: ['vehicle_id'] },
]

/** What the file does not hold, and why (the reasons are in Spanish: they are read by the person who opens the file). */
export const OMITTED: { table: string; reason: string }[] = [
  { table: 'vault_*', reason: 'La Bóveda está cifrada: solo tu llave la abre, así que en un archivo no sirve.' },
  { table: 'car_location, car_parking_spots', reason: 'La ubicación del auto no se lee como tabla; se guarda 7 días.' },
  { table: 'car_diagnostic_parts, installer_report_parts', reason: 'Son los registros comprimidos de cada informe; el resumen está en este archivo.' },
  { table: 'car_guest_state, car_link_consents, vehicle_invites, car_pairing_requests', reason: 'Datos internos del servidor o códigos de un solo uso.' },
]

export const PAGE_SIZE = 1000
export const MAX_ROWS = 50_000

/** The database lacks the table or a column: a migration not applied yet (E7). */
export function isMissingRelation(error: { code?: string } | null | undefined): boolean {
  return !!error && (error.code === '42P01' || error.code === 'PGRST205' || error.code === '42703')
}

export interface PageResult {
  data: ExportRow[] | null
  error: { code?: string; message: string } | null
}

/** Reads rows from..to (inclusive) of a source with the given columns. Injected in tests. */
export type PageReader = (source: ExportSource, columns: string, from: number, to: number, userId: string) => Promise<PageResult>

// The table name is a string from the list above, so the typed client is used through this narrow shape.
interface LooseQuery {
  select(columns: string): LooseQuery
  eq(column: string, value: string): LooseQuery
  order(column: string, options: { ascending: boolean }): LooseQuery
  range(from: number, to: number): PromiseLike<PageResult>
}

export const supabasePageReader: PageReader = async (source, columns, from, to, userId) => {
  const client = supabase
  if (!client) return { data: [], error: null }
  let query = (client.from as unknown as (table: string) => LooseQuery)(source.table).select(columns)
  if (source.scope === 'own') query = query.eq(source.ownColumn ?? 'user_id', userId)
  for (const column of source.order) query = query.order(column, { ascending: true })
  return query.range(from, to)
}

export interface TableRead {
  rows: ExportRow[]
  truncated: boolean
  missing: boolean
}

/** Every row of one source, page by page; throws on any error but a missing table or column. */
export async function readSource(source: ExportSource, userId: string, reader: PageReader = supabasePageReader): Promise<TableRead> {
  const columnSets = source.columns ?? ['*']
  for (let c = 0; c < columnSets.length; c++) {
    const rows: ExportRow[] = []
    let missingColumn = false
    for (let from = 0; from < MAX_ROWS; from += PAGE_SIZE) {
      const { data, error } = await reader(source, columnSets[c], from, from + PAGE_SIZE - 1, userId)
      if (error) {
        if (error.code === '42703' && c < columnSets.length - 1) {
          missingColumn = true
          break
        }
        // A relation the database also lacks when asked with every column set: the table is not there yet.
        if (isMissingRelation(error)) return { rows: [], truncated: false, missing: true }
        throw new Error(`${source.table}: ${error.message}`)
      }
      const page = data ?? []
      rows.push(...page)
      if (page.length < PAGE_SIZE) return { rows, truncated: false, missing: false }
    }
    if (!missingColumn) return { rows, truncated: true, missing: false }
  }
  return { rows: [], truncated: false, missing: true }
}

export interface AccountExport {
  format: 'wikivigo-mis-datos'
  version: 1
  created_at: string
  account: { id: string; email: string | null }
  tables: Record<string, ExportRow[]>
  truncated: string[]
  omitted: { table: string; reason: string }[]
}

/** Reads every source and builds datos.json's object. Members of the family get their public names (`display_name`). */
export async function collectAccountData(
  account: { id: string; email: string | null },
  options: { reader?: PageReader; names?: (ids: string[]) => Promise<Record<string, string>>; now?: Date } = {}
): Promise<AccountExport> {
  const reader = options.reader ?? supabasePageReader
  const names = options.names ?? fetchAuthorNames
  const result: AccountExport = {
    format: 'wikivigo-mis-datos',
    version: 1,
    created_at: (options.now ?? new Date()).toISOString(),
    account,
    tables: {},
    truncated: [],
    omitted: [],
  }
  for (const source of EXPORT_SOURCES) {
    const read = await readSource(source, account.id, reader)
    if (read.missing) {
      result.omitted.push({ table: source.table, reason: 'no_disponible' })
      continue
    }
    result.tables[source.table] = read.rows
    if (read.truncated) result.truncated.push(source.table)
  }
  const members = result.tables.vehicle_members
  if (members?.length) {
    const map = await names(members.map((m) => String(m.user_id)))
    result.tables.vehicle_members = members.map((m) => ({ ...m, display_name: map[String(m.user_id)] ?? null }))
  }
  result.omitted.push(...OMITTED)
  return result
}

/** «AAAA-MM-DD HH:MM» in the browser's time zone: what a spreadsheet reads as a date and time. Empty for no value. */
export function localDateTime(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

type Cell = string | number | null | undefined
const num = (v: unknown): Cell => (typeof v === 'number' || typeof v === 'string' ? v : null)

/** «viajes-del-auto.csv»: one row per trip the car recorded (car_drive_samples, no location), oldest first. */
export function carTripsCsv(rows: ExportRow[]): string {
  const sorted = [...rows].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
  return toCsv(
    [
      'Inicio',
      'Fin',
      'Distancia (km)',
      'Energía usada (kWh)',
      'Velocidad media (km/h)',
      'Temperatura exterior (°C)',
      'Energía recuperada (kWh)',
      'Frenadas',
      'Recuperación (%)',
    ],
    sorted.map((r) => [
      localDateTime(r.started_at),
      localDateTime(r.ended_at),
      num(r.distance_km),
      num(r.energy_kwh),
      num(r.avg_speed_kmh),
      num(r.temp_c),
      num(r.regen_kwh),
      num(r.brake_events),
      num(r.regen_pct),
    ])
  )
}

/** «cargas-del-auto.csv»: one row per charge the car recorded (car_battery_samples), oldest first. */
export function carChargesCsv(rows: ExportRow[]): string {
  const sorted = [...rows].sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)))
  return toCsv(
    [
      'Inicio',
      'Fin',
      'Energía cargada (kWh)',
      'Batería al empezar (%)',
      'Batería al terminar (%)',
      'Temperatura exterior (°C)',
      'Kilometraje',
      'Capacidad estimada (kWh)',
    ],
    sorted.map((r) => [
      localDateTime(r.started_at),
      localDateTime(r.ended_at),
      num(r.energy_kwh),
      num(r.start_soc),
      num(r.end_soc),
      num(r.temp_c),
      num(r.odometer_km),
      num(r.capacity_kwh),
    ])
  )
}

/** «wikivigo-mis-datos-AAAA-MM-DD.zip», with the local date. */
export function exportFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `wikivigo-mis-datos-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`
}

/** The ZIP's files, in the order a person meets them. */
export function exportFiles(data: AccountExport): { name: string; data: string }[] {
  const trips = [...((data.tables.trip_logs ?? []) as unknown as TripLog[])].sort((a, b) =>
    String(a.trip_date).localeCompare(String(b.trip_date))
  )
  return [
    { name: 'datos.json', data: JSON.stringify(data, null, 2) },
    { name: 'viajes.csv', data: csvFileText(tripLogsCsv(trips)) },
    { name: 'viajes-del-auto.csv', data: csvFileText(carTripsCsv(data.tables.car_drive_samples ?? [])) },
    { name: 'cargas-del-auto.csv', data: csvFileText(carChargesCsv(data.tables.car_battery_samples ?? [])) },
  ]
}

/** The whole download: read, build, zip. */
export async function buildAccountExport(
  account: { id: string; email: string | null },
  options: Parameters<typeof collectAccountData>[1] = {}
): Promise<{ fileName: string; blob: Blob }> {
  const now = options.now ?? new Date()
  const data = await collectAccountData(account, { ...options, now })
  const bytes = zipStore(exportFiles(data), now)
  return { fileName: exportFileName(now), blob: new Blob([bytes as BlobPart], { type: 'application/zip' }) }
}
