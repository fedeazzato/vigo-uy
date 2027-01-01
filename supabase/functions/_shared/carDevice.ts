// Car device protocol v1 (specs/car-link-phase0.md R2): signature
// verification and request handling for the `car-device` Edge Function.
//
// Pure TypeScript on WebCrypto, no imports but the modules of the `license`
// and `pin_*` actions (./carLicense.ts, ./carPin.ts): the Deno entry point
// (../car-device/index.ts) injects the database access, and Vitest tests
// this module directly under Node.
//
// Every request is a JSON body signed by the car's Android Keystore key
// (ECDSA P-256, SHA-256) over "vigo-car-v1\n" + the exact body bytes; the
// signature travels base64-encoded in IEEE P1363 form (r || s, 64 bytes) in
// the x-vigo-signature header. The SQL functions do the stateful part
// (replay guard, rate limit, revocation, bound vehicle) after this module has
// verified the signature.

import { CODE_REF, LICENSE_STATES, NONCE_B64, answerLicense, type LicenseCall } from './carLicense.ts'
import { answerPin, type PinCall } from './carPin.ts'
import type { ActivationConfig } from './installerActivation.ts'

export const PROTOCOL_VERSION = 1
export const SIGNING_PREFIX = 'vigo-car-v1\n'
export const SIGNATURE_HEADER = 'x-vigo-signature'
// 32 KB since the trip_draft action (specs/car-trip-drafts.md D4): every action keeps its own strict parser.
export const MAX_BODY_BYTES = 32768
export const MAX_SKEW_MS = 5 * 60 * 1000

// The fixed 27-byte DER prefix of an uncompressed P-256 SubjectPublicKeyInfo,
// base64; same pattern as public.is_p256_spki in migration 0045.
const P256_SPKI = /^MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE[A-Za-z0-9+/]{85}[AQgw]==$/
const PAIRING_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const APP_VERSION = /^[0-9A-Za-z._+-]{1,20}$/
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
const IV_B64 = /^[A-Za-z0-9+/]{16}$/
// specs/vault-find-key.md: a dashcam key reference and a base64 HMAC-SHA-256.
const KEY_REF = /^[0-9a-f]{32}$/
const HMAC_B64 = /^[A-Za-z0-9+/]{43}=$/
export const MAX_KEY_REFS = 8
const KEY_STATES = ['saved', 'waiting', 'no', 'unknown'] as const
const CONFIRM_STATES = ['pending', 'answered', 'rejected', 'cancelled', 'expired'] as const
// specs/vault-restore.md: the screen asks for the saved keys, collects the sealed answer once and says how it went.
const RESTORE_STATES = ['pending', 'answered', 'done', 'failed', 'cancelled', 'rejected', 'expired'] as const
const RESTORE_RESULTS = ['ok', 'cannot_open', 'bad_words', 'save_failed', 'cancelled'] as const
type RestoreResult = (typeof RESTORE_RESULTS)[number]

export type CarErrorCode =
  | 'bad_request'
  | 'bad_signature'
  | 'clock'
  | 'method'
  | 'replay'
  | 'revoked'
  | 'too_large'
  | 'rate_limited'
  | 'server'
  | 'no_inbox'
  | 'stale_key'
  | 'inbox_full'
  | 'no_owner'
  | 'confirm_limit'
  | 'no_request'
  | 'no_secret'
  | 'restore_limit'
  | 'other_car'
  | 'not_ready'

const STATUS: Record<CarErrorCode, number> = {
  bad_request: 400,
  bad_signature: 401,
  clock: 401,
  method: 405,
  replay: 409,
  revoked: 410,
  too_large: 413,
  rate_limited: 429,
  server: 500,
  no_inbox: 404,
  stale_key: 409,
  inbox_full: 429, // an app that does not know the name reads the status as "too many requests, wait"
  no_owner: 404,
  confirm_limit: 429,
  no_request: 404,
  no_secret: 404, // 0098: the account holds no saved key and no sending that can be opened
  restore_limit: 429, // 0098: too many restore requests in a day
  other_car: 409, // 0146, `license` only: not the car this screen reported
  not_ready: 503, // 0146, `license` only: the licenses are not switched on
}

/** What the SQL guard (car_device_accept) may answer, mapped to the wire. */
const GUARD_ERRORS: Record<string, CarErrorCode> = {
  unknown: 'bad_signature', // indistinguishable from a bad signature: no oracle
  revoked: 'revoked',
  clock: 'clock',
  replay: 'replay',
  rate_limited: 'rate_limited',
  bad_request: 'bad_request', // car_submit_status: a value the database refuses
  no_inbox: 'no_inbox', // Bóveda inbox: nobody to send to (no key published / recipient left the vehicle)
  stale_key: 'stale_key', // Bóveda inbox: encrypted to a rotated key
  inbox_full: 'inbox_full', // Bóveda inbox: too many sendings wait (0092); none is dropped to make room
  no_owner: 'no_owner', // 0093: the member who connected the screen left the vehicle
  confirm_limit: 'confirm_limit', // 0093: too many inbox confirmations asked in a day
  no_request: 'no_request', // 0093 / 0098 / 0150: no such request for this screen
  no_secret: 'no_secret', // 0098: nothing saved to bring back
  restore_limit: 'restore_limit', // 0098: too many restore requests asked in a day
  other_car: 'other_car', // 0146
  not_ready: 'not_ready', // 0146
}

export interface RpcResult {
  data: unknown
  error: string | null
}

/** Calls a SQL function with the service role (PostgREST /rest/v1/rpc). */
export type Rpc = (fn: string, args: Record<string, unknown>) => Promise<RpcResult>

export interface HandlerDeps {
  rpc: Rpc
  now: () => number
  log?: (message: string) => void
  /** A stored diagnostic part that needs follow-up (the first one, and the one that completes a report): not awaited. */
  diagReceived?: (uploadId: string, complete: boolean) => void
  /** The key that signs codes, notices and the answers about a PIN (`license`, `pin_*`); null or absent = those actions answer `server`. */
  license?: ActivationConfig | null
}

export type CarRequest =
  | { action: 'poll'; ts: number; code: string }
  | {
      action: 'heartbeat'
      ts: number
      deviceId: string
      appVersion: string | null
      /** The optional model / trim / color the car reports (specs/car-model-color.md); absent when none survived parsing. */
      profile?: CarProfile
    }
  | { action: 'unpair'; ts: number; deviceId: string }
  | { action: 'status'; ts: number; deviceId: string; status: CarStatus }
  | {
      action: 'orders'
      ts: number
      deviceId: string
      live: CarStatus | null
      /** Guest mode report (specs/guest-mode.md); absent = an older car, which gets the old reply. */
      guest?: CarGuestReport
      /** The car's opaque request code (specs/installer-activation.md); absent = an older car, or none valid. The reply never changes. */
      act?: CarAct
    }
  | {
      action: 'order_result'
      ts: number
      deviceId: string
      id: string
      state: 'done' | 'failed'
      code: OrderResultCode
      text: string
    }
  | { action: 'inbox_key'; ts: number; deviceId: string }
  | { action: 'location'; ts: number; deviceId: string; mode: LocationMode; point: CarLocationPoint | null }
  | { action: 'trip_draft'; ts: number; deviceId: string; draft: CarTripDraft }
  | { action: 'charge_draft'; ts: number; deviceId: string; draft: CarChargeDraft }
  | { action: 'car_data'; ts: number; deviceId: string; draft: CarData }
  | {
      action: 'update_check'
      ts: number
      deviceId: string
      report: CarUpdateReport
      haveSerial: number | null
      /** Data manifests (specs/car-data-manifests.md): the data serial the car already has. Null when it sent none. */
      haveDataSerial: number | null
    }
  | {
      action: 'update_report'
      ts: number
      deviceId: string
      serial: number | null
      phase: UpdatePhase
      last: string | null
    }
  | {
      action: 'diag_put'
      ts: number
      deviceId: string
      uploadId: string
      part: number
      parts: number
      data: string
      note: string | null
      apps: CarDiagApp[] | null
      /** The car's opaque request code, part 0 only (specs/installer-activation.md); absent = none sent or not valid. */
      car?: string
    }
  | {
      action: 'inbox_put'
      ts: number
      deviceId: string
      kind: 'dashcam_recovery'
      keyId: string
      epk: string
      iv: string
      ciphertext: string
      /** The key reference (0093); absent from cars that send none. */
      ref?: string
    }
  | { action: 'key_status'; ts: number; deviceId: string; refs: string[] }
  | { action: 'inbox_confirm'; ts: number; deviceId: string; requestId: string; tag: string }
  | { action: 'inbox_confirm_poll'; ts: number; deviceId: string; requestId: string }
  | { action: 'restore_request'; ts: number; deviceId: string; requestId: string; carEpk: string; tag: string }
  | { action: 'restore_poll'; ts: number; deviceId: string; requestId: string }
  | { action: 'restore_done'; ts: number; deviceId: string; requestId: string; result: RestoreResult }
  /** Community averages (specs/community-averages.md): the car's own participation; `set` absent = read only. */
  | { action: 'data_sharing'; ts: number; deviceId: string; set?: { on: boolean; chosenAt: number } }
  /** The published averages; `have` = the version the car already has. */
  | { action: 'consumption_compare'; ts: number; deviceId: string; have: string | null }
  | LicenseCall
  | PinCall

/** Diagnostics from the car (specs/car-diagnostics.md R2): one part of an upload; note and apps come with part 0 only. */
export const DIAG_PART_CHARS = 24000
export const DIAG_MAX_PARTS = 40
export const DIAG_MAX_NOTE = 500
export const DIAG_MAX_APPS = 16
export const DIAG_STATES = ['ok', 'no_answer', 'not_installed', 'file', 'invalid'] as const

export interface CarDiagApp {
  app: string
  version: string
  state: (typeof DIAG_STATES)[number]
  crashes: number
  chars: number
}

/** Validates the per-app summary of part 0; null = bad_request. Unknown keys are refused. */
export function parseDiagApps(v: unknown): CarDiagApp[] | null {
  if (!Array.isArray(v) || v.length > DIAG_MAX_APPS) return null
  const out: CarDiagApp[] = []
  for (const item of v) {
    const a =
      typeof item === 'object' && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : null
    if (!a) return null
    if (Object.keys(a).some((k) => !['app', 'version', 'state', 'crashes', 'chars'].includes(k))) return null
    const { app, version, state, crashes, chars } = a
    if (typeof app !== 'string' || app.length < 1 || app.length > 80) return null
    if (typeof version !== 'string' || version.length > 40) return null
    if (typeof state !== 'string' || !(DIAG_STATES as readonly string[]).includes(state)) return null
    if (typeof crashes !== 'number' || !Number.isInteger(crashes) || crashes < 0 || crashes > 1000)
      return null
    if (typeof chars !== 'number' || !Number.isInteger(chars) || chars < 0 || chars > 10_000_000) return null
    out.push({ app, version, state: state as CarDiagApp['state'], crashes, chars })
  }
  return out
}

