// A local, fake push service for tests (specs/car-pin-approval-push.md, issue #152). WebCrypto only, so it runs in Vitest (Node)
// and in Deno. It plays the push service AND the browser: it holds a test subscription's private key, decrypts the RFC 8291
// `aes128gcm` body and verifies the RFC 8292 VAPID JWT, then answers with the status the test asks for. Nothing leaves the machine.
// It is test support, never imported by a function.

const enc = new TextEncoder()
const dec = new TextDecoder()

export const b64u = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
export const unb64u = (s: string): Uint8Array => {
  const p = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0))
}
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}
const ab = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer

/** What a browser keeps for one PushSubscription, plus what the app server gets (`endpoint` is added by the caller). */
export interface TestSubscription {
  keys: { p256dh: string; auth: string }
  privateKey: CryptoKey
  publicRaw: Uint8Array
  authSecret: Uint8Array
}

export async function makeTestSubscription(): Promise<TestSubscription> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const authSecret = crypto.getRandomValues(new Uint8Array(16))
  return { keys: { p256dh: b64u(publicRaw), auth: b64u(authSecret) }, privateKey: pair.privateKey, publicRaw, authSecret }
}

/** A subscription from known key material (the RFC 8291 section 5 example), all base64url. */
export async function subscriptionFromKeys(privateD: string, publicKey: string, auth: string): Promise<TestSubscription> {
  const publicRaw = unb64u(publicKey)
  const jwk = { kty: 'EC', crv: 'P-256', d: privateD, x: b64u(publicRaw.slice(1, 33)), y: b64u(publicRaw.slice(33, 65)) }
  const privateKey = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  return { keys: { p256dh: publicKey, auth }, privateKey, publicRaw, authSecret: unb64u(auth) }
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ab(ikm), 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: ab(salt), info: ab(info) }, key, bytes * 8))
}

/** RFC 8291 section 3.4 with RFC 8188: decrypts an `aes128gcm` push body for the subscription. Throws on any mismatch. */
export async function decryptAes128gcm(body: Uint8Array, sub: TestSubscription): Promise<Uint8Array> {
  const salt = body.slice(0, 16)
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0)
  const idlen = body[20]
  if (idlen !== 65) throw new Error(`keyid length ${idlen}`)
  const asPublic = body.slice(21, 21 + idlen)
  const cipher = body.slice(21 + idlen)
  const asKey = await crypto.subtle.importKey('raw', ab(asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, sub.privateKey, 256))
  const keyInfo = concat(enc.encode('WebPush: info\0'), sub.publicRaw, asPublic)
  const ikm = await hkdf(sub.authSecret, ecdh, keyInfo, 32)
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12)
  const aes = await crypto.subtle.importKey('raw', ab(cek), 'AES-GCM', false, ['decrypt'])
  const out: Uint8Array[] = []
  for (let seq = 0, at = 0; at < cipher.length; seq++, at += rs) {
    const n = nonce.slice()
    const view = new DataView(n.buffer)
    view.setUint32(8, view.getUint32(8) ^ seq)
    const rec = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: n }, aes, ab(cipher.slice(at, at + rs))))
    let end = rec.length
    while (end > 0 && rec[end - 1] === 0) end--
    const last = at + rs >= cipher.length
    if (rec[end - 1] !== (last ? 2 : 1)) throw new Error('bad padding delimiter')
    out.push(rec.slice(0, end - 1))
  }
  return concat(...out)
}

export interface VapidCheck {
  ok: boolean
  problems: string[]
  claims?: { aud: string; exp: number; sub: string }
}

