# Confirm an action on the car from your phone: Web Push (spike result and design)

**Status:** research spike, 2026-12-05, issue #152 (companion: the private car repository's issue #646); **real push services
reached on 2026-12-19** (§1 «Real push services»). **Nothing is deployed:** no migration applied, no Edge Function deployed, no
secret created, no service worker change. What exists: a tested sender wrapper, a tested notification-content helper, a fake push
service for tests, a Deno runner against that fake (`scripts/push-spike/run.ts`) and an end-to-end run through the real push
services of Google and Microsoft (`scripts/push-spike/real-browser.mjs`). The tables, functions and screens below are a **design**.

Evidence tags as in `CLAUDE.md`, plus `[spike]` = observed in the local run of this spike on 2026-12-05 (`scripts/push-spike/run.ts`,
Deno 1.46.3, 2.1.10 and 2.9.6, a local fake push service), and `[real]` = observed on 2026-12-19 through a real push service, from a
laptop, with throwaway keys (`real-browser.mjs`, details in §1). The first run was re-done from scratch the same day by a second pass,
which also re-read the sources below (what changed is in «Second pass» at the end; the 2026-12-19 pass is «Third pass»).

## Context

Some actions on the car ask for the owner's PIN, typed on the car's screen where a passenger can watch it. The lead wants, instead,
to **confirm on the phone**, the way an authenticator app does: the car asks, the phone gets a notification, the owner opens
WikiVigo, **types the 2-digit number shown on the car** and taps «Aprobar». The project rule is **no running cost and no paid
service**; the site is a static PWA on GitHub Pages and its server side is Supabase (free plan).

The one claim that was `[unverified]`: *can a Supabase Edge Function (Deno) send a Web Push with no paid service?*

## 1. Verdict: works, with caveats