/**
 * Last known status snapshot (specs/car-status-e1.md); no location field exists. 'live' = sent with an orders poll while the
 * car is awake (specs/car-remote-e3.md R2). remain_charge_min / limit_pct are optional and present only when the car sent a
 * number (old cars never send them).
 */
export interface CarStatus {
  event: 'trip_end' | 'charge_end' | 'live'
  observed_at: number
  soc: number | null
  range_km: number | null
  charging: boolean | null
  plugged: boolean | null
  charge_end_reason: string | null
  remain_charge_min?: number
  limit_pct?: number
  /** Copiloto's "Comandos remotos" switch as Mi Vigo last heard it (specs/car-navigate-b2.md R2); optional. */
  remote_on?: boolean
  /** Head-unit software version, ro.build.version.software (specs/car-firmware-a8.md R1); optional. */
  fw_version?: string
  /** Odometer in km, IC_TOTAL_ODMETER (specs/car-service-reminders-a4.md R1); optional. */
  odometer_km?: number
  /** Test cycle of range_km, CLTC / WLTP / NEDC (specs/range-cycle.md R1); optional, only with a range. */
  range_cycle?: string
}

/** Remote orders (specs/car-remote-e3.md R3): the codes the CAR may report. not_picked_up / superseded are server-only. */
export const ORDER_RESULT_CODES = [
  'ok',
  'remote_off',
  'not_parked',
  'not_calibrated',
  'car_wash',
  'not_charging',
  'car_error',
  'busy',
  'no_executor',
  'expired_on_car',
  // navigate (specs/car-navigate-b2.md R3): Waze is not installed or did not accept the link.
  'no_app',
  // clear_pin (specs/car-clear-pin.md R2): the PIN was chosen after the current link (the car keeps it), or the car has no PIN.
  'pin_current',
  'no_pin',
] as const
export type OrderResultCode = (typeof ORDER_RESULT_CODES)[number]
export const ORDER_TEXT_MAX = 200

/** One order handed to the car by an orders poll (what car_poll_orders returns, passed through field by field). */
export interface CarOrderOut {
  id: string
  kind: string
  args: Record<string, unknown>
  created_at: number
  expires_at: number
  /** First name of the member who sent it (sanitized by car_poll_orders); null when unknown. Always present on the wire. */
  sender: string | null
}

/** A trip shared from the car as a draft (specs/car-trip-drafts.md); route and charge locations are what the driver chose to share. */
export interface CarTripDraftCharge {
  started_at: number
  ended_at: number
  start_soc?: number
  end_soc?: number
  energy_kwh?: number
  end_reason?: string
  lat?: number
  lon?: number
}

/** One drive of a shared journey: «Contract of drives» in specs/trip-publish.md. An absent key means unknown. */
export interface CarTripDraftDrive {
  started_at: number
  ended_at: number
  driving_s: number
  distance_km: number
  points: number
  energy_kwh?: number
  start_soc?: number
  end_soc?: number
  climate_pct?: number
  temp_c?: number
  temp_approx?: true
}

export interface CarTripDraft {
  client_id: string
  started_at: number
  ended_at: number
  trip_count: number
  distance_km: number
  energy_kwh: number | null
  start_soc: number | null
  end_soc: number | null
  avg_speed_kmh: number | null
  route: [number, number][]
  charges: CarTripDraftCharge[]
  /** Only when the car sent it. */
  drives?: CarTripDraftDrive[]
}

const CHARGE_END_REASONS = ['completa', 'limite', 'desenchufado', 'fallo', 'detenida', 'sin_datos']
const STATUS_KEYS = [
  'event',
  'observed_at',
  'soc',
  'range_km',
  'charging',
  'plugged',
  'charge_end_reason',
  'remain_charge_min',
  'limit_pct',
  'remote_on',
  'fw_version',
  'odometer_km',
  'range_cycle',
]
/** The test cycles a range can belong to (specs/range-cycle.md R1). */
export const RANGE_CYCLES = ['CLTC', 'WLTP', 'NEDC']
/** ro.build.version.software, e.g. DFRD_S32O_MPU_V01811_20250814_128G (specs/car-firmware-a8.md R1). */
export const FW_VERSION = /^[A-Za-z0-9_.-]{1,64}$/
export const ODOMETER_MAX = 999_999

function optInt(v: unknown, min: number, max: number): number | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : undefined
}

function optBool(v: unknown): boolean | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'boolean' ? v : undefined
}

/**
 * Validates the "status" object of a status call (event trip_end / charge_end) or, with `live`, the "live" object of an
 * orders poll (event live only); null = bad_request. Unknown keys are refused (nothing extra is stored).
 */
export function parseCarStatus(raw: unknown, live = false): CarStatus | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !STATUS_KEYS.includes(k))) return null
  if (live ? o.event !== 'live' : o.event !== 'trip_end' && o.event !== 'charge_end') return null
  const observed = o.observed_at
  if (typeof observed !== 'number' || !Number.isSafeInteger(observed) || observed <= 0) return null
  const soc = optInt(o.soc, 0, 100)
  const range = optInt(o.range_km, 0, 1500)
  const charging = optBool(o.charging)
  const plugged = optBool(o.plugged)
  const remain = optInt(o.remain_charge_min, 0, 1440)
  const limit = optInt(o.limit_pct, 60, 100)
  const remoteOn = optBool(o.remote_on)
  const odometer = optInt(o.odometer_km, 0, ODOMETER_MAX)
  const fw = o.fw_version
  if (fw !== undefined && fw !== null && (typeof fw !== 'string' || !FW_VERSION.test(fw))) return null
  const cycle = o.range_cycle
  if (cycle !== undefined && cycle !== null && (typeof cycle !== 'string' || !RANGE_CYCLES.includes(cycle))) return null
  if (
    remoteOn === undefined ||
    odometer === undefined ||
    soc === undefined ||
    range === undefined ||
    charging === undefined ||
    plugged === undefined ||
    remain === undefined ||
    limit === undefined
  )
    return null
  let reason: string | null = null
  if (o.charge_end_reason !== undefined && o.charge_end_reason !== null) {
    if (o.event !== 'charge_end' || typeof o.charge_end_reason !== 'string') return null
    if (!CHARGE_END_REASONS.includes(o.charge_end_reason)) return null
    reason = o.charge_end_reason
  }
  return {
    event: o.event as CarStatus['event'],
    observed_at: observed,
    soc,
    range_km: range,
    charging,
    plugged,
    charge_end_reason: reason,
    ...(remain !== null ? { remain_charge_min: remain } : {}),
    ...(limit !== null ? { limit_pct: limit } : {}),
    ...(remoteOn !== null ? { remote_on: remoteOn } : {}),
    ...(typeof fw === 'string' ? { fw_version: fw } : {}),
    ...(odometer !== null ? { odometer_km: odometer } : {}),
    ...(typeof cycle === 'string' && range !== null ? { range_cycle: cycle } : {}),
  }
}

const DRAFT_KEYS = [
  'client_id',
  'started_at',
  'ended_at',
  'trip_count',
  'distance_km',
  'energy_kwh',
  'start_soc',
  'end_soc',
  'avg_speed_kmh',
  'route',
  'charges',
  'drives',
]
const CHARGE_KEYS = [
  'started_at',
  'ended_at',
  'start_soc',
  'end_soc',
  'energy_kwh',
  'end_reason',
  'lat',
  'lon',
]
export const MAX_ROUTE_POINTS = 2000
export const MAX_DRAFT_CHARGES = 30

function isMs(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0
}

function optNum(v: unknown, min: number, max: number): number | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined
}

function isLat(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -90 && v <= 90
}

function isLon(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= -180 && v <= 180
}

function parseDraftCharge(c: unknown): CarTripDraftCharge | null {
  if (typeof c !== 'object' || c === null || Array.isArray(c)) return null
  const r = c as Record<string, unknown>
  if (Object.keys(r).some((k) => !CHARGE_KEYS.includes(k))) return null
  if (!isMs(r.started_at) || !isMs(r.ended_at) || r.ended_at < r.started_at) return null
  const out: CarTripDraftCharge = { started_at: r.started_at, ended_at: r.ended_at }
  if (r.start_soc !== undefined) {
    const v = optInt(r.start_soc, 0, 100)
    if (v == null) return null
    out.start_soc = v
  }
  if (r.end_soc !== undefined) {
    const v = optInt(r.end_soc, 0, 100)
    if (v == null) return null
    out.end_soc = v
  }
  if (r.energy_kwh !== undefined) {
    const v = optNum(r.energy_kwh, 0, 200)
    if (v == null) return null
    out.energy_kwh = v
  }
  if (r.end_reason !== undefined) {
    if (typeof r.end_reason !== 'string' || !CHARGE_END_REASONS.includes(r.end_reason)) return null
    out.end_reason = r.end_reason
  }
  if ((r.lat === undefined) !== (r.lon === undefined)) return null
  if (r.lat !== undefined) {
    if (!isLat(r.lat) || !isLon(r.lon)) return null
    out.lat = r.lat
    out.lon = r.lon
  }
  return out
}

// key -> [minimum, maximum, whole number, needed]
const DRIVE_NUMBERS: Record<string, [number, number, boolean, boolean]> = {
  started_at: [0, Number.MAX_SAFE_INTEGER, true, true],
  ended_at: [0, Number.MAX_SAFE_INTEGER, true, true],
  driving_s: [1, 604800, true, true],
  distance_km: [0, 5000, false, true],
  points: [0, MAX_ROUTE_POINTS, true, true],
  energy_kwh: [0, 1000, false, false],
  start_soc: [0, 100, true, false],
  end_soc: [0, 100, true, false],
  climate_pct: [0, 100, true, false],
  temp_c: [-40, 70, true, false],
}

/** The drives of a draft, by the rules of the contract (specs/trip-publish.md); null = bad_request. The database checks them again. */
function parseDraftDrives(
  raw: unknown,
  draft: { started_at: number; ended_at: number; trip_count: number; distance_km: number; points: number }
): CarTripDraftDrive[] | null {
  if (!Array.isArray(raw) || raw.length !== draft.trip_count) return null
  let from = draft.started_at
  let points = 0
  let km = 0
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return null
    const o = item as Record<string, unknown>
    for (const [key, value] of Object.entries(o)) {
      if (key === 'temp_approx') {
        if (value !== true || !('temp_c' in o)) return null
        continue
      }
      if (!Object.keys(DRIVE_NUMBERS).includes(key)) return null
      const [min, max, whole] = DRIVE_NUMBERS[key]
      if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return null
      if (whole && !Number.isInteger(value)) return null
    }
    if (Object.entries(DRIVE_NUMBERS).some(([key, [, , , needed]]) => needed && !(key in o))) return null
    const drive = o as unknown as CarTripDraftDrive
    if (drive.started_at < from || drive.ended_at < drive.started_at || drive.ended_at > draft.ended_at) return null
    from = drive.ended_at
    points += drive.points
    km += drive.distance_km
  }
  if (points !== draft.points || Math.abs(km - draft.distance_km) > 0.1 * draft.trip_count + 1e-6) return null
  return raw as CarTripDraftDrive[]
}

