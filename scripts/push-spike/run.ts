// Local spike for specs/car-pin-approval-push.md (issue #152): do Web Push libraries work in Deno, the runtime of Supabase Edge
// Functions? It sends real encrypted pushes with each library to a LOCAL fake push service (supabase/functions/_shared/webPushTestKit.ts:
// decrypts RFC 8291 aes128gcm, verifies the RFC 8292 VAPID JWT), through the same `sendToTargets` the function would use, and checks
// TTL 60 / urgency high, the payload, and the removal of 404 and 410 subscriptions. Nothing leaves the machine; nothing is deployed.
//
//   # once: a throwaway TLS key for localhost (the libraries only talk https)
//   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -keyout key.pem -out cert.pem -days 2 \
//     -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
//   # then (Deno 2.1 is the version the hosted Edge Runtime is compatible with; also run on a current one). The libraries'
//   # node:https path trusts the local certificate through the flag on Deno 2.1 and through NODE_EXTRA_CA_CERTS on 2.9: pass both.
//   NODE_EXTRA_CA_CERTS=cert.pem deno run -A --unsafely-ignore-certificate-errors=localhost scripts/push-spike/run.ts [cert.pem key.pem]
//
// Exit code 0 only when every library passed every check.
import { approvalPayload } from '../../supabase/functions/_shared/approvalPush.ts'
import { sendToTargets, type PushSender, type PushTarget } from '../../supabase/functions/_shared/webPush.ts'
import { b64u, makeFakePush, makeTestSubscription, type TestSubscription } from '../../supabase/functions/_shared/webPushTestKit.ts'

const [certFile = 'cert.pem', keyFile = 'key.pem'] = Deno.args
const SUBJECT = 'https://fedeazzato.github.io/vigo-uy/'

// ---- the libraries, each as a PushSender ---------------------------------------------------------------------------------
interface Lib {
  name: string
  /** VAPID keys in the form the library wants, and the public key the fake checks. */
  make: () => Promise<{ publicKey: string; sender: PushSender; sizeNote?: string }>
}

const libs: Lib[] = ['4.0.0', '3.6.7'].map((version) => ({
  name: `npm:web-push@${version}`,
  make: async () => {
    const mod = await import(`npm:web-push@${version}`)
    const webPush = mod.default ?? mod
    const keys = webPush.generateVAPIDKeys() as { publicKey: string; privateKey: string }
    const sender: PushSender = async (t, body, o) => {
      const res = await webPush.sendNotification(
        { endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } },
        body,
        { vapidDetails: { subject: SUBJECT, ...keys }, TTL: o.ttl, urgency: o.urgency, topic: o.topic, timeout: o.timeoutMs },
      )
      return (res as { statusCode: number }).statusCode
    }
    return { publicKey: keys.publicKey, sender }
  },
}))

libs.push({
  name: 'npm:@block65/webcrypto-web-push@2.0.0',
  make: async () => {
    const { buildPushPayload } = await import('npm:@block65/webcrypto-web-push@2.0.0')
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
    const privateKey = (await crypto.subtle.exportKey('jwk', pair.privateKey)).d as string
    const publicKey = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
    const sender: PushSender = async (t, body, o) => {
      const request = await buildPushPayload(
        { data: body, options: { ttl: o.ttl, urgency: o.urgency, topic: o.topic } },
        { endpoint: t.endpoint, expirationTime: null, keys: { p256dh: t.p256dh, auth: t.auth } },
        { subject: SUBJECT, publicKey, privateKey },
      )
      return (await fetch(t.endpoint, { ...request, signal: AbortSignal.timeout(o.timeoutMs) })).status
    }
    return { publicKey, sender }
  },
})

// ---- the scenario ---------------------------------------------------------------------------------------------------------
type Check = [name: string, ok: boolean, detail?: unknown]

async function run(lib: Lib): Promise<{ lib: string; runtime: string; checks: Check[]; ms: Record<string, number> }> {
  const t0 = performance.now()
  const { publicKey, sender } = await lib.make()
  const importMs = Math.round(performance.now() - t0)

  // three subscriptions of one member: a live one, and two the push service says are gone (404 and 410)
  const subs: Record<string, TestSubscription> = { live: await makeTestSubscription(), gone404: await makeTestSubscription(), gone410: await makeTestSubscription() }
  const fakes = {
    live: makeFakePush(subs.live, publicKey, () => 'ok'),
    gone404: makeFakePush(subs.gone404, publicKey, () => '404'),
    gone410: makeFakePush(subs.gone410, publicKey, () => '410'),
  }
  const server = Deno.serve(
    { port: 0, hostname: '127.0.0.1', cert: Deno.readTextFileSync(certFile), key: Deno.readTextFileSync(keyFile), onListen() {} },
    (req) => fakes[new URL(req.url).pathname.split('/')[2] as keyof typeof fakes].handler(req),
  )
  const port = (server.addr as Deno.NetAddr).port
  const targets: PushTarget[] = Object.entries(subs).map(([id, s]) => ({ id, endpoint: `https://localhost:${port}/push/${id}`, p256dh: s.keys.p256dh, auth: s.keys.auth }))

  const removed: string[][] = []
  const payload = approvalPayload({ id: crypto.randomUUID(), expiresAtMs: Date.now() + 120_000 })
  const t1 = performance.now()
  const summary = await sendToTargets(targets, payload, {
    send: sender,
    removeTargets: (ids) => {
      removed.push(ids)
      return Promise.resolve()
    },
    allowEndpoint: (e) => e.startsWith(`https://localhost:${port}/push/`), // the only place this differs from the function
  })
  const sendMs = Math.round(performance.now() - t1)

  const got = fakes.live.received[0]
  const checks: Check[] = [
    ['one accepted, two removed', summary.sent === 1 && summary.gone.length === 2, summary],
    ['404 and 410 removed, the live one kept', removed.length === 1 && removed[0].sort().join() === 'gone404,gone410', removed],
    ['request is a POST with TTL 60', got?.method === 'POST' && got.ttl === '60', got && { method: got.method, ttl: got.ttl }],
    ['urgency high', got?.urgency === 'high', got?.urgency],
    ['Content-Encoding aes128gcm (RFC 8291)', got?.contentEncoding === 'aes128gcm', got?.contentEncoding],
    ['body fits one push (<= 4096 bytes)', (got?.bodyLength ?? 9999) <= 4096, got?.bodyLength],
    ['the fake decrypts it with the subscription keys', got?.plaintext === payload, got?.decryptError],
    ['VAPID JWT valid (ES256, aud, exp <= 24 h, https subject)', got?.vapid.ok === true, got?.vapid.problems],
  ]
  await server.shutdown()
  return { lib: lib.name, runtime: `deno ${Deno.version.deno}`, checks, ms: { importMs, sendThreeMs: sendMs } }
}

let failed = false
for (const lib of libs) {
  try {
    const r = await run(lib)
    if (r.checks.some(([, ok]) => !ok)) failed = true
    console.log(JSON.stringify({ ...r, checks: r.checks.map(([name, ok, detail]) => (ok ? `ok   ${name}` : `FAIL ${name}: ${JSON.stringify(detail)}`)) }, null, 2))
  } catch (e) {
    failed = true
    console.log(JSON.stringify({ lib: lib.name, error: String(e) }, null, 2))
  }
}
Deno.exit(failed ? 1 : 0)