/** RFC 8292: `Authorization: vapid t=<jwt>, k=<public key>` (or the old `WebPush <jwt>` + `Crypto-Key: p256ecdsa=`), ES256, aud, exp, sub. */
export async function checkVapid(headers: Headers, endpoint: string, vapidPublicKey: string, nowSec: number): Promise<VapidCheck> {
  const problems: string[] = []
  const auth = headers.get('authorization') ?? ''
  let jwt = ''
  let k = ''
  const m = /^vapid\s+t=([^,\s]+),\s*k=(\S+)$/i.exec(auth)
  if (m) {
    jwt = m[1]
    k = m[2]
  } else if (/^WebPush\s+/i.test(auth)) {
    jwt = auth.replace(/^WebPush\s+/i, '')
    k = /p256ecdsa=([^;,\s]+)/.exec(headers.get('crypto-key') ?? '')?.[1] ?? ''
  } else problems.push(`unknown Authorization scheme: ${auth.slice(0, 12)}`)
  if (k && k !== vapidPublicKey) problems.push('k is not the VAPID public key')
  const [h, c, s] = jwt.split('.')
  if (!h || !c || !s) return { ok: false, problems: [...problems, 'not a JWT'] }
  const header = JSON.parse(dec.decode(unb64u(h))) as { alg?: string; typ?: string }
  const claims = JSON.parse(dec.decode(unb64u(c))) as { aud: string; exp: number; sub: string }
  if (header.alg !== 'ES256' || header.typ !== 'JWT') problems.push(`header ${JSON.stringify(header)}`)
  const pub = await crypto.subtle.importKey('raw', ab(unb64u(vapidPublicKey)), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
  const sig = unb64u(s)
  if (sig.length !== 64) problems.push(`signature is ${sig.length} bytes (raw r||s must be 64)`)
  if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, ab(sig), enc.encode(`${h}.${c}`)))) problems.push('signature does not verify')
  if (claims.aud !== new URL(endpoint).origin) problems.push(`aud ${claims.aud} is not ${new URL(endpoint).origin}`)
  if (!(claims.exp > nowSec) || claims.exp > nowSec + 86400) problems.push(`exp ${claims.exp} is outside (now, now + 24 h]`)
  if (!/^(https:|mailto:)/.test(claims.sub ?? '')) problems.push(`sub ${claims.sub}`)
  return { ok: problems.length === 0, problems, claims }
}

export interface Received {
  method: string
  path: string
  ttl: string | null
  urgency: string | null
  topic: string | null
  contentEncoding: string | null
  bodyLength: number
  vapid: VapidCheck
  plaintext: string | null
  decryptError: string | null
}

export type Mode = 'ok' | '404' | '410' | '413' | '429' | '500'

/** One fake endpoint: a request handler (Deno.serve, or a fetch stub in Vitest) that records what it got and answers per `mode()`. */
export function makeFakePush(sub: TestSubscription, vapidPublicKey: string, mode: () => Mode = () => 'ok') {
  const received: Received[] = []
  const handler = async (req: Request): Promise<Response> => {
    const body = new Uint8Array(await req.arrayBuffer())
    let plaintext: string | null = null
    let decryptError: string | null = null
    try {
      plaintext = dec.decode(await decryptAes128gcm(body, sub))
    } catch (e) {
      decryptError = String(e)
    }
    received.push({
      method: req.method,
      path: new URL(req.url).pathname,
      ttl: req.headers.get('ttl'),
      urgency: req.headers.get('urgency'),
      topic: req.headers.get('topic'),
      contentEncoding: req.headers.get('content-encoding'),
      bodyLength: body.length,
      vapid: await checkVapid(req.headers, req.url, vapidPublicKey, Math.floor(Date.now() / 1000)),
      plaintext,
      decryptError,
    })
    switch (mode()) {
      case '404': return new Response('not found', { status: 404 })
      case '410': return new Response('gone', { status: 410 })
      case '413': return new Response('too big', { status: 413 })
      case '429': return new Response('slow down', { status: 429, headers: { 'retry-after': '30' } })
      case '500': return new Response('boom', { status: 500 })
      default: return new Response(null, { status: 201, headers: { location: 'https://push.invalid/message/1' } })
    }
  }
  return { handler, received }
}
