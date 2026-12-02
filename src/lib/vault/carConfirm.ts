// Confirming the inbox key for a car screen (specs/vault-find-key.md R3). The screen shows a one-time code (QR, or typed);
// this page proves to the screen, under that code, which inbox public key is the owner's. The key it vouches for is derived
// from the private half in the vault, never read from the server. The code never leaves the browser.
import { base64ToBytes, bytesToBase64, concatBytes, utf8 } from './encoding'

/** No 0, 1, I, L or O: the characters a person confuses. */
export const CAR_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const CAR_CODE_LENGTH = 12

const REQUEST_DOMAIN = 'vigo-vault/inbox-confirm-request/v1'
const ANSWER_DOMAIN = 'vigo-vault/inbox-confirm/v1'
const EC = { name: 'ECDH', namedCurve: 'P-256' } as const

/** What was typed or came in the link, upper case and without spaces or dashes. */
export function normalizeCarCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function isCarCode(code: string): boolean {
  return code.length === CAR_CODE_LENGTH && [...code].every((c) => CAR_CODE_ALPHABET.includes(c))
}

/** HMAC-SHA-256 keyed with the code over the parts, joined by a zero byte; base64. */
async function tag(code: string, parts: string[]): Promise<string> {
  const key = await crypto.subtle.importKey('raw', utf8(code), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ])
  const chunks: Uint8Array[] = []
  parts.forEach((part, i) => {
    if (i > 0) chunks.push(new Uint8Array(1))
    chunks.push(utf8(part))
  })
  return bytesToBase64(new Uint8Array(await crypto.subtle.sign('HMAC', key, concatBytes(...chunks))))
}

/** The screen's own tag over its request: tells which open request a code belongs to. */
export function confirmRequestTag(code: string, requestId: string): Promise<string> {
  return tag(code, [REQUEST_DOMAIN, requestId.toLowerCase()])
}

/** The answer the screen checks: this user, this inbox key, for this request. */
export function confirmAnswerTag(
  code: string,
  requestId: string,
  userId: string,
  keyId: string,
  publicKey: string
): Promise<string> {
  return tag(code, [
    ANSWER_DOMAIN,
    requestId.toLowerCase(),
    userId.toLowerCase(),
    keyId.toLowerCase(),
    publicKey,
  ])
}

/** The SPKI public key (base64) that belongs to a PKCS#8 inbox private key (base64). */
export async function publicKeyFromPrivate(pkcs8: string): Promise<string> {
  const priv = await crypto.subtle.importKey('pkcs8', base64ToBytes(pkcs8), EC, true, ['deriveBits'])
  const { x, y } = await crypto.subtle.exportKey('jwk', priv)
  const pub = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y }, EC, true, [])
  return bytesToBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pub)))
}

/** Which of the open requests the code belongs to, or null: a mistyped code, an expired request or another account. */
export async function findCarRequest<T extends { id: string; car_tag: string }>(
  requests: T[],
  code: string
): Promise<T | null> {
  for (const request of requests) {
    if ((await confirmRequestTag(code, request.id)) === request.car_tag) return request
  }
  return null
}
