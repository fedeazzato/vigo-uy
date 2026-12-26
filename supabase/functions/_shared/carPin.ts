// The `pin_request` and `pin_poll` actions of car-device (specs/car-pin-confirm.md, issue #272): a new PIN is confirmed on the phone. The
// signature of the screen was already verified by carDevice.ts; the database decides (migration 0150) and this module signs the answer of the
// person, the way the notice of the renewal is signed (carLicense.ts): same key, same size, a domain of its own.
//
// Nothing here is logged but the stage that failed: not a code, an answer, a nonce or a screen. The PIN never reaches this function.
import type { Rpc } from './carDevice.ts'
import { SIG_LEN, base32Encode, concat, group4, toHex, type ActivationConfig } from './installerActivation.ts'

export interface PinCall {
  action: 'pin_request' | 'pin_poll'
  ts: number
  deviceId: string
  /** 16 random bytes (base64), new for each request: the answer carries them, so it answers that request only. */
  nonce: string
}

export const PIN_DOMAIN = 'vigo-activation-v1/pin'
export const PIN_PAYLOAD_LEN = 31

export interface PinAnswer {
  keyId: number
  accepted: boolean
  /** pinScreen(): which screen asked. */
  screen: Uint8Array
  day: number
  nonce: Uint8Array
}

/** The first 10 bytes of SHA-256 over the 16 bytes of the device id: an answer belongs to one linked screen. */
export async function pinScreen(deviceId: string): Promise<Uint8Array> {
  const id = Uint8Array.from(deviceId.replace(/-/g, '').match(/../g) ?? [], (x) => parseInt(x, 16))
  if (id.length !== 16) throw new Error('not a device id')
  return new Uint8Array(await crypto.subtle.digest('SHA-256', id)).subarray(0, 10)
}

/** 31 bytes, big endian: version 1, key id, answer (1 accepted, 2 refused), screen (10), day (u16), nonce (16). */
export function encodePinAnswer(a: PinAnswer): Uint8Array {
  if (a.screen.length !== 10 || a.nonce.length !== 16) throw new Error('pin answer: wrong lengths')
  const b = new Uint8Array(PIN_PAYLOAD_LEN)
  b.set([1, a.keyId, a.accepted ? 1 : 2])
  b.set(a.screen, 3)
  new DataView(b.buffer).setUint16(13, a.day, false)
  b.set(a.nonce, 15)
  return b
}

/** Its own domain: an answer is never a code or a notice, nor the other way round. */
export const pinSignedBytes = (payload: Uint8Array): Uint8Array =>
  concat(new TextEncoder().encode(PIN_DOMAIN), new Uint8Array([0]), payload)

/** payload || r || s in base32, in groups of four: 95 bytes, 152 characters, as the notice. */
export async function signPinAnswer(a: PinAnswer, privateKey: CryptoKey): Promise<string> {
  const payload = encodePinAnswer(a)
  const sig = new Uint8Array(
    await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, pinSignedBytes(payload) as BufferSource)
  )
  if (sig.length !== SIG_LEN) throw new Error('unexpected signature length')
  return group4(base32Encode(concat(payload, sig)))
}

export interface PinDeps {
  rpc: Rpc
  log: (message: string) => void
  config: ActivationConfig | null
}

const isSeconds = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3600

/** The fields of the reply, or {error}: the database's refusal, or `server`. With an error the car has learned nothing. */
export async function answerPin(call: PinCall, deps: PinDeps): Promise<Record<string, unknown>> {
  const { rpc, config } = deps
  const failed = (stage: string): Record<string, unknown> => {
    deps.log(`${call.action}: ${stage}`)
    return { error: 'server' }
  }
  // before any write: without the key no answer could be given, so no code is shown either
  if (!config) return failed('the signing secrets are missing or unusable')

  const nonce = Uint8Array.from(atob(call.nonce), (c) => c.charCodeAt(0))
  const res = await rpc(call.action === 'pin_request' ? 'car_pin_request' : 'car_pin_poll', {
    p_device_id: call.deviceId,
    p_ts: call.ts,
    p_nonce: toHex(nonce),
  })
  if (res.error || typeof res.data !== 'object' || res.data === null) return failed('the call failed')
  const d = res.data as Record<string, unknown>
  if (typeof d.error === 'string') return { error: d.error }

  if (call.action === 'pin_request') {
    if (typeof d.code !== 'string' || !/^[0-9a-f]{32}$/.test(d.code) || !isSeconds(d.expires_in))
      return failed('a malformed request')
    return { code: d.code, expires_in: d.expires_in }
  }
  switch (d.state) {
    case 'pending':
      return isSeconds(d.expires_in) ? { state: 'pending', expires_in: d.expires_in } : failed('a malformed answer')
    case 'expired':
      return { state: 'expired' }
    case 'accepted':
    case 'refused': {
      if (typeof d.day !== 'number' || !Number.isInteger(d.day) || d.day < 0 || d.day > 0xffff)
        return failed('a malformed answer')
      try {
        const screen = await pinScreen(call.deviceId)
        const accepted = d.state === 'accepted'
        return {
          state: 'answered',
          answer: await signPinAnswer({ keyId: config.keyId, accepted, screen, day: d.day, nonce }, config.privateKey),
        }
      } catch {
        return failed('signing an answer failed')
      }
    }
    default:
      return failed('a malformed answer')
  }
}