A Web Push is an HTTPS `POST` of an encrypted body to the endpoint the browser handed out (RFC 8030), signed with a VAPID key
(RFC 8292), encrypted with `aes128gcm` (RFC 8291). The push services (Google, Mozilla, Apple, Microsoft) are free and need no
account; the only thing we own is a self-made key pair. `[doc]` Chrome: with VAPID «you no longer need a Firebase project, a
`gcm_sender_id`» ([web push interoperability, Chrome for Developers](https://developer.chrome.com/blog/web-push-interop-wins)).
Apple: «You don't need to join the Apple Developer Program to send web push notifications»
([Apple documentation](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)).

### What was run

The same scenario for each library (`scripts/push-spike/run.ts`): three subscriptions of one member (one live, one the fake answers
`404` for, one `410`), a payload from `approvalPayload`, sent through `sendToTargets`. The fake endpoint
(`supabase/functions/_shared/webPushTestKit.ts`) **decrypts the body with the subscription's private key and verifies the VAPID JWT**,
and the checks are: one accepted and two removed, `TTL: 60`, `Urgency: high`, `Content-Encoding: aes128gcm`, body ≤ 4096 bytes, the
decrypted text equals what was sent, VAPID token valid (ES256, `aud` = the endpoint's origin, `exp` ≤ 24 h, https `sub`). The
fake's decryption is itself tested against the RFC 8291 section 5 example (`webPushTestKit.test.ts`), so it is not circular.

| Library (exact version) | Licence | What it is | Deno 1.46.3 | Deno 2.1.10 | Deno 2.9.6 |
|---|---|---|---|---|---|
| `npm:web-push@4.0.0` (2026-11-06) | MPL-2.0 | the library the lead used elsewhere; ESM since 4.0.0; `node:https`, `node:crypto`; 16 packages, 452 KB | **8/8** `[spike]` | **8/8** `[spike]` | **8/8** `[spike]` |
| `npm:web-push@3.6.7` (2024-01-16) | MPL-2.0 | the same, last 3.x; 16 packages, 498 KB | **8/8** `[spike]` | **8/8** `[spike]` | **8/8** `[spike]` |
| `npm:@block65/webcrypto-web-push@2.0.0` (2026-09-03) | MIT | WebCrypto + `fetch` only, `aes128gcm` + `vapid` scheme, constant 4096-byte padding; 2 packages, 47 KB | **8/8** `[spike]` | **8/8** `[spike]` | **8/8** `[spike]` |
| `npm:@pushforge/builder@2.0.5` (2026-04-23) | MIT | WebCrypto only, builds the request, we `fetch` it | **fails RFC 8291:** it sent `Content-Encoding: aesgcm` (the superseded draft encoding) `[spike]` (`scripts/push-spike/pushforge.ts`) | same | same |

`@pushforge/builder` is **out**: its body is not RFC 8291 (its README documents no way to choose the encoding `[doc]`; `scripts/push-spike/pushforge.ts` prints the header and fails). The `@block65` README says the old `aesgcm` encoding is one «Apple does
not accept» `[doc]` (secondary source; Apple's own page names no encoding). Other WebCrypto-only packages exist (a web search on
2026-12-05 turned up `web-push-neo`, `@negrel/webpush` on JSR and `webpush-webcrypto`): **not tested**, nothing known against them
`[unverified]`. A last option, an own implementation on WebCrypto, was **not needed** (about 80 lines for the encryption plus the JWT; the test kit already holds the other half).

Package ages: every version above is more than two weeks old on 2026-12-05 (the newest, `web-push@4.0.0`, is 29 days).

### Recommendation (the lead decides)

**`npm:@block65/webcrypto-web-push@2.0.0`**, pinned exactly, with `npm:web-push@3.6.7` as the verified fallback. Why, honestly:

- Both pass every check, so this is a risk choice, not a capability one. `[spike]`
- The `@block65` path is `fetch` + WebCrypto: the same primitives the repository already runs in Edge Functions
  (`supabase/functions/_shared/diagIssues.ts` signs an RS256 JWT with WebCrypto and calls `fetch`) `[code]`. `web-push` goes through
  the `node:https` / `node:crypto` compatibility layer, which **behaved differently between the two Deno versions in this very
  spike** (trusting the local test certificate worked through one setting on 2.1 and another on 2.9) `[spike]`, and the hosted runtime
  is only «Deno 2.1 compatible» `[doc]` ([Supabase changelog](https://supabase.com/changelog/37941-all-regions-now-run-deno-2-1-compatible-release);
  the same changelog mentions a fallback to Deno 1.45, and Supabase's Deno 2 guide called Deno 2 alpha when read, so **which Deno the
  hosted default runs today is not settled** `[unverified]`). That is why the runner was also run on **Deno 1.46.3**, a 1.x line:
  all three libraries pass there too `[spike]`.
- Through the real push services (2026-12-19) both kinds delivered, but `web-push`'s `node:https` took 21 s for its first connection on
  Deno 2.1.10 over a network without IPv6, past the 5 s send timeout; `@block65`'s `fetch` took about 1 s `[real]` (§1 «Real push
  services»).
- 47 KB against 452 KB; one tiny dependency against sixteen.
- Cost of that choice: a small package from a small project. Examined on 2026-12-05 `[doc]`: first published 2023-04, ten releases
  (the last, 2.0.0, on 2026-09-03), two npm maintainers (one person, one the organization's bot), repository
  `block65/webcrypto-web-push` with 49 stars and one open issue, last push 2026-10-21; **the 2.0.0 package carries an npm provenance
  attestation** (SLSA), a `LICENSE.md` (MIT), 29 files and 17 KB unpacked, one runtime dependency (`uint8array-extras`). Its source was
  not audited line by line `[unverified]`; the 8 checks above are the evidence that it produces a valid RFC 8291 message. The risk is bounded: **the push carries no secret and approves nothing** (section 6), so a forged or broken push
  cannot approve an action, and the code is 17 KB and readable. `web-push` is the better-known project (the `web-push-libs` organization,
  3,584 stars, last push 2026-11-23, 45 open issues; its npm maintainer works at Mozilla).
- Switching is one adapter of about ten lines (`PushSender` in `webPush.ts`), and `run.ts` checks both with the same assertions.

### Real push services (2026-12-19)

`scripts/push-spike/real-browser.mjs` closes the «no real push service» gap **without deploying anything**: a page on
`http://127.0.0.1` (a secure context) registers a minimal service worker in the **installed** browser (driven by `playwright-core`),
subscribes with a **throwaway** VAPID key pair made for that run, and `send-real.ts` (Deno) sends one approval push per library through
`vapidConfig` and `sendToTargets` **with the real endpoint allow-list**; the worker shows the notification and posts the decrypted text
back, which must equal what was sent; then the page unsubscribes and sends are repeated for up to 30 s. The VAPID subject of these runs
is `https://example.com/`, so no request names the project or a person. Run on Windows 11 from a home connection without working IPv6.

| Browser → push service | Deno | `@block65@2.0.0` | `web-push@3.6.7` | `web-push@4.0.0` | After unsubscribe |
|---|---|---|---|---|---|
| Chrome 159 → `fcm.googleapis.com` | 2.9.6 | **201, arrived intact** (6 of 6 runs with a 5 s wait after subscribing) | 201, arrived | 201, arrived | `410` within 0 to 10 s, removed `[real]` |
| Chrome 159 → `fcm.googleapis.com` | 2.1.10 | 201, arrived, about 1 s | **timed out at 5 s**; with a 40 s timeout: 201, arrived after about 21 s | same as 3.6.7 | `410`, removed `[real]` |
| Edge 159 → `*.notify.windows.com` | 2.9.6 | 201, arrived | 201, arrived | 201, arrived | **still `201` after 30 s** (2 of 2 runs) `[real]` |
| Headless Chrome | 2.1.10 | `410` at once (headless Chrome does not register with FCM: use a visible window) | timed out | timed out | — |

What this shows, and what it changes:

- **The messages our code builds are accepted and decrypted by real push services**, Google's and Microsoft's, for all three libraries.
  `[real]` This is no longer only the fake's word. Apple (`web.push.apple.com`) and Mozilla were **not** reached: no Mac, no iPhone and
  no Firefox on this machine `[unverified]`.
- **A brand-new subscription can answer `410` once.** Without the 5 s wait, the first send to a just-made Chrome subscription came back
  `410` in 2 of 4 runs, and the next sends to the same subscription were `201` and arrived `[real]`. With the rule «remove on
  `404`/`410`» that would delete a working subscription right after the owner turned notifications on (for example with a «Probar el
  aviso» button). **Change made:** `sendToTargets` keeps a subscription younger than `GONE_GRACE_MS` (2 minutes) on a gone answer and
  counts it as not reached (`createdAtMs` on `PushTarget`, tested). Whether a phone does the same is `[unverified]` (the runs used a fresh
  browser profile, the worst case).
- **Microsoft does not report an unsubscribed endpoint as gone**, at least not within 30 s `[real]`; Google did within 10 s. So
  `404`/`410` cannot be the only cleanup: the page removes its own row when the owner turns notifications off
  (`remove_push_subscription`, already in §3), and rows the page has not confirmed for a long time are pruned (`last_seen_at`, §4,
  open question 6).
- **Why `web-push` timed out on Deno 2.1.10:** this network has no working IPv6 (`curl -6` to FCM: no answer in 8 s; `curl -4`: 0.2 s),
  and Deno 2.1.10's `node:https`, which `web-push` uses, took **21 s** for its first connection to FCM, then under 1 s; `fetch` in
  the same process took about 1 s the first time `[real]`. `[inferred]` `node:https` there waits for IPv6 to fail before trying IPv4,
  where `fetch` tries both; Deno 2.9.6 did not show it. Whether the hosted runtime has working IPv6 is `[unverified]`. It is one more
  reason for the `fetch`-based library: with the 5 s send timeout, `web-push` would have reported «unreachable» for every push here.

**Not verified, and it matters:** none of this ran **inside the hosted Edge Runtime** (the Supabase CLI's local runtime needs Docker,
which is not installed here), Apple's and Mozilla's push services were not reached, and no phone received a push. Before shipping, run
the same checks once in a staging function and send one real push to an Android phone and to an iPhone with the app on the Home
Screen (an owner OK is needed to deploy).

### Size, cold start, free-tier limits

Read from the Supabase documentation on **2026-12-05** (read again, page by page, in a second pass the same day) ([limits](https://supabase.com/docs/guides/functions/limits),
[pricing](https://supabase.com/docs/guides/functions/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase))
`[doc]`:

| Limit (Free plan) | Value | This feature |
|---|---|---|
| Invocations | 500,000 a month included; no overage rate is listed for Free (what happens at the quota is **not stated** on those pages `[unverified]`) | the push is sent from the `car-device` call the car already makes: no new invocation per approval. The phone's calls (subscribe, read, answer) are database functions, not Edge invocations. The car's existing 10 s orders poll is the real consumer: about 260,000 a month if a car polls non-stop `[inferred]` |
| Wall clock | 150 s (400 s paid); idle timeout 150 s | a push send takes tens of milliseconds to a second |
| CPU time | 2 s, «the amount of actual time spent on the CPU per worker», async I/O excluded | encrypting one message is single-digit milliseconds of CPU `[spike]`, estimated from the local runs: three sends to the fake, TLS included, took 32 to 66 ms with `web-push` and 38 to 344 ms with
`@block65` (the slow figure is the first send in the process, the first WebCrypto key operations) |
| Memory | 256 MB | one send: heap about 10 MB, process about 63 MB on the laptop (Deno, includes the fake server) `[spike]` |
| Function size | 20 MB (CLI bundle), 5 MB (server-side bundle) | 0.05 MB (`@block65`) to 0.5 MB (`web-push`) |
| Functions per project | 100 | none added if the send lives in `car-device` |
| Secrets | up to 100, 48 KiB each, names not starting `SUPABASE_` | three: `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` |
| Outbound | ports 25 and 587 blocked; no request quota listed | Web Push uses 443 |

Cold start: **the limits and pricing pages state no cold-start figure** `[doc]`. Importing the library and setting up took **20 to 100 ms on the laptop** with a warm npm cache (`web-push`) and about
7 ms for `@block65` `[spike]`. That is not the hosted figure (a cold isolate also downloads and loads the bundle); it is evidence that
the library is not heavy, not a measurement of production. Estimates are estimates.

## 2. The VAPID contact

`sub` is the application server's contact URI: RFC 8292 section 2.1 says it «SHOULD include a contact URI for the application server
as either a `mailto:` (email) or an `https:` URI» `[doc]`, and Apple rejects a token whose «subject claim isn't a URL or `mailto:`»
`[doc]` (Apple documentation above). **Decision for this project: the site URL, `https://fedeazzato.github.io/vigo-uy/`, never a
person's e-mail address** (the contact travels in every request to the push service). It is a function secret
(`VAPID_SUBJECT`), not hard-coded, so a custom domain later changes one value. `vapidConfig()` accepts only an `https` URL and
refuses `mailto:`, `localhost`, a bare IP, credentials in the URL (tested). The subject is not tied to subscriptions; the **key pair**
is (below).

The key pair is generated once, locally (for example with `web-push generate-vapid-keys`, or WebCrypto, 32-byte `d` and 65-byte
public point, both base64url). The private key is only an Edge Function secret; the public key is public by nature and goes into the
site build as `VITE_VAPID_PUBLIC_KEY`. **Rotating the pair invalidates every subscription** (Apple answers `403` with
`VapidPkHashMismatch` `[doc]`): the page compares the stored key with the current one on each open and re-subscribes silently.

## 3. The service worker: what must change

**Today** `[code]` (`vite.config.ts`, and the built `dist/sw.js` on 2026-12-04): `vite-plugin-pwa` `generateSW` with
`registerType: 'autoUpdate'`. The generated worker does exactly this: `skipWaiting()` + `clientsClaim()`; `precacheAndRoute` of every
built asset (`globPatterns` `**/*.{js,css,html,svg,png,jpg,jpeg,ico,woff2}`, `globIgnores` `**/installer/**`);
`cleanupOutdatedCaches()`; a `NavigationRoute` to `index.html` with `denylist: [/\/legal\//]`; a `NetworkOnly` route for
`GET https://*.supabase.co/*`. The page registers it itself (`src/main.tsx` → `startPwaUpdates(registerSW)`, `src/lib/pwaUpdate.ts`),
never through the plugin's script. There is **no `push` handler**, so today a push would arrive and show nothing.

Two ways to add one:

| | A. `injectManifest` (own `src/sw.ts`) | B. `importScripts` (stay on `generateSW`) |
|---|---|---|
| Change | `strategies: 'injectManifest'`, `srcDir: 'src'`, `filename: 'sw.ts'`; the worker is ours, the plugin only injects the precache list | `workbox: { importScripts: ['push-handler.js'] }` and a plain `public/push-handler.js` |
| Update flow | **same behavior, written by hand:** `self.skipWaiting()`, `clientsClaim()`, `cleanupOutdatedCaches()`, `precacheAndRoute(self.__WB_MANIFEST)`, the `NavigationRoute` with the same denylist, the same `NetworkOnly` rule. `registerType: 'autoUpdate'` needs the worker to do the first two itself ([vite-pwa guide, read 2026-12-05](https://vite-pwa-org.netlify.app/guide/inject-manifest.html)) `[doc]`. `pwaUpdate.ts`, `reloadGuard.ts` and `UpdateCard` are untouched | the generated worker is unchanged byte for byte except one `importScripts` line, so the update flow is the most certain here |
| Handler code | TypeScript, type-checked, **imports the tested helper** (`approvalPush.ts`) | plain JavaScript, not type-checked, **cannot import the helper** without a second copy or a build step |
| New dependencies | `workbox-precaching`, `workbox-routing`, `workbox-core`, `workbox-strategies` as dev dependencies (they are already in the tree through the plugin) | none |
| Risk | a mistake in the hand-written equivalent changes caching or updating for **every installed copy** | an imported script is not hashed into the precache; browsers re-check imported scripts during an update `[inferred]` (the service-worker update algorithm), but their HTTP cache may serve a stale one for a while (`updateViaCache: 'imports'` is the default) `[unverified]` |

**Recommendation: A.** One tested source of truth for what a push says, a typed handler, and the update flow is rebuilt from an
exact list of what `generateSW` does today (the list above). Guard it: after building, compare the new `dist/sw.js` with the
current one for those six behaviors (a script or a test over the build output), and keep **B** as the fallback if any differs. In
both options the manifest `id` (`/vigo-uy/`) stays as it is (`specs/pwa-updates.md`).

### The handler (design, not added)

```ts
// src/sw.ts (injectManifest). Imports: workbox-*, and parseApprovalPush / approvalNotification from
// supabase/functions/_shared/approvalPush (src/lib/cities.ts already imports from that folder).
self.addEventListener('push', (event) => {
  let push = null
  try { push = parseApprovalPush(event.data?.json()) } catch { /* unreadable: the generic notice below */ }
  const n = approvalNotification(push, Date.now(), self.registration.scope)
  // EVERY push must show a notification. Safari: «If you don't, Safari revokes the push notification permission for your site» [doc, Apple].
  event.waitUntil(Promise.all([
    self.registration.showNotification(n.title, { ...n.options, icon: 'pwa-192x192.png' }),
    // an open page shows the approval prompt at once; the notification stays either way
    self.clients.matchAll({ type: 'window' }).then((cs) => cs.forEach((c) => c.postMessage({ type: 'car-approval', id: push?.id ?? null }))),
  ]))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = String((event.notification.data as { url?: string }).url ?? '')
  if (!url.startsWith(self.registration.scope)) return          // never open an address the push chose
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (cs) => {
    const open = cs.find((c) => c.url.startsWith(self.registration.scope))
    if (open) { await open.focus(); return open.navigate(url) }
    return self.clients.openWindow(url)
  }))
})
// pushsubscriptionchange (Firefox): the page re-subscribes on its next open too, see 4.
```

- The route in the notification comes from the worker's own scope and the request id, **never from the push** (`approvalUrl`).
- The reference worker used as a model calls `event.data.json()` without a guard and opens a URL taken from the payload; neither is
  carried over.
- A push that arrives after the request expired still shows a notice («El pedido del auto venció»), with the same `tag`, so it
  replaces the live one and nothing is left asking.
- Subscribing happens **in a tap** («Avisarme en este teléfono»): iOS only shows the permission prompt for a gesture, and only for a
  site added to the Home Screen `[doc]` (section 5). The page asks `Notification.requestPermission()` and `pushManager.subscribe({
  userVisibleOnly: true, applicationServerKey })` from that handler, then calls `register_push_subscription` (section 4). Unsubscribing
  does `pushManager.getSubscription().unsubscribe()` and `remove_push_subscription`.
- The content (`approvalPush.ts`, tested): `{ v: 1, kind: 'car-approval', id, exp }`, 100 to 150 bytes. Title «El auto pide confirmar», body «Abrí
  WikiVigo para aprobar o rechazar.» No action name, no vehicle, no place, and **not the number**.

## 4. The subscription table (design as SQL, NOT added to `supabase/migrations`)

Same pattern as guest mode (`0085_car_guest_mode.sql`): RLS on, **no grants and no policies** for `anon` / `authenticated`;
everything goes through `security definer` functions that check the caller. The Edge Function reads with the service role (which
bypasses RLS) only the subscriptions of the member being asked.

```sql
create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users on delete cascade,
  -- the push service's address for this browser: a capability URL, never logged, never returned to any client
  endpoint    text not null unique
              check (length(endpoint) <= 2048 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'),
  p256dh      text not null check (length(p256dh) = 87),       -- 65 bytes, base64url without padding
  auth        text not null check (length(auth) between 22 and 24), -- 16 bytes
  -- which VAPID public key this subscription was made with: after a key rotation these are re-registered
  key_hash    text not null check (length(key_hash) = 43),     -- base64url of sha256(applicationServerKey)
  created_at  timestamptz not null default now(),          -- also the GONE_GRACE_MS clock (createdAtMs of PushTarget)
  -- the last time the page on this browser confirmed the row (push_subscription_status on open): Microsoft's service keeps
  -- accepting an unsubscribed endpoint, so rows not seen for a long time are pruned (how long: open question 6)
  last_seen_at timestamptz not null default now(),
  last_ok_at  timestamptz,
  last_error  text         check (last_error in ('rejected','throttled','unreachable'))
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;

-- Called by the page after subscribing. The same browser signed in as someone else takes the row over (one endpoint, one owner).
-- At most 10 per user (the oldest goes). Returns {"ok":true} or {"error": not_signed_in | bad_request}.
create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_key_hash text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$ ... $$;

create or replace function public.remove_push_subscription(p_endpoint text)    -- only the owner's own row
returns jsonb language plpgsql volatile security definer set search_path = public as $$ ... $$;

-- «Is this phone subscribed with the current key?»: the endpoint is passed in, nothing else is returned.
create or replace function public.push_subscription_status(p_endpoint text, p_key_hash text) returns jsonb ...
```

- The `endpoint` check is **a security control, not tidiness**: the function POSTs to whatever is in this column, so without an
  allow-list any signed-in person could aim it at an internal address (server-side request forgery). `isAllowedPushEndpoint()` repeats
  it in code (tested). `[inferred]` The host list comes from the endpoints browsers hand out today; check it again before shipping.
- Dead subscriptions are removed only on `404` and `410` (RFC 8030: gone), and **never in the first 2 minutes of a row**
  (`GONE_GRACE_MS`: a new Chrome subscription answered `410` once, §1 «Real push services»). The function passes `created_at` as
  `createdAtMs`. `401`/`403` mean *our* token is wrong or the key changed;
  deleting on those would let one bug wipe every subscription. They are counted (`last_error`) and logged by id.
- `delete cascade` from `auth.users`, plus removal when a member leaves the family (the push is addressed by member, the role is
  checked again when answering, so a leftover row asks nobody for anything).
- Nothing about the browser or the person is stored (no user agent, no name, no place).

## 5. Platform support (sources read on 2026-12-05)

| Platform | Support | Source |
|---|---|---|
| **iPhone / iPad** | Web Push from **iOS/iPadOS 16.4**, **only for a site added to the Home Screen** (the manifest, `display: standalone`, is already there); the permission prompt must follow a tap; **every push must show a notification** or Safari revokes the permission; endpoint host `*.push.apple.com`; works with the **Focus** modes; no Apple Developer account needed | [Apple docs](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers) `[doc]`; [WebKit blog, 2023-02-16](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) `[doc]` |
| **Android** | Chrome (and Chromium browsers): endpoints on `fcm.googleapis.com`, no Firebase project with VAPID. Firefox for Android: Mozilla's push service `[unverified]` here | [Chrome for Developers](https://developer.chrome.com/blog/web-push-interop-wins) `[doc]` (a 2016-era post: still the only source read; not rechecked for changes) |
| **Desktop** | Chrome, Edge, Firefox; Safari 16 on macOS 13 or later | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Push_API), [caniuse](https://caniuse.com/push-api) `[doc]` (its Android version numbers disagree between snapshots; not relied on) |
| **iOS 26** (rechecked 2026-12-19) | no change to push itself found; a site added to the Home Screen now **opens as a web app by default** («Open as Web App» on), which removes one way an owner could add it wrongly. Removing the icon deletes the web app's data **and its push subscription**; a «No permitir» answer is not asked again | [heise, iOS 26 web app behaviour](https://heise.de/-10749652), [OneSignal, web push for iOS](https://documentation.onesignal.com/docs/web-push-for-ios) `[doc]` (secondary sources; Apple's page states the Home Screen and tap rules, §5 row 1) |
| **Declarative Web Push** (iOS 18.4) | a way to show a notification with no service worker; **not needed**: we use a normal service worker | [WebKit](https://webkit.org/?p=16535) `[doc]`, not read in full |

- The phone must be **online** to receive anything; a push waits at the push service up to its TTL. With `TTL: 60` an approval
  that arrives late is dropped by the service itself `[doc]` (Apple: the TTL is «the number of seconds before your message
  expires»). Whether a given Android phone delivers a `high`-urgency push promptly in Doze, and how fast iOS delivers to a locked
  phone, are **not measured** `[unverified]`.
- Owners of iPhones need the app on the Home Screen first. That is a real step for a non-technical owner: the page needs one clear,
  short instruction (Spanish copy to be written with the UI, issue to open then).
- The approval must still work **without** the push: the phone can open WikiVigo and find the pending request by itself (section 6,
  `get_my_car_approval`), and the car says what to do if no phone could be notified.

## 6. The approval protocol (design)

Tables and functions follow guest mode (`car_guest_requests`, `set_car_guest_mode`): one pending request per vehicle, the role
checked in the database, no client grants.

```sql
create table public.car_approval_requests (
  id          uuid primary key default gen_random_uuid(),
  vehicle_id  uuid not null references public.vehicles on delete cascade,
  member_id   uuid not null references auth.users on delete cascade,   -- the person asked
  purpose     text not null check (purpose ~ '^[a-z_]{1,32}$'),         -- what the car wants confirmed: a code, no text, no values
  number      smallint not null check (number between 10 and 99),       -- shown on the car; NO function returns it to a phone
  state       text not null default 'pending'
              check (state in ('pending','approved','denied','failed','expired','cancelled','superseded','consumed')),
  attempts    smallint not null default 0,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '2 minutes',
  answered_at timestamptz
);
create unique index car_approval_one_pending_idx on public.car_approval_requests (vehicle_id) where state = 'pending';
alter table public.car_approval_requests enable row level security;
revoke all on public.car_approval_requests from public, anon, authenticated;
```

1. **The car asks** (`car-device`, a signed call like the others, a new action `approval_request`): `purpose` and which member.
   `car_approval_create(p_device, p_purpose, p_member)`, internal (service role only): the vehicle comes from the paired device
   (never from the body); **the member must belong to that vehicle and be its creator or have `car_role = 'control'`** (as
   `can_control_car`); a pending request is `superseded`; at most **6 requests per vehicle per 10 minutes**; the number is a 2-digit
   random value from `gen_random_bytes`; `expires_at` is 2 minutes. It returns `{id, number, expires_at}` **to the car only**.
2. **The push**: the same Edge invocation reads that member's subscriptions (service role), calls
   `sendToTargets(…, approvalPayload({id, expiresAtMs}))` with `TTL 60`, urgency `high`, removes the `404`/`410` ones, and answers the
   car `push: 'sent' | 'none'` (no subscriptions, or none accepted) so the car can say «Abrí WikiVigo en tu teléfono».
3. **The phone**: the notification opens `#/mi-vigo/aprobar/<id>`. `get_my_car_approval()` (signed in) returns the caller's own
   pending request `{id, purpose, expires_at, attempts_left}`, **never the number**. The person types the two digits and taps
   «Aprobar», or taps «Rechazar» (no number needed). `answer_car_approval(p_id, p_number, p_approve)` checks, in the database:
   `auth.uid() = member_id`; the request is pending and unexpired; **`can_control_car(vehicle)` still holds** (a member whose role was
   lowered meanwhile cannot approve); a wrong number adds an attempt, and the **third** wrong one makes the request `failed`.
4. **The car learns** it on its existing orders poll (as `guest` rides it, `specs/guest-mode.md` R2), as `approval: {id, state}`.
   `approved` is **consumed once** (`consumed`): a replay of the id does nothing. `denied`, `failed` and `expired` each end it.
   The car counts down on its own clock but trusts the server's state.
5. **Expiry** is lazy, like `car_guest_expire`: any read or poll first marks an unexpired-in-time-but-past request `expired`; no
   job runs.

Why it holds:

| Threat | Answer |
|---|---|
| Someone near the car taps «Aprobar» without looking (push-bombing / tap fatigue) | the approver must **type the number shown on the car**: the push and the page never show it; a blind guess is 1 in 90 per try and 3 tries end the request (about 3 % at best) |
| A forged or replayed push | the push approves nothing: approval is a signed-in database call; the id is single-use; the notification's page comes from our own scope |
| A removed or demoted member approves | the role is checked in the database at answer time, not at notify time |
| Two cars or two requests mixed up | one pending per vehicle; a new one supersedes; the id and the member are checked |
| A stolen, unlocked phone with a WikiVigo session | **counts as the PIN known** (the car design states this); not an anti-theft feature |
| The notification on a lock screen | says only «El auto pide confirmar» |

### Open questions for the lead

1. **Library** (section 1): `@block65/webcrypto-web-push@2.0.0` (recommended) or `web-push@3.6.7` (the known one)?
2. **Service worker** (section 3): option A (recommended) or B?
3. **How fast the car notices the answer:** the existing 10 s poll (adds up to 10 s after a tap), or a faster poll only while a
   request is open (about 2 s for at most 2 minutes, so no always-on cost)? Default if unanswered: the existing poll.
4. **Number of digits:** 2 (as asked) gives the 3 % blind-guess figure above; 3 digits would make it 0.3 % at the cost of a longer
   entry. Default if unanswered: 2.
5. **Where the send lives:** inside `car-device` (recommended: no new function, no extra invocation) or a function of its own.
6. **Pruning rows nobody confirms** (§4 `last_seen_at`): Microsoft's push service keeps accepting a dead endpoint, so a row is
   pruned when its page has not opened WikiVigo on that browser for **N days**. Recommended N = 90 (an owner who has not opened the
   site in three months gets no approval pushes until they open it once, which re-registers silently). Default if unanswered: 90.
7. **What needs your OK next, in order** (nothing of it is done): (a) deploy a **staging** Edge Function that runs `send-real.ts`'s
   send with the chosen library and secrets for a throwaway key pair, to prove the hosted runtime (one deploy, removed afterwards);
   (b) the service worker change (§3) on the live site, so a phone can subscribe; (c) the migration of §4 and §6 and the three
   VAPID secrets; (d) one push to an Android phone and one to an iPhone on the Home Screen. (a) and (c) are the deploy and migration
   OKs the project rules require; (b) is a site deploy of a behavior change.

## Second pass (2026-12-05)

An earlier pass wrote the first version of this spike; a second pass checked it instead of trusting it: re-ran the Deno runner on 2.1.10
and 2.9.6 (same 8/8), added Deno 1.46.3 (8/8), ran the Vitest tests, `type-check` and `lint`; re-read the Supabase limits and
pricing pages (numbers unchanged, cold start and the over-quota behavior of the Free plan are not stated there); re-read Apple's
page through its data endpoint (the revocation rule, the subject claim, «You don't need to join the Apple Developer Program», iOS 16.4
and the tap rule all quoted correctly); checked the npm metadata of the three libraries (versions, dates, licences); examined the
`@block65` project; and added `pushforge.ts` so the `@pushforge/builder` verdict can be reproduced. The only change to the helpers was a
comment about the notification `tag`.

## Third pass (2026-12-19)

Re-ran `run.ts` on Windows with Deno 2.1.10 and 2.9.6 (8/8 for each library, 24/24 each run) and `deno check` on the runners (it found
a type error the earlier runs never checked: `@block65` has no `very-low` urgency; fixed in `senders.ts`). Moved the three library
adapters into `senders.ts`, shared by `run.ts` and the new `send-real.ts`. Added `real-browser.mjs` and reached Google's and
Microsoft's real push services (§1 «Real push services»). Added `GONE_GRACE_MS` to `sendToTargets` (tested), `last_seen_at` to
the table design and open questions 6 and 7. Rechecked the Supabase limits (unchanged: 500,000 invocations, 2 s CPU, 150 s wall clock,
256 MB, 20 MB; the billing page lists **25 functions** on Free where the limits page says 100 `[doc]`, which does not matter here: no
function is added) and the iOS rules (iOS 26, §5).

## Files in this change

`supabase/functions/_shared/webPush.ts` (+ test): VAPID settings, accepted endpoints, status meaning, dead-subscription removal,
send timeout. `approvalPush.ts` (+ test): the push content, parsing, the notification text and page. `webPushTestKit.ts` (+ test):
the fake push service. `scripts/push-spike/run.ts` (+ `deno.json`): the Deno runner against the fake; `senders.ts`: the three libraries as `PushSender`s;
`send-real.ts` + `real-browser.mjs`: the run through real push services (a scratch install of `playwright-core` and `deno`, not
dependencies of the repository; commands in the header of `real-browser.mjs`); `scripts/push-spike/pushforge.ts`: why that library is out (on Deno 1.x pass `--no-config`: `deno.json` uses a Deno 2 setting). `eslint.config.mjs`: ignores the Deno-only
runners. Nothing is imported by any Edge Function or by the site.

## Test plan

- `npm run type-check`, `npm run lint`, `npm test` (the new tests run under Vitest, the repository's way for `_shared` modules).
- The Deno runner (needs `deno` and `openssl`; commands in the header of `scripts/push-spike/run.ts`): `8/8` for each library, on
  Deno 1.46.3, 2.1.10 and 2.9.6. Result of 2026-12-05: all passed `[spike]`; 2026-12-19 on Windows, Deno 2.1.10 and 2.9.6: all passed.
- The real-service run (`real-browser.mjs`, a visible browser window, `PUSH_SETTLE_MS=5000`): every library's push arrives intact
  through FCM (Chrome) and WNS (Edge). Result of 2026-12-19: passed `[real]` (table in §1).
- **Still to do before shipping (need the lead's OK to deploy):** the same send inside the hosted Edge Runtime; Apple's and Mozilla's push services; one real push to an
  Android phone and one to an iPhone on the Home Screen; the push when the phone is locked and in Doze; the built `sw.js` compared
  with today's for the six behaviors; the update flow on an installed copy (`specs/pwa-updates.md` manual test); a car test of
  the whole approval.

## Acceptance criteria (of this spike)

- [x] The claim is settled with evidence: libraries named, versions pinned, licences, sizes, free-tier limits with the date read
- [x] The VAPID contact is a site URL, enforced by `vapidConfig`
- [x] The service worker change is designed with the update flow's invariants listed
- [x] The subscription table and the approval protocol are designed with the role check in the database
- [x] Dead subscriptions (`404`, `410`, with a 2-minute grace for new rows), a 60 s TTL and urgency `high` are tested
- [x] Real push services (Google FCM, Microsoft WNS) accept and deliver what the code builds, from Deno, with no deploy
- [ ] (not done here, by design) anything deployed or migrated; Apple's service and a phone
