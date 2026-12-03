// Turns an Open Charge Map POI into the candidate `charging_stations` rows the monthly re-sync would write
// (specs/ocm-monthly-resync.md, issue #79): the same rules as the one-off seed of migration 0034, as pure, tested code.
//
// - one candidate row per OCM POI and connector variant, keyed (ocm_id, connector, max_power_kw); CHAdeMO (and every
//   connector the schema's check does not allow) is not a row;
// - the name goes through the cleanup rules of cleanName.ts, matched against THIS row's own network;
// - the network comes from the OCM operator; an unknown operator is FLAGGED, never silently `otro`;
// - the city is OCM's `Town` in UY_CITIES canonical casing; blank, not in the list, or conflicting with the known city around
//   the coordinates is FLAGGED for a human, never guessed.
//
// No Supabase, no network, no Node APIs: the Node script and the Vitest suite import it as it is.
import type { OcmStation, StationStatus } from '../../../supabase/functions/_shared/ocmStations.ts'
import { UY_CITIES, foldAccents } from '../cities.ts'
import { haversineKm } from '../geo.ts'
import { cleanStationName, labelsForNetwork, NETWORK_LABELS } from './cleanName.ts'

export type Connector = 'CCS2' | 'Tipo 2' | 'CCS1' | 'Tipo 1' | 'GB/T'
export type CurrentType = 'AC' | 'DC'

/** Same radius as the web's own duplicate rule (specs/ocm-proxy.md D4). */
export const DUPLICATE_RADIUS_M = 50
/** A city that disagrees with the one of the nearest known station within this distance is flagged. */
export const CITY_CONFLICT_RADIUS_M = 1500

export interface NetworkRef {
  slug: string
  name: string
}

export interface KnownPlace {
  lat: number
  lng: number
  city: string | null
}

export interface NormalizeContext {
  networks: readonly NetworkRef[]
  /** Stations already in the table, to check an OCM town against the city known around the same coordinates. */
  knownCities?: readonly KnownPlace[]
}

export type FlagCode =
  | 'network-unknown'
  | 'city-blank'
  | 'city-unknown'
  | 'city-conflict'
  | 'foreign-tag'
  | 'only-label'
  | 'current-unknown'

export interface Flag {
  code: FlagCode
  detail: string
}

/** The fields the sync writes, in the order they are hashed and stored. */
export interface SyncedFields {
  name: string
  network: string | null
  city: string | null
  address: string | null
  lat: number
  lng: number
  connector: Connector
  current_type: CurrentType
  max_power_kw: number | null
}

export interface Candidate {
  ocmId: number
  fields: SyncedFields
  /** OCM's own name, before the cleanup. */
  rawName: string
  operator: string | null
  status: StationStatus
  restricted: boolean
  verifiedAt: string | null
  flags: Flag[]
}

export interface PoiResult {
  ocmId: number
  name: string
  status: StationStatus
  operator: string | null
  candidates: Candidate[]
  /** Connectors that are not rows (CHAdeMO, Tesla, mains socket, unknown): shown in the report, never written. */
  skippedConnectors: string[]
}

// ---------------------------------------------------------------------------------------------------------------------
// Hash