/** Validates the "draft" object of a trip_draft call; null = bad_request. Unknown keys are refused at every level. */
export function parseTripDraft(raw: unknown): CarTripDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !DRAFT_KEYS.includes(k))) return null
  if (typeof o.client_id !== 'string' || !UUID.test(o.client_id)) return null
  if (!isMs(o.started_at) || !isMs(o.ended_at) || o.ended_at < o.started_at) return null
  const trips = o.trip_count
  if (typeof trips !== 'number' || !Number.isInteger(trips) || trips < 1 || trips > 20) return null
  const dist = o.distance_km
  if (typeof dist !== 'number' || !Number.isFinite(dist) || dist < 0 || dist > 5000) return null
  const energy = optNum(o.energy_kwh, 0, 1000)
  const ssoc = optInt(o.start_soc, 0, 100)
  const esoc = optInt(o.end_soc, 0, 100)
  const speed = optNum(o.avg_speed_kmh, 0, 250)
  if (energy === undefined || ssoc === undefined || esoc === undefined || speed === undefined) return null
  const routeRaw = o.route ?? []
  if (!Array.isArray(routeRaw) || routeRaw.length > MAX_ROUTE_POINTS) return null
  const route: [number, number][] = []
  for (const p of routeRaw as unknown[]) {
    if (!Array.isArray(p) || p.length !== 2 || !isLat(p[0]) || !isLon(p[1])) return null
    route.push([p[0], p[1]])
  }
  const chargesRaw = o.charges ?? []
  if (!Array.isArray(chargesRaw) || chargesRaw.length > MAX_DRAFT_CHARGES) return null
  const charges: CarTripDraftCharge[] = []
  for (const c of chargesRaw as unknown[]) {
    const parsedCharge = parseDraftCharge(c)
    if (!parsedCharge) return null
    charges.push(parsedCharge)
  }
  const drives =
    o.drives === undefined
      ? undefined
      : parseDraftDrives(o.drives, {
          started_at: o.started_at,
          ended_at: o.ended_at,
          trip_count: trips,
          distance_km: dist,
          points: route.length,
        })
  if (drives === null) return null
  return {
    ...(drives && { drives }),
    client_id: o.client_id.toLowerCase(),
    started_at: o.started_at,
    ended_at: o.ended_at,
    trip_count: trips,
    distance_km: dist,
    energy_kwh: energy,
    start_soc: ssoc,
    end_soc: esoc,
    avg_speed_kmh: speed,
    route,
    charges,
  }
}

// ---- Charging check-in drafts (specs/car-charge-checkins.md, PLAN A2): trip_draft with draft.kind = "charge"

export interface CarChargeDraft {
  kind: 'charge'
  client_id: string
  started_at: number
  ended_at: number
  status: 'funciono' | 'fallo'
  lat: number
  lon: number
  energy_kwh?: number
  max_kw?: number
  avg_kw?: number
  charging_min?: number
  start_soc?: number
  end_soc?: number
  end_reason?: string
}

const CHARGE_DRAFT_KEYS = [
  'kind',
  'client_id',
  'started_at',
  'ended_at',
  'status',
  'lat',
  'lon',
  'energy_kwh',
  'max_kw',
  'avg_kw',
  'charging_min',
  'start_soc',
  'end_soc',
  'end_reason',
]

const CHARGE_DRAFT_NUMBERS: [string, number, number, boolean][] = [
  ['energy_kwh', 0, 200, false],
  ['max_kw', 0, 400, false],
  ['avg_kw', 0, 400, false],
  ['charging_min', 0, 1440, true],
  ['start_soc', 0, 100, true],
  ['end_soc', 0, 100, true],
]

/** Validates a charge check-in draft; null = bad_request. Unknown keys are refused. */
export function parseChargeDraft(raw: unknown): CarChargeDraft | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.kind !== 'charge') return null
  if (Object.keys(o).some((k) => !CHARGE_DRAFT_KEYS.includes(k))) return null
  if (typeof o.client_id !== 'string' || !UUID.test(o.client_id)) return null
  if (!isMs(o.started_at) || !isMs(o.ended_at) || o.ended_at < o.started_at) return null
  if (o.status !== 'funciono' && o.status !== 'fallo') return null
  if (!isLat(o.lat) || !isLon(o.lon)) return null
  const out: Record<string, unknown> = {
    kind: 'charge',
    client_id: o.client_id.toLowerCase(),
    started_at: o.started_at,
    ended_at: o.ended_at,
    status: o.status,
    lat: o.lat,
    lon: o.lon,
  }
  for (const [k, min, max, int] of CHARGE_DRAFT_NUMBERS) {
    if (o[k] === undefined) continue
    const v = int ? optInt(o[k], min, max) : optNum(o[k], min, max)
    if (v == null) return null
    out[k] = v
  }
  if (o.end_reason !== undefined) {
    if (typeof o.end_reason !== 'string' || !CHARGE_END_REASONS.includes(o.end_reason)) return null
    out.end_reason = o.end_reason
  }
  return out as unknown as CarChargeDraft
}

// ---- Car data (specs/car-data-a3-a9.md, PLAN A5/A6/A7/A9): trip_draft with draft.kind = battery | drive | fault

export const DATA_KINDS = ['battery', 'drive', 'fault'] as const
export type CarDataKind = (typeof DATA_KINDS)[number]
export const FAULT_SOURCES = ['cluster', 'tpms', 'charge', 'traction'] as const
const FAULT_CODE = /^[a-z0-9_]{1,40}$/
const INT32_MIN = -2147483648
const INT32_MAX = 2147483647

/** Validated car data sample; the shape is the wire object itself (kind + the keys below). */
export type CarData = { kind: CarDataKind; client_id: string } & Record<string, string | number>

// [key, min, max, integer]
const DATA_NUMBERS: Record<CarDataKind, [string, number, number, boolean][]> = {
  battery: [
    ['energy_kwh', 0.5, 200, false],
    ['start_soc', 0, 100, true],
    ['end_soc', 0, 100, true],
    ['temp_c', -40, 70, true],
    ['odometer_km', 0, ODOMETER_MAX, true],
  ],
  drive: [
    ['distance_km', 0.5, 2000, false],
    ['energy_kwh', 0, 200, false],
    ['avg_speed_kmh', 0, 200, false],
    ['temp_c', -40, 70, true],
    ['regen_kwh', 0, 200, false],
    ['brake_events', 0, 10000, true],
    ['regen_pct', 0, 100, false],
    // specs/community-averages.md: optional, from cars that were told `drive: 2`
    ['pack_wh', 44940, 51870, true],
    ['fast_pct', 0, 100, true],
    ['climate_pct', 0, 100, true],
    ['hard_accels', 0, 10000, true],
    ['hard_brakes', 0, 10000, true],
    ['dense_km', 0, 2000, false],
  ],
  fault: [
    ['value', INT32_MIN, INT32_MAX, true],
    ['odometer_km', 0, ODOMETER_MAX, true],
  ],
}
/** The two batteries a Vigo comes with (Wh). */
const PACKS_WH = [44940, 51870]
const DATA_REQUIRED: Record<CarDataKind, string[]> = {
  battery: ['energy_kwh', 'start_soc', 'end_soc'],
  drive: ['distance_km'],
  fault: ['value'],
}

// ---- Community averages (specs/community-averages.md): actions "data_sharing" and "consumption_compare"

const AVERAGES_VERSION = /^[0-9a-f]{16}$/
const AVERAGES_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const AVERAGES_SPEED = ['lt30', '30_60', '60_90', 'ge90']
const AVERAGES_TEMP = ['lt10', '10_25', 'gt25']

/** Published groups as car_consumption_compare returns them, known keys only; null = malformed. */
function averagesOut(raw: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(raw)) return null
  const out: Record<string, unknown>[] = []
  for (const item of raw) {
    const r = asRecord(item)
    if (
      !r ||
      typeof r.month !== 'string' ||
      !AVERAGES_MONTH.test(r.month) ||
      !AVERAGES_SPEED.includes(r.speed as string) ||
      !AVERAGES_TEMP.includes(r.temp as string) ||
      typeof r.cars !== 'number' ||
      typeof r.kwh !== 'number'
    )
      return null
    const g: Record<string, unknown> = { month: r.month, speed: r.speed, temp: r.temp, cars: r.cars, kwh: r.kwh }
    for (const k of ['fast', 'climate', 'accels', 'brakes']) if (typeof r[k] === 'number') g[k] = r[k]
    out.push(g)
  }
  return out
}

/** Validates a battery / drive / fault sample; null = bad_request. Unknown keys are refused. */
export function parseCarData(raw: unknown): CarData | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const kind = o.kind as CarDataKind
  if (!DATA_KINDS.includes(kind)) return null
  const times = kind === 'fault' ? ['observed_at'] : ['started_at', 'ended_at']
  const strings = kind === 'fault' ? ['source', 'code'] : []
  const allowed = ['kind', 'client_id', ...times, ...strings, ...DATA_NUMBERS[kind].map((n) => n[0])]
  if (Object.keys(o).some((k) => !allowed.includes(k))) return null
  if (typeof o.client_id !== 'string' || !UUID.test(o.client_id)) return null
  const out: Record<string, string | number> = { kind, client_id: o.client_id.toLowerCase() }
  for (const t of times) {
    if (!isMs(o[t])) return null
    out[t] = o[t]
  }
  if (kind !== 'fault' && (out.ended_at as number) < (out.started_at as number)) return null
  if (kind === 'fault') {
    if (typeof o.source !== 'string' || !(FAULT_SOURCES as readonly string[]).includes(o.source)) return null
    if (typeof o.code !== 'string' || !FAULT_CODE.test(o.code)) return null
    out.source = o.source
    out.code = o.code
  }
  for (const [k, min, max, int] of DATA_NUMBERS[kind]) {
    if (o[k] === undefined) continue
    const v = int ? optInt(o[k], min, max) : optNum(o[k], min, max)
    if (v == null) return null
    out[k] = v
  }
  if (DATA_REQUIRED[kind].some((k) => out[k] === undefined)) return null
  if (kind === 'battery' && (out.end_soc as number) <= (out.start_soc as number)) return null
  if (kind === 'drive' && out.energy_kwh === undefined && out.regen_kwh === undefined) return null
  if (out.pack_wh !== undefined && !PACKS_WH.includes(out.pack_wh as number)) return null
  return out as CarData
}
// ---- Car location (specs/car-location.md): action "location", opt-in, the mode travels with every call

