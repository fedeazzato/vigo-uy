# `place-link`: expand a shared Google Maps or Apple Maps short link

**Status:** built (issue #256). Edge Function **not deployed** by the pull request that wrote it; the lead's OK of 2026-12-20 («Build
both, deploy the function») covers `npx supabase functions deploy place-link` once it is merged. No migration, no table, no secret.
Its user is «Enviar al auto» from a shared link (`specs/car-navigate-b2.md` R6).

## Context

Google Maps' «Compartir» produces `https://maps.app.goo.gl/<token>`, a redirect with no coordinates in it. The browser cannot follow it:
the redirect is cross-origin without CORS, and a `fetch` with `redirect: 'manual'` gives an opaque response with no `Location`
`[doc]` ([Fetch, opaque-redirect](https://fetch.spec.whatwg.org/#concept-filtered-response-opaque-redirect)). The existing functions
(the car's `car-device`, the anonymous `ocm-stations`, …) are the wrong place for a «follow this link» step: it would widen their
surface. So a small function of its own (research comment on #256, section 3).

**Apple Maps** (issue #291): «Compartir» gives `https://maps.apple/p/<token>`. Apple documents that the host of a shortened link ends in
`maps.apple` and that the full link is in the `301` its server answers `[doc]`
([Adopting unified Maps URLs](https://developer.apple.com/documentation/mapkit/unified-map-urls), «Retrieve a full Maps URL from a shortened
URL»). The `/p/` path and the single step to `https://maps.apple.com/place?…` were seen on one public link of a landmark (2027-01-01). Only the
exact host `maps.apple` is accepted, not its subdomains.

## Requirements

| # | Requirement |
|---|---|
| R1 | `POST {"url": "<short link>"}` → `200 {"ok":true,"url":"<Maps URL>"}`, or `200 {"ok":false,"error":"unsupported"\|"not_found"\|"timeout"}`. `400 bad_request` (not POST, not JSON, no `url`, body over 4 KB, URL over 2048 characters), `401 unauthorized`, `403` for a browser call from another origin. The **browser** parses the Maps URL it gets back (one parser, `src/lib/placeLink.ts`). |
| R2 | **Signed-in people only**: `verify_jwt = true`, and the function asks the Auth server who the session is (`userIdFromAuthServer`, as `installer-activation`); the anon key alone is a JWT but no user, so it is refused. |
| R3 | **The site's origin only**: the CORS allow-list `DEFAULT_ALLOWED_ORIGINS` (`https://fedeazzato.github.io`, `http://localhost:5173`); a request whose `Origin` is another site is refused (`403`) before the session is checked. |
| R4 | **The first URL**: `https:`, default port, no user info, host exactly `maps.app.goo.gl` or `maps.apple` (with a path), or `goo.gl` with a path under `/maps/`. Anything else is `unsupported` with no fetch. |
| R5 | **Every redirect step**: `redirect: 'manual'`, only the `Location` header is read (relative ones resolve against the step), every body is cancelled unread; the target must be `https:`, default port, no user info, host exactly one of `maps.app.goo.gl`, `goo.gl`, `maps.google.com`, `www.google.com`, `google.com`, `maps.apple.com`. Any other host (a consent page, an address, another site) is `unsupported` and is not fetched. |
| R6 | **It stops at the first step that lands on a Maps URL** (`maps.google.com`, `maps.apple.com`, or `www.google.com` / `google.com` with a `/maps` path) and returns it **without fetching it**: no consent page, no HTML is ever read. |
| R7 | **At most 3 steps**, **4 s per step**, **8 s in all** (`AbortSignal.timeout`, combined with `AbortSignal.any`). More steps, a non-redirect answer, no `Location` or a network error is `not_found`; a timeout is `timeout`. |
| R8 | **Privacy**: no table, nothing stored. The log is one status word per call (`expanded`, `unsupported`, `not_found`, `timeout`, `bad_request`, `unauthorized`), never the link, the place or the user. |
| R9 | **Abuse**: the exact host allow-list makes it useless as an open fetcher, and a session is required. No per-user rate limit (it would need a table); to add if it is abused. |

## Files

- `supabase/functions/_shared/placeLink.ts`: the logic (`acceptFirstUrl`, `acceptStepUrl`, `isMapsUrl`, `expandShortLink`,
  `handlePlaceLink`); the network, the user lookup and the log are injected, so Vitest runs it under Node and Deno as is.
- `supabase/functions/place-link/index.ts`: wires `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `fetch` and `console.log`.
- `supabase/config.toml`: `[functions.place-link] verify_jwt = true`.

## Acceptance criteria

- A signed-in call from the site with a `maps.app.goo.gl` link that redirects to `www.google.com/maps/…` answers that URL after one fetch.
- A link or a step outside the hosts, `http:`, a port or user info: `unsupported`, and the step is not fetched.
- A fourth step is never fetched; a hanging step ends as `timeout` within 4 s, and the whole call within 8 s.
- No session, or another origin: refused, nothing fetched. The logs hold status words only.

## Test plan

- `supabase/functions/_shared/placeLink.test.ts` (Node, fake network): the first-URL and step rules (look-alike hosts, ports, user
  info, `http:`, addresses, too long), Maps-URL detection, one-step and two-step expansion, no fetch of the Maps URL, a host outside the
  list, the step limit, dead links, bodies cancelled, step and total timeouts, the handler's session / origin / body checks, preflight,
  and that nothing but a status word is logged. The examples are **synthetic** (the shapes of the research), not phone captures.
- After the deploy (lead's OK): one real `maps.apple` link copied on an iPhone and pasted in «Enviar un destino al auto» (#291), and one real
  `maps.app.goo.gl` link from the Maps app on Android through the site's `#/enviar` page.

## Deploy (lead's OK of 2026-12-20, after the merge; the Apple host, #291, needs its own OK)

```
npx supabase functions deploy place-link
```
Until it is deployed, the site treats a short link as not recognized and offers the search (`specs/car-navigate-b2.md` R6).
