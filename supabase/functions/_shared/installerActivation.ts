// Installer activation, the WikiVigo side (specs/installer-activation.md, issue #154; the contract and the installer are vigo-hack #722).
// A signed-in account on the allow list sends the REQUEST CODE the installer shows for its car; this module checks the rules with the
// database (migration 0096), signs an INSTALL CODE for that one car and returns it. All the logic is here; the database calls, the
// clock, the user lookup and the configuration are injected, and `installer-activation/index.ts` only wires them (like diagIssues.ts).
//
// Pure TypeScript on WebCrypto with no other imports, so Vitest tests it under Node and Deno runs it as is.
//
// The request code is an OPAQUE string to the site: 20 base32 characters = 80 bits of a car hash + 20 check bits. The site never sees
// a car id, and nothing here is ever logged: not a request code, not a hash, not an install code, not a key.
//
// The format (byte layouts, domains, encodings) is fixed by the contract; installer/test/activation_vectors.json is its test vector.
import type { Rpc } from './carDevice.ts'

// ---- the contract's constants ----------------------------------------------------------------------------------------------------
export const CHECK_DOMAIN = 'vigo-activation-v1/request-check'
export const SIGN_DOMAIN = 'vigo-activation-v1/install'
export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567' // RFC 4648 base32, no padding
export const PAYLOAD_LEN = 21
export const SIG_LEN = 64
export const CODE_BYTES = PAYLOAD_LEN + SIG_LEN // 85
export const CODE_CHARS = 136
export const REQUEST_CHARS = 20
export const MAX_BODY_BYTES = 1024
export const MAX_VALIDITY_DAYS = 60
const LAST_DAY = 65_535 // the days of the payload are 16 bits
const DAY_MS = 86_400_000

export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = ['https://fedeazzato.github.io', 'http://localhost:5173']

// ---- the answers (ACTIVATION.md 5.1 and 6.2) --------------------------------------------------------------------------------------

export type ActivationErrorCode =
  | 'bad_request'
  | 'bad_check'
  | 'unauthorized'
  | 'not_allowed'
  | 'revoked'
  | 'car_limit'
  | 'no_linked_car'
  | 'no_license'
  | 'slot_leaving'
  | 'waiting'
  | 'held'
  | 'rate_limited'
  | 'server'

export const ERROR_STATUS: Record<ActivationErrorCode, number> = {
  bad_request: 400,
  bad_check: 400,
  unauthorized: 401,
  not_allowed: 403,
  revoked: 403,
  car_limit: 409,
  no_linked_car: 409,
  no_license: 409,
  slot_leaving: 409,
  waiting: 409,
  held: 409,
  rate_limited: 429,
  server: 500,
}

/** The Spanish text of each error (ACTIVATION.md 6.2). `{n}` of car_limit is filled in with the account's maximum. `unauthorized` has no
 * text in the contract: this one is added, and so are the four of the licenses (specs/licenses.md). `{fecha}` of slot_leaving is the first day
 * the license is free; without a usable day the text is the one of no_license. */
export const ERROR_MESSAGE: Record<ActivationErrorCode, string> = {
  bad_request: 'Ese código de pedido no es válido. Copialo entero desde el instalador.',
  bad_check:
    'Al código de pedido le falta algo o tiene un error. Copialo de nuevo desde el instalador con el botón «Copiar».',
  unauthorized: 'Iniciá sesión en WikiVigo para pedir el código.',
  not_allowed: 'Tu cuenta todavía no está habilitada para el instalador. Escribinos para pedir acceso.',
  revoked: 'Tu acceso al instalador está suspendido. Escribinos si creés que es un error.',
  car_limit: 'Tu cuenta ya tiene el máximo de autos habilitados ({n}). Si necesitás otro, escribinos.',
  no_linked_car:
    'Todavía no vemos el código de tu auto. Prendé el auto con internet y probá de nuevo en unos minutos, o pegá el código de pedido del instalador.',
  no_license: 'Tu cuenta no tiene una licencia libre para este auto. Si necesitás otra, escribinos.',
  slot_leaving: 'Tu cuenta no tiene una licencia libre para este auto. Se libera el {fecha}.',
  waiting:
    'Este auto ya tiene una licencia esperando: no hace falta pedir un código. Conectá el auto a tu Vigo desde Mi Vigo, en el auto, y la licencia pasa a tu cuenta.',
  held:
    'Este auto todavía usa la licencia de otra cuenta. Si esa cuenta es tuya o de tu familia, pedí el código con ella. Si te vendieron el auto, pedile a quien te lo vendió que deje la licencia en el auto.',
  rate_limited: 'Pediste muchos códigos hoy. Probá de nuevo mañana.',
  server: 'No pudimos generar el código. Probá más tarde.',
}

