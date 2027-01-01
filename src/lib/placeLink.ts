// «Enviar al auto» from a shared link (issue #256, specs/car-navigate-b2.md R6): turns what a phone shares (Google Maps, Waze, Apple Maps, a
// geo: URI, coordinates, a Plus Code, an address) into a place. Pure: no network here. A short link (`maps.app.goo.gl`, `maps.apple`) comes back as
// `short`, for the Edge Function `place-link` to expand (src/lib/placeLinkExpand.ts) and this parser to read again; a name or an
// address comes back as `query`, for the existing Nominatim search (`searchPlaces`).
import { cleanLabel } from './carNavigate'

export type ParsedPlace =
  | { kind: 'point'; lat: number; lon: number; label: string | null }
  | { kind: 'short'; url: string; label: string | null }
  | { kind: 'query'; text: string }
  | { kind: 'none' }

/** What the share sheet hands over (Android puts the link in `text`; `url` is usually empty). */
export interface SharedFields {
  title?: string | null
  text?: string | null
  url?: string | null
}

export const SHARED_LABEL_FALLBACK = 'Lugar compartido'

// Decimals required: «Calle 18, 25» is an address, not coordinates.
const NUM = String.raw`[-+−]?\d{1,3}\.\d+`
const PAIR = new RegExp(String.raw`^\s*(${NUM})\s*,\s*(${NUM})`)

function num(s: string): number {
  return Number(s.replace('−', '-').replace('+', ''))
}

/** Valid as a destination: finite, in range, not (0, 0) (as validDestination). */
export function validPoint(lat: number, lon: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0)
}

function point(lat: number, lon: number, label: string | null): ParsedPlace | null {
  return validPoint(lat, lon) ? { kind: 'point', lat, lon, label } : null
}

/** «-34.9055,-56.1913» (also with spaces after the comma) at the start of a string. */
function pairAt(s: string): { lat: number; lon: number } | null {
  const m = PAIR.exec(s)
  if (!m) return null
  const lat = num(m[1])
  const lon = num(m[2])
  return validPoint(lat, lon) ? { lat, lon } : null
}

function decode(s: string): string {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '))
  } catch {
    return s.replace(/\+/g, ' ')
  }
}

function label(s: string | null | undefined): string | null {
  if (!s) return null
  const l = cleanLabel(s)
  return l.length > 0 ? l : null
}

// ---- geohash (Waze `waze.com/ul/h<geohash>`) ---------------------------------------------------------------------------------------

const GEOHASH = '0123456789bcdefghjkmnpqrstuvwxyz'

/** The centre of a geohash cell, or null for a bad one. */
export function decodeGeohash(hash: string): { lat: number; lon: number } | null {
  const h = hash.toLowerCase()
  if (h.length < 4 || h.length > 12) return null
  const lat: [number, number] = [-90, 90]
  const lon: [number, number] = [-180, 180]
  let even = true
  for (const c of h) {
    const v = GEOHASH.indexOf(c)
    if (v < 0) return null
    for (let bit = 4; bit >= 0; bit--) {
      const on = (v >> bit) & 1
      const r = even ? lon : lat
      const mid = (r[0] + r[1]) / 2
      if (on) r[0] = mid
      else r[1] = mid
      even = !even
    }
  }
  return { lat: (lat[0] + lat[1]) / 2, lon: (lon[0] + lon[1]) / 2 }
}

// ---- Open Location Code (full Plus Codes) ------------------------------------------------------------------------------------------

const OLC = '23456789CFGHJMPQRVWX'
const OLC_FULL = /(?:^|[^0-9A-Z+])([2-9C][2-9CFGHJMPQRVWX](?:[2-9CFGHJMPQRVWX]{6}\+[2-9CFGHJMPQRVWX]{2,7}|[2-9CFGHJMPQRVWX]{4}00\+|[2-9CFGHJMPQRVWX]{2}0000\+))(?![0-9A-Z+])/i