export const LOCATION_MODES = ['off', 'last', 'spots'] as const
export type LocationMode = (typeof LOCATION_MODES)[number]
export const LOCATION_ACC_MAX = 10000
const LOCATION_TOP_KEYS = ['v', 'action', 'device_id', 'ts', 'mode', 'point']
const LOCATION_POINT_KEYS = ['kind', 'observed_at', 'lat', 'lon', 'acc_m']

export interface CarLocationPoint {
  kind: 'driving' | 'parked'
  observed_at: number
  lat: number
  lon: number
  acc_m: number | null
}

/** 4 decimals (about 11 m): the precision the server keeps, whatever the car sent (specs/car-location.md L2). */
export function roundCoord(v: number): number {
  const r = Math.round(v * 1e4) / 1e4
  return Object.is(r, -0) ? 0 : r
}

/** Validates the "point" object of a location call; null = bad_request. Unknown keys are refused; coordinates come back rounded. */
export function parseLocationPoint(raw: unknown): CarLocationPoint | null {
  const o = asRecord(raw)
  if (!o) return null
  if (Object.keys(o).some((k) => !LOCATION_POINT_KEYS.includes(k))) return null
  if (o.kind !== 'driving' && o.kind !== 'parked') return null
  if (!isMs(o.observed_at)) return null
  if (!isLat(o.lat) || !isLon(o.lon)) return null
  const lat = roundCoord(o.lat)
  const lon = roundCoord(o.lon)
  if (lat === 0 && lon === 0) return null // "null island": a bad fix, never a real parking spot
  const acc = optInt(o.acc_m, 0, LOCATION_ACC_MAX)
  if (acc === undefined) return null
  return { kind: o.kind, observed_at: o.observed_at, lat, lon, acc_m: acc }
}

// ---- The car's request code (specs/installer-activation.md, #159): "act" on the orders poll, "car" on the first diagnostic part

/** An opaque string to this function: five groups of four of the base32 alphabet, upper case. The database checks the check bits. */
const REQUEST_CODE = /^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){4}$/

export interface CarAct {
  req: string
}

/**
 * The "act" object of an orders poll: exactly {"req": "<five groups>"}. Anything else (another key, another type, a wrong shape) is dropped
 * and the poll goes on without it: a malformed code never refuses a poll.
 */
export function parseCarAct(raw: unknown): CarAct | null {
  const o = asRecord(raw)
  if (!o) return null
  const keys = Object.keys(o)
  if (keys.length !== 1 || keys[0] !== 'req') return null
  return typeof o.req === 'string' && REQUEST_CODE.test(o.req) ? { req: o.req } : null
}

// ---- Guest mode (specs/guest-mode.md): rides on the orders poll, "guest" in the body and in the reply

export const GUEST_STATES = ['on', 'off', 'unsupported'] as const
export type GuestState = (typeof GUEST_STATES)[number]
/** How the car handled a request (car-reported only). */
export const GUEST_RESULT_CODES = ['ok', 'unsupported', 'no_pin', 'failed', 'expired_on_car'] as const
export type GuestResultCode = (typeof GUEST_RESULT_CODES)[number]
const GUEST_KEYS = ['state', 'since', 'last_id', 'last_code']

/** The car's guest mode report: its actual state and the last request it handled (id + code, both or neither). */
export interface CarGuestReport {
  state: GuestState
  since: number | null
  last_id: string | null
  last_code: GuestResultCode | null
}

/** The pending request handed to the car (what car_poll_orders returns, passed through field by field). */
export interface CarGuestRequestOut {
  id: string
  want: 'on' | 'off'
  at: number
  expires_at: number | null
  sender: string | null
}

/**
 * Validates the "guest" object of an orders poll; null = bad_request. Unknown keys are refused (a PIN or anything else can never
 * travel here). `since` only with state "on"; `last_id` and `last_code` both set or both null; missing optional keys = null.
 */
export function parseGuestReport(raw: unknown): CarGuestReport | null {
  const o = asRecord(raw)
  if (!o) return null
  if (Object.keys(o).some((k) => !GUEST_KEYS.includes(k))) return null
  if (typeof o.state !== 'string' || !(GUEST_STATES as readonly string[]).includes(o.state)) return null
  const state = o.state as GuestState
  const since = o.since ?? null
  if (since !== null && (!isMs(since) || state !== 'on')) return null
  const lastId = o.last_id ?? null
  const lastCode = o.last_code ?? null
  if ((lastId === null) !== (lastCode === null)) return null
  if (lastId !== null && (typeof lastId !== 'string' || !UUID.test(lastId))) return null
  if (
    lastCode !== null &&
    (typeof lastCode !== 'string' || !(GUEST_RESULT_CODES as readonly string[]).includes(lastCode))
  )
    return null
  return {
    state,
    since,
    last_id: lastId === null ? null : lastId.toLowerCase(),
    last_code: lastCode as GuestResultCode | null,
  }
}

/** car_poll_orders' "guest": null, or the pending request; undefined when malformed. */
function guestOut(v: unknown): CarGuestRequestOut | null | undefined {
  if (v === null || v === undefined) return null
  const r = asRecord(v)
  if (!r) return undefined
  const expires = r.expires_at ?? null
  const sender = r.sender ?? null
  if (
    typeof r.id !== 'string' ||
    !UUID.test(r.id) ||
    (r.want !== 'on' && r.want !== 'off') ||
    !isMs(r.at) ||
    (expires !== null && !isMs(expires)) ||
    (sender !== null && typeof sender !== 'string')
  )
    return undefined
  return { id: r.id, want: r.want, at: r.at, expires_at: expires, sender }
}

// ---- Car updates (specs/car-updates.md): update_check / update_report

export const UPDATE_PHASES = ['IDLE', 'STAGING', 'STAGED', 'APPLYING', 'TRIAL', 'ROLLING_BACK'] as const
export type UpdatePhase = (typeof UPDATE_PHASES)[number]
export const UPDATE_LAST_MAX = 300
export const UPDATE_MAX_PACKAGES = 32
/** ro.build.display.id as the car sends it, with spaces (car 2026-11-25: "trinket-userdebug 10 QKQ1.210910.001 707 test-keys"
 *  was refused as bad_request by FW_VERSION). Informational only; the table keeps 64 chars. */
export const UPDATE_FIRMWARE = /^[A-Za-z0-9_.-][A-Za-z0-9_. -]{0,63}$/
const PACKAGE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/

export interface CarUpdateReport {
  channel: 'stable' | 'beta' | null
  firmware: string | null
  installed: Record<string, number>
  phase: UpdatePhase | null
  last: string | null
  serial: number | null
  /** Steps (specs/car-updates-incremental.md): the release the car applied. Present only when the car sends it. */
  applied?: number
  /** What the car understands beyond the plain manifest ("after"). Present only when the car sends it. */
  formats?: string[]
}

export const UPDATE_MAX_FORMATS = 8
const FORMAT_TOKEN = /^[a-z][a-z0-9_-]{0,31}$/
/** The format name of steps (updater core Manifest.FORMAT_AFTER). */
export const FORMAT_AFTER = 'after'
/** The format name of data manifests (updater core DataManifest.FORMAT): a car that sends it may be handed a "vigo-data 1" manifest. */
export const FORMAT_DATA = 'data'

function optSerial(v: unknown): number | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : undefined
}

function optLast(v: unknown): string | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'string' && [...v].length <= UPDATE_LAST_MAX ? v : undefined
}

function optPhase(v: unknown): UpdatePhase | null | undefined {
  if (v === undefined || v === null) return null
  return typeof v === 'string' && (UPDATE_PHASES as readonly string[]).includes(v)
    ? (v as UpdatePhase)
    : undefined
}

/** The car's side of update_check: what it runs (D7). null = bad_request. */
export function parseUpdateReport(o: Record<string, unknown>): CarUpdateReport | null {
  const channel = o.channel ?? null
  if (channel !== null && channel !== 'stable' && channel !== 'beta') return null
  const firmware = o.firmware ?? null
  if (firmware !== null && (typeof firmware !== 'string' || !UPDATE_FIRMWARE.test(firmware))) return null
  const installedRaw = o.installed ?? {}
  if (typeof installedRaw !== 'object' || installedRaw === null || Array.isArray(installedRaw)) return null
  const entries = Object.entries(installedRaw as Record<string, unknown>)
  if (entries.length > UPDATE_MAX_PACKAGES) return null
  const installed: Record<string, number> = {}
  for (const [k, v] of entries) {
    if (!PACKAGE.test(k) || k.length > 128 || typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0)
      return null
    installed[k] = v
  }
  const phase = optPhase(o.phase)
  const last = optLast(o.last)
  const serial = optSerial(o.serial)
  if (phase === undefined || last === undefined || serial === undefined) return null
  const applied = optSerial(o.applied)
  if (applied === undefined) return null
  const formats = o.formats ?? null
  if (
    formats !== null &&
    (!Array.isArray(formats) ||
      formats.length > UPDATE_MAX_FORMATS ||
      !formats.every((f) => typeof f === 'string' && FORMAT_TOKEN.test(f)))
  )
    return null
  // absent keys stay absent: a car from before steps reports exactly what it did
  return {
    channel,
    firmware,
    installed,
    phase,
    last,
    serial,
    ...(applied === null ? {} : { applied }),
    ...(formats === null ? {} : { formats: formats as string[] }),
  }
}

/** A release candidate as car_update_check returns it. */
export interface ReleaseCandidate {
  serial: number
  channel: string
  manifest: string
  signature: string
  download_base: string
  is_kill: boolean
  percent: number
  salt: string
}

/**
 * The release a step comes after, read from the signed text itself (so it holds on any database version): null for a fully
 * contained release. A malformed or repeated "after" line is a step nobody satisfies.
 */
export function releaseAfter(c: Pick<ReleaseCandidate, 'manifest'>): number | null {
  const lines = c.manifest.split('\n').filter((l) => l === 'after' || l.startsWith('after '))
  if (lines.length === 0) return null
  const m = lines.length === 1 ? /^after ([0-9]{1,15})$/.exec(lines[0]) : null
  return m && Number(m[1]) > 0 ? Number(m[1]) : Number.POSITIVE_INFINITY
}

/** The "app" lines of a manifest: package → versionCode. */
export function manifestApps(manifest: string): [string, number][] {
  const out: [string, number][] = []
  for (const l of manifest.split('\n')) {
    const f = l.split(' ')
    if (f[0] === 'app' && f.length === 5 && /^[0-9]{1,15}$/.test(f[2])) out.push([f[1], Number(f[2])])
  }
  return out
}

function releaseCandidates(v: unknown): ReleaseCandidate[] | null {
  if (!Array.isArray(v)) return null
  const out: ReleaseCandidate[] = []
  for (const item of v) {
    const r = asRecord(item)
    if (
      !r ||
      typeof r.serial !== 'number' ||
      typeof r.channel !== 'string' ||
      typeof r.manifest !== 'string' ||
      typeof r.signature !== 'string' ||
      typeof r.download_base !== 'string' ||
      typeof r.is_kill !== 'boolean' ||
      typeof r.percent !== 'number' ||
      typeof r.salt !== 'string'
    )
      return null
    out.push(r as unknown as ReleaseCandidate)
  }
  return out
}

