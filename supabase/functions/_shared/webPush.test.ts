// @vitest-environment node
// specs/car-pin-approval-push.md test plan, the sender side: the VAPID settings, the accepted endpoints, what each push service
// answer means, dead-subscription removal, the 60 s TTL with urgency high, and that nothing throws or logs an endpoint.
import { describe, it, expect, vi } from 'vitest'
import {
  APPROVAL_TTL_SECONDS,
  APPROVAL_URGENCY,
  GONE_GRACE_MS,
  MAX_PAYLOAD_BYTES,
  isAllowedPushEndpoint,
  resultOfStatus,
  sendToTargets,
  statusOfError,
  vapidConfig,
  type PushSender,
  type PushTarget,
  type SendOptions,
} from './webPush'

const toB64u = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const PUB = toB64u(new Uint8Array([4, ...new Array<number>(64).fill(7)]))
const PRIV = toB64u(new Uint8Array(32).fill(9))
const env = (o: Record<string, string>) => (n: string) => o[n]
const GOOD = { VAPID_SUBJECT: 'https://fedeazzato.github.io/vigo-uy/', VAPID_PUBLIC_KEY: PUB, VAPID_PRIVATE_KEY: PRIV }

describe('vapidConfig', () => {
  it('accepts a site URL with the two keys', () => {
    expect(vapidConfig(env(GOOD))).toEqual({ subject: GOOD.VAPID_SUBJECT, publicKey: PUB, privateKey: PRIV })
  })
  it('refuses a personal e-mail, http, localhost, a bare IP and credentials in the subject', () => {
    for (const subject of ['mailto:someone@example.com', 'http://fedeazzato.github.io/vigo-uy/', 'https://localhost/', 'https://127.0.0.1/', 'https://u:p@example.com/', 'not a url', '']) {
      expect(vapidConfig(env({ ...GOOD, VAPID_SUBJECT: subject }))).toBeNull()
    }
  })
  it('refuses missing or malformed keys', () => {
    expect(vapidConfig(env({ ...GOOD, VAPID_PUBLIC_KEY: '' }))).toBeNull()
    expect(vapidConfig(env({ ...GOOD, VAPID_PRIVATE_KEY: PUB }))).toBeNull() // 65 bytes where 32 are due
    expect(vapidConfig(env({ ...GOOD, VAPID_PUBLIC_KEY: 'not base64url!' }))).toBeNull()
    expect(vapidConfig(() => undefined)).toBeNull()
  })
})

describe('isAllowedPushEndpoint', () => {
  it('accepts the push services of Chrome, Firefox, Safari and Windows', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/abc',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) expect(isAllowedPushEndpoint(u), u).toBe(true)
  })
  it('refuses everything else, so the function cannot be pointed at an internal address', () => {
    for (const u of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/fcm.googleapis.com',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost:54321/rest/v1/',
      'https://fcm.googleapis.com:8443/x',
      'https://user:pw@fcm.googleapis.com/x',
      'https://xnotify.windows.com.evil.example/x',
      'ftp://fcm.googleapis.com/x',
      'nonsense',
      `https://fcm.googleapis.com/${'a'.repeat(2100)}`,
    ]) expect(isAllowedPushEndpoint(u), u).toBe(false)
  })
})

describe('resultOfStatus and statusOfError', () => {
  it('maps the RFC 8030 answers', () => {
    expect(resultOfStatus(201)).toBe('sent')
    expect(resultOfStatus(404)).toBe('gone')
    expect(resultOfStatus(410)).toBe('gone')
    expect(resultOfStatus(429)).toBe('throttled')
    expect(resultOfStatus(413)).toBe('rejected')
    expect(resultOfStatus(401)).toBe('rejected') // our VAPID token is wrong: must not delete anything
    expect(resultOfStatus(403)).toBe('rejected')
    expect(resultOfStatus(500)).toBe('unreachable')
    expect(resultOfStatus(503)).toBe('unreachable')
    expect(resultOfStatus(null)).toBe('unreachable')
  })
  it('reads the status from the errors the libraries throw', () => {
    expect(statusOfError({ statusCode: 410 })).toBe(410)
    expect(statusOfError({ status: 404 })).toBe(404)
    expect(statusOfError(new Error('boom'))).toBeNull()
    expect(statusOfError('x')).toBeNull()
    expect(statusOfError(null)).toBeNull()
  })
})

const target = (id: string, host = 'fcm.googleapis.com'): PushTarget => ({ id, endpoint: `https://${host}/fcm/send/SECRET-${id}`, p256dh: 'P', auth: 'A' })

