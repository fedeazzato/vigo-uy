// End-to-end check of Web Push through a REAL push service, with no deploy (specs/car-pin-approval-push.md §1, issue #152):
//
//   1. a local page (http://127.0.0.1, a secure context) registers a minimal service worker in a real, installed browser and
//      subscribes with a THROWAWAY VAPID key pair made here (never stored);
//   2. send-real.ts (Deno, the Edge Runtime's language) sends an approval push with each library to the endpoint the browser got
//      (Chrome: fcm.googleapis.com; Edge: *.notify.windows.com), through `vapidConfig` and `sendToTargets` with the real allow-list;
//   3. the service worker receives it, shows the notification and posts the decrypted text to the page, which is compared with what
//      was sent;
//   4. the page unsubscribes, and sends are repeated for up to 30 s until one comes back `404` or `410` (the subscription is removed).
//
// What leaves the machine: one subscription request from the browser to its vendor's push service, and a few encrypted pushes to
// it. The VAPID subject is a neutral https URL (example.com), so the request names neither the project nor a person.
//
//   # once, in a scratch folder (not a dependency of the repository):
//   npm i playwright-core@1.56.1 deno@2.1.10
//   # then, from the repository root (BROWSER: chrome | msedge; HEADED=1 shows the window):
//   PLAYWRIGHT_CORE=<scratch>/node_modules/playwright-core DENO=<scratch>/node_modules/.bin/deno \
//     node scripts/push-spike/real-browser.mjs chrome
//
// PUSH_TIMEOUT_MS raises the 5 s send timeout (a slow first connection, see the spec). PUSH_DEBUG=1 prints the push service's error text.
//
// Exit code 0 only when every library's push arrived intact. Whether the send after the unsubscribe came back gone is reported
// (`goneReported`), not required: it depends on the push service.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const channel = process.argv[2] ?? 'chrome'
const SUBJECT = 'https://example.com/'
const LIBS = ['npm:@block65/webcrypto-web-push@2.0.0', 'npm:web-push@3.6.7', 'npm:web-push@4.0.0']
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_CORE ?? 'playwright-core', 'index.mjs')).href)
const DENO = process.env.DENO ?? 'deno'

const b64u = (buf) => Buffer.from(buf).toString('base64url')
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
const vapid = {
  VAPID_SUBJECT: SUBJECT,
  VAPID_PUBLIC_KEY: b64u(await crypto.subtle.exportKey('raw', pair.publicKey)),
  VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', pair.privateKey)).d,
}

// ---- the page and the worker --------------------------------------------------------------------------------------------
const SW = `
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (event) => {
  const text = event.data ? event.data.text() : null
  event.waitUntil(Promise.all([
    self.registration.showNotification('El auto pide confirmar', { body: 'Prueba local', tag: 'spike' }),
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => cs.forEach((c) => c.postMessage({ text, at: Date.now() }))),
  ]))
})`
const PAGE = `<!doctype html><meta charset="utf-8"><title>push spike</title><script>
window.pushes = []
navigator.serviceWorker.addEventListener('message', (e) => window.pushes.push(e.data))
</script>`
const server = createServer((req, res) => {
  if (req.url === '/sw.js') res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(SW)
  else res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const profile = mkdtempSync(join(tmpdir(), 'push-spike-'))
const context = await chromium.launchPersistentContext(profile, { channel, headless: process.env.HEADED !== '1' })
const result = { browser: channel, version: context.browser()?.version() ?? null, sends: [], unsubscribed: null }
let failed = false
try {
  await context.grantPermissions(['notifications'], { origin })
  const page = await context.newPage()
  await page.goto(origin)
  const sub = await page.evaluate(async (key) => {
    const reg = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/'))
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(raw, (c) => c.charCodeAt(0)) })
    return s.toJSON()
  }, vapid.VAPID_PUBLIC_KEY)
  result.endpointHost = new URL(sub.endpoint).hostname // the host only: the full endpoint is a capability URL
  // PUSH_SETTLE_MS: wait before the first send. A brand-new Chrome subscription sometimes answers 410 to a send made at once (spec §1)
  const settleMs = Number(process.env.PUSH_SETTLE_MS ?? 0)
  if (settleMs > 0) await new Promise((res) => setTimeout(res, settleMs))
  result.settleMs = settleMs

  const send = (lib) => {
    const r = spawnSync(DENO, ['run', '-A', '--config', 'scripts/push-spike/deno.json', 'scripts/push-spike/send-real.ts', lib], {
      env: { ...process.env, ...vapid, PUSH_SUBSCRIPTION: JSON.stringify(sub) },
      encoding: 'utf8',
      shell: process.platform === 'win32',
    })
    const line = r.stdout.trim().split('\n').pop()
    for (const l of r.stderr.split(/\r?\n/)) if (process.env.PUSH_DEBUG && l.startsWith('push service said')) console.error(l)
    if (r.status !== 0 || !line?.startsWith('{')) throw new Error(`send-real.ts failed: ${r.stderr.slice(-800)}`)
    return JSON.parse(line)
  }

  for (const lib of LIBS) {
    const t0 = Date.now()
    const sent = send(lib)
    const got = await page
      .waitForFunction((p) => window.pushes.find((m) => m.text === p), sent.payload, { timeout: 30_000 })
      .then((h) => h.jsonValue())
      .catch(() => null)
    const ok = sent.status === 201 && got !== null
    if (!ok) failed = true
    result.sends.push({ lib, runtime: sent.runtime, status: sent.status, sendMs: sent.ms, arrivedIntact: got !== null, arrivedMsAfterStart: got ? got.at - t0 : null, ok })
  }

  // after unsubscribing, the push service must say the subscription is gone (it can take a moment to propagate)
  await page.evaluate(async () => (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe())
  for (let i = 0; i < 6; i++) {
    const r = send(LIBS[0])
    result.unsubscribed = { status: r.status, summary: r.summary, removed: r.removed, attempt: i + 1 }
    if (r.removed.length === 1) break
    await new Promise((res) => setTimeout(res, 5000))
  }
  // reported, not required: Microsoft's service kept answering 201 after the unsubscribe (spec §1, «Real push services»)
  result.unsubscribed.goneReported = result.unsubscribed.removed.length === 1
} catch (e) {
  failed = true
  result.error = String(e)
} finally {
  await context.close()
  server.close()
  rmSync(profile, { recursive: true, force: true })
}
console.log(JSON.stringify(result, null, 2))
process.exit(failed ? 1 : 0)
