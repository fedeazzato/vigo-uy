// One approval push to a REAL push service (Google FCM, Mozilla, Microsoft WNS), sent from Deno through the same `vapidConfig` and
// `sendToTargets` (with the real endpoint allow-list) the Edge Function would use. Called by real-browser.mjs, which owns the
// browser, the throwaway subscription and the throwaway VAPID keys; not meant to be run by hand. Nothing is deployed and nothing
// is stored: the keys and the subscription live in environment variables of this one process.
//
//   VAPID_SUBJECT=… VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… PUSH_SUBSCRIPTION='{"endpoint":…,"keys":{…}}' \
//     deno run -A --config scripts/push-spike/deno.json scripts/push-spike/send-real.ts <library> [payload]
//
// Prints one JSON line: the payload sent, the summary, the HTTP status and which subscriptions would have been removed. It never
// prints the endpoint or a key.
import { approvalPayload } from '../../supabase/functions/_shared/approvalPush.ts'
import { sendToTargets, vapidConfig, type PushTarget } from '../../supabase/functions/_shared/webPush.ts'
import { LIBS, makeSender, type LibName } from './senders.ts'

const [lib, payloadArg] = Deno.args as [LibName, string | undefined]
if (!LIBS.includes(lib)) throw new Error(`library must be one of ${LIBS.join(', ')}`)
const vapid = vapidConfig((n) => Deno.env.get(n))
if (vapid === null) throw new Error('VAPID_SUBJECT / VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY missing or malformed')
const sub = JSON.parse(Deno.env.get('PUSH_SUBSCRIPTION') ?? 'null') as { endpoint: string; keys: { p256dh: string; auth: string } }

const target: PushTarget = { id: 'throwaway', endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth }
const payload = payloadArg ?? approvalPayload({ id: crypto.randomUUID(), expiresAtMs: Date.now() + 120_000 })
// PUSH_TIMEOUT_MS: only to show that a slow first connection (see the spec, §1 «Real push services») still delivers
const timeoutMs = Number(Deno.env.get('PUSH_TIMEOUT_MS') ?? 0) || undefined
const send = await makeSender(lib, vapid)
let status: number | null = null
const removed: string[] = []
const t0 = performance.now()
const summary = await sendToTargets([target], payload, {
  send: async (t, body, o) => {
    try {
      status = await send(t, body, o)
    } catch (e) {
      const s = (e as { statusCode?: number }).statusCode
      status = typeof s === 'number' ? s : null
      throw e
    }
    return status
  },
  removeTargets: (ids) => {
    removed.push(...ids)
    return Promise.resolve()
  },
}, timeoutMs ? { timeoutMs } : {})
console.log(JSON.stringify({ lib, runtime: `deno ${Deno.version.deno}`, payload, status, summary, removed, ms: Math.round(performance.now() - t0) }))
