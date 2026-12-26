// The `license` action of car-device (specs/licenses.md, issue #268): the car asks for its next code. The signature of the screen was already
// verified by carDevice.ts; the database decides (car_license_call, migration 0146) and this module signs what it decided: a code, exactly the
// kind the installer gets (installerActivation.ts), or the notice that the license left this car. A refusal is never signed.
//
// Nothing here is logged but the stage that failed: not a code, a notice, a nonce or a car.
import type { Rpc } from './carDevice.ts'
import {
  SIG_LEN,
  base32Encode,
  concat,
  group4,
  signInstallCode,
  toHex,
  type ActivationConfig,
} from './installerActivation.ts'

export const LICENSE_STATES = ['active', 'expired', 'deactivated', 'none'] as const
/** 16 bytes in canonical base64. */
export const NONCE_B64 = /^[A-Za-z0-9+/]{21}[AQgw]==$/
/** codeRef() of the code the car holds. */
export const CODE_REF = /^[0-9a-f]{8}$/

export interface LicenseCall {
  action: 'license'
  ts: number
  deviceId: string
  /** 16 random bytes of this request (base64): a notice answers one request only. */
  nonce: string
  /** The request code of the car. */
  car: string
  /** What the car holds and shows. Checked for shape; nothing is decided on them and they are not stored. */
  have: string | null
  state: (typeof LICENSE_STATES)[number]
  /** The nonce of the notice the car has stored. */
  ack: string | null
  choice: 'take' | 'leave' | null
}

// ---- the signed «deactivated» notice ---------------------------------------------------------------------------------------------------

export const NOTICE_DOMAIN = 'vigo-activation-v1/deactivated'
export const NOTICE_PAYLOAD_LEN = 31
export const NOTICE_CHARS = 152

/** 1 taken along, 2 moved to another car, 3 withdrawn by a moderator. */
export type NoticeReason = 1 | 2 | 3

export interface Notice {
  keyId: number
  reason: NoticeReason
  carHash: Uint8Array
  day: number
  nonce: Uint8Array
}

/** 31 bytes, big endian: version 1, key id, reason, car hash (10), day (u16), nonce (16). */
export function encodeNotice(n: Notice): Uint8Array {
  if (n.carHash.length !== 10 || n.nonce.length !== 16) throw new Error('notice: wrong lengths')
  const b = new Uint8Array(NOTICE_PAYLOAD_LEN)
  b.set([1, n.keyId, n.reason])
  b.set(n.carHash, 3)
  new DataView(b.buffer).setUint16(13, n.day, false)
  b.set(n.nonce, 15)
  return b
}

/** "vigo-activation-v1/deactivated" || 0x00 || payload: its own domain, so a notice is never a code nor a code a notice. */
export const noticeSignedBytes = (payload: Uint8Array): Uint8Array =>
  concat(new TextEncoder().encode(NOTICE_DOMAIN), new Uint8Array([0]), payload)

/** payload || r || s in base32, in groups of four like a code: 95 bytes, 152 characters, no leftover bits. */
export async function signNotice(n: Notice, privateKey: CryptoKey): Promise<string> {
  const payload = encodeNotice(n)
  const sig = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      privateKey,
      noticeSignedBytes(payload) as BufferSource
    )
  )
  if (sig.length !== SIG_LEN) throw new Error('unexpected signature length')
  return group4(base32Encode(concat(payload, sig)))
}

// ---- the answer ------------------------------------------------------------------------------------------------------------------------

export interface LicenseDeps {
  rpc: Rpc
  log: (message: string) => void
  config: ActivationConfig | null
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isInt = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max
const isDay = (v: unknown): v is number => isInt(v, 0xffff)
const isCarHex = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{20}$/.test(v)
const unhex = (h: string): Uint8Array => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16))
const nonceBytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
const NONE_REASONS = ['no_license', 'slot_leaving', 'suspended', 'held']

/** The fields of the reply, or {error}: the database's refusal, or `server`. With an error the car has learned nothing. */
export async function answerLicense(call: LicenseCall, deps: LicenseDeps): Promise<Record<string, unknown>> {
  const { rpc, config } = deps
  const failed = (stage: string): Record<string, unknown> => {
    deps.log(`license: ${stage}`)
    return { error: 'server' }
  }
  // before any write: a deployment without the key moves no end day
  if (!config) return failed('the signing secrets are missing or unusable')

  const res = await rpc('car_license_call', {
    p_device_id: call.deviceId,
    p_ts: call.ts,
    p_car: call.car,
    p_ack: call.ack === null ? null : toHex(nonceBytes(call.ack)),
    p_choice: call.choice,
  })
  if (res.error || !isRecord(res.data)) return failed('the call failed')
  const d = res.data
  if (typeof d.error === 'string') return { error: d.error }

  switch (d.license) {
    case 'active': {
      if (
        typeof d.id !== 'string' ||
        !isInt(d.tag, 0xffffffff) ||
        !isDay(d.issue_day) ||
        !isDay(d.expiry_day) ||
        !isCarHex(d.car)
      )
        return failed('a malformed renewal')
      // The end day is already stored: when anything fails from here on, the license is held too long, never freed too early.
      let signed
      try {
        signed = await signInstallCode(
          {
            keyId: config.keyId,
            carHash: unhex(d.car),
            accountTag: d.tag,
            issueDay: d.issue_day,
            expiryDay: d.expiry_day,
          },
          config.privateKey
        )
      } catch {
        return failed('signing a code failed')
      }
      const noted = await rpc('license_signed', {
        p_license: d.id,
        p_expiry_day: d.expiry_day,
        p_code_ref: signed.ref,
      })
      if (noted.error || noted.data !== true) return failed('the code was not noted')
      return { license: 'active', code: signed.code }
    }
    case 'deactivated': {
      if (
        typeof d.id !== 'string' ||
        !isInt(d.event, Number.MAX_SAFE_INTEGER) ||
        (d.reason !== 1 && d.reason !== 2 && d.reason !== 3) ||
        !isDay(d.day) ||
        !isCarHex(d.car)
      )
        return failed('a malformed notice')
      const nonce = nonceBytes(call.nonce)
      let notice: string
      try {
        notice = await signNotice(
          { keyId: config.keyId, reason: d.reason, carHash: unhex(d.car), day: d.day, nonce },
          config.privateKey
        )
      } catch {
        return failed('signing a notice failed')
      }
      const noted = await rpc('car_license_notice', {
        p_device_id: call.deviceId,
        p_license: d.id,
        p_event: d.event,
        p_nonce: toHex(nonce),
      })
      if (noted.error || noted.data !== true) return failed('the notice was not noted')
      return { license: 'deactivated', notice }
    }
    case 'waiting':
      return { license: 'waiting' }
    case 'none':
      if (typeof d.reason !== 'string' || !NONE_REASONS.includes(d.reason)) return failed('a malformed reason')
      if (d.reason !== 'slot_leaving') return { license: 'none', reason: d.reason }
      return isDay(d.day) ? { license: 'none', reason: d.reason, day: d.day } : failed('a malformed day')
    default:
      return failed('a malformed answer')
  }
}