export interface ActivationIssued {
  ok: true
  install_code: string
  /** UTC dates, YYYY-MM-DD. */
  issued: string
  expires: string
  days: number
  /** Added to the contract's answer (the page shows the remaining limit). The installer never reads this answer. */
  cars_used: number
  max_cars: number
  /** Only when the code uses a license: then cars_used and max_cars are the account's licenses that are not free, and all of them. */
  license?: true
}

export interface ActivationFailed {
  ok: false
  error: ActivationErrorCode
  message: string
}

// ---- bytes ---------------------------------------------------------------------------------------------------------------------------

const encoder = new TextEncoder()
const ascii = (s: string): Uint8Array => encoder.encode(s)

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function base32Encode(bytes: Uint8Array): string {
  let out = ''
  let bits = 0
  let acc = 0
  for (const b of bytes) {
    acc = (acc << 8) | b
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(acc >> (bits - 5)) & 31]
      bits -= 5
    }
    acc &= (1 << bits) - 1
  }
  if (bits) out += ALPHABET[(acc << (5 - bits)) & 31]
  return out
}

/** Strict: only the alphabet, and the leftover bits must be zero. Null when it is not base32. */
export function base32Decode(text: string): Uint8Array | null {
  let bits = 0
  let acc = 0
  const out: number[] = []
  for (const ch of text) {
    const v = ALPHABET.indexOf(ch)
    if (v < 0) return null
    acc = (acc << 5) | v
    bits += 5
    if (bits >= 8) {
      out.push((acc >> (bits - 8)) & 255)
      bits -= 8
      acc &= (1 << bits) - 1
    }
  }
  if (acc !== 0) return null
  return Uint8Array.from(out)
}

export const group4 = (s: string): string => (s.match(/.{1,4}/g) ?? []).join('-')

/** What a paste may contain around a code: spaces, line breaks, hyphens, any case. */
export const squash = (s: string): string => s.replace(/[\s-]+/g, '').toUpperCase()

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data as BufferSource))
}

// ---- the request code (ACTIVATION.md 2.3) ----------------------------------------------------------------------------------------------

async function requestCheckSymbols(hash10: Uint8Array): Promise<string> {
  const d = await sha256(concat(ascii(CHECK_DOMAIN), new Uint8Array([0]), hash10))
  return base32Encode(d.subarray(0, 3)).slice(0, 4) // the first 20 bits
}

export type RequestParse =
  { ok: true; hash: Uint8Array; hex: string } | { ok: false; reason: 'bad_request' | 'bad_check' }

/** 20 characters of the alphabet (whitespace and hyphens ignored, any case), and the 20 check bits must match: a typo is a
 * different car, so it is refused here and never counts as one. */
export async function parseRequestCode(text: unknown): Promise<RequestParse> {
  if (typeof text !== 'string' || text.length > 200) return { ok: false, reason: 'bad_request' }
  const s = squash(text)
  if (s.length !== REQUEST_CHARS || !/^[A-Z2-7]+$/.test(s)) return { ok: false, reason: 'bad_request' }
  const hash = base32Decode(s.slice(0, 16))
  if (!hash || hash.length !== 10) return { ok: false, reason: 'bad_request' }
  if ((await requestCheckSymbols(hash)) !== s.slice(16)) return { ok: false, reason: 'bad_check' }
  return { ok: true, hash, hex: toHex(hash) }
}

/** The text of a request code from a car hash (used by the tests; the installer is the one that shows it). */
export async function requestCodeOf(hash10: Uint8Array): Promise<string> {
  return group4(base32Encode(hash10) + (await requestCheckSymbols(hash10)))
}

// ---- days (UTC), the payload (ACTIVATION.md 3.1, 3.2) ----------------------------------------------------------------------------------