/** The centre of a full Plus Code (8 digits before the «+»), or null (short codes need a locality: not handled here). */
export function decodePlusCode(code: string): { lat: number; lon: number } | null {
  const c = code.toUpperCase()
  const plus = c.indexOf('+')
  if (plus !== 8) return null
  const digits = (c.slice(0, 8) + c.slice(9)).replace(/0+$/, '')
  if (digits.length % 2 === 1 && digits.length <= 8) return null
  let lat = -90
  let lon = -180
  let latRes = 400
  let lonRes = 400
  for (let i = 0; i < Math.min(digits.length, 10); i += 2) {
    latRes /= 20
    lonRes /= 20
    const a = OLC.indexOf(digits[i])
    const b = OLC.indexOf(digits[i + 1])
    if (a < 0 || b < 0) return null
    lat += a * latRes
    lon += b * lonRes
  }
  for (let i = 10; i < digits.length; i++) {
    const d = OLC.indexOf(digits[i])
    if (d < 0) return null
    latRes /= 5
    lonRes /= 4
    lat += Math.floor(d / 4) * latRes
    lon += (d % 4) * lonRes
  }
  const out = { lat: lat + latRes / 2, lon: lon + lonRes / 2 }
  return out.lat < 90 && out.lon < 180 ? out : null
}

// ---- degrees, minutes, seconds -----------------------------------------------------------------------------------------------------

const DMS_PART = String.raw`(\d{1,3})\s*°\s*(?:(\d{1,2}(?:[.,]\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:[.,]\d+)?)\s*(?:"|″|”|''|′′)\s*)?([NSEWO])`
const DMS = new RegExp(String.raw`${DMS_PART}[\s,;]*${DMS_PART}`, 'i')

function dmsValue(d: string, m: string | undefined, s: string | undefined, hemi: string): number {
  const v = Number(d) + Number((m ?? '0').replace(',', '.')) / 60 + Number((s ?? '0').replace(',', '.')) / 3600
  return /[SWO]/i.test(hemi) ? -v : v
}

/** «34°54'20"S 56°11'29"W» (also with O for oeste, minutes only, or the longitude first). */
export function parseDms(text: string): { lat: number; lon: number } | null {
  const m = DMS.exec(text)
  if (!m) return null
  const a = { v: dmsValue(m[1], m[2], m[3], m[4]), lat: /[NS]/i.test(m[4]) }
  const b = { v: dmsValue(m[5], m[6], m[7], m[8]), lat: /[NS]/i.test(m[8]) }
  if (a.lat === b.lat) return null
  const lat = a.lat ? a.v : b.v
  const lon = a.lat ? b.v : a.v
  return validPoint(lat, lon) ? { lat, lon } : null
}

// ---- URLs ---------------------------------------------------------------------------------------------------------------------------

const GOOGLE_HOST = /^(?:www\.|maps\.)?google\.(?:com|[a-z]{2}|com?\.[a-z]{2})$/

/** A Maps short link the function `place-link` expands. */
export function isShortLink(u: URL): boolean {
  return (
    u.protocol === 'https:' &&
    (u.hostname === 'maps.app.goo.gl' || u.hostname === 'maps.apple' || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps/'))) &&
    u.pathname.length > 1
  )
}

function isGoogleMaps(u: URL): boolean {
  if (!GOOGLE_HOST.test(u.hostname)) return false
  return u.hostname.startsWith('maps.') || u.pathname === '/maps' || u.pathname.startsWith('/maps/')
}

/** A coordinates pair or a text: what a `q` / `query` / `destination` value names. */
function fromValue(value: string, fallbackLabel: string | null): ParsedPlace | null {
  const v = value.trim()
  if (!v) return null
  // «loc:-34.9,-56.1» and «-34.9,-56.1 (Name)»
  const p = pairAt(v.replace(/^loc:\s*/i, ''))
  if (p) {
    const inParens = /\(([^)]+)\)\s*$/.exec(v)?.[1]
    return { kind: 'point', lat: p.lat, lon: p.lon, label: label(inParens) ?? fallbackLabel }
  }
  return v.length >= 3 ? { kind: 'query', text: v } : null
}

