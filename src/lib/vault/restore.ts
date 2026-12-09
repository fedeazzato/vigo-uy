// The envelope that carries the saved privacy keys from the owner's browser to a connected screen (specs/vault-restore.md R2).
// The screen shows a one-time code (QR, or typed) and makes a one-time ECDH key; the browser proves the code to itself with a tag,
// seals the keys for that one request and answers. The server only ever sees public values and the sealed answer. The code and the
// words never leave this module except inside the ciphertext, and are never logged or put in an error message.
//
//   tag    = HMAC-SHA-256(key = utf8(code), "vigo-vault/restore-tag/v1" 0 request_id 0 kind 0 car_epk)                 base64
//   shared = ECDH-P256(browser one-time private, car one-time public)                                                    32 bytes
//   aesKey = HKDF-SHA-256(ikm = shared ‖ utf8(code), salt = utf8(request_id),
//                         info = "vigo-vault/restore/v1" 0 user_id 0 kind)                                               32 bytes
//   ct     = AES-256-GCM(aesKey, random 12-byte IV, plaintext,
//                        aad = "vigo-vault/restore-aad/v1" 0 user_id 0 kind 0 request_id 0 car_epk)                      ct ‖ tag
//
// `0` is a zero byte, ids are lower-case UUIDs, `car_epk` / `epk` are SPKI base64, kind is `dashcam_recovery`. Plaintext: 1 to 6
// distinct canonical codes (24 words, single spaces), one per line, padded with spaces to 1024 bytes, so the ciphertext is always
// 1040 bytes (1388 base64 characters) whatever the number of keys.
import { base64ToBytes, bytesToBase64, concatBytes, randomBytes, utf8, type Bytes } from './encoding'
import { isCarCode } from './carConfirm'

export const RESTORE_KIND = 'dashcam_recovery'
export const RESTORE_MAX_KEYS = 6
export const RESTORE_PLAINTEXT_BYTES = 1024
export const RESTORE_CIPHERTEXT_CHARS = 1388

const TAG_DOMAIN = 'vigo-vault/restore-tag/v1'
const INFO_DOMAIN = 'vigo-vault/restore/v1'
const AAD_DOMAIN = 'vigo-vault/restore-aad/v1'
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SPKI = /^MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE[A-Za-z0-9+/]{85}[AQgw]==$/
/** What a canonical key looks like (the checksum is the caller's business: `canonicalRecoveryCode`). */
const CANONICAL_WORDS = /^[a-z]+( [a-z]+){23}$/

export type RestoreErrorCode =
  /** The request's tag does not come out under this code: the screen's key was swapped, or the code is another one. */
  | 'bad_tag'
  /** Nothing to send, more than 6 keys, a repeated key, or a value that is not a canonical key. */
  | 'bad_keys'
  /** The answer cannot be opened with this code and key (tampered, other request, other user). */
  | 'cannot_open'
  | 'bad_input'

export class RestoreError extends Error {
  readonly code: RestoreErrorCode
  constructor(code: RestoreErrorCode) {
    // Never echoes a code, a key or a word.
    super(`restore: ${code}`)
    this.name = 'RestoreError'
    this.code = code
  }
}

/** Spanish message for the page (never contains the code or the words). */
export function restoreErrorMessage(error: unknown): string {
  if (!(error instanceof RestoreError)) return 'No se pudo preparar la respuesta para el auto. Probá de nuevo.'
  switch (error.code) {
    case 'bad_tag':
      return 'Este pedido no se puede comprobar con ese código, así que no se envió nada. Pedí la clave de nuevo en el auto.'
    case 'bad_keys':
      return 'No se pudieron preparar las claves guardadas para enviarlas. Revisá la Bóveda y probá de nuevo.'
    case 'cannot_open':
      return 'No se pudo abrir lo que llegó. Pedí la clave de nuevo en el auto.'
    case 'bad_input':
      return 'No se pudo preparar la respuesta para el auto. Pedí la clave de nuevo en el auto.'
  }
}

const SEP = new Uint8Array([0])

function label(...parts: string[]): Bytes {
  const chunks: Uint8Array[] = []
  parts.forEach((p, i) => {
    if (i > 0) chunks.push(SEP)
    chunks.push(utf8(p))
  })
  return concatBytes(...chunks)
}