export const dayOfMs = (ms: number): number => Math.floor(ms / DAY_MS)
/** «19 de diciembre», or with its year, for a UTC date (YYYY-MM-DD). */
export function dateInWords(iso: string, withYear = false): string {
  const d = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: 'UTC' })
}
export const dateOfDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10)

export interface Payload {
  keyId: number
  carHash: Uint8Array
  accountTag: number
  issueDay: number
  expiryDay: number
}

/** 21 bytes, big endian: version 1, key id, flags 0, car hash (10), account tag (u32), issue day (u16), expiry day (u16). */
export function encodePayload(p: Payload): Uint8Array {
  const b = new Uint8Array(PAYLOAD_LEN)
  const v = new DataView(b.buffer)
  b[0] = 1
  b[1] = p.keyId
  b[2] = 0
  b.set(p.carHash, 3)
  v.setUint32(13, p.accountTag >>> 0, false)
  v.setUint16(17, p.issueDay, false)
  v.setUint16(19, p.expiryDay, false)
  return b
}

/** "vigo-activation-v1/install" || 0x00 || payload: what the signature covers. */
export const signedBytes = (payload: Uint8Array): Uint8Array => concat(ascii(SIGN_DOMAIN), new Uint8Array([0]), payload)

/** The first 8 hex characters of the SHA-256 of the 85 code bytes: what the installer logs and the audit table keeps. */
export async function codeRef(codeBytes: Uint8Array): Promise<string> {
  return toHex(await sha256(codeBytes)).slice(0, 8)
}

export interface SignedCode {
  code: string // 34 groups of four joined by '-'
  bytes: Uint8Array // the 85 bytes
  ref: string
}

/** ECDSA P-256 + SHA-256 over the signed bytes; WebCrypto answers the raw r || s (64 bytes). */
export async function signInstallCode(p: Payload, privateKey: CryptoKey): Promise<SignedCode> {
  const payload = encodePayload(p)
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, signedBytes(payload) as BufferSource)
  )
  if (sig.length !== SIG_LEN) throw new Error('unexpected signature length')
  const bytes = concat(payload, sig)
  return { code: group4(base32Encode(bytes)), bytes, ref: await codeRef(bytes) }
}

// ---- the configuration: two function secrets, never in the repository ------------------------------------------------------------------

export interface ActivationConfig {
  /** 1..255: key id 0 is the TEST key and is never configured here. */
  keyId: number
  privateKey: CryptoKey
}

const fromBase64 = (s: string): Uint8Array | null => {
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/** ACTIVATION_SIGNING_KEY = base64 of the PKCS#8 DER private key (a pasted PEM, with or without its header lines, is accepted too) and
 * ACTIVATION_KEY_ID = the decimal key id. Null when either is missing or unusable: then every request answers `server`. */
export async function activationConfig(env: (name: string) => string | undefined): Promise<ActivationConfig | null> {
  const id = (env('ACTIVATION_KEY_ID') ?? '').trim()
  if (!/^\d{1,3}$/.test(id)) return null
  const keyId = Number(id)
  if (keyId < 1 || keyId > 255) return null
  const body = (env('ACTIVATION_SIGNING_KEY') ?? '')
    .replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  if (!body) return null
  const der = fromBase64(body)
  if (!der) return null
  try {
    const privateKey = await crypto.subtle.importKey(
      'pkcs8',
      der as BufferSource,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    )
    return { keyId, privateKey }
  } catch {
    return null
  }
}

// ---- the user behind the token ------------------------------------------------------------------------------------------------------------

/** Asks the Auth server who the token belongs to (verify_jwt already checked the signature; the anon key passes that check and has no
 * user, so the lookup is what tells a signed-in account from the public key). Null when there is no user. */
export async function userIdFromAuthServer(
  supabaseUrl: string,
  apiKey: string,
  jwt: string,
  fetchFn: (url: string, init: RequestInit) => Promise<Response>
): Promise<string | null> {
  if (!supabaseUrl || !apiKey || !jwt) return null
  try {
    const res = await fetchFn(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: { apikey: apiKey, Authorization: `Bearer ${jwt}` },
    })
    if (!res.ok) return null
    const body: unknown = await res.json()
    const id = typeof body === 'object' && body !== null ? (body as { id?: unknown }).id : null
    return typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null
  } catch {
    return null
  }
}