function parseGoogle(u: URL): ParsedPlace | null {
  const path = decode(u.pathname)
  const name = /\/maps\/place\/([^/]+)/.exec(path)?.[1]
  const placeName = name && !pairAt(name) ? label(name) : null
  // 1. the place's own pin: «!3d<lat>!4d<lon>» in the data blob (the last one: the selected place), before the view's «@»
  const pins = [...(u.pathname + u.search).matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)]
  const pin = pins.length > 0 ? pins[pins.length - 1] : null
  if (pin) {
    const p = point(Number(pin[1]), Number(pin[2]), placeName)
    if (p) return p
  }
  // 2. the query parameters (Maps URLs API and the legacy ones)
  const q = u.searchParams
  for (const key of ['destination', 'daddr', 'query', 'q', 'll', 'sll', 'center']) {
    const v = q.get(key)
    if (v) {
      const p = fromValue(v, placeName)
      if (p) return p
    }
  }
  // 3. directions: the last stop of /maps/dir/A/B/
  const dir = /\/maps\/dir\/(.+)$/.exec(path)?.[1]
  if (dir) {
    const stops = dir.split('/').filter((s) => s && !s.startsWith('@') && !s.startsWith('data='))
    const last = stops[stops.length - 1]
    if (last) {
      const p = fromValue(last, null)
      if (p) return p
    }
  }
  // 4. /maps/search/<text or coordinates>
  const search = /\/maps\/search\/([^/]+)/.exec(path)?.[1]
  if (search) {
    const p = fromValue(search, null)
    if (p) return p
  }
  // 5. /maps/place/<lat,lon>
  if (name) {
    const p = pairAt(name)
    if (p) return { kind: 'point', lat: p.lat, lon: p.lon, label: null }
  }
  // 6. the view's centre «@lat,lon,17z»: last, as it is where the map was looking, not a pin
  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(path)
  if (at) {
    const p = point(Number(at[1]), Number(at[2]), placeName)
    if (p) return p
  }
  if (placeName) return { kind: 'query', text: placeName }
  return null
}

function parseWaze(u: URL): ParsedPlace | null {
  // waze.com/ul/h<geohash> (the app's «Compartir»)
  const gh = /^\/ul\/h([0-9b-hjkmnp-z]{4,12})\/?$/i.exec(u.pathname)?.[1]
  if (gh) {
    const p = decodeGeohash(gh)
    if (p) return point(p.lat, p.lon, null)
  }
  const q = u.searchParams
  const ll = q.get('ll') ?? q.get('latlng')
  if (ll) {
    const p = pairAt(ll)
    if (p) return point(p.lat, p.lon, label(q.get('q')))
  }
  // waze.com/live-map/directions?to=ll.<lat>,<lon> (also from=…)
  const to = q.get('to')
  if (to?.startsWith('ll.')) {
    const p = pairAt(to.slice(3))
    if (p) return point(p.lat, p.lon, null)
  }
  const text = q.get('q')
  if (text && text.trim().length >= 3) return { kind: 'query', text: text.trim() }
  return null
}

/**
 * maps.apple.com (#291). The paths do not matter: each parameter means the same in all of them. Documented: `/place?coordinate=&address=&name=`,
 * `/directions?destination=`, `/search?query=&center=`, `/frame?center=` (developer.apple.com/documentation/mapkit/unified-map-urls). Before
 * them: `?ll=&q=&address=` (`ll` wins over `address`, `q` is then the name) and `?daddr=`. A link with only a `place-id` names no place here.
 */
function parseApple(u: URL): ParsedPlace | null {
  const get = (key: string) => (u.searchParams.get(key) ?? '').replace(/\s+/g, ' ').trim()
  // 1. directions: where they end
  for (const key of ['destination', 'daddr']) {
    const p = fromValue(get(key), null)
    if (p) return p
  }
  // 2. the place's own coordinates, with its name
  const name = [get('name'), get('q')].find((n) => n && !pairAt(n)) ?? get('address')
  for (const key of ['coordinate', 'll']) {
    const p = pairAt(get(key))
    if (p) return point(p.lat, p.lon, label(name))
  }
  // 3. an address or words (or coordinates in them)
  for (const key of ['address', 'query', 'q', 'name']) {
    const p = fromValue(get(key), null)
    if (p) return p
  }
  // 4. the view's centre: last, as it is where the map was looking, not a pin
  const center = pairAt(get('center'))
  return center && point(center.lat, center.lon, null)
}

