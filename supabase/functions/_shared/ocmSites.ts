// What the Open Charge Map proxy does to the raw stations of its tiles before it serves them (specs/ocm-proxy.md D4, D9, D10):
//
//  1. CHAdeMO connectors are dropped (the Vigo has none; a station left without a connector is dropped);
//  2. names lose their operator's tag, towns take UY_CITIES casing in Uruguay (stationCleanup.ts);
//  3. several OCM POIs of one physical site (same operator, a few metres apart: «Car One 1/4», «Car One 2/4») become ONE station
//     with the combined connectors, because duplicates at the car are why the car app stopped using the function;
//  4. a station that WikiVigo already has is dropped: its OCM id is linked in `charging_stations.ocm_id`, or it is within
//     NEAR_WIKI_RADIUS_M of a WikiVigo station (the web's own 50 m rule), hidden stations included.
//
// Pure TypeScript, no I/O: the handler passes the linked ids and the WikiVigo coordinates in, and the tile cache keeps the raw
// OCM data, so a change here applies to everything already cached.
import type { OcmConnector, OcmStation, StationStatus } from './ocmStations.ts'
import { cleanStationName, townFor, withoutCounter } from './stationCleanup.ts'

/** Same radius as the web's duplicate rule (src/lib/ocmStations.ts hideNearWiki, specs/ocm-proxy.md D4). */
export const NEAR_WIKI_RADIUS_M = 50
/** OCM POIs of one operator closer than this are one physical site. */
export const SITE_RADIUS_M = 50

/** Best first, as in normalizeOcm's STATUS_RANK (ocmSites.test.ts checks they agree). */
export const BEST_STATUS_FIRST: readonly StationStatus[] = [
  'available',
  'operational',
  'in_use',
  'partly',
  'temp_unavailable',
  'out_of_service',
  'planned',
  'removed',
  'unknown',
]

export interface WikiPoint {
  lat: number
  lng: number
}

/** A served station: the v1 fields (name cleaned) plus what the clients need to render it without rules of their own. */
export interface ServedStation extends OcmStation {
  /** OCM's own name, as the cache holds it. */
  name_raw: string
  /** Every OCM POI id merged into this station, ascending; `id` is the lowest. */
  ids: number[]
}

export interface PrepareOptions {
  /** `charging_stations.ocm_id` of every row (hidden ones too). */
  linked: ReadonlySet<number>
  /** Coordinates of every WikiVigo station (hidden ones too); empty when unknown. */
  wiki: readonly WikiPoint[]
}

export interface PrepareResult {
  stations: ServedStation[]
  /** Counts of OCM POIs, for the response's `processing` block. */
  droppedLinked: number
  droppedNearWiki: number
  /** POIs merged into another one (a site of 4 POIs counts 3). */
  merged: number
  droppedNoConnector: number
}

const EARTH_RADIUS_M = 6_371_000

export function distanceM(a: WikiPoint, b: WikiPoint): number {
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h))
}

/** Degrees of latitude that cover `m` metres, for cheap pre-filtering. */
const degFor = (m: number) => m / 111_000 + 1e-6

function foldOperator(s: string | null): string | null {
  if (!s) return null
  const f = s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  return f || null
}

function maxKw(connectors: readonly OcmConnector[]): number | null {
  const kws = connectors.map((c) => c.kw).filter((k): k is number => k !== null)
  return kws.length > 0 ? Math.max(...kws) : null
}

/** One cleaned POI, before grouping. */
interface Cleaned {
  s: OcmStation
  /** OCM's own name, before the cleanup. */
  raw: string
  name: string
  stripped: string
}

function clean(s: OcmStation): Cleaned | null {
  const connectors = s.connectors.filter((c) => c.type !== 'chademo')
  if (connectors.length === 0) return null
  const name = cleanStationName(s.name, s.operator).name
  return {
    s: { ...s, name, connectors, max_kw: maxKw(connectors), town: townFor(s.town, s.country) },
    raw: s.name,
    name,
    stripped: withoutCounter(name).toLowerCase(),
  }
}

function sameSite(a: Cleaned, b: Cleaned): boolean {
  if (Math.abs(a.s.lat - b.s.lat) > degFor(SITE_RADIUS_M)) return false
  const oa = foldOperator(a.s.operator)
  const ob = foldOperator(b.s.operator)
  // Without an operator nothing proves two POIs are one site but a numbered name («Car One 1/4», «Car One 2/4»).
  const related = oa !== null && ob !== null ? oa === ob : oa === null && ob === null && a.stripped === b.stripped
  return related && distanceM(a.s, b.s) <= SITE_RADIUS_M
}

