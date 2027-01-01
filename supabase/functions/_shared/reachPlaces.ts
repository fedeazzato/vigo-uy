// The town somebody said to the car, as a point on the map (specs/route-reach.md): the curated towns first, then our own list in the
// database (migration 0157), Uruguay before its neighbours. Only towns: a person's place («lo de…», «mi casa») is not even looked up.
// Pure TypeScript: the caller brings the rows.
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
const COUNTRIES = new Set(['uruguay', 'argentina', 'brasil', 'paraguay', 'chile'])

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
    if (!DEPARTMENTS.has(r) && !COUNTRIES.has(r)) continue
    const town = words.slice(0, i).join(' ')
    return { town: ALIASES[town] ?? town, region: r, whole }
  }
  return { town: whole, region: null, whole }
}

const inRegion = (p: Place, region: string) =>
  foldPlace(p.region ?? '') === region || foldPlace(p.country ?? '') === region

/** The curated towns for a question, or null: look in the list. */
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

/** A row of the database function route_reach_find (migration 0157). */
export interface TownRow extends Place {
  folded: string
  country: string
  /** 0 = not known. */
  people: number
  /** Found by its own name, by another name it goes by, or by a name that goes on after the one asked. */
  match: 'name' | 'other' | 'start'
}

/** What the database gave, or null when it is not a list of towns. */
export function readTowns(v: unknown): TownRow[] | null {
  if (!Array.isArray(v)) return null
  const ok = (v as (Partial<TownRow> | null)[]).every(
    (t) =>
      typeof t?.name === 'string' &&
      typeof t.folded === 'string' &&
      typeof t.country === 'string' &&
      (t.region === null || typeof t.region === 'string') &&
      typeof t.lat === 'number' &&
      typeof t.lng === 'number' &&
      typeof t.people === 'number' &&
      (t.match === 'name' || t.match === 'other' || t.match === 'start')
  )
  return ok ? (v as TownRow[]) : null
}

/** Of towns abroad with one name, those with less than this part of the biggest one's people are not meant. */
const WELL_KNOWN_PART = 0.2
/** A town abroad this big is asked about when its namesake in Uruguay is a hamlet («Colón»). */
const KNOWN_ABROAD = 10_000

/**
 * The towns meant, best known first: none = there is no such town, several = ask of which region. Uruguay before its neighbours, a town's
 * own name before its other names. In Uruguay one name in two departments is always asked.
 */
export function pickTowns(rows: TownRow[], q: PlaceQuery): Place[] {
  const { region } = q
  const wanted = rows.filter(
    (r) => region === null || inRegion(r, region) || (q.whole !== q.town && r.folded === q.whole)
  )
  const called = (home: boolean) => {
    const here = wanted.filter((r) => (r.country === 'Uruguay') === home)
    const own = here.filter((r) => r.match === 'name')
    return own.length > 0 ? own : here.filter((r) => r.match === 'other')
  }
  const home = called(true)
  let abroad = called(false)
  if (home.some((r) => r.match === 'name' && r.people > 0)) abroad = []
  else if (home.length > 0) abroad = abroad.filter((r) => r.people >= KNOWN_ABROAD)
  const biggest = Math.max(0, ...abroad.map((r) => r.people))
  abroad = abroad.filter((r) => r.people >= biggest * WELL_KNOWN_PART)

  let found = onePerRegion([...home, ...abroad])
  if (found.length === 0) {
    // «josé batlle» for «José Batlle y Ordóñez»: the name may go on, when only one does.
    found = onePerRegion(wanted.filter((r) => r.match === 'start'))
    if (new Set(found.map((r) => r.folded)).size > 1) return []
  }
  return found.slice(0, 5).map(({ name, region, country, lat, lng }) => ({ name, region, country, lat, lng }))
}

function onePerRegion(rows: TownRow[]): TownRow[] {
  const seen = new Set<string>()
  return [...rows]
    .sort((a, b) => b.people - a.people)
    .filter((r) => {
      const key = `${r.region ?? ''}|${r.country}`
      return !seen.has(key) && seen.add(key)
    })
}

/** How to ask which one: the region, or the country when two countries have a region of that name («Río Negro»). */
export function regionNames(places: Place[]): string[] {
  const names = places.map((p) => p.region ?? p.country ?? p.name)
  return places.map((p, i) =>
    names.filter((n) => n === names[i]).length > 1 ? (p.country ?? names[i]) : names[i]
  )
}