/** geo:<lat>,<lon>[;…][?q=…] (RFC 5870 and Android's `geo:0,0?q=`). */
function parseGeo(uri: string): ParsedPlace | null {
  const m = /^geo:([^?;#\s]+)[^?#\s]*(?:\?(\S*))?/i.exec(uri.trim())
  if (!m) return null
  const query = new URLSearchParams(m[2] ?? '').get('q')
  const qPlace = query ? fromValue(query, null) : null
  if (qPlace && qPlace.kind === 'point') return qPlace
  const p = pairAt(m[1])
  if (p) return { kind: 'point', lat: p.lat, lon: p.lon, label: null }
  return qPlace
}

function parseUrl(raw: string): ParsedPlace | null {
  if (/^geo:/i.test(raw)) return parseGeo(raw)
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (isShortLink(u)) return { kind: 'short', url: u.href, label: null }
  if (isGoogleMaps(u)) return parseGoogle(u)
  if (u.hostname === 'maps.apple.com') return parseApple(u)
  if (u.hostname === 'waze.com' || u.hostname.endsWith('.waze.com')) return parseWaze(u)
  return null
}

const URL_IN_TEXT = /(?:https?:\/\/|geo:)[^\s<>"«»]+/gi

/** The links in a text, with closing punctuation trimmed. */
export function findLinks(text: string): string[] {
  return [...text.matchAll(URL_IN_TEXT)].map((m) => m[0].replace(/[).,;:!?'’]+$/, ''))
}

/** What is left of a shared text without its links: the place's name, often (Google Maps shares «Name\nhttps://…»). */
function textWithoutLinks(text: string): string {
  return text
    .replace(URL_IN_TEXT, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** One string from the three shared fields, title first, without repeats. */
export function sharedText(f: SharedFields): string {
  let parts: string[] = []
  for (const v of [f.title, f.text, f.url]) {
    const s = (v ?? '').trim()
    if (!s || parts.some((p) => p.includes(s))) continue
    parts = parts.filter((p) => !s.includes(p))
    parts.push(s)
  }
  return parts.join('\n')
}

/**
 * Reads a shared text or a typed one. Order (research on #256): a link (Google: the pin «!3d!4d» before «@»; Waze; Apple; geo:), plain
 * coordinates, degrees-minutes-seconds, a full Plus Code, a short link to expand, then the words as a search.
 */
export function parsePlace(input: string): ParsedPlace {
  const text = input.trim()
  if (!text) return { kind: 'none' }
  // A whole geo: URI (its «(Label)» may hold spaces, which would end it as a link inside a text)
  if (/^geo:/i.test(text)) {
    const g = parseGeo(text.replace(/\s+/g, '%20'))
    if (g) return g
  }
  const rest = textWithoutLinks(text)
  // A name that came with the link: Google puts it before the link; a «… para llegar a <name>:» phrase is cut to the name
  // ([unverified] the exact Waze wording, to capture on a phone).
  const nameHint = label(
    rest.replace(/^.*?\b(?:llegar a|ir a|to get to|navigate to)\s+/i, '').replace(/^[\s:–-]+|[\s:–-]+$/g, '')
  )
  let short: ParsedPlace | null = null
  let fallback: ParsedPlace | null = null
  for (const link of findLinks(text)) {
    const p = parseUrl(link)
    if (!p) continue
    if (p.kind === 'point') return { ...p, label: p.label ?? nameHint }
    if (p.kind === 'short') short ??= { ...p, label: nameHint }
    else fallback ??= p
  }
  const pair = pairAt(rest) ?? pairAt(rest.replace(/^[^\d+−-]*/, ''))
  if (pair) return { kind: 'point', lat: pair.lat, lon: pair.lon, label: null }
  const dms = parseDms(text)
  if (dms) return { kind: 'point', lat: dms.lat, lon: dms.lon, label: null }
  const plus = OLC_FULL.exec(rest)?.[1]
  if (plus) {
    const p = decodePlusCode(plus)
    if (p) {
      const name = label(rest.replace(plus, '').replace(/^[\s,–-]+|[\s,–-]+$/g, ''))
      return { kind: 'point', lat: p.lat, lon: p.lon, label: name }
    }
  }
  if (short) return short
  if (fallback) return fallback
  // The words (also those around a link we do not know) as a search.
  // (Only with letters: «0.0, 0.0» or a lone number is no place.)
  if (rest.length >= 3 && /\p{L}{2}/u.test(rest)) return { kind: 'query', text: nameHint ?? rest }
  return { kind: 'none' }
}