function completeness(s: OcmStation): number {
  return [s.address, s.town, s.operator, s.usage_cost, s.verified_at].filter((v) => v !== null).length + s.connectors.length
}

function mergeConnectors(list: readonly OcmConnector[]): OcmConnector[] {
  const out: OcmConnector[] = []
  for (const c of list) {
    const same = out.find((o) => o.type === c.type && o.type_id === c.type_id && o.kw === c.kw && o.current === c.current)
    if (same) same.qty = Math.min(99, same.qty + c.qty)
    else out.push({ ...c })
  }
  return out
}

function groupName(members: readonly Cleaned[], primary: Cleaned): string {
  if (members.length === 1) return primary.name
  if (members.every((m) => m.name === primary.name)) return primary.name
  const stripped = members.map((m) => withoutCounter(m.name))
  if (stripped.every((n) => n.toLowerCase() === stripped[0].toLowerCase())) return withoutCounter(primary.name)
  return primary.name
}

function mergeGroup(members: Cleaned[]): ServedStation {
  const sorted = [...members].sort((a, b) => a.s.id - b.s.id)
  const primary = [...sorted].sort((a, b) => completeness(b.s) - completeness(a.s) || a.s.id - b.s.id)[0]
  const connectors = mergeConnectors(sorted.flatMap((m) => m.s.connectors))
  const statuses = sorted.map((m) => m.s.status)
  const status = [...statuses].sort((a, b) => BEST_STATUS_FIRST.indexOf(a) - BEST_STATUS_FIRST.indexOf(b))[0]
  const verified = sorted.map((m) => m.s.verified_at).filter((v): v is string => v !== null)
  const name = groupName(sorted, primary)
  return {
    ...primary.s,
    id: sorted[0].s.id,
    name,
    name_raw: primary.raw,
    ids: sorted.map((m) => m.s.id),
    status,
    restricted: sorted.every((m) => m.s.restricted),
    usage_cost: primary.s.usage_cost ?? sorted.map((m) => m.s.usage_cost).find((v) => v !== null) ?? null,
    verified_at: verified.length > 0 ? verified.reduce((a, b) => (a > b ? a : b)) : null,
    connectors,
    max_kw: maxKw(connectors),
  }
}

export function prepareStations(input: readonly OcmStation[], opts: PrepareOptions): PrepareResult {
  const result: PrepareResult = { stations: [], droppedLinked: 0, droppedNearWiki: 0, merged: 0, droppedNoConnector: 0 }
  const cleaned: Cleaned[] = []
  for (const s of input) {
    const c = clean(s)
    if (!c) {
      result.droppedNoConnector += 1
      continue
    }
    cleaned.push(c)
  }

  // Union-find over the POIs of one site.
  const parent = cleaned.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const byLat = cleaned.map((_, i) => i).sort((a, b) => cleaned[a].s.lat - cleaned[b].s.lat)
  for (let x = 0; x < byLat.length; x++) {
    for (let y = x + 1; y < byLat.length; y++) {
      const a = cleaned[byLat[x]]
      const b = cleaned[byLat[y]]
      if (b.s.lat - a.s.lat > degFor(SITE_RADIUS_M)) break
      if (sameSite(a, b)) parent[find(byLat[y])] = find(byLat[x])
    }
  }
  const groups = new Map<number, Cleaned[]>()
  cleaned.forEach((c, i) => {
    const root = find(i)
    groups.set(root, [...(groups.get(root) ?? []), c])
  })

  const wiki = [...opts.wiki].sort((a, b) => a.lat - b.lat)
  const nearWiki = (members: readonly Cleaned[]): boolean =>
    members.some((m) => {
      let lo = 0
      let hi = wiki.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (wiki[mid].lat < m.s.lat - degFor(NEAR_WIKI_RADIUS_M)) lo = mid + 1
        else hi = mid
      }
      for (let i = lo; i < wiki.length && wiki[i].lat <= m.s.lat + degFor(NEAR_WIKI_RADIUS_M); i++) {
        if (distanceM(m.s, wiki[i]) <= NEAR_WIKI_RADIUS_M) return true
      }
      return false
    })

  // Groups come out in the order their first member appeared in the input: the handler feeds the nearest tile first.
  for (const members of groups.values()) {
    if (members.some((m) => opts.linked.has(m.s.id))) {
      result.droppedLinked += members.length
      continue
    }
    if (nearWiki(members)) {
      result.droppedNearWiki += members.length
      continue
    }
    result.merged += members.length - 1
    result.stations.push(mergeGroup(members))
  }
  return result
}