/** Bucket 0..99 of a car for a rollout salt: first two bytes of sha256(salt + ":" + deviceId) mod 100 (updater core Policy.bucket). */
export async function rolloutBucket(salt: string, deviceId: string): Promise<number> {
  const h = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${deviceId}`))
  )
  return ((h[0] << 8) | h[1]) % 100
}

/** May this car take the release? A kill manifest always applies; a beta car takes any percent (owner O4). */
async function mayTake(
  c: Pick<ReleaseCandidate, 'is_kill' | 'percent' | 'salt'>,
  deviceId: string,
  beta: boolean
): Promise<boolean> {
  if (c.is_kill || beta || c.percent >= 100) return true
  return c.percent > 0 && (await rolloutBucket(c.salt, deviceId)) < c.percent
}

const newestFirst = (candidates: ReleaseCandidate[]) => [...candidates].sort((a, b) => b.serial - a.serial)

/**
 * For a car that takes steps: what it installs after `applied` (vigo-hack updater/PLAN_INCREMENTAL.md section 3). Among the
 * releases it may take, newer than the one it applied and than the newest kill switch: the newest fully contained one;
 * otherwise the OLDEST step whose "after" the car satisfies (one at a time). null = nothing newer.
 */
async function nextRelease(
  sorted: ReleaseCandidate[],
  deviceId: string,
  beta: boolean,
  applied: number
): Promise<ReleaseCandidate | null> {
  const floor = Math.max(applied, sorted.find((c) => c.is_kill)?.serial ?? 0)
  let step: ReleaseCandidate | null = null
  for (const c of sorted) {
    if (c.serial <= floor) break
    if (!(await mayTake(c, deviceId, beta))) continue
    const after = releaseAfter(c)
    if (after === null) return c
    if (after <= applied) step = c // newest first: the last one kept is the oldest
  }
  return step
}

/**
 * The release this car should see, null = none.
 * - A car from before steps (`applied` null): the newest fully contained release or kill switch it may take, as always.
 * - A car that takes steps: `nextRelease`; with nothing newer, the newest one it may take as above (so an up-to-date car
 *   keeps getting "same" and the Google notices), except a kill switch it has already moved past.
 */
export async function pickRelease(
  candidates: ReleaseCandidate[],
  deviceId: string,
  beta: boolean,
  applied: number | null = null
): Promise<ReleaseCandidate | null> {
  const sorted = newestFirst(candidates)
  if (applied !== null) {
    const next = await nextRelease(sorted, deviceId, beta, applied)
    if (next) return next
  }
  for (const c of sorted) {
    if (releaseAfter(c) !== null) continue
    if (applied !== null && c.is_kill && c.serial < applied) continue
    if (await mayTake(c, deviceId, beta)) return c
  }
  return null
}

// ---- Data manifests (specs/car-data-manifests.md): a second signed stream next to the releases

/** A data manifest as car_data_candidates returns it. */
export interface DataCandidate {
  serial: number
  channel: string
  manifest: string
  signature: string
  is_kill: boolean
  percent: number
  salt: string
}

function dataCandidates(v: unknown): DataCandidate[] | null {
  if (!Array.isArray(v)) return null
  const out: DataCandidate[] = []
  for (const item of v) {
    const r = asRecord(item)
    if (
      !r ||
      typeof r.serial !== 'number' ||
      typeof r.channel !== 'string' ||
      typeof r.manifest !== 'string' ||
      typeof r.signature !== 'string' ||
      typeof r.is_kill !== 'boolean' ||
      typeof r.percent !== 'number' ||
      typeof r.salt !== 'string'
    )
      return null
    out.push(r as unknown as DataCandidate)
  }
  return out
}

/**
 * The data manifest this car should see, null = none: the newest one it may take. A data manifest always lists the complete
 * current set (no steps), so there is no chain: the rollout rule of a release applies, and a kill manifest always applies, so
 * a car never reaches anything older than a kill manifest.
 */
export async function pickData(
  candidates: DataCandidate[],
  deviceId: string,
  beta: boolean
): Promise<DataCandidate | null> {
  for (const c of [...candidates].sort((a, b) => b.serial - a.serial)) {
    if (await mayTake(c, deviceId, beta)) return c
  }
  return null
}

const PENDING_MAX = 99

/**
 * How many installs a car that takes steps has left, the next one included ("Actualización 1 de 2"): the chain it would
 * walk from `applied`, counting the releases that bring an app newer than it has.
 */
export async function pendingInstalls(
  candidates: ReleaseCandidate[],
  deviceId: string,
  beta: boolean,
  applied: number,
  installed: Record<string, number>
): Promise<number> {
  const sorted = newestFirst(candidates)
  const have = new Map(Object.entries(installed))
  let at = applied
  let count = 0
  while (count < PENDING_MAX) {
    const c = await nextRelease(sorted, deviceId, beta, at)
    if (!c) break
    let brings = false
    for (const [pkg, version] of manifestApps(c.manifest)) {
      const has = have.get(pkg)
      if (has === undefined || version > has) {
        have.set(pkg, version)
        brings = true
      }
    }
    if (brings) count++
    at = c.serial // always newer than before: the walk ends
  }
  return count
}

const UPDATE_CHECK_KEYS = [
  'v',
  'action',
  'device_id',
  'ts',
  'channel',
  'firmware',
  'installed',
  'phase',
  'last',
  'serial',
  'have_serial',
  'applied',
  'formats',
  'have_data_serial',
]

export function isP256Spki(key: unknown): key is string {
  return typeof key === 'string' && P256_SPKI.test(key)
}

/** Strict base64 to bytes; null for anything else. */
export function decodeBase64(text: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64.test(text)) return null
  try {
    const bin = atob(text)
    const out = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

function signedMessage(body: Uint8Array): Uint8Array<ArrayBuffer> {
  const prefix = new TextEncoder().encode(SIGNING_PREFIX)
  const msg = new Uint8Array(prefix.length + body.length)
  msg.set(prefix, 0)
  msg.set(body, prefix.length)
  return msg
}

/**
 * True only for a valid P1363 ECDSA P-256/SHA-256 signature of
 * SIGNING_PREFIX + body made with the key in `spkiBase64`. Never throws.
 */
export async function verifyCarSignature(
  spkiBase64: string,
  signatureBase64: string,
  body: Uint8Array
): Promise<boolean> {
  try {
    if (!isP256Spki(spkiBase64)) return false
    const sig = decodeBase64(signatureBase64)
    const spki = decodeBase64(spkiBase64)
    if (!sig || sig.length !== 64 || !spki) return false
    const key = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ])
    return await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, signedMessage(body))
  } catch {
    return false
  }
}

/** The optional facts a heartbeat may carry (specs/car-model-color.md): the site's model, a trim number, a color and a paint index. */
export interface CarProfile {
  model?: 'E2' | 'E2+'
  trim?: number
  color?: 'Blanco' | 'Verde' | 'Gris' | 'Beige' | 'Negro' | 'Naranja'
  color_index?: number
}

const PROFILE_MODELS: readonly string[] = ['E2', 'E2+']
const PROFILE_COLORS: readonly string[] = ['Blanco', 'Verde', 'Gris', 'Beige', 'Negro', 'Naranja']

/**
 * The optional model / trim / color / color_index keys of a heartbeat body. LENIENT, unlike `status`: a key of the wrong type
 * or outside its range is dropped, never a bad_request, because a refused heartbeat would leave the link's «last sync»
 * unchanged. Null when nothing survived (then no `p_profile` is sent). The database validates again.
 */
export function parseCarProfile(o: Record<string, unknown>): CarProfile | null {
  const p: CarProfile = {}
  if (typeof o.model === 'string' && PROFILE_MODELS.includes(o.model)) p.model = o.model as CarProfile['model']
  if (typeof o.trim === 'number' && Number.isInteger(o.trim) && o.trim >= 0 && o.trim <= 15) p.trim = o.trim
  if (typeof o.color === 'string' && PROFILE_COLORS.includes(o.color)) p.color = o.color as CarProfile['color']
  if (typeof o.color_index === 'number' && Number.isInteger(o.color_index) && o.color_index >= 0 && o.color_index <= 99) {
    p.color_index = o.color_index
  }
  return Object.keys(p).length > 0 ? p : null
}

/** Parses and validates a request body; null = bad_request. */
export function parseCarRequest(text: string): CarRequest | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  if (o.v !== PROTOCOL_VERSION) return null
  const ts = o.ts
  if (typeof ts !== 'number' || !Number.isSafeInteger(ts) || ts <= 0) return null
  switch (o.action) {
    case 'poll':
      if (typeof o.code !== 'string' || !PAIRING_CODE.test(o.code)) return null
      return { action: 'poll', ts, code: o.code }
    case 'heartbeat': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      const v = o.app_version
      if (v !== undefined && v !== null && (typeof v !== 'string' || !APP_VERSION.test(v))) return null
      const profile = parseCarProfile(o)
      return {
        action: 'heartbeat',
        ts,
        deviceId: o.device_id.toLowerCase(),
        appVersion: v ?? null,
        ...(profile ? { profile } : {}),
      }
    }
    case 'unpair':
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      return { action: 'unpair', ts, deviceId: o.device_id.toLowerCase() }
    case 'status': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      const status = parseCarStatus(o.status)
      if (!status) return null
      return { action: 'status', ts, deviceId: o.device_id.toLowerCase(), status }
    }
    // Remote orders (specs/car-remote-e3.md R4): the poll (with an optional live snapshot) and the result of one order.
    case 'orders': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      let live: CarStatus | null = null
      if (o.live !== undefined && o.live !== null) {
        live = parseCarStatus(o.live, true)
        if (!live) return null
      }
      // Guest mode (specs/guest-mode.md): optional; when present it must be valid (JSON null = absent).
      const act = parseCarAct(o.act) // optional and lenient: an invalid one is dropped
      if (o.guest !== undefined && o.guest !== null) {
        const guest = parseGuestReport(o.guest)
        if (!guest) return null
        return { action: 'orders', ts, deviceId: o.device_id.toLowerCase(), live, guest, ...(act ? { act } : {}) }
      }
      return { action: 'orders', ts, deviceId: o.device_id.toLowerCase(), live, ...(act ? { act } : {}) }
    }
    case 'order_result': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (typeof o.id !== 'string' || !UUID.test(o.id)) return null
      if (o.state !== 'done' && o.state !== 'failed') return null
      if (typeof o.code !== 'string' || !(ORDER_RESULT_CODES as readonly string[]).includes(o.code))
        return null
      if (typeof o.text !== 'string' || [...o.text].length > ORDER_TEXT_MAX) return null
      return {
        action: 'order_result',
        ts,
        deviceId: o.device_id.toLowerCase(),
        id: o.id.toLowerCase(),
        state: o.state,
        code: o.code as OrderResultCode,
        text: o.text,
      }
    }
    // Car trip drafts (specs/car-trip-drafts.md): a trip the driver chose to share, stored as a draft.
    case 'trip_draft': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      // Charging check-in (specs/car-charge-checkins.md): same outbox and action, a draft of kind "charge".
      // Car data samples (specs/car-data-a3-a9.md): kinds battery / drive / fault, same outbox and action.
      const dataKind = asRecord(o.draft)?.kind
      if (typeof dataKind === 'string' && (DATA_KINDS as readonly string[]).includes(dataKind)) {
        const data = parseCarData(o.draft)
        if (!data) return null
        return { action: 'car_data', ts, deviceId: o.device_id.toLowerCase(), draft: data }
      }
      if (asRecord(o.draft)?.kind !== undefined) {
        const charge = parseChargeDraft(o.draft)
        if (!charge) return null
        return { action: 'charge_draft', ts, deviceId: o.device_id.toLowerCase(), draft: charge }
      }
      const draft = parseTripDraft(o.draft)
      if (!draft) return null
      return { action: 'trip_draft', ts, deviceId: o.device_id.toLowerCase(), draft }
    }
    // Community averages (specs/community-averages.md): strict, an unknown key is refused.
    case 'data_sharing': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (Object.keys(o).some((k) => !['v', 'action', 'device_id', 'ts', 'set', 'chosen_at'].includes(k))) return null
      const deviceId = o.device_id.toLowerCase()
      if (o.set === undefined && o.chosen_at === undefined) return { action: 'data_sharing', ts, deviceId }
      if (typeof o.set !== 'boolean' || !isMs(o.chosen_at)) return null
      return { action: 'data_sharing', ts, deviceId, set: { on: o.set, chosenAt: o.chosen_at } }
    }
    case 'consumption_compare': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (Object.keys(o).some((k) => !['v', 'action', 'device_id', 'ts', 'have'].includes(k))) return null
      if (o.have !== undefined && (typeof o.have !== 'string' || !AVERAGES_VERSION.test(o.have))) return null
      return { action: 'consumption_compare', ts, deviceId: o.device_id.toLowerCase(), have: o.have ?? null }
    }
    // Diagnostics (specs/car-diagnostics.md): one base64 slice of gzip(report JSON); note + per-app summary with part 0.
    case 'diag_put': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (typeof o.upload_id !== 'string' || !UUID.test(o.upload_id)) return null
      const { part, parts, data } = o
      if (typeof parts !== 'number' || !Number.isInteger(parts) || parts < 1 || parts > DIAG_MAX_PARTS)
        return null
      if (typeof part !== 'number' || !Number.isInteger(part) || part < 0 || part >= parts) return null
      if (
        typeof data !== 'string' ||
        data.length < 4 ||
        data.length > DIAG_PART_CHARS ||
        data.length % 4 !== 0 ||
        !BASE64.test(data)
      )
        return null
      let note: string | null = null
      let apps: CarDiagApp[] | null = null
      let car: string | undefined
      if (part === 0) {
        if (typeof o.note !== 'string' || [...o.note].length > DIAG_MAX_NOTE) return null
        apps = parseDiagApps(o.apps)
        if (!apps) return null
        note = o.note
        // the car's request code: optional, lenient (a value that is not five groups of four is dropped, the upload goes on)
        if (typeof o.car === 'string' && REQUEST_CODE.test(o.car)) car = o.car
      } else if (o.note !== undefined || o.apps !== undefined) {
        return null
      }
      return {
        action: 'diag_put',
        ts,
        deviceId: o.device_id.toLowerCase(),
        uploadId: o.upload_id.toLowerCase(),
        part,
        parts,
        data,
        note,
        apps,
        ...(car ? { car } : {}),
      }
    }
    // Bóveda inbox (specs/vault-onboarding.md Phase C): the owner's inbox public key / ECIES ciphertext upload.
    // Car updates (specs/car-updates.md R4/R6).
    case 'update_check': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (Object.keys(o).some((k) => !UPDATE_CHECK_KEYS.includes(k))) return null
      const report = parseUpdateReport(o)
      const have = optSerial(o.have_serial)
      const haveData = optSerial(o.have_data_serial)
      if (!report || have === undefined || haveData === undefined) return null
      return {
        action: 'update_check',
        ts,
        deviceId: o.device_id.toLowerCase(),
        report,
        haveSerial: have,
        haveDataSerial: haveData,
      }
    }
    case 'update_report': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      const serial = optSerial(o.serial)
      const phase = optPhase(o.phase)
      const last = optLast(o.last)
      if (serial === undefined || !phase || last === undefined) return null
      return { action: 'update_report', ts, deviceId: o.device_id.toLowerCase(), serial, phase, last }
    }
    // Car location (specs/car-location.md R2): strict at both levels; "off" (the forget call) carries no point.
    case 'location': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (Object.keys(o).some((k) => !LOCATION_TOP_KEYS.includes(k))) return null
      if (typeof o.mode !== 'string' || !(LOCATION_MODES as readonly string[]).includes(o.mode)) return null
      let point: CarLocationPoint | null = null
      if (o.point !== undefined && o.point !== null) {
        if (o.mode === 'off') return null
        point = parseLocationPoint(o.point)
        if (!point) return null
      }
      return { action: 'location', ts, deviceId: o.device_id.toLowerCase(), mode: o.mode as LocationMode, point }
    }
    case 'inbox_key':
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      return { action: 'inbox_key', ts, deviceId: o.device_id.toLowerCase() }
    case 'inbox_put': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (o.kind !== 'dashcam_recovery') return null
      if (typeof o.key_id !== 'string' || !UUID.test(o.key_id)) return null
      if (!isP256Spki(o.epk)) return null
      if (typeof o.iv !== 'string' || !IV_B64.test(o.iv)) return null
      const ct = o.ciphertext
      if (
        typeof ct !== 'string' ||
        ct.length < 24 ||
        ct.length > 1400 ||
        ct.length % 4 !== 0 ||
        !BASE64.test(ct)
      )
        return null
      const ref = o.ref
      if (ref !== undefined && (typeof ref !== 'string' || !KEY_REF.test(ref))) return null
      return {
        action: 'inbox_put',
        ts,
        deviceId: o.device_id.toLowerCase(),
        kind: 'dashcam_recovery',
        keyId: o.key_id.toLowerCase(),
        epk: o.epk,
        iv: o.iv,
        ciphertext: ct,
        ...(ref === undefined ? {} : { ref }),
      }
    }
    // What the account holds, and the confirmation of its inbox key (specs/vault-find-key.md): strict bodies.
    case 'key_status': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['refs'])) return null
      const refs = o.refs
      if (!Array.isArray(refs) || refs.length > MAX_KEY_REFS) return null
      if (!refs.every((r): r is string => typeof r === 'string' && KEY_REF.test(r))) return null
      return { action: 'key_status', ts, deviceId: o.device_id.toLowerCase(), refs }
    }
    case 'inbox_confirm': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['request_id', 'tag'])) return null
      if (typeof o.request_id !== 'string' || !UUID.test(o.request_id)) return null
      if (typeof o.tag !== 'string' || !HMAC_B64.test(o.tag)) return null
      return {
        action: 'inbox_confirm',
        ts,
        deviceId: o.device_id.toLowerCase(),
        requestId: o.request_id.toLowerCase(),
        tag: o.tag,
      }
    }
    case 'inbox_confirm_poll': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['request_id'])) return null
      if (typeof o.request_id !== 'string' || !UUID.test(o.request_id)) return null
      return {
        action: 'inbox_confirm_poll',
        ts,
        deviceId: o.device_id.toLowerCase(),
        requestId: o.request_id.toLowerCase(),
      }
    }
    // The screen asks for the saved keys (specs/vault-restore.md): strict bodies. The code on its screen never travels.
    case 'restore_request': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['request_id', 'car_epk', 'tag'])) return null
      if (typeof o.request_id !== 'string' || !UUID.test(o.request_id)) return null
      if (!isP256Spki(o.car_epk)) return null
      if (typeof o.tag !== 'string' || !HMAC_B64.test(o.tag)) return null
      return {
        action: 'restore_request',
        ts,
        deviceId: o.device_id.toLowerCase(),
        requestId: o.request_id.toLowerCase(),
        carEpk: o.car_epk,
        tag: o.tag,
      }
    }
    case 'restore_poll': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['request_id'])) return null
      if (typeof o.request_id !== 'string' || !UUID.test(o.request_id)) return null
      return { action: 'restore_poll', ts, deviceId: o.device_id.toLowerCase(), requestId: o.request_id.toLowerCase() }
    }
    case 'restore_done': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['request_id', 'result'])) return null
      if (typeof o.request_id !== 'string' || !UUID.test(o.request_id)) return null
      if (typeof o.result !== 'string' || !(RESTORE_RESULTS as readonly string[]).includes(o.result)) return null
      return {
        action: 'restore_done',
        ts,
        deviceId: o.device_id.toLowerCase(),
        requestId: o.request_id.toLowerCase(),
        result: o.result as RestoreResult,
      }
    }
    // The renewal of the license (specs/licenses.md, #268): a strict body. The database checks the check bits of the car's code.
    case 'license': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['nonce', 'car', 'have', 'state', 'ack', 'choice'])) return null
      const { nonce, car, have = null, state, ack = null, choice = null } = o
      if (typeof nonce !== 'string' || !NONCE_B64.test(nonce)) return null
      if (typeof car !== 'string' || !REQUEST_CODE.test(car)) return null
      if (have !== null && (typeof have !== 'string' || !CODE_REF.test(have))) return null
      if (typeof state !== 'string' || !(LICENSE_STATES as readonly string[]).includes(state)) return null
      if (ack !== null && (typeof ack !== 'string' || !NONCE_B64.test(ack))) return null
      if (choice !== null && choice !== 'take' && choice !== 'leave') return null
      return {
        action: 'license',
        ts,
        deviceId: o.device_id.toLowerCase(),
        nonce,
        car,
        have,
        state: state as LicenseCall['state'],
        ack,
        choice,
      }
    }
    // A new PIN, confirmed on the phone (specs/car-pin-confirm.md, #272). A body with anything else is refused: no PIN can travel here.
    case 'pin_request':
    case 'pin_poll': {
      if (typeof o.device_id !== 'string' || !UUID.test(o.device_id)) return null
      if (hasOtherKeys(o, ['nonce'])) return null
      if (typeof o.nonce !== 'string' || !NONCE_B64.test(o.nonce)) return null
      return { action: o.action, ts, deviceId: o.device_id.toLowerCase(), nonce: o.nonce }
    }
    default:
      return null
  }
}

const SIGNED_KEYS = ['v', 'action', 'device_id', 'ts']

function hasOtherKeys(o: Record<string, unknown>, allowed: string[]): boolean {
  return Object.keys(o).some((k) => !SIGNED_KEYS.includes(k) && !allowed.includes(k))
}

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

/**
 * The reply of key_status, field by field, or null when the row is not as expected. Only these fields ever reach the car
 * (the narrow exception of specs/vault-find-key.md): anything else the database answered is dropped here.
 */
function keyStatusOut(row: Record<string, unknown>, asked: number): Record<string, unknown> | null {
  const { owner = null, saved, saved_at = null, waiting, refs } = row
  if (owner !== null && typeof owner !== 'string') return null
  if (!isCount(saved) || !isCount(waiting)) return null
  if (saved_at !== null && !isCount(saved_at)) return null
  if (!Array.isArray(refs) || refs.length !== asked) return null
  if (!refs.every((s) => (KEY_STATES as readonly unknown[]).includes(s))) return null
  return { owner, saved, saved_at, waiting, refs }
}

/** The reply of inbox_confirm_poll, or null. The answer travels only while the request is answered. */
function confirmPollOut(row: Record<string, unknown>): Record<string, unknown> | null {
  const { state, expires_in } = row
  if (!(CONFIRM_STATES as readonly unknown[]).includes(state) || !isCount(expires_in)) return null
  if (state !== 'answered') return { state, expires_in }
  const { key_id, tag } = row
  if (typeof key_id !== 'string' || !UUID.test(key_id) || typeof tag !== 'string' || !HMAC_B64.test(tag))
    return null
  return { state, expires_in, key_id, tag }
}

/** The reply of restore_request, field by field, or null. */
function restoreRequestOut(row: Record<string, unknown>): Record<string, unknown> | null {
  const { user_id, owner = null, expires_in } = row
  if (typeof user_id !== 'string' || !UUID.test(user_id)) return null
  if (owner !== null && typeof owner !== 'string') return null
  if (!isCount(expires_in)) return null
  return { user_id, owner, expires_in }
}

/**
 * The reply of restore_poll, or null. The sealed answer (epk, iv, ciphertext) travels ONLY while the request is answered, and only
 * when all three are well formed: whatever else the row carries is dropped. It is never logged.
 */
function restorePollOut(row: Record<string, unknown>): Record<string, unknown> | null {
  const { state, expires_in } = row
  if (!(RESTORE_STATES as readonly unknown[]).includes(state) || !isCount(expires_in)) return null
  if (state !== 'answered') return { state, expires_in }
  const { epk, iv, ciphertext } = row
  if (
    !isP256Spki(epk) ||
    typeof iv !== 'string' ||
    !IV_B64.test(iv) ||
    typeof ciphertext !== 'string' ||
    ciphertext.length < 24 ||
    ciphertext.length > 1400 ||
    ciphertext.length % 4 !== 0 ||
    !BASE64.test(ciphertext)
  )
    return null
  return { state, expires_in, epk, iv, ciphertext }
}

function reply(status: number, body: Record<string, unknown>, now: number): Response {
  return new Response(JSON.stringify({ ...body, server_time: now }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

function fail(code: CarErrorCode, now: number): Response {
  return reply(STATUS[code], { ok: false, error: code }, now)
}

/** Reads at most `max` bytes of the body; null when it is larger. */
async function readCapped(req: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > max) return null
  if (!req.body) return new Uint8Array(0)
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel().catch(() => undefined)
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let off = 0
  for (const c of chunks) {
    out.set(c, off)
    off += c.length
  }
  return out
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function memberNames(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

/**
 * The orders car_poll_orders handed over, field by field; null when anything is malformed. `sender` is a string or null
 * (missing = null); the database already sanitized it, the car re-sanitizes it before showing it.
 */
function ordersOut(v: unknown): CarOrderOut[] | null {
  if (!Array.isArray(v)) return null
  const out: CarOrderOut[] = []
  for (const item of v) {
    const r = asRecord(item)
    const args = r ? asRecord(r.args) : null
    const sender = r?.sender ?? null
    if (
      !r ||
      !args ||
      typeof r.id !== 'string' ||
      typeof r.kind !== 'string' ||
      !isMs(r.created_at) ||
      !isMs(r.expires_at) ||
      (sender !== null && typeof sender !== 'string')
    )
      return null
    out.push({ id: r.id, kind: r.kind, args, created_at: r.created_at, expires_at: r.expires_at, sender })
  }
  return out
}

export async function handleCarDevice(req: Request, deps: HandlerDeps): Promise<Response> {
  const now = deps.now()
  const log = deps.log ?? (() => undefined)
  if (req.method !== 'POST') return fail('method', now)

  const bytes = await readCapped(req, MAX_BODY_BYTES)
  if (!bytes) return fail('too_large', now)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return fail('bad_request', now)
  }
  const parsed = parseCarRequest(text)
  if (!parsed) return fail('bad_request', now)
  const signature = req.headers.get(SIGNATURE_HEADER)?.trim() ?? ''
  if (!signature) return fail('bad_signature', now)
  // Cheap freshness check before any database work; the SQL guard re-checks
  // with the database clock for state-changing calls.
  if (Math.abs(parsed.ts - now) > MAX_SKEW_MS) return fail('clock', now)

  try {
    if (parsed.action === 'poll') {
      const res = await deps.rpc('poll_car_pairing', { p_code: parsed.code })
      if (res.error) {
        log(`poll_car_pairing failed: ${res.error}`)
        return fail('server', now)
      }
      const row = asRecord(res.data)
      // Unknown code and bad signature look the same to the caller.
      if (!row || !isP256Spki(row.public_key)) return fail('bad_signature', now)
      if (!(await verifyCarSignature(row.public_key, signature, bytes))) return fail('bad_signature', now)
      switch (row.status) {
        case 'pending':
          return reply(200, { ok: true, status: 'pending', expires_in: Number(row.expires_in) || 0 }, now)
        case 'claimed':
          return reply(
            200,
            {
              ok: true,
              status: 'claimed',
              device_id: row.device_id,
              device_name: row.device_name,
              members: memberNames(row.members),
            },
            now
          )
        default:
          return reply(200, { ok: true, status: 'expired' }, now)
      }
    }

    // heartbeat / unpair / status / inbox / orders / order_result / ...: verify with the device's stored key first.
    const keyRes = await deps.rpc('car_device_public_key', { p_device_id: parsed.deviceId })
    if (keyRes.error) {
      log(`car_device_public_key failed: ${keyRes.error}`)
      return fail('server', now)
    }
    const key = keyRes.data
    if (!isP256Spki(key)) return fail('bad_signature', now)
    if (!(await verifyCarSignature(key, signature, bytes))) return fail('bad_signature', now)

    if (parsed.action === 'license') {
      const out = await answerLicense(parsed, { rpc: deps.rpc, log, config: deps.license ?? null })
      if (typeof out.error === 'string') return fail(GUARD_ERRORS[out.error] ?? 'server', now)
      return reply(200, { ok: true, ...out }, now)
    }

    if (parsed.action === 'pin_request' || parsed.action === 'pin_poll') {
      const out = await answerPin(parsed, { rpc: deps.rpc, log, config: deps.license ?? null })
      if (typeof out.error === 'string') return fail(GUARD_ERRORS[out.error] ?? 'server', now)
      return reply(200, { ok: true, ...out }, now)
    }

    if (
      parsed.action === 'key_status' ||
      parsed.action === 'inbox_confirm' ||
      parsed.action === 'inbox_confirm_poll' ||
      parsed.action === 'restore_request' ||
      parsed.action === 'restore_poll' ||
      parsed.action === 'restore_done'
    ) {
      const base = { p_device_id: parsed.deviceId, p_ts: parsed.ts }
      let res: RpcResult
      switch (parsed.action) {
        case 'key_status':
          res = await deps.rpc('car_vault_key_status', { ...base, p_refs: parsed.refs })
          break
        case 'inbox_confirm':
          res = await deps.rpc('car_vault_confirm_request', {
            ...base,
            p_request_id: parsed.requestId,
            p_car_tag: parsed.tag,
          })
          break
        case 'inbox_confirm_poll':
          res = await deps.rpc('car_vault_confirm_poll', { ...base, p_request_id: parsed.requestId })
          break
        case 'restore_request':
          res = await deps.rpc('car_vault_restore_request', {
            ...base,
            p_request_id: parsed.requestId,
            p_car_epk: parsed.carEpk,
            p_tag: parsed.tag,
          })
          break
        case 'restore_poll':
          res = await deps.rpc('car_vault_restore_poll', { ...base, p_request_id: parsed.requestId })
          break
        case 'restore_done':
          res = await deps.rpc('car_vault_restore_finish', {
            ...base,
            p_request_id: parsed.requestId,
            p_result: parsed.result,
          })
          break
      }
      if (res.error) {
        // The action only: never the body, and never an answer.
        log(`${parsed.action} failed: ${res.error}`)
        return fail('server', now)
      }
      const row = asRecord(res.data)
      if (!row) return fail('server', now)
      if (typeof row.error === 'string') return fail(GUARD_ERRORS[row.error] ?? 'server', now)
      let out: Record<string, unknown> | null
      switch (parsed.action) {
        case 'key_status':
          out = keyStatusOut(row, parsed.refs.length)
          break
        case 'inbox_confirm':
          out = isCount(row.expires_in) ? { expires_in: row.expires_in } : null
          break
        case 'inbox_confirm_poll':
          out = confirmPollOut(row)
          break
        case 'restore_request':
          out = restoreRequestOut(row)
          break
        case 'restore_poll':
          out = restorePollOut(row)
          break
        case 'restore_done':
          out = row.ok === true ? {} : null
          break
      }
      if (!out) {
        log(`${parsed.action}: malformed row`)
        return fail('server', now)
      }
      return reply(200, { ok: true, ...out }, now)
    }

    if (parsed.action === 'inbox_key' || parsed.action === 'inbox_put') {
      const inboxRes =
        parsed.action === 'inbox_key'
          ? await deps.rpc('car_vault_inbox_key', { p_device_id: parsed.deviceId, p_ts: parsed.ts })
          : await deps.rpc('car_vault_inbox_put', {
              p_device_id: parsed.deviceId,
              p_ts: parsed.ts,
              p_kind: parsed.kind,
              p_key_id: parsed.keyId,
              p_epk: parsed.epk,
              p_iv: parsed.iv,
              p_ciphertext: parsed.ciphertext,
              // Passed only when the car sent one: without it the call also fits the function before 0093.
              ...(parsed.ref === undefined ? {} : { p_ref: parsed.ref }),
            })
      if (inboxRes.error) {
        log(`${parsed.action} failed: ${inboxRes.error}`)
        return fail('server', now)
      }
      const inboxRow = asRecord(inboxRes.data)
      if (!inboxRow) return fail('server', now)
      if (typeof inboxRow.error === 'string') return fail(GUARD_ERRORS[inboxRow.error] ?? 'server', now)
      if (parsed.action === 'inbox_put') return reply(200, { ok: true }, now)
      if (
        !isP256Spki(inboxRow.public_key) ||
        typeof inboxRow.key_id !== 'string' ||
        typeof inboxRow.user_id !== 'string'
      ) {
        log('inbox_key: malformed row')
        return fail('server', now)
      }
      return reply(
        200,
        { ok: true, user_id: inboxRow.user_id, key_id: inboxRow.key_id, public_key: inboxRow.public_key },
        now
      )
    }

    if (parsed.action === 'update_check') {
      const res = await deps.rpc('car_update_check', {
        p_device_id: parsed.deviceId,
        p_ts: parsed.ts,
        p_report: parsed.report,
      })
      if (res.error) {
        log(`update_check failed: ${res.error}`)
        return fail('server', now)
      }
      const row = asRecord(res.data)
      if (!row) return fail('server', now)
      if (typeof row.error === 'string') return fail(GUARD_ERRORS[row.error] ?? 'server', now)
      const candidates = releaseCandidates(row.releases)
      if (!candidates) {
        log('update_check: malformed releases')
        return fail('server', now)
      }
      const { report } = parsed
      // steps only for a car that says it understands them and which release it applied; everything else as before
      const applied = report.formats?.includes(FORMAT_AFTER) && report.applied !== undefined ? report.applied : null
      const beta = row.beta === true
      const pick = await pickRelease(candidates, parsed.deviceId, beta, applied)
      // Data manifests (specs/car-data-manifests.md): only a car that says "data" in its formats gets a "data" answer, next to the
      // usual one. Every other car makes no extra call and its reply has no new key. A failure here never touches the APK answer.
      let dataPart: { data?: Record<string, unknown> } = {}
      if (report.formats?.includes(FORMAT_DATA)) {
        const dres = await deps.rpc('car_data_candidates', { p_device_id: parsed.deviceId })
        const drow = dres.error ? null : asRecord(dres.data)
        const dcands = drow && typeof drow.error !== 'string' ? dataCandidates(drow.data) : null
        if (!dcands) {
          log(`update_check: no data answer (${dres.error ?? 'malformed or refused'})`)
        } else {
          const dpick = await pickData(dcands, parsed.deviceId, beta)
          dataPart = {
            data: !dpick
              ? { none: true }
              : parsed.haveDataSerial === dpick.serial
                ? { same: true, serial: dpick.serial }
                : {
                    serial: dpick.serial,
                    channel: dpick.channel,
                    manifest: dpick.manifest,
                    signature: dpick.signature,
                  },
          }
        }
      }
      if (!pick) return reply(200, { ok: true, none: true, ...dataPart }, now)
      const offered = await deps.rpc('car_update_offered', {
        p_device_id: parsed.deviceId,
        p_serial: pick.serial,
      })
      if (offered.error) log(`car_update_offered failed: ${offered.error}`) // bookkeeping only
      if (parsed.haveSerial === pick.serial)
        return reply(200, { ok: true, same: true, serial: pick.serial, ...dataPart }, now)
      return reply(
        200,
        {
          ok: true,
          serial: pick.serial,
          channel: pick.channel,
          manifest: pick.manifest,
          signature: pick.signature,
          download_base: pick.download_base,
          ...(applied === null
            ? {}
            : {
                pending: await pendingInstalls(candidates, parsed.deviceId, beta, applied, report.installed),
              }),
          ...dataPart,
        },
        now
      )
    }

    if (parsed.action === 'data_sharing') {
      const r = await deps.rpc('car_data_sharing', {
        p_device_id: parsed.deviceId,
        p_ts: parsed.ts,
        ...(parsed.set ? { p_set: parsed.set.on, p_chosen_at: parsed.set.chosenAt } : {}),
      })
      const row = r.error ? null : asRecord(r.data)
      if (!row) {
        log(`data_sharing failed: ${r.error ?? 'empty result'}`)
        return fail('server', now)
      }
      if (typeof row.error === 'string') return fail(GUARD_ERRORS[row.error] ?? 'server', now)
      return reply(
        200,
        {
          ok: true,
          on: row.on === true,
          at: isMs(row.at) ? row.at : null,
          by: row.by === 'web' || row.by === 'car' ? row.by : null,
          drive: Number(row.drive) || 1,
        },
        now
      )
    }

    if (parsed.action === 'consumption_compare') {
      const r = await deps.rpc('car_consumption_compare', {
        p_device_id: parsed.deviceId,
        p_ts: parsed.ts,
        ...(parsed.have ? { p_have: parsed.have } : {}),
      })
      const row = r.error ? null : asRecord(r.data)
      if (!row) {
        log(`consumption_compare failed: ${r.error ?? 'empty result'}`)
        return fail('server', now)
      }
      if (typeof row.error === 'string') return fail(GUARD_ERRORS[row.error] ?? 'server', now)
      if (row.off === true) return reply(200, { ok: true, off: true }, now)
      if (row.same === true) return reply(200, { ok: true, same: true }, now)
      const groups = averagesOut(row.groups)
      if (!groups || typeof row.version !== 'string' || !AVERAGES_VERSION.test(row.version)) {
        log('consumption_compare: malformed result')
        return fail('server', now)
      }
      return reply(200, { ok: true, version: row.version, groups }, now)
    }

    if (parsed.action === 'orders' || parsed.action === 'order_result') {
      const orderRes =
        parsed.action === 'orders'
          ? await deps.rpc('car_poll_orders', {
              p_device_id: parsed.deviceId,
              p_ts: parsed.ts,
              p_live: parsed.live,
              // only when the car sent it: an older car's call (and reply) stay exactly as before
              ...(parsed.guest ? { p_guest: parsed.guest } : {}),
              // likewise the car's request code: only when it sent a well-formed one
              ...(parsed.act ? { p_act: parsed.act } : {}),
            })
          : await deps.rpc('car_order_result', {
              p_device_id: parsed.deviceId,
              p_ts: parsed.ts,
              p_id: parsed.id,
              p_state: parsed.state,
              p_code: parsed.code,
              p_text: parsed.text,
            })
      if (orderRes.error) {
        log(`${parsed.action} failed: ${orderRes.error}`)
        return fail('server', now)
      }
      const orderRow = asRecord(orderRes.data)
      if (!orderRow) {
        log(`${parsed.action}: unexpected empty result`)
        return fail('server', now)
      }
      if (typeof orderRow.error === 'string') return fail(GUARD_ERRORS[orderRow.error] ?? 'server', now)
      if (parsed.action === 'order_result') return reply(200, { ok: true }, now)
      const orders = ordersOut(orderRow.orders)
      if (!orders) {
        log('orders: malformed result from car_poll_orders')
        return fail('server', now)
      }
      if (parsed.action === 'orders' && parsed.guest) {
        const guest = guestOut(orderRow.guest)
        if (guest === undefined) {
          log('orders: malformed guest from car_poll_orders')
          return fail('server', now)
        }
        return reply(200, { ok: true, orders, guest }, now)
      }
      return reply(200, { ok: true, orders }, now)
    }

    const res =
      parsed.action === 'heartbeat'
        ? await deps.rpc('car_heartbeat', {
            p_device_id: parsed.deviceId,
            p_ts: parsed.ts,
            p_app_version: parsed.appVersion,
            ...(parsed.profile ? { p_profile: parsed.profile } : {}),
          })
        : parsed.action === 'status'
          ? await deps.rpc('car_submit_status', {
              p_device_id: parsed.deviceId,
              p_ts: parsed.ts,
              p_status: parsed.status,
            })
          : parsed.action === 'trip_draft'
            ? await deps.rpc('car_submit_trip_draft', {
                p_device_id: parsed.deviceId,
                p_ts: parsed.ts,
                p_draft: parsed.draft,
              })
            : parsed.action === 'car_data'
              ? await deps.rpc('car_submit_data', {
                  p_device_id: parsed.deviceId,
                  p_ts: parsed.ts,
                  p_draft: parsed.draft,
                })
              : parsed.action === 'location'
                ? await deps.rpc('car_submit_location', {
                    p_device_id: parsed.deviceId,
                    p_ts: parsed.ts,
                    p_mode: parsed.mode,
                    p_point: parsed.point,
                  })
                : parsed.action === 'charge_draft'
                ? await deps.rpc('car_submit_charge_draft', {
                    p_device_id: parsed.deviceId,
                    p_ts: parsed.ts,
                    p_draft: parsed.draft,
                  })
                : parsed.action === 'update_report'
                  ? await deps.rpc('car_update_report', {
                      p_device_id: parsed.deviceId,
                      p_ts: parsed.ts,
                      p_serial: parsed.serial,
                      p_phase: parsed.phase,
                      p_last: parsed.last,
                    })
                  : parsed.action === 'diag_put'
                    ? await deps.rpc('car_submit_diag_part', {
                        p_device_id: parsed.deviceId,
                        p_ts: parsed.ts,
                        p_upload_id: parsed.uploadId,
                        p_part: parsed.part,
                        p_parts: parsed.parts,
                        p_note: parsed.note,
                        p_apps: parsed.apps,
                        p_data: parsed.data,
                        ...(parsed.car ? { p_car: parsed.car } : {}),
                      })
                    : await deps.rpc('car_unpair', { p_device_id: parsed.deviceId, p_ts: parsed.ts })
    if (res.error) {
      log(`${parsed.action} failed: ${res.error}`)
      return fail('server', now)
    }
    const row = asRecord(res.data)
    if (!row) {
      log(`${parsed.action}: unexpected empty result`)
      return fail('server', now)
    }
    if (typeof row.error === 'string') return fail(GUARD_ERRORS[row.error] ?? 'server', now)
    if (parsed.action === 'unpair' || parsed.action === 'update_report') return reply(200, { ok: true }, now)
    if (
      parsed.action === 'status' ||
      parsed.action === 'trip_draft' ||
      parsed.action === 'charge_draft' ||
      parsed.action === 'car_data' ||
      parsed.action === 'location'
    )
      return reply(200, { ok: true, stored: row.stored === true }, now)
    if (parsed.action === 'diag_put') {
      // the first part also removes old reports (their issues get closed); the last one completes this report
      if (row.complete === true || parsed.part === 0) {
        try {
          deps.diagReceived?.(parsed.uploadId, row.complete === true)
        } catch (e) {
          log(`diag_put follow-up: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
      return reply(
        200,
        { ok: true, received: Number(row.received) || 0, complete: row.complete === true },
        now
      )
    }
    return reply(
      200,
      { ok: true, device_id: row.device_id, device_name: row.device_name, members: memberNames(row.members) },
      now
    )
  } catch (e) {
    log(`car-device: ${e instanceof Error ? e.message : String(e)}`)
    return fail('server', now)
  }
}
