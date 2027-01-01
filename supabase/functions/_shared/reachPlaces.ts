// The town somebody said to the car, as a point on the map (specs/route-reach.md): the curated towns first, then OpenStreetMap's
// geocoder, Uruguay before its neighbours. Only towns: a person's place («lo de…», «mi casa») is never sent anywhere.
// Pure TypeScript: the caller brings the geocoder.
import { CITY_COORDINATES } from './cityCoordinates.ts'

export interface Place {
  name: string
  /** Department, province or state; null for a curated town with no namesake. */
  region: string | null
  country: string | null
  lat: number
  lng: number
}

/** Lower case, no accents, letters, digits and single spaces. */
export function foldPlace(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Said one way, written another. */
const ALIASES: Record<string, string> = {
  colonia: 'colonia del sacramento',
  punta: 'punta del este',
  valizas: 'barra de valizas',
  'san gregorio': 'san gregorio de polanco',
  '33': 'treinta y tres',
  'san jose': 'san jose de mayo',
  'veinticinco de mayo': '25 de mayo',
  'veinticinco de agosto': '25 de agosto',
  'dieciocho de julio': '18 de julio',
  'diecinueve de abril': '19 de abril',
}

/** Curated towns that share their name with another Uruguayan town: both, so that the car asks. */
const NAMESAKES: Record<string, { region: string; lat?: number; lng?: number }[]> = {
  'las piedras': [{ region: 'Canelones' }, { region: 'Artigas', lat: -30.2452, lng: -57.5828 }],
  'la paloma': [{ region: 'Rocha' }, { region: 'Durazno', lat: -32.7277, lng: -55.5796 }],
  'la paz': [{ region: 'Canelones' }, { region: 'Colonia', lat: -34.3472, lng: -57.3092 }],
}

const DEPARTMENTS = new Set(
  (
    'artigas,canelones,cerro largo,colonia,durazno,flores,florida,lavalleja,maldonado,montevideo,paysandu,rio negro,rivera,rocha,' +
    'salto,san jose,soriano,tacuarembo,treinta y tres'
  ).split(',')
)
const COUNTRIES: Record<string, string> = {
  uruguay: 'uy',
  argentina: 'ar',
  brasil: 'br',
  paraguay: 'py',
  chile: 'cl',
}

/** Words that say a person's place, not a town. */
const PRIVATE =
  /^(?:(?:a|en|hasta|para) )?(?:lo de |la casa|casa\b|mi |tu |su |el trabajo|trabajo\b|la oficina|el laburo|donde )/

const CURATED = new Map(
  Object.entries(CITY_COORDINATES).map(([name, [lat, lng]]) => [foldPlace(name), { name, lat, lng }])
)

export interface PlaceQuery {
  /** The town, folded. */
  town: string
  /** Department, province, state or country said with it, folded. */
  region: string | null
  /** All that was said, folded. */
  whole: string
}

/** What was asked, or null when it is not a town's name. `region` is the answer to «¿de Canelones o de Artigas?». */
export function readPlace(text: string, region: string | null): PlaceQuery | null {
  const said = foldPlace(text)
  if (said.length < 2 || said.length > 60 || PRIVATE.test(said)) return null
  const whole = ALIASES[said] ?? said
  if (region !== null) {
    const r = foldPlace(region)
    return r.length < 2 || r.length > 60 ? null : { town: whole, region: r, whole }
  }
  if (CURATED.has(whole)) return { town: whole, region: null, whole }
  // «las piedras de artigas», «torres en brasil»: the region only when it is one.
  const words = whole.split(' ')
  for (let i = 1; i < words.length - 1; i++) {
    if (!['de', 'en', 'del'].includes(words[i])) continue
    const r = words.slice(i + 1).join(' ')
    if (!DEPARTMENTS.has(r) && !(r in COUNTRIES)) continue
    const town = words.slice(0, i).join(' ')
    return { town: ALIASES[town] ?? town, region: r, whole }
  }
  return { town: whole, region: null, whole }
}

const inRegion = (p: Place, region: string) =>
  foldPlace(p.region ?? '') === region || foldPlace(p.country ?? '') === region

/** The curated towns for a question, or null: ask the geocoder. */
export function curatedPlaces(q: PlaceQuery): Place[] | null {
  const town = CURATED.get(q.town)
  if (!town) return null
  const places = (NAMESAKES[q.town] ?? []).map((n) => ({
    name: town.name,
    region: n.region,
    country: 'Uruguay',
    lat: n.lat ?? town.lat,
    lng: n.lng ?? town.lng,
  }))
  if (q.region === null) return places.length > 0 ? places : [{ ...town, region: null, country: 'Uruguay' }]
  const region = q.region
  if (region === 'uruguay')
    return places.length > 0 ? places : [{ ...town, region: null, country: 'Uruguay' }]
  const match = places.filter((p) => inRegion(p, region))
  return match.length > 0 ? match : null
}

export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search'

/** The geocoder's questions in order: Uruguay, then the neighbours; one of them only when the region says which. */
export function geocoderUrls(q: PlaceQuery): string[] {
  const country = q.region === null ? undefined : COUNTRIES[q.region]
  const codes = country
    ? [country]
    : q.region !== null && DEPARTMENTS.has(q.region)
      ? ['uy']
      : ['uy', 'ar,br,py,cl']
  const text = q.region !== null && !country ? `${q.town}, ${q.region}` : q.town
  return codes.map(
    (c) =>
      `${NOMINATIM_URL}?${new URLSearchParams({
        q: text,
        format: 'jsonv2',
        countrycodes: c,
        featureType: 'settlement',
        addressdetails: '1',
        'accept-language': 'es',
        limit: '10',
      }).toString()}`
  )
}

/** Of two towns abroad with one name, the better known wins when it is this much more so (Nominatim's `importance`, 0 to 1). */
const CLEARLY_BETTER_KNOWN = 0.1

interface GeocoderRow {
  lat?: unknown
  lon?: unknown
  name?: unknown
  importance?: unknown
  address?: {
    state?: unknown
    province?: unknown
    region?: unknown
    country?: unknown
    country_code?: unknown
  }
}

const str = (v: unknown, max = 80) =>
  typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null

/** The towns in the geocoder's answer that carry the name asked, one per region, best known first; null = not an answer. */
export function readGeocoder(body: unknown, q: PlaceQuery): Place[] | null {
  if (!Array.isArray(body)) return null
  const rows = (body as GeocoderRow[]).flatMap((r) => {
    const name = str(r.name)
    const lat = Number(r.lat)
    const lng = Number(r.lon)
    if (name === null || !Number.isFinite(lat) || !Number.isFinite(lng)) return []
    const a = r.address ?? {}
    return [
      {
        place: {
          name,
          region: str(a.state) ?? str(a.province) ?? str(a.region),
          country: str(a.country),
          lat,
          lng,
        },
        abroad: a.country_code !== 'uy',
        importance: typeof r.importance === 'number' ? r.importance : 0,
        folded: foldPlace(name),
      },
    ]
  })
  const wanted = rows.filter((r) => q.region === null || inRegion(r.place, q.region) || r.folded === q.whole)
  const exact = wanted.filter((r) => r.folded === q.town || r.folded === q.whole)
  // «villa serrana» for «Villa Serrana del Este»: the name may go on. Anything else is another place: not guessed.
  const named = (exact.length > 0 ? exact : wanted.filter((r) => r.folded.startsWith(`${q.town} `))).sort(
    (x, y) => y.importance - x.importance
  )
  const seen = new Set<string>()
  const list = named.filter((r) => {
    const key = `${foldPlace(r.place.region ?? '')}|${foldPlace(r.place.country ?? '')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  if (list.length > 1 && list[0].abroad && list[0].importance - list[1].importance >= CLEARLY_BETTER_KNOWN)
    list.length = 1
  return list.slice(0, 5).map((r) => r.place)
}

/** Places as the cache gives them back, or null when they are not. */
export function readPlaces(v: unknown): Place[] | null {
  if (!Array.isArray(v)) return null
  const out: Place[] = []
  for (const p of v as Record<string, unknown>[]) {
    const name = str(p?.name)
    if (name === null || typeof p.lat !== 'number' || typeof p.lng !== 'number') return null
    out.push({ name, region: str(p.region), country: str(p.country), lat: p.lat, lng: p.lng })
  }
  return out
}