/** FNV-1a 64-bit of the JSON text, 16 hex digits: change detection, not security. Stable across runs and platforms. */
export function stableHash(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  let h = 0xcbf29ce484222325n
  for (const byte of bytes) {
    h ^= BigInt(byte)
    h = BigInt.asUintN(64, h * 0x100000001b3n)
  }
  return h.toString(16).padStart(16, '0')
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6

/** The canonical form of the synced fields: coordinates at 6 decimals, keys in a fixed order. */
export function canonicalFields(f: SyncedFields): SyncedFields {
  return {
    name: f.name,
    network: f.network,
    city: f.city,
    address: f.address,
    lat: round6(f.lat),
    lng: round6(f.lng),
    connector: f.connector,
    current_type: f.current_type,
    max_power_kw: f.max_power_kw,
  }
}

/** The stable hash of the cleaned fields the sync writes (stored as `ocm_synced_hash`). */
export function fieldsHash(f: SyncedFields): string {
  return stableHash(Object.values(canonicalFields(f)))
}

// ---------------------------------------------------------------------------------------------------------------------
// Networks

function fold(s: string): string {
  return foldAccents(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * The `charging_networks` slug of an OCM operator, or null. Matches on the folded operator title: equal to one of the
 * network's labels / display name / slug, or starting with one followed by a space ("UTE Uruguay", "Evergo S.A."); the longest
 * alias wins. `otro` never matches (it is the human's answer, not a match).
 */
export function resolveNetwork(operator: string | null, networks: readonly NetworkRef[]): string | null {
  if (!operator) return null
  const title = fold(operator)
  if (!title) return null
  let best: { slug: string; len: number } | null = null
  for (const n of networks) {
    if (n.slug === 'otro') continue
    const aliases = new Set([n.slug, n.name, ...(NETWORK_LABELS[n.slug] ?? [])].map(fold).filter(Boolean))
    for (const alias of aliases) {
      if ((title === alias || title.startsWith(alias + ' ')) && (!best || alias.length > best.len)) {
        best = { slug: n.slug, len: alias.length }
      }
    }
  }
  return best?.slug ?? null
}

// ---------------------------------------------------------------------------------------------------------------------
// City

export interface CityResult {
  city: string | null
  flag: Flag | null
}

/** UY_CITIES canonical casing of OCM's town; null + a flag when blank, not in the list, or in conflict with the coordinates. */
export function resolveCity(
  town: string | null,
  lat: number,
  lng: number,
  known: readonly KnownPlace[] = []
): CityResult {
  if (!town || !town.trim()) return { city: null, flag: { code: 'city-blank', detail: 'OCM has no town' } }
  const folded = foldAccents(town.trim())
  const canonical = UY_CITIES.find((c) => foldAccents(c) === folded)
  if (!canonical) return { city: null, flag: { code: 'city-unknown', detail: `"${town.trim()}" is not in the list of cities` } }

  let nearest: { city: string; m: number } | null = null
  for (const k of known) {
    if (!k.city) continue
    const m = haversineKm({ lat, lng }, k) * 1000
    if (m <= CITY_CONFLICT_RADIUS_M && (!nearest || m < nearest.m)) nearest = { city: k.city, m }
  }
  if (nearest && foldAccents(nearest.city) !== foldAccents(canonical)) {
    return {
      city: null,
      flag: {
        code: 'city-conflict',
        detail: `OCM says "${canonical}", the nearest station (${Math.round(nearest.m)} m) is in "${nearest.city}"`,
      },
    }
  }
  return { city: canonical, flag: null }
}

// ---------------------------------------------------------------------------------------------------------------------
// Connectors

interface Variant {
  connector: Connector
  current: CurrentType | null
  kw: number | null
}

/** CHAdeMO, Tesla, mains sockets and unknown plugs are not rows (the schema's connector check has no place for them). */
function connectorOf(type: string, current: CurrentType | null): { connector: Connector; current: CurrentType | null } | null {
  switch (type) {
    case 'ccs2':
      return { connector: 'CCS2', current: 'DC' }
    case 'ccs1':
      return { connector: 'CCS1', current: 'DC' }
    case 'type2':
    case 'type2_socket':
      return { connector: 'Tipo 2', current: 'AC' }
    case 'type1':
      return { connector: 'Tipo 1', current: 'AC' }
    case 'gbt':
      return { connector: 'GB/T', current }
    default:
      return null
  }
}

/** One variant per (connector, kW): several posts of the same kind and power are one row, as in the seed. */
function variantsOf(station: OcmStation): { variants: Variant[]; skipped: string[] } {
  const seen = new Map<string, Variant>()
  const skipped = new Set<string>()
  for (const c of station.connectors) {
    const mapped = connectorOf(c.type, c.current)
    if (!mapped) {
      skipped.add(c.type)
      continue
    }
    const key = `${mapped.connector}|${c.kw ?? 'null'}`
    if (!seen.has(key)) seen.set(key, { connector: mapped.connector, current: mapped.current, kw: c.kw })
  }
  const order: Connector[] = ['CCS2', 'Tipo 2', 'CCS1', 'Tipo 1', 'GB/T']
  const variants = [...seen.values()].sort(
    (a, b) => order.indexOf(a.connector) - order.indexOf(b.connector) || (b.kw ?? -1) - (a.kw ?? -1)
  )
  return { variants, skipped: [...skipped].sort() }
}

// ---------------------------------------------------------------------------------------------------------------------
// One POI

/** The candidate rows of one OCM POI, with what could not be decided flagged. Does not look at the table. */
export function normalizePoi(station: OcmStation, ctx: NormalizeContext): PoiResult {
  const slug = resolveNetwork(station.operator, ctx.networks)
  const networkName = ctx.networks.find((n) => n.slug === slug)?.name ?? null
  const cleaned = cleanStationName(station.name, slug ? labelsForNetwork(slug, networkName) : [])
  const city = resolveCity(station.town, station.lat, station.lng, ctx.knownCities)
  const { variants, skipped } = variantsOf(station)

  const flags: Flag[] = []
  if (!slug) {
    flags.push({
      code: 'network-unknown',
      detail: station.operator ? `operator "${station.operator}" is not a known network` : 'OCM lists no operator',
    })
  }
  if (city.flag) flags.push(city.flag)
  for (const f of cleaned.flags) {
    flags.push({
      code: f,
      detail: f === 'foreign-tag' ? 'the name starts with a bracketed tag that is not this network' : 'the name is only a network label',
    })
  }

  const candidates: Candidate[] = []
  for (const v of variants) {
    const own = [...flags]
    if (v.current === null) own.push({ code: 'current-unknown', detail: `${v.connector} without AC/DC in OCM` })
    candidates.push({
      ocmId: station.id,
      fields: {
        name: cleaned.name,
        network: slug,
        city: city.city,
        address: station.address,
        lat: station.lat,
        lng: station.lng,
        connector: v.connector,
        current_type: v.current ?? 'DC',
        max_power_kw: v.kw,
      },
      rawName: station.name,
      operator: station.operator,
      status: station.status,
      restricted: station.restricted,
      verifiedAt: station.verified_at,
      flags: own,
    })
  }
  return {
    ocmId: station.id,
    name: station.name,
    status: station.status,
    operator: station.operator,
    candidates,
    skippedConnectors: skipped,
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Near-duplicates

export interface Placed {
  lat: number
  lng: number
  connector: string
  max_power_kw: number | null
}

/**
 * Same connector, same power (an unknown power matches any) and within DUPLICATE_RADIUS_M: the same physical post listed
 * twice. Mirrors the web's 50 m rule (specs/ocm-proxy.md D4).
 */
export function isNearDuplicate(a: Placed, b: Placed, radiusM = DUPLICATE_RADIUS_M): boolean {
  if (a.connector !== b.connector) return false
  if (a.max_power_kw !== null && b.max_power_kw !== null && a.max_power_kw !== b.max_power_kw) return false
  return haversineKm(a, b) * 1000 <= radiusM
}

/** How complete a candidate is: more known facts first, then the more recently verified, then the lower OCM id. */
export function completeness(c: Candidate): number {
  const f = c.fields
  return [f.address, f.city, f.network, f.max_power_kw, c.operator, c.verifiedAt].filter((v) => v !== null).length
}

function betterThan(a: Candidate, b: Candidate): boolean {
  const ca = completeness(a)
  const cb = completeness(b)
  if (ca !== cb) return ca > cb
  const ta = a.verifiedAt ?? ''
  const tb = b.verifiedAt ?? ''
  if (ta !== tb) return ta > tb
  return a.ocmId < b.ocmId
}

export interface DroppedDuplicate {
  dropped: Candidate
  keptOcmId: number
}

/**
 * Near-duplicates inside a batch (rows of different POIs only: variants of one POI are never duplicates of each other). Keeps
 * the more complete or more recent one of each group, as the seed did for its six duplicate POIs.
 */
export function dedupeBatch(candidates: readonly Candidate[]): { kept: Candidate[]; dropped: DroppedDuplicate[] } {
  const ranked = [...candidates].sort((a, b) => (betterThan(a, b) ? -1 : betterThan(b, a) ? 1 : 0))
  const kept: Candidate[] = []
  const dropped: DroppedDuplicate[] = []
  for (const c of ranked) {
    const twin = kept.find((k) => k.ocmId !== c.ocmId && isNearDuplicate(placed(k), placed(c)))
    if (twin) dropped.push({ dropped: c, keptOcmId: twin.ocmId })
    else kept.push(c)
  }
  const order = new Map(candidates.map((c, i) => [c, i]))
  kept.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
  return { kept, dropped }
}

export function placed(c: Candidate): Placed {
  return { lat: c.fields.lat, lng: c.fields.lng, connector: c.fields.connector, max_power_kw: c.fields.max_power_kw }
}
