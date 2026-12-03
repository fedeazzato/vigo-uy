# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start dev server at http://localhost:5173/vigo-uy/
npm run build        # Production build
npm run type-check   # TypeScript type checking (tsc -b --noEmit; plain `tsc --noEmit` checks NOTHING against this solution-style tsconfig)
npm test             # Vitest (unit + jsdom component tests, colocated *.test.ts(x) under src/)
npm run gen:types    # Regenerate src/lib/database.types.ts from the linked Supabase project (run after every migration)
npm run deploy       # Build + push to gh-pages branch (GitHub Pages)
```

## Project methodology

One workflow for the whole Vigo project (adopted 2026-11-28, issue #1). **This repository is public.**

- **Every work item has a GitHub issue; every change reaches `main` through a pull request.** Open the issue first, with: request or
  symptom, evidence, analysis, options and recommendation, acceptance criteria, test plan, delivery (`.github/ISSUE_TEMPLATE/`).
- **Every issue gets its type** (`Bug`, `Feature` or `Task`) and the **Priority** field (`Urgent`, `High`, `Medium`, `Low`)
  (#8). No type or priority labels.
- **Check facts and say how you know them:** `[code]` (`path:line`), `[doc]` (link), `[car]` (observed on the car), `[inferred]`,
  `[unverified]`. A cause is confirmed only when a test shows it; label estimates; correct wrong conclusions openly. Before saying
  something is missing, or building it, look for what exists (an open pull request, a spec, an earlier decision) (#18).
- **Recommend, do not decide:** the project lead decides product behavior, UX and anything irreversible or outward-facing. Ask
  one question at a time, with pictures for visual choices.
- **Branch** from up-to-date `main` as `<fix|feat|ux|docs|research>/<issue>-<slug>`; small commits with `Refs #<issue>`.
- **One pull request per issue** (`.github/pull_request_template.md`): what and why, changes, verification (commands and results,
  and what was not tested), risk and rollback, delivery, before / after pictures for UI. Draft until CI passes.
  **Write `Closes #<issue>` in the description, so merging closes the issue** (`Refs #<issue>` only for issues that stay open,
  also when a change only adds diagnostics for a cause still unknown). Judge checks by their exit code (`set -o pipefail` with a
  pipe). A branch that takes a migration number checks it against `main` again after each merge of `main`.
- **Merge policy: the assistant squash-merges its finished pull requests** (lead, 2026-11-29: «you merge everything») once CI
  passes, and says so. A draft or a pull request waiting for a decision is not finished; the lead can hold any. Migrations and Edge
  Function deploys still need an explicit OK.
