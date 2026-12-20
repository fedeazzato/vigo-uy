// Sending a Web Push from an Edge Function (specs/car-pin-approval-push.md, issue #152). NOT wired into any function yet.
// The library that builds and sends the request is injected (`PushSender`): the spike ran npm:web-push and
// npm:@block65/webcrypto-web-push in Deno against a local fake push service (scripts/push-spike), and this module is what is the
// same for either: the VAPID settings, which subscription endpoints are accepted, what each HTTP answer means, which
// subscriptions are dead, and that nothing here may fail the caller or log a subscription's endpoint (it is a capability URL).

/** An approval is useless after the car's own expiry; a push older than this is dropped by the push service. */
export const APPROVAL_TTL_SECONDS = 60
/** RFC 8030 section 5.3: `high` wakes a sleeping phone at once. */
export const APPROVAL_URGENCY = 'high'
export const SEND_TIMEOUT_MS = 5000
/** The push services guarantee 4096 bytes of ciphertext; aes128gcm adds 103 bytes of header and tag (RFC 8291). */
export const MAX_PAYLOAD_BYTES = 3993
/** A subscription younger than this is never removed on a `404`/`410`: in the real-service run (scripts/push-spike/real-browser.mjs,
 *  2026-12-19) a brand-new Chrome subscription answered `410` to a send made at once, then `201` to the next ones. */
export const GONE_GRACE_MS = 120_000

export type Urgency = 'very-low' | 'low' | 'normal' | 'high'

export interface VapidConfig {
  /** RFC 8292 `sub`: the site URL. Never a personal e-mail address. */
  subject: string
  /** base64url, 65 bytes (uncompressed P-256 point). Also given to the browser as `applicationServerKey`. */
  publicKey: string
  /** base64url, 32 bytes (the scalar `d`). A function secret, never in the repository. */
  privateKey: string
}

const b64uLength = (s: string): number | null => {
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null
  try {
    return atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)).length
  } catch {
    return null
  }
}

/** The function secrets, or null when any is missing or malformed (then nothing is sent). The subject must be an https site URL. */
export function vapidConfig(env: (name: string) => string | undefined): VapidConfig | null {
  const subject = (env('VAPID_SUBJECT') ?? '').trim()
  const publicKey = (env('VAPID_PUBLIC_KEY') ?? '').trim()
  const privateKey = (env('VAPID_PRIVATE_KEY') ?? '').trim()
  let url: URL
  try {
    url = new URL(subject)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.hostname === 'localhost' || /^[\d.]+$/.test(url.hostname) || url.username || url.password) return null
  if (b64uLength(publicKey) !== 65 || b64uLength(privateKey) !== 32) return null
  return { subject, publicKey, privateKey }
}

/**
 * Subscription endpoints are typed by the browser into our database, and the function later POSTs to them: without a check anyone
 * signed in could make the function call an internal address. Only https URLs on the push services' own hosts are accepted.
 * `[inferred]` from the endpoints Chrome/Edge (fcm.googleapis.com), Firefox (updates.push.services.mozilla.com), Safari/iOS
 * (web.push.apple.com) and Windows (notify.windows.com) hand out today; check the list again before shipping.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /(^|\.)notify\.windows\.com$/]

export function isAllowedPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 2048) return false
  let url: URL
  try {
    url = new URL(endpoint)
  } catch {
    return false
  }
  return url.protocol === 'https:' && url.port === '' && !url.username && !url.password && PUSH_HOSTS.some((h) => h.test(url.hostname))
}

export interface PushTarget {
  /** Our row id: the only thing that is logged. */
  id: string
  endpoint: string
  p256dh: string
  auth: string
  /** When the row was created (epoch ms). Within `GONE_GRACE_MS` of it a `404`/`410` does not remove the row. */
  createdAtMs?: number
}

export interface SendOptions {
  ttl: number
  urgency: Urgency
  topic?: string
  timeoutMs: number
}

/** Sends one message and returns the push service's HTTP status. A library that throws on a non-2xx answer may throw an error
 *  with `statusCode` (npm:web-push) or `status`: `statusOfError` reads both. */