// ---- the request handler -------------------------------------------------------------------------------------------------------------------

export interface ActivationDeps {
  rpc: Rpc
  /** The user id of a JWT, or null (no user, bad token). */
  userId: (jwt: string) => Promise<string | null>
  now: () => number
  /** Only for stages and counts: never a code, a key, a hash or a database message. */
  log?: (message: string) => void
  /** Null when the two secrets are missing or unusable. */
  config: ActivationConfig | null
  allowedOrigins?: readonly string[]
}

function corsHeaders(origin: string | null, allowed: readonly string[]): Record<string, string> {
  const h: Record<string, string> = { Vary: 'Origin' }
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin
  return h
}

function reply(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  })
}

function failure(error: ActivationErrorCode, cors: Record<string, string>, maxCars?: number): Response {
  const message = ERROR_MESSAGE[error].replace('{n}', String(maxCars ?? ''))
  return reply(ERROR_STATUS[error], { ok: false, error, message } satisfies ActivationFailed, cors)
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isCount = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

/** The database's refusal of a license, with the day one frees when it is known. */
function leavingFailure(d: Record<string, unknown>, today: number, cors: Record<string, string>): Response {
  if (!isCount(d.day, 1, LAST_DAY)) return failure('no_license', cors)
  const text = ERROR_MESSAGE.slot_leaving.replace('{fecha}', dateInWords(dateOfDay(d.day), d.day - today > MAX_VALIDITY_DAYS))
  const message = d.sooner === true ? text.replace(/\.$/, ', o antes si el otro auto se conecta a internet.') : text
  return reply(ERROR_STATUS.slot_leaving, { ok: false, error: 'slot_leaving', message } satisfies ActivationFailed, cors)
}

const KNOWN_ERRORS = Object.keys(ERROR_STATUS) as ActivationErrorCode[]

/** The database's refusal as an error code; anything unknown is `server`. */
function dbError(value: unknown): ActivationErrorCode {
  return typeof value === 'string' && (KNOWN_ERRORS as readonly string[]).includes(value)
    ? (value as ActivationErrorCode)
    : 'server'
}

export async function handleInstallerActivation(req: Request, deps: ActivationDeps): Promise<Response> {
  const log = deps.log ?? (() => undefined)
  const cors = corsHeaders(req.headers.get('origin'), deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS)

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'apikey, authorization, x-client-info, content-type',
        'Access-Control-Max-Age': '86400',
      },
    })
  }
  if (req.method !== 'POST') return failure('bad_request', { ...cors, Allow: 'POST, OPTIONS' })

  // 1. signed in
  const auth = req.headers.get('authorization') ?? ''
  const jwt = /^Bearer\s+(\S+)$/i.exec(auth)?.[1] ?? ''
  const user = jwt ? await deps.userId(jwt) : null
  if (!user) return failure('unauthorized', cors)

  // The keys come before any write: a deployment without them must not use up anybody's daily requests.
  if (!deps.config) {
    log('installer-activation: the signing secrets are missing or unusable')
    return failure('server', cors)
  }

  // The body: at most 1 KB, {"v":1,"action":"issue","request_code":"..."}. Whatever is wrong with it is `bad_request`, but the allow
  // list and the rate limit still come first (the database decides), as the contract orders the rules.
  let parseError: 'bad_request' | 'bad_check' | null = 'bad_request'
  let linked = false // action "issue_linked": no request code; the car is the one a linked screen of the caller's own vehicle reports
  let carHex = ''
  const declared = Number(req.headers.get('content-length') ?? '0')
  if (!(declared > MAX_BODY_BYTES)) {
    const text = await req.text()
    if (encoder.encode(text).length <= MAX_BODY_BYTES) {
      let body: unknown = null
      try {
        body = JSON.parse(text)
      } catch {
        body = null
      }
      if (isRecord(body) && body.v === 1 && body.action === 'issue_linked' && body.request_code === undefined) {
        linked = true
        parseError = null
      } else if (isRecord(body) && body.v === 1 && body.action === 'issue') {
        const parsed = await parseRequestCode(body.request_code)
        if (parsed.ok) {
          parseError = null
          carHex = parsed.hex
        } else {
          parseError = parsed.reason
        }
      }
    }
  }

  // 2. allow list, revoked, rate limit, parse verdict, car limit (database, one transaction)
  const begin = await deps.rpc('installer_activation_begin', {
    p_user: user,
    p_car_hash: carHex,
    p_parse_error: parseError,
    // only for the one-click re-issue: a pasted code's call stays exactly what it was
    ...(linked ? { p_linked: true } : {}),
  })
  if (begin.error || !isRecord(begin.data)) {
    log('installer-activation: begin failed')
    return failure('server', cors)
  }
  if (begin.data.ok !== true) {
    const error = dbError(begin.data.error)
    if (error === 'server') log('installer-activation: begin answered something unexpected')
    if (error === 'slot_leaving') return leavingFailure(begin.data, dayOfMs(deps.now()), cors)
    return failure(error, cors, isCount(begin.data.max_cars, 1, 50) ? begin.data.max_cars : undefined)
  }
  const d = begin.data
  if (!isCount(d.account_tag, 0, 0xffffffff) || !isCount(d.validity_days, 1, MAX_VALIDITY_DAYS) || !isCount(d.max_cars, 1, 50)) {
    log('installer-activation: begin answered out-of-range values')
    return failure('server', cors)
  }

  // With a license (migration 0147) the database already wrote the days: the code carries exactly those, and may end past the 60 days when a
  // far end day is set. Without it, or without that migration, the days are counted here as always.
  const license = d.license === true
  if (license && (!isCount(d.issue_day, 1, LAST_DAY) || !isCount(d.expiry_day, d.issue_day, LAST_DAY))) {
    log('installer-activation: begin answered a license without its days')
    return failure('server', cors)
  }

  if (linked) {
    // the car comes from the database (the hash a linked screen of this account's vehicle reported): nothing was pasted
    if (typeof d.car_hash !== 'string' || !/^[0-9a-f]{20}$/.test(d.car_hash)) {
      log('installer-activation: begin answered no car for a linked request')
      return failure('server', cors)
    }
    carHex = d.car_hash
  }

  // 3. sign (UTC days of the server clock, or of the license)
  const issueDay = license ? (d.issue_day as number) : dayOfMs(deps.now())
  const expiryDay = license ? (d.expiry_day as number) : issueDay + d.validity_days
  let signed: SignedCode
  try {
    signed = await signInstallCode(
      { keyId: deps.config.keyId, carHash: Uint8Array.from(carHex.match(/../g) ?? [], (h) => parseInt(h, 16)), accountTag: d.account_tag, issueDay, expiryDay },
      deps.config.privateKey
    )
  } catch {
    log('installer-activation: signing failed')
    return failure('server', cors) // no car set and no audit row. A license stays on this car: asking again for it gives the same one
  }

  // 4. car set + audit row in one transaction; the code is returned only after this succeeded
  const record = await deps.rpc('installer_activation_record', {
    p_user: user,
    p_car_hash: carHex,
    p_key_id: deps.config.keyId,
    p_issue_day: issueDay,
    p_expiry_day: expiryDay,
    p_code_ref: signed.ref,
  })
  if (record.error || !isRecord(record.data)) {
    log('installer-activation: record failed')
    return failure('server', cors)
  }
  if (record.data.ok !== true) {
    const error = dbError(record.data.error)
    // `bad_request` here would mean the function and the database disagree: not the person's fault
    if (error === 'server' || error === 'bad_request' || error === 'bad_check') log('installer-activation: record refused')
    return failure(
      error === 'bad_request' || error === 'bad_check' ? 'server' : error,
      cors,
      isCount(record.data.max_cars, 1, 50) ? record.data.max_cars : undefined
    )
  }
  const r = record.data
  if (!isCount(r.cars_used, 0, 50) || !isCount(r.max_cars, 1, 50)) {
    log('installer-activation: record answered out-of-range values')
    return failure('server', cors)
  }

  return reply(
    200,
    {
      ok: true,
      install_code: signed.code,
      issued: dateOfDay(issueDay),
      expires: dateOfDay(expiryDay),
      days: expiryDay - issueDay,
      cars_used: r.cars_used,
      max_cars: r.max_cars,
      ...(license ? { license: true as const } : {}),
    } satisfies ActivationIssued,
    cors
  )
}
