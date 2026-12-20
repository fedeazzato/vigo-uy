// The Web Push libraries of the spike (specs/car-pin-approval-push.md, issue #152), each wrapped as the `PushSender` that
// `sendToTargets` takes. Shared by run.ts (local fake push service) and send-real.ts (the real push services). Deno only.
import type { PushSender } from '../../supabase/functions/_shared/webPush.ts'
import { b64u } from '../../supabase/functions/_shared/webPushTestKit.ts'

export interface VapidKeys {
  subject: string
  /** base64url, 65 bytes (uncompressed P-256 point). */
  publicKey: string
  /** base64url, 32 bytes (the scalar `d`). */
  privateKey: string
}

export const LIBS = ['npm:web-push@4.0.0', 'npm:web-push@3.6.7', 'npm:@block65/webcrypto-web-push@2.0.0'] as const
export type LibName = (typeof LIBS)[number]

/** A throwaway VAPID key pair, made with WebCrypto. Never stored. */
export async function throwawayVapidKeys(subject: string): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
  const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d as string
  const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
  return { subject, publicKey, privateKey }
}

export async function makeSender(lib: LibName, vapid: VapidKeys): Promise<PushSender> {
  if (lib === 'npm:@block65/webcrypto-web-push@2.0.0') {
    const { buildPushPayload } = await import('npm:@block65/webcrypto-web-push@2.0.0')
    return async (t, body, o) => {
      const request = await buildPushPayload(
        // the library has no `very-low` (RFC 8030 does); the approval push is always `high`
        { data: body, options: { ttl: o.ttl, urgency: o.urgency === 'very-low' ? 'low' : o.urgency, topic: o.topic } },
        { endpoint: t.endpoint, expirationTime: null, keys: { p256dh: t.p256dh, auth: t.auth } },
        vapid,
      )
      const res = await fetch(t.endpoint, { ...request, signal: AbortSignal.timeout(o.timeoutMs) })
      // the push service's own error text (no endpoint, no key), for the spike's report
      if (!res.ok && Deno.env.get('PUSH_DEBUG')) console.error(`push service said ${res.status}: ${(await res.text()).slice(0, 300)}`)
      return res.status
    }
  }
  const mod = lib === 'npm:web-push@4.0.0' ? await import('npm:web-push@4.0.0') : await import('npm:web-push@3.6.7')
  const webPush = mod.default ?? mod
  return async (t, body, o) => {
    const res = await webPush.sendNotification(
      { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
      body,
      { vapidDetails: vapid, TTL: o.ttl, urgency: o.urgency, topic: o.topic, timeout: o.timeoutMs },
    )
    return (res as { statusCode: number }).statusCode
  }
}