- **Pull requests are squash-merged into `main`** (the title becomes the commit subject).
  GitHub deletes the branch on merge (#6).
- **Clean up right after the merge** (#16), before the next item; whoever merges does it (after a merge made on GitHub, the next
  session that sees it). Remove the worktree (first any links to shared folders, without following them; nothing uncommitted in it),
  delete the local branch (after a squash merge `git branch -D`, only when its last commit is the one the pull request merged) and any
  build copy. Delegated tasks' and temporary worktrees too. A worktree stays only while its pull request is open or work in it goes
  on. Never delete a branch with commits that are neither merged nor pushed.
- **Conflicts: merge `main` into the pull request branch**, resolve, re-run the checks, push. **Never rebase** or force-push.
- `main` is protected (#5): a pull request and a passing CI `build` are required, history stays linear, no force-push or
  deletion, administrators included.
- After a merge that changes the site, deploy from up-to-date `main` (standing authorization). Migrations and Edge Function deploys
  still need the lead's explicit OK.
- **Never** in an issue, pull request, commit or picture: secrets, keys, personal data, plates, VIN, places or coordinates, third
  parties' data, car firmware or its artwork, or research on the car's internals (that stays in the private car repository).
- Users are car owners who are not technical: simplicity first. The lead is technical.

## Development methodology

Before implementing a non-trivial change (new feature, bug fix, schema/migration change, or anything touching a subject an existing spec already tracks), write or update a spec file under `specs/` **first, as part of the same change** — not as a follow-up after the fact. Trivial changes (typo fixes, formatting, dependency bumps, pure refactors with no behavior change) are exempt.

- **Format**: follow the existing self-contained style already in `specs/` — context, requirements, files to touch, acceptance criteria, and a **test plan**. Use the `spec` skill to scaffold one.
- **Naming**: the `A1`/`B2`/`C3`/`D4` lettering in `specs/README.md`'s status board belongs to the closed "July 2026 whole-app audit" — don't extend it for new work. Give new specs a plain descriptive filename (e.g. `specs/purchase-links-and-reactions.md`), the same pattern `specs/CONTENT-MIGRATION.md` already uses as a living tracker outside that scheme.
- **Keep existing trackers current**: if a change touches something an existing spec tracks — most commonly `specs/CONTENT-MIGRATION.md`'s curated-vs-community gates — update that spec's table in the same change. (This is the exact mistake this rule exists to prevent: accessories.json purchases were added without updating CONTENT-MIGRATION.md's row for it.)
- **Tests are part of the spec, not an afterthought**: every feature or bug fix ships with the unit tests its test plan calls for (colocated `*.test.ts(x)`, per the Vitest convention above).
- For non-trivial work, present a plan and get sign-off before writing code (as usual) — the difference now is the agreed plan gets persisted as the spec file instead of staying only in conversation.
- **A change is complete only once `npm run type-check`, `npm run lint` and `npm test` all pass** (CI runs them and the build on every pull request); never commit or push on a red run. It reaches `main` through its pull request (see Project methodology), not by a direct push.

## Architecture

The frontend is still a **static SPA deployed to GitHub Pages** (no server, `HashRouter`), but the site is no longer purely static content: it has a Supabase (Postgres + Auth) backend for real user accounts and user-submitted data. Two kinds of content coexist, and the distinction matters everywhere in the UI:

- **Curated content** — hand-maintained by the site owner, lives in JSON files under `src/data/`, imported directly into page components. Adding or editing this content never requires touching React code. It is being progressively retired in favor of community data via the `preferCommunity()` gate — see `specs/CONTENT-MIGRATION.md` for the per-file plan and thresholds.
- **Community content** — submitted by authenticated users (service costs, trip logs), lives in Supabase tables, fetched at runtime via `src/lib/supabaseClient.ts`. Always visually distinguish community-submitted data from curated data (reuse the `source: 'manual' | 'comunidad'` badge pattern already used in `charging.json`/`types.ts`).

### Data flow

```
src/data/*.json          →  page components  →  shared UI primitives (UI.tsx)
Supabase (Postgres/Auth)  →  AuthContext / data hooks  →  page components
```

Each page imports its JSON file, casts it to the matching TypeScript interface from `src/types.ts`, and composes the UI using the shared components from `src/components/UI.tsx`.

### Key conventions

- **`src/types.ts`** — single source of truth for all data shapes. Every JSON file has a corresponding interface here. When a JSON file changes structure, update the interface too. DB-backed shapes are aliases of the generated `src/lib/database.types.ts` (with narrow overrides for `Model`/`Color` unions, the `charging_stops` jsonb, and view/RPC nullability) — don't hand-write a DB row shape from scratch.
- **`src/components/UI.tsx`** — all reusable primitives (`PageHeader`, `Card`, `CardTitle`, `TipList`, `Badge`, `Alert`, `StatGrid`, `SectionDivider`, `SectionGroup`, and `FactList` / `FactRow` / `SourceChip`). New display patterns should be added here before being used in pages. **Mi Vigo wears line glyphs, never emoji** (W6, `specs/my-vigo-ia.md` §15, lead decision 2026-12-02): `CardTitle icon`, `PageHeader`/`AreaHeader icon`, `SectionDivider icon` and `AreaRow icon` take an `IconName` of `src/components/iconGlyphs.tsx` (drawn in `Icon.tsx`'s style; one concept, one glyph, table in §15; a step is `CardTitle step={n}`); every other page still passes an emoji string, which `CardTitle` prints as before. `miVigoIcons.test.ts` fails on any emoji in the Mi Vigo sources (a justified allow-list), so a new Mi Vigo card takes a glyph (add one to `iconGlyphs.tsx` in the same style and an `Icon.test.tsx` case if none fits). `CardTitle` and `SectionDivider` are real headings (h2; card titles are h3 inside a `SectionGroup`/`HeadingLevel level={3}`, with the same look); `SectionGroup` hides its header while the cards under it render nothing. A car fact (odometer, battery, software, online, model, plate...) is shown **once per page** as a `FactRow` with one `SourceChip` that says where it comes from: «Lo cargaste vos» (typed or chosen by the owner), «Lo informa tu auto» (read from the connected screen) or «Estimado» (computed by the site); the chip is words first, shape second, and never the amber outline (that is the community badge). Facts are read through `src/lib/vehicleFacts.ts` / `useVehicleFacts` (the one place a shared car-link provider plugs in). Controls that are links or text buttons take their 44 px touch size from `src/styles/touch.module.css` (`touchTargets.test.ts` checks the listed classes).
- **Entry-form errors are field-level too** (site UX audit SW-10, `src/lib/fieldErrors.ts`): a form that validates on submit keeps its `FormError` banner (`setError` of `useEntrySubmit`) and reports the field with `useFieldErrors(setError).fail(fieldId, message)`; the control spreads `{...fields.attrs(id)}` (`aria-invalid`, `aria-describedby`), a `<FieldMessage id invalid={fields.invalid} />` sits under it, the first invalid field is focused after the render, and `<form onChange={fields.onFormChange}>` clears the mark when the field is edited. Pass `scroll={!fields.invalid}` to `FormError` (the focus scrolls). The four entry forms (service, trip, part, insurance) use it; a new form should too.
- **JSON imports are cast**, not inferred: `import rawData from '../data/foo.json'` followed by `const data = rawData as FooData`. This is intentional — TypeScript infers string literals from JSON instead of the union types defined in `src/types.ts`.
- **Routing** uses `HashRouter` (required for GitHub Pages). All routes are defined in `src/App.tsx`.
- **CSS Modules** are used throughout. Global design tokens (colors, spacing, typography) are in `src/index.css`.

### Language rule

- **Code, comments, and documentation** → English
- **All user-visible UI text** → Latin American Spanish

## User preferences (`src/context/UserPrefsContext.tsx`)

All user state (model, color, theme) lives in `UserPrefsContext` and is persisted to `localStorage` under the key `vigo-prefs`. This is the single source of truth for:

- **`MODELS`** / **`COLORS`** — ordered lists used to render selectors
- **`COLOR_HEX`** — maps each `Color` to its hex value (used for swatches and sidebar dot)
- **`COLOR_BORDER`** — `Record<Color, string | null>` — the CSS custom property to use as border color for that swatch/dot, or `null` if no border is needed. Always use this record instead of writing per-color conditionals at call sites.
- **`COLOR_DARK_TEXT`** — `Record<Color, boolean>` — whether the swatch label needs dark text for contrast

When adding a new color, update all four records.

**Model/color are picked only on «Tu Vigo»** (`/mi-vigo/vehiculo`, `src/pages/VehiclePage.tsx`, editor `src/components/VehicleEditor.tsx`; «Mi auto» only shows the result in its identity card) and mirrored to the signed-in user's `profiles` row by `src/components/ProfilePrefsSync.tsx` (on first profile load, unset local prefs adopt the account's values; afterwards local prefs win and push silently). Don't add a second model/color editor elsewhere — that duplication was removed on purpose. Model and color are per **account**, not per vehicle. The connected screen reports its model, trim number, color and paint index in the **heartbeat** (`car_devices.reported_*`, migration 0094, `specs/car-model-color.md`; the site reads them with a missing-column fallback, so it works before the migration); `VehicleFacts.reportedModel` / `reportedColor` / `reported` carry the newest report among the active screens. The car's value is applied **only** through the explicit «Usar el del auto» button, except **once, while the owner has no choice on this device or the account** (`ProfilePrefsSync`: never white, never when active screens disagree; «Limpiar» re-enables it). The spec and code comments are public: say «a trim number and a paint index», never how the car knows them. **Mi Vigo structure** (`specs/my-vigo-ia.md`, §9 «W3a as built»): `MyVigoLayout` (title, the two tabs «Mi auto» / «Mis registros» = `/mi-vigo/registros`, and the shared car link) wraps the **hub** `/mi-vigo` (`MyVigoHub`: identity card, compact read-only «Tu auto ahora», «Para hacer», and six `AreaRow`s with a one-line state each) and the **area pages**, which use the `AreaPage` shell («‹ Mi Vigo» on a phone, area buttons from 900 px, plain pushing links so Back returns to the hub): `/mi-vigo/controles` (`ControlesPage`: status with the remote buttons, guest mode, location, send a destination), `/mi-vigo/datos` (`DatosPage`: drafts, car data, next service, longest trips and last «Privacidad»: the sharing switches and the delete buttons, `CarDataPrivacy`) and `/mi-vigo/pantalla` (`PantallaPage`, W3b: connected screen, software row, «Mejoras de la comunidad», beta, «¿Vas al service?» and, folded, the diagnostics). A new card goes into the area it belongs to, never onto the hub; the hub only summarizes (counts, no rows). `/mi-vigo/cuenta` (`CuentaPage`, W3d: the default-name notice, `ProfileCard`, «Entrar sin código» = `PasskeyCard` (the LOGIN passkey, renamed from «Acceso rápido»), `LoginPasskeysCard` (lists and removes the account's login passkeys through `auth.passkey.list/delete`, with a confirmation; hidden while the list is empty or unreadable), the notifications link and sign-out). `/mi-vigo/familia` (`FamiliaPage`, W3c: `VehicleCard`, whose «Mi vehículo» card holds the members and their permissions, the one-time invite and joining with a code, and whose «Dejar este vehículo» card, shown to members who are not the creator, holds the leave button; every one of these actions keeps its confirm dialog and RPC; the plate stays in «Tu Vigo»). All six hub rows are links to pages (the hub's row for Familia says «2 integrantes · vos: creador»: `useHubSummary` counts the members, one head request); there is no open-in-place group any more. Bóveda is its own route and none of its text or flows is on Cuenta. The two credentials have their own names and icons, from `src/lib/credentials.ts` (W4, `specs/my-vigo-ia.md` §13): the login passkey is **«Entrar sin código»** (glyph `fingerprint`), the vault's is the **«Llave de la Bóveda»** (glyph `key`; the Bóveda itself is `lock`); each screen says it is not the other, and the old shared «llave de acceso» is gone from their screens and from the vault's own error messages (`src/lib/vault/`, #66; only «Preparar el auto» still names Google's own access key). Never give one the other's name or icon. **One header for every sub-page** (W7, `specs/my-vigo-ia.md` §14): `AreaHeader` (`src/components/AreaHeader.tsx`: a «‹ parent» push link and the title, `h1` by default, `h2` under the Mi Vigo title; `areas` adds the desktop area buttons) is the header of `AreaPage` and of every page that stands on its own (`vincular`, `configuracion`, `preparar` and `archivos-google`, `que-agrega`, `borradores`, `diagnosticos`, `boveda`, `vehiculo`), each with its parent (the area that links to it, or the hub). A new Mi Vigo page uses it; no page draws its own back link. Existing URLs never change meaning (`/mi-vigo/vincular?c=` is printed by the car; no in-page `#anchors`, HashRouter owns the hash). The private plate lives in «Tu Vigo» (`PlateField`); there is no separate `/perfil` route (it redirects to `/mi-vigo`).

## PWA updates (`specs/pwa-updates.md`, issue #75)

The service worker is registered in `src/main.tsx` through `virtual:pwa-register` (`registerType: 'autoUpdate'`, so skipWaiting + clientsClaim), never by the plugin's own script. `src/lib/pwaUpdate.ts` asks for a new `sw.js` when the app becomes visible, on focus, on reconnect and every 30 min while visible (once a minute at most, never offline) and decides when the page may reload: only when nothing can be lost (`isSafeToReload`: no running work from `trackBusy`, no typed text, and when visible no focused field or dialog); otherwise `UpdateCard` shows «Hay una versión nueva» / «Actualizar». Wrap any new save or upload that must not be cut by a reload in `trackBusy(promise)`. All automatic reloads share one loop guard (`src/lib/reloadGuard.ts`, with the chunk-load reload). **Never change the manifest `id` (`/vigo-uy/`)**: it equals the resolved `start_url` today, so installed copies keep updating; a new id is a different app. The site cannot refresh an installed app's icon (Android/Chrome does it on its own schedule; iOS never: remove and add the app again); `Licencias` shows the build time so a report can name the version.

## Backend & auth (Supabase)

- **`src/lib/supabaseClient.ts`** — the single Supabase client instance. Exports `supabase`, typed `SupabaseClient | null`: it's `null` if `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are unset, so the app (and `npm run build` / `npm run type-check` in CI) never hard-fails on missing secrets. Any code that reads/writes Supabase must handle the `null` case.
- **Env vars** — `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, documented in `.env.example`. Set them in a local `.env.local` (already covered by `.gitignore`'s `*.local`) for local dev.
- **Auth is email OTP (6-digit code), never magic links.** `HashRouter` owns `location.hash` for routing; a magic-link flow that also stashes the session in the URL hash would collide with it, and GitHub Pages has no server to handle an OAuth-style redirect callback anyway. The client is configured with `detectSessionInUrl: false` for this reason — do not change this without re-reading this note. No password auth, no forgot-password flow, ever — that's a deliberate product decision, not an oversight.
- **Row Level Security is the real security boundary, not client-side route guards.** GitHub Pages serves the whole SPA bundle (including the public anon key) statically to everyone — a `RequireAuth`/`RequireModerator` wrapper only improves UX for signed-out/non-moderator users, it enforces nothing. Every access rule (who can read/write/moderate a row) must be expressed as a Postgres RLS policy, never assumed from the frontend alone.
- **Session persistence** is handled entirely by `supabase-js` itself (`localStorage`, key prefixed `sb-<project-ref>-auth-token`) — a separate mechanism from `UserPrefsContext`'s own `vigo-prefs` key; the two don't interact.
- **Community content is publicly readable (anon role), submitting requires auth.** The deliberate anon exposure surface is exactly: public non-hidden content rows from non-banned authors, `public_profiles` (id + display_name only), the two stats views, `vehicle_km_leaderboard`, `community_totals`, `is_user_banned(uuid)` (anon-executable **by design** — the anon RLS policies call it and policy expressions run with the caller's privileges, so EXECUTE can't be revoked; UUIDs aren't enumerable, accepted risk, do not re-flag), and `request_car_pairing` (anon-executable **by design**: the car has no account; it only stores a rate-limited pairing request and returns a code, it reads nothing back — 0045). `vehicles.join_code` must never appear in any anon-reachable relation. `profiles` itself is own-row readable only (since migration 0021) — cross-user display names must come from `public_profiles` or, for moderation (incl. banned users), `admin_list_users()`. Shared fetch helpers live in `src/lib/communityData.ts` — use them instead of re-querying from pages, and note author names must come from `public_profiles` (not `profiles`) so they resolve for signed-out visitors.
- **`profiles.is_moderator` / `banned_at` are trigger-protected.** A `before update` trigger reverts changes to both columns on any client session unless the transaction-local GUC `vigo.admin_action = 'on'` is set — and only the SECURITY DEFINER admin RPCs (`admin_set_user_moderator`, `admin_set_user_banned`), which verify the caller is a non-banned moderator, set it. Do not try to update these columns from the frontend; the SQL Editor bootstrap path (promote the first moderator by hand) still works because `auth.uid()` is null there.
- **Shared vehicles**: every user gets a `vehicles` row + `vehicle_members` membership on signup (one vehicle per user, enforced by a unique constraint). Vehicles have **no public name** — the leaderboard labels them by member display names — and an optional `plate` that, like `join_code`, is visible only to the vehicle's own members (never expose either in an anon-reachable relation). Family members join with a **one-time invite code** (migration 0082): `create_family_invite()` (creator/control only, 8 chars, one use, 24 h, only a SHA-256 is stored in `vehicle_invites`, which no client can read) and `join_vehicle_by_code` consumes it; the old static `vehicles.join_code` is retired (NULL). Joining (moves the caller; `reset_my_vehicle` is the undo; `remove_vehicle_member` lets the vehicle's creator eject a member, who automatically gets a fresh own vehicle). `trip_logs`/`service_entries.vehicle_id` is forced server-side by a trigger (set from the author's membership on insert, frozen on update) — never send it from the client.
- **Shared car-link data on Mi Vigo** (issue #48, `specs/my-vigo-ia.md` W5): `CarLinkProvider` (`src/context/CarLinkContext.tsx`, mounted by `MyVigoLayout`) holds a store (`src/lib/carLinkStore.ts`) that reads `car_devices`, `car_status` (with the 0054 columns), `my_car_role` and `my_car_beta` **once** for every card. Cards take them with `useCarLink({ live })` instead of fetching: `live: true` (status, remote) keeps devices + status re-read every 15 s while mounted and the tab is visible; the rest read once; the beta state is read only when a card asks for it (`useCarLink({ beta: true })`: `CarBetaCard`, the installer-features gate), so the hub never reads it. A card that needs one more column of those rows adds it to the store's read, not to a new request. The order list (`car_orders`) is the card's own: 3 s only while an order is on its way, 30 s otherwise. The hub (W3a) mounts only its own few cards, so `DeferUntilNear` is gone; the areas fetch when opened. Measure with the audit harness (`hits.mjs`): the long page was 40 requests on load and 37 per 30 s.
- **Car link** (`specs/car-link-phase0.md`, migration 0045): a car head unit pairs to a **vehicle** with a 6-char code (`#/mi-vigo/vincular?c=CODE`, `claim_car_pairing`) and then authenticates every call with an ECDSA P-256 device signature, verified by the Edge Function `supabase/functions/car-device` (Postgres can't verify P-256) before it calls service-role-only SQL. Every device function starts with the guard `car_device_accept` (revocation, freshness, strictly increasing timestamp, rate limit, bound vehicle) — copy that pattern for any later `car_submit_*`. Clients read `car_devices` with explicit columns only (`public_key` and the counters are not granted). Car-sourced content must land in a members-only drafts inbox, never directly in public tables. `RequireAuth` keeps `pathname + search` across the login detour so the QR code survives it.
- **Open Charge Map proxy** (`specs/ocm-proxy.md`, migration 0047): the Edge Function `supabase/functions/ocm-stations` is anon-callable **by design** (`verify_jwt = false`; the web map and the car use it) and returns only Open Charge Map data from a 0.5° tile cache; the OCM key is the function secret `OCM_API_KEY` and must never reach a URL, a response, a log or the repo. Its tables (`ocm_tile_cache`, `ocm_rate_counters`, `ocm_upstream_state`) and functions (`ocm_tiles_*`) are service-role only: keep them out of every client grant. OCM stations are a third kind of content next to curated and community: always shown with the "Open Charge Map" (`external`) badge, their own ring marker and the OCM attribution. **The cache holds OCM's data raw; what the function serves is cleaned at read time** (#79, `specs/ocm-proxy.md` D9-D11, R1b): `_shared/stationCleanup.ts` strips a station's own operator tag from its name (the rules of migration 0035, the test is its 59 reviewed pairs), `_shared/ocmSites.ts` drops CHAdeMO, serves the POIs of one site as one station and drops what WikiVigo already has (linked id or within 50 m, hidden rows included: the service role reads only `lat,lng`), and every answer carries the cache ages (`tile_info`, `age_s`). The city list `UY_CITIES` lives in `_shared/uyCities.ts` (one list for the web and the function).

- **Bóveda (end-to-end encrypted secrets, `specs/secret-vault.md`, migration 0046)**: `vault_keys` / `vault_items` hold **ciphertext only** (passkey-wrapped data keys, PRF salts, AES-GCM items). Own rows only for `authenticated`; no `anon` privilege, no vehicle-member or moderator access, never referenced by a view or a SECURITY DEFINER read path — keep it that way. **One narrow exception** (project lead, 2026-12-01, `specs/vault-find-key.md`): `car_vault_key_status` answers the car about the account that connected it, returning only counts, dates and facts about key hashes, never ciphertext, an IV or a key. `src/vaultAccess.test.ts` reads every migration and lists each function allowed to name a vault table with its columns (`src/test/vaultAccess.ts`); adding to that list is the lead's decision, not a way to get a test passing. The passkey («Llave de la Bóveda») is a key-derivation device (WebAuthn PRF), **not** a login: the server never verifies assertions and auth stays email OTP. All vault crypto is WebCrypto in `src/lib/vault/`; never log, persist (localStorage/IndexedDB) or send a plaintext secret or an unwrapped key, and there is deliberately no password fallback. Passkeys are bound to the RP ID `fedeazzato.github.io`: a domain move needs every passkey re-enrolled first. **Dashcam keys are only added** (migration 0092, `specs/vault-keys.md`): one `dashcam_recovery` row per key (up to 6), which the database refuses to update (but for a missing `ref`); a car's sending never deletes a waiting one. Never write code that replaces or silently deletes one. **The inbox key leaves with the last passkey** (#39, `specs/vault-withdraw-inbox.md`): `deleteStoredItems` withdraws `vault_inbox_keys` FIRST (nothing else is deleted if that fails), so a car is told `no_inbox` instead of sending keys nobody can open; saved keys are untouched by the withdrawal, and re-publishing is the owner's own «Permitir que el auto envíe la frase». **Pages** (after the Mi Vigo redesign, `specs/vault-find-key.md` R4): `/mi-vigo/boveda` (`VaultPage`, one `AreaHeader`, glyph `lock`, first card «Tu auto espera tu confirmación» when a screen waits) and `/mi-vigo/boveda/auto` (`VaultCarPage`, confirming the inbox key from the car's code, `AreaHeader` back to the Bóveda); both take names and glyphs from `lib/credentials` and `Icon` (no emoji: `miVigoIcons.test.ts`).

## Migrations (Supabase CLI)

Migrations live in `supabase/migrations/` as numbered `NNNN_name.sql` files and are managed with the Supabase CLI (installed as a dev dependency; run it via `npx supabase …`). The old "paste into the SQL Editor" workflow is retired — do not add that instruction to new migration headers.

- **Create**: `npx supabase migration new <name>` (or hand-create the next `NNNN_name.sql` in sequence — the numeric prefix is the version and must be unique and increasing).
- **Apply**: `npx supabase db push` (pushes pending migrations to the linked remote project). A push with nothing pending is a no-op.
- **Never edit a migration that has been applied** — write a new one.
- **Status / drift**: `npx supabase migration list` shows local vs remote; `npx supabase db diff --linked` audits schema drift.
- Linking requires a maintainer with a Supabase access token: `npx supabase login`, then `npx supabase link --project-ref <ref>` (the ref is the subdomain of `VITE_SUPABASE_URL`).
- After every migration, regenerate DB types: `npm run gen:types` (see `src/lib/database.types.ts`).
- Local Docker development (`supabase start`) is optional, not required.

## Design system (the Vigo head-unit look)

- WikiVigo wears the design language of the car's own screens: `specs/stock-head-unit-look.md`; the measured stock values live in the companion repo's `design/STOCK_DESIGN_SYSTEM.md`. **Light theme = car day** (beige/brown), **dark theme = car night** (black window, layered grays, one amber accent).
- Tokens in `src/index.css` are **role-based** (`--surface`, `--surface-secondary`, `--fill-secondary`, `--fill-selected`, `--text-title/primary/secondary`, `--accent` / `--accent-text` / `--accent-fill`, `--btn-*`, `--warning/--danger/--success` plus their `-text` variants, `--chart-*`). Reference roles, never raw hex values; the old `--green-*`/`--blue-*`/… scales are gone. `src/designTokens.test.ts` enforces that both themes define the same roles, that no retired or undefined token is referenced, that there are no shadows, and the WCAG AA contrast of every text/background pair — add a pair there when you put a token on a new background.
- Shapes: 4 px corners everywhere (only dots and progress bars are round), no shadows, no gradients, no pill buttons, Roboto (self-hosted `@fontsource/roboto`) at 400/500/700. Buttons compose the car's confirm/cancel styles from `src/styles/buttons.module.css` (`composes: primary|secondary|danger from …`).
- **Underlines (#106, lead 2026-12-03): only a link inside running text is underlined** (class-less `<a>` in `p`, `li`, `dd`, `td`, `figcaption`, `span`: thin at rest, thicker under the pointer, `index.css`; `styles/textLink.module.css .inline` for a link in a sentence that has a class). Rows, tabs, chips, cards, back links, nav and text buttons never are: they change surface under the pointer. There is no `a:hover` rule. A text-style button composes `touch.module.css .textButton` (one look, 44 px) and adds only placement. `linkUnderline.test.ts` enforces it.
- **Touch targets (#107):** every `<button>`, `<a>`, `<Link>` and `<NavLink>` that takes a CSS-module class must reach 44 px (`min-height` / `height`, own or composed from `touch.module.css`); `touchTargets.test.ts` parses all `.tsx` and fails on a new one, unless it is in its `EXEMPT` list with the reason. Links inside a sentence are exempt by being class-less.
- Green (`--success`) is reserved for success states; the car's "on/selected" color is the amber accent.
- **Never copy firmware assets** (stock PNGs, 9-patches, icons, Lottie files from the vigo-hack repo): the site is public and those are Dongfeng's. Recreate everything with CSS/SVG from the documented values.

## Theme (dark mode)

- Implemented via `data-theme="light"|"dark"` on `<html>`, set by `UserPrefsContext`
- Only two user-facing states: Claro / Oscuro. The toggle just flips between them via `effectiveTheme`.
- "Sistema" (`theme: null`) is not a selectable state — it's only the initial fallback for visitors who haven't toggled yet, resolved from `prefers-color-scheme` and kept live until the user picks one explicitly
- Dark-mode token overrides live in `[data-theme="dark"]` in `src/index.css`

## Car color preview (`src/components/CarPreview.tsx`)

- One JPG per color in `public/`: `car-blanco.jpg`, `car-verde.jpg`, `car-gris.jpg`, `car-beige.jpg`, `car-negro.jpg`
- `CarPreview` swaps `src` based on the selected color; defaults to Blanco when no color is selected
- Images sourced from dongfeng.co.nz official configurator

## Static assets (`public/`)

Assets are served at `BASE_URL` (`/vigo-uy/` in both dev and prod). Always use `import.meta.env.BASE_URL` when constructing asset paths in components — never hardcode `/vigo-uy/`.