export type PushSender = (target: PushTarget, body: string, options: SendOptions) => Promise<number>

export type SendResult = 'sent' | 'gone' | 'throttled' | 'rejected' | 'unreachable'

/** RFC 8030: 201 accepted; 404 and 410 the subscription is gone for good; 429 slow down; 413 too big; other 4xx we sent something wrong;
 *  5xx or no answer the service is down. Only `gone` removes a subscription: a bug in our VAPID token (401, 403) must not wipe them all. */
export function resultOfStatus(status: number | null): SendResult {
  if (status === null) return 'unreachable'
  if (status >= 200 && status < 300) return 'sent'
  if (status === 404 || status === 410) return 'gone'
  if (status === 429) return 'throttled'
  if (status >= 400 && status < 500) return 'rejected'
  return 'unreachable'
}

export function statusOfError(e: unknown): number | null {
  if (typeof e !== 'object' || e === null) return null
  const o = e as { statusCode?: unknown; status?: unknown }
  const v = typeof o.statusCode === 'number' ? o.statusCode : o.status
  return typeof v === 'number' ? v : null
}

export interface SendSummary {
  sent: number
  /** Our row ids that were removed. */
  gone: string[]
  throttled: number
  rejected: number
  unreachable: number
}

export interface SendDeps {
  send: PushSender
  /** Deletes dead subscriptions by row id. */
  removeTargets: (ids: string[]) => Promise<void>
  log?: (message: string) => void
  /** Which endpoints may be called; `isAllowedPushEndpoint` by default. Only the local spike (scripts/push-spike) passes another. */
  allowEndpoint?: (endpoint: string) => boolean
  /** The clock for `GONE_GRACE_MS`; `Date.now` by default. */
  nowMs?: () => number
}

/** Sends `payload` to every target; never throws. Dead subscriptions (404, 410) are removed; nothing is retried (the approval
 *  lives 60 s and the car can ask again). Logs ids and results only, never an endpoint or a key. */
export async function sendToTargets(
  targets: PushTarget[],
  payload: string,
  deps: SendDeps,
  overrides: Partial<SendOptions> = {},
): Promise<SendSummary> {
  const summary: SendSummary = { sent: 0, gone: [], throttled: 0, rejected: 0, unreachable: 0 }
  const options: SendOptions = { ttl: APPROVAL_TTL_SECONDS, urgency: APPROVAL_URGENCY, timeoutMs: SEND_TIMEOUT_MS, ...overrides }
  const log = deps.log ?? (() => {})
  if (new TextEncoder().encode(payload).length > MAX_PAYLOAD_BYTES) {
    log('push: payload too large, nothing sent')
    summary.rejected = targets.length
    return summary
  }
  await Promise.all(
    targets.map(async (t) => {
      let result: SendResult
      let status: number | null = null
      if (!(deps.allowEndpoint ?? isAllowedPushEndpoint)(t.endpoint)) {
        result = 'rejected'
      } else {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          const timeout = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), options.timeoutMs)
          })
          status = await Promise.race([deps.send(t, payload, options), timeout])
        } catch (e) {
          status = statusOfError(e)
        } finally {
          clearTimeout(timer)
        }
        result = resultOfStatus(status)
      }
      const young = result === 'gone' && t.createdAtMs !== undefined && (deps.nowMs ?? Date.now)() - t.createdAtMs < GONE_GRACE_MS
      log(`push ${t.id}: ${result}${status === null ? '' : ` (${status})`}${young ? ', kept: created less than 2 min ago' : ''}`)
      // a young subscription answered gone is kept, and counted as not reached (the push did not arrive)
      if (young) result = 'unreachable'
      if (result === 'sent') summary.sent++
      else if (result === 'gone') summary.gone.push(t.id)
      else summary[result]++
    }),
  )
  if (summary.gone.length > 0) {
    try {
      await deps.removeTargets(summary.gone)
    } catch {
      log('push: removing dead subscriptions failed')
    }
  }
  return summary
}