/** The ids and keys of one request, checked once: lower-case ids, a code of the alphabet, an SPKI key. */
export interface RestoreContext {
  code: string
  requestId: string
  userId: string
  /** The screen's one-time public key, SPKI base64, as the screen sent it. */
  carEpk: string
}

function checked(ctx: RestoreContext): RestoreContext {
  const requestId = ctx.requestId.toLowerCase()
  const userId = ctx.userId.toLowerCase()
  if (!isCarCode(ctx.code) || !UUID.test(requestId) || !UUID.test(userId) || !SPKI.test(ctx.carEpk))
    throw new RestoreError('bad_input')
  return { code: ctx.code, requestId, userId, carEpk: ctx.carEpk }
}

/** The tag the screen sends with its request (also what the browser expects to find). */
export async function restoreTag(code: string, requestId: string, carEpk: string): Promise<string> {
  const id = requestId.toLowerCase()
  if (!isCarCode(code) || !UUID.test(id) || !SPKI.test(carEpk)) throw new RestoreError('bad_input')
  const key = await crypto.subtle.importKey('raw', utf8(code), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = await crypto.subtle.sign('HMAC', key, label(TAG_DOMAIN, id, RESTORE_KIND, carEpk))
  return bytesToBase64(new Uint8Array(mac))
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** True only when the code makes exactly this request's tag (constant-time comparison of the decoded tags). */
export async function restoreTagMatches(
  code: string,
  request: { id: string; car_epk: string; tag: string }
): Promise<boolean> {
  try {
    const expected = base64ToBytes(await restoreTag(code, request.id, request.car_epk))
    return sameBytes(expected, base64ToBytes(request.tag))
  } catch {
    return false
  }
}

/** Which of the open requests the code belongs to, or null: a mistyped code, an expired request or another account. */
export async function findRestoreRequest<T extends { id: string; car_epk: string; tag: string }>(
  requests: T[],
  code: string
): Promise<T | null> {
  for (const request of requests) {
    if (await restoreTagMatches(code, request)) return request
  }
  return null
}

/** 1 to 6 distinct canonical keys, one per line, padded with spaces to 1024 bytes. */
export function encodeRestorePlaintext(keys: string[]): Bytes {
  if (keys.length < 1 || keys.length > RESTORE_MAX_KEYS) throw new RestoreError('bad_keys')
  if (new Set(keys).size !== keys.length) throw new RestoreError('bad_keys')
  if (!keys.every((k) => CANONICAL_WORDS.test(k))) throw new RestoreError('bad_keys')
  const text = utf8(keys.join('\n'))
  if (text.length > RESTORE_PLAINTEXT_BYTES) throw new RestoreError('bad_keys')
  const out = new Uint8Array(RESTORE_PLAINTEXT_BYTES).fill(0x20)
  out.set(text)
  return out
}

/** The keys of a padded plaintext, in the order they were sent; throws `cannot_open` for anything that is not one. */
export function decodeRestorePlaintext(bytes: Uint8Array): string[] {
  if (bytes.length !== RESTORE_PLAINTEXT_BYTES) throw new RestoreError('cannot_open')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new RestoreError('cannot_open')
  }
  const keys = text.replace(/ +$/, '').split('\n')
  if (
    keys.length < 1 ||
    keys.length > RESTORE_MAX_KEYS ||
    new Set(keys).size !== keys.length ||
    !keys.every((k) => CANONICAL_WORDS.test(k))
  )
    throw new RestoreError('cannot_open')
  return keys
}

/** A key saved in the Bóveda, as the browser has it open. */
export interface SavedKeyWords {
  words: string
  /** When it was saved (ISO). */
  savedAt: string
}

/** A key saved during this very answer (a waiting sending the owner ticked). */
export interface JustSavedKeyWords {
  words: string
  /** True when the screen that is asking sent it: it goes last (the key in use meanwhile). */
  fromRequestingScreen: boolean
}

/**
 * The order the screen receives the keys in: keys saved before the request, newest first; then those saved during this answer,
 * from other screens first and from the requesting screen last. The screen applies them from LAST to FIRST, so the first one ends
 * as the key in use and every other one is kept: after a reset the newest saved key is the one in use, not an unsaved one the
 * screen made meanwhile. A key listed twice keeps its first place. At most 6 (the vault never holds more).
 */
export function orderRestoreKeys(saved: SavedKeyWords[], justSaved: JustSavedKeyWords[]): string[] {
  const before = [...saved].sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)).map((k) => k.words)
  const others = justSaved.filter((k) => !k.fromRequestingScreen).map((k) => k.words)
  const own = justSaved.filter((k) => k.fromRequestingScreen).map((k) => k.words)
  const ordered = [...new Set([...before, ...others, ...own])]
  if (ordered.length > RESTORE_MAX_KEYS) throw new RestoreError('bad_keys')
  return ordered
}