describe('sendToTargets', () => {
  it('sends with TTL 60 s and urgency high, and counts the accepted ones', async () => {
    const seen: SendOptions[] = []
    const send: PushSender = (_t, _b, o) => {
      seen.push(o)
      return Promise.resolve(201)
    }
    const removeTargets = vi.fn()
    const s = await sendToTargets([target('a'), target('b')], '{"x":1}', { send, removeTargets })
    expect(s).toEqual({ sent: 2, gone: [], throttled: 0, rejected: 0, unreachable: 0 })
    expect(seen.every((o) => o.ttl === 60 && o.urgency === 'high')).toBe(true)
    expect(APPROVAL_TTL_SECONDS).toBe(60)
    expect(APPROVAL_URGENCY).toBe('high')
    expect(removeTargets).not.toHaveBeenCalled()
  })

  it('removes subscriptions the service says are gone (404, 410, also thrown the way npm:web-push does) and only those', async () => {
    const answers: Record<string, () => Promise<number>> = {
      ok: () => Promise.resolve(201),
      g404: () => Promise.resolve(404),
      g410: () => Promise.reject(Object.assign(new Error('gone'), { statusCode: 410 })),
      slow: () => Promise.resolve(429),
      denied: () => Promise.reject(Object.assign(new Error('forbidden'), { statusCode: 403 })),
      down: () => Promise.resolve(503),
      net: () => Promise.reject(new Error('connection error')),
    }
    const removeTargets = vi.fn(() => Promise.resolve())
    const s = await sendToTargets(Object.keys(answers).map((k) => target(k)), '{}', { send: (t) => answers[t.id](), removeTargets })
    expect(s).toEqual({ sent: 1, gone: ['g404', 'g410'], throttled: 1, rejected: 1, unreachable: 2 })
    expect(removeTargets).toHaveBeenCalledTimes(1)
    expect(removeTargets).toHaveBeenCalledWith(['g404', 'g410'])
  })

  it('never sends to an endpoint outside the push services, and counts it as rejected', async () => {
    const send = vi.fn(() => Promise.resolve(201))
    const s = await sendToTargets([target('x', 'internal.example')], '{}', { send, removeTargets: vi.fn() })
    expect(send).not.toHaveBeenCalled()
    expect(s.rejected).toBe(1)
  })

  it('gives up on a push service that does not answer', async () => {
    const send: PushSender = () => new Promise<number>(() => {})
    const s = await sendToTargets([target('a')], '{}', { send, removeTargets: vi.fn() }, { timeoutMs: 20 })
    expect(s.unreachable).toBe(1)
  })

  it('sends nothing when the payload is too big for one push', async () => {
    const send = vi.fn(() => Promise.resolve(201))
    const s = await sendToTargets([target('a')], 'x'.repeat(MAX_PAYLOAD_BYTES + 1), { send, removeTargets: vi.fn() })
    expect(send).not.toHaveBeenCalled()
    expect(s.rejected).toBe(1)
  })

  it('never throws, even when removing the dead ones fails, and never logs an endpoint or a key', async () => {
    const logs: string[] = []
    const send: PushSender = (t) => Promise.resolve(t.id === 'a' ? 410 : 201)
    const s = await sendToTargets([target('a'), target('b')], '{}', { send, removeTargets: () => Promise.reject(new Error('db down')), log: (m) => logs.push(m) })
    expect(s.gone).toEqual(['a'])
    const text = logs.join('\n')
    expect(text).toContain('push a: gone (410)')
    expect(text).toContain('push b: sent (201)')
    expect(text).not.toMatch(/SECRET|googleapis|fcm\/send|P256|"A"/)
  })

  it('keeps a subscription younger than 2 minutes that the service calls gone (a new Chrome subscription can answer 410 at once)', async () => {
    const now = 1_000_000_000
    const removeTargets = vi.fn(() => Promise.resolve())
    const logs: string[] = []
    const targets = [{ ...target('new'), createdAtMs: now - GONE_GRACE_MS + 1 }, { ...target('old'), createdAtMs: now - GONE_GRACE_MS }, target('unknown')]
    const s = await sendToTargets(targets, '{}', { send: () => Promise.resolve(410), removeTargets, nowMs: () => now, log: (m) => logs.push(m) })
    expect(GONE_GRACE_MS).toBe(120_000)
    expect(s).toEqual({ sent: 0, gone: ['old', 'unknown'], throttled: 0, rejected: 0, unreachable: 1 })
    expect(removeTargets).toHaveBeenCalledWith(['old', 'unknown'])
    expect(logs.join('\n')).toContain('push new: gone (410), kept: created less than 2 min ago')
  })

  it('does nothing for no subscriptions', async () => {
    const send = vi.fn(() => Promise.resolve(201))
    expect(await sendToTargets([], '{}', { send, removeTargets: vi.fn() })).toEqual({ sent: 0, gone: [], throttled: 0, rejected: 0, unreachable: 0 })
    expect(send).not.toHaveBeenCalled()
  })
})