/** The browser's one-time key pair for one answer: the private half is used once and dropped. */
export async function generateRestoreKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey(EC, true, ['deriveBits'])
  return {
    publicKey: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey))),
    privateKey: bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))),
  }
}

async function aesKeyFor(
  shared: ArrayBuffer,
  ctx: RestoreContext,
  usage: KeyUsage
): Promise<CryptoKey> {
  const ikm = await crypto.subtle.importKey('raw', concatBytes(new Uint8Array(shared), utf8(ctx.code)), 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8(ctx.requestId), info: label(INFO_DOMAIN, ctx.userId, RESTORE_KIND) },
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  )
}

function aadFor(ctx: RestoreContext): Bytes {
  return label(AAD_DOMAIN, ctx.userId, RESTORE_KIND, ctx.requestId, ctx.carEpk)
}

export interface RestoreAnswer {
  /** The browser's one-time public key (SPKI base64). */
  epk: string
  iv: string
  ciphertext: string
}

/**
 * Seals the keys for one request. The request's tag is checked FIRST, under the code: a screen key the server swapped, or a code
 * that is not this request's, seals nothing. `fixed` is only for the tests (the one-time key and the IV of the vector).
 */
export async function sealRestoreAnswer(
  request: RestoreContext & { tag: string },
  keys: string[],
  fixed?: { privateKey: string; publicKey: string; iv: Bytes }
): Promise<RestoreAnswer> {
  const ctx = checked(request)
  if (!(await restoreTagMatches(ctx.code, { id: ctx.requestId, car_epk: ctx.carEpk, tag: request.tag })))
    throw new RestoreError('bad_tag')
  const plaintext = encodeRestorePlaintext(keys)
  try {
    const own = fixed ?? { ...(await generateRestoreKeyPair()), iv: randomBytes(12) }
    const priv = await crypto.subtle.importKey('pkcs8', base64ToBytes(own.privateKey), EC, false, ['deriveBits'])
    const car = await crypto.subtle.importKey('spki', base64ToBytes(ctx.carEpk), EC, false, [])
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: car }, priv, 256)
    const key = await aesKeyFor(shared, ctx, 'encrypt')
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: own.iv, additionalData: aadFor(ctx) }, key, plaintext)
    return { epk: own.publicKey, iv: bytesToBase64(own.iv), ciphertext: bytesToBase64(new Uint8Array(ct)) }
  } catch (error) {
    if (error instanceof RestoreError) throw error
    throw new RestoreError('bad_input')
  } finally {
    plaintext.fill(0)
  }
}

/**
 * Opens an answer the way the screen does (the reference for its code, and the tests' counterpart of `sealRestoreAnswer`).
 * `carPrivateKey` is the screen's one-time PKCS#8 key (base64). Any tampering, another request, user, code or key is `cannot_open`.
 */
export async function openRestoreAnswer(
  request: RestoreContext,
  carPrivateKey: string,
  answer: RestoreAnswer
): Promise<string[]> {
  const ctx = checked(request)
  try {
    if (answer.ciphertext.length !== RESTORE_CIPHERTEXT_CHARS) throw new RestoreError('cannot_open')
    const priv = await crypto.subtle.importKey('pkcs8', base64ToBytes(carPrivateKey), EC, false, ['deriveBits'])
    const browser = await crypto.subtle.importKey('spki', base64ToBytes(answer.epk), EC, false, [])
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: browser }, priv, 256)
    const key = await aesKeyFor(shared, ctx, 'decrypt')
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(answer.iv), additionalData: aadFor(ctx) },
        key,
        base64ToBytes(answer.ciphertext)
      )
    )
    try {
      return decodeRestorePlaintext(plain)
    } finally {
      plain.fill(0)
    }
  } catch (error) {
    if (error instanceof RestoreError) throw error
    throw new RestoreError('cannot_open')
  }
}
