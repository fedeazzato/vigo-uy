# Activate the installer for your car (#154)

**Status:** built on the branch of #154; migration `0096` **not applied**, Edge Function `installer-activation` **not deployed**, the two
secrets **not set**, site **not deployed**, nobody on the list. Everything was tested offline (see «Test plan»). The pull request is held
for the owner steps below. The other half (the installer) and the contract are in the private car repository, `vigo-hack#722`.

This repository is public: this document holds the **WikiVigo side** only. The «request code» is an **opaque string** to the site (20
letters and digits with check characters). How the installer makes it, and from what, is not described here and the site never sees it.

## Context

The installer that beta testers receive is protected. The lead's decision (2026-12-05, option «E»): a tester signs in to WikiVigo with
their own account, which a moderator put on an **allow list**; the installer shows a **request code** for the car it is connected to;
the tester pastes it on a WikiVigo page and gets a signed **install code** for that one car; the installer verifies it offline and
refuses any other car. The site **limits how many different cars one account may ask for**, so a tester cannot offer installation to
other owners.

> **What this is not.** Deterrence for a small group of people the lead has met, not security. The installer is a set of readable
> scripts: whoever edits them can skip every check. The real protections are social: the account, the audit trail and the car limit.
> Never describe it as copy protection.

## What the site does

1. A moderator adds a tester's account to the list (Moderación › Instalador). The account needs to have signed in once.
2. The tester opens `#/mi-vigo/activar-instalador` (the installer's «Abrir WikiVigo» button opens it; **the path is part of the
   contract**), pastes the request code and taps «Pedir código».
3. The page checks the code on the device first (20 characters and their check bits: a typo never costs a request), then calls the
   Edge Function `installer-activation`. The answer is a **install code** (136 characters in 34 groups of four), its expiry, and how
   many cars the account may still add.
4. The tester copies the code («Copiar») and pastes it in the installer. The installer verifies it offline.

An account that is not on the list sees a plain notice and no form; a suspended one sees that its access is suspended.

## The rules (enforced in the database, in this order)

| # | Rule | Answer |
|---|---|---|
| 1 | The caller is signed in (the anon key is not a user) | `unauthorized` 401 |
| 2 | The account has a row in the allow list; nothing about the car is stored otherwise | `not_allowed` 403 |
| 3 | The row is not revoked | `revoked` 403 |
| 4 | **Rate limit**: at most `daily_limit` requests per rolling 24 hours (default 10). Every request that passed 2 and 3 counts, also a bad one; a request refused for the limit is not counted again | `rate_limited` 429 |
| 5 | The request code parses: 20 base32 characters (whitespace, hyphens and case ignored) whose 20 check bits match. A typo counts only for rule 4 and **never touches the car set** | `bad_request` / `bad_check` 400 |
| 6 | **Distinct cars**: the account has a set of car hashes it ever got a code for, at most `max_cars` (default 1). A car already in the set gets a **fresh code and does not count twice** (the old code keeps working until it expires). A new car over the limit is refused and nothing is added | `car_limit` 409 |
| 7 | Sign with the current key; `issue_day` = today (UTC), `expiry_day` = `issue_day + validity_days` (default 14, at most 60) | 200 |
| 8 | Car set and audit row are written **in one transaction after signing**; if signing fails nothing is written; the code is returned only after the write succeeded | `server` 500 |

Anything else (a database error, the secrets missing, an answer out of range) is `server` 500, never a partial code. The secrets are
checked **before** any database write, so a deployment without them uses nobody's daily requests.

### The answer

`POST {site's Supabase URL}/functions/v1/installer-activation` with `Authorization: Bearer <the account's session token>`, body at most
1 KB: `{"v":1,"action":"issue","request_code":"ABCD-EFGH-IJKL-MNOP-QRST"}`. Only `action: "issue"` and `v: 1` exist; anything else is
`bad_request` (and still goes through rules 2-4 first).

200: `{"ok":true,"install_code":"…","issued":"2026-12-05","expires":"2026-12-19","days":14,"cars_used":1,"max_cars":1}`
(`cars_used` and `max_cars` are an **addition** to the contract's answer; the installer never reads this answer).

Errors: `{"ok":false,"error":"<code>","message":"<Spanish>"}`:

| Status | `error` | `message` |
|---|---|---|
| 400 | `bad_request` | Ese código de pedido no es válido. Copialo entero desde el instalador. |
| 400 | `bad_check` | Al código de pedido le falta algo o tiene un error. Copialo de nuevo desde el instalador con el botón «Copiar». |
| 401 | `unauthorized` | Iniciá sesión en WikiVigo para pedir el código. *(no text in the contract: added)* |
| 403 | `not_allowed` | Tu cuenta todavía no está habilitada para el instalador. Escribinos para pedir acceso. |
| 403 | `revoked` | Tu acceso al instalador está suspendido. Escribinos si creés que es un error. |
| 409 | `car_limit` | Tu cuenta ya tiene el máximo de autos habilitados ({n}). Si necesitás otro, escribinos. |
| 429 | `rate_limited` | Pediste muchos códigos hoy. Probá de nuevo mañana. |
| 500 | `server` | No pudimos generar el código. Probá más tarde. |

The page adds, with a fresh code: «Este es tu código de instalación para ese auto. Podés usarlo para activarlo hasta el {fecha}. Pegalo
en el instalador.»

## The install code (what the function signs)

Fixed by the contract; the function follows it byte for byte (`supabase/functions/_shared/installerActivation.ts`).

- **Payload, 21 bytes, big endian:** version `1`, key id, flags `0`, the car hash (10 bytes), the account tag (u32), the issue day (u16)
  and the expiry day (u16), days counted in UTC since 1970-01-01.
- **Signature:** ECDSA P-256 + SHA-256 over `"vigo-activation-v1/install" || 0x00 || payload`, raw `r || s` (64 bytes), WebCrypto.
- **Text:** base32 of the 85 bytes (136 characters, no padding), shown in groups of four joined by `-`.
- **`code_ref`** = the first 8 hex characters of the SHA-256 of the 85 bytes: what the installer logs and the audit table keeps.
- **`account_tag`** is a random number the database gives each listed account (never derived from the user id or an e-mail address). It
  lets the lead trace a **leaked** code to the account that asked for it; the code names nobody. The installer never uses it.
- **The key:** its own P-256 key pair, never the updater's. The private half is the function secret `ACTIVATION_SIGNING_KEY` (base64 of
  the PKCS#8 DER; a pasted PEM is accepted too) and `ACTIVATION_KEY_ID` (decimal, 1 to 255). **Key id 0 is the installer's TEST key and
  the function refuses it.** Neither value is ever in the repository, a log or a response.

## Data (migration `0096_installer_activation.sql`, not applied)

| Table | Holds |
|---|---|
| `installer_activation_accounts` | the allow list: `user_id`, random `account_tag` (0 to 2^32-1), `max_cars` (default 1, 1 to 50), `validity_days` (default 14, 1 to 60), `daily_limit` (default 10, 1 to 200), `revoked_at`, who and when, the moderator's `note` (never shown to the account) |
| `installer_activation_cars` | the car set: `(user_id, car_hash)` with first and last issue time and a count; a hash seen under more than one account is flagged to moderators (information, not a block) |
| `installer_activation_issues` | **one immutable row per code issued**: account tag, car hash, key id, the two days, `code_ref` (a trigger refuses update and delete; deleting an account only turns `user_id` null) |
| `installer_activation_requests` | one row per counted request, for the rate limit; pruned after 2 days |

Row level security is on for all four with **no policy and no grant** to `anon` or `authenticated` (as 0085 and 0088). Functions, all
`security definer` with a fixed `search_path`:

- **Edge Function only (service role):** `installer_activation_begin` (rules 2-6, as a read plus the request row) and
  `installer_activation_record` (rule 6 again **under the account's row lock**, so two requests that arrive together cannot exceed
  `max_cars`; then the car set and the audit row). Both **return** refusals instead of raising, so a refusal still keeps its request row.
- **A signed-in account:** `my_installer_activation()` reads **only its own** status (listed, suspended, `max_cars`, `cars_used`).
- **Moderators** (each starts with `assert_moderator()`): `admin_installer_activation_list` (accounts with their cars and e-mail),
  `_add` (by e-mail; the person must have signed in once), `_set_revoked`, `_set_limits`, `_remove_car` (a sold car, a mistake), `_issues`
  (the issued codes, newest first, by account, `code_ref`, car hash start or account tag).

**Revoking stops new codes only.** A code already issued keeps working until it expires, because the installer checks offline; the issues
list says which are still valid. Lowering `max_cars` below the cars an account already has keeps those cars (asking again for them stays
free) and refuses new ones.

## Where things are

- `supabase/migrations/0096_installer_activation.sql`
- `supabase/functions/installer-activation/index.ts` (wiring) and `supabase/functions/_shared/installerActivation.ts` (all the logic,
  with injected database, clock, user lookup and configuration); `supabase/config.toml` sets `verify_jwt = true`. Besides the platform's
  JWT check the function asks the Auth server who the token belongs to (the anon key passes the first check and has no user).
- `src/lib/installerActivation.ts` (client: status, the request, the moderators' calls), `src/pages/ActivateInstallerPage.tsx`,
  `src/components/InstallerActivationAdmin.tsx` (a new tab «Instalador» of Moderación).
- `src/lib/database.types.ts` was **extended by hand** for the four tables and the functions (like 0085); regenerate it after applying.
- `supabase/functions/_shared/fixtures/activationVectors.json`: a copy of the contract's test vectors (made-up car ids, **public** halves
  of two throwaway keys, no private key), notes shortened.

## Owner steps to turn it on (none is done)

Each needs the lead's explicit OK (`docs/METHODOLOGY.md`, section 6).

1. **Apply the migration:** `npx supabase migration list` (confirm `0096` is the next number), then `npx supabase db push`, then
   `npm run gen:types` (commit the regenerated `src/lib/database.types.ts`).
2. **Make the activation key** with the installer repository's key tool (it writes the private key to a path **outside** both
   repositories) and put the printed public line in the installer's public key file in place of the test key (installer side, vigo-hack).
3. **Set the two secrets** from a file kept outside the repository, then delete it:
   ```
   # activation.env (two lines, outside the repo)
   ACTIVATION_SIGNING_KEY=<base64 of the PKCS#8 DER private key>
   ACTIVATION_KEY_ID=<the decimal id of the public line, 1 to 255>
   ```
   `npx supabase secrets set --env-file <path to activation.env>`, then `npx supabase secrets list` (names only). Never type the key on a
   command line, in a chat or in an issue.
4. **Deploy the function:** `npx supabase functions deploy installer-activation` (keep `verify_jwt = true`: **never** `--no-verify-jwt`).
5. **Deploy the site** (standing authorization after merge): `npm run deploy` from up-to-date `main`.
6. **Add the first accounts:** Moderación › Instalador › «Agregar a la lista» (the tester signs in to WikiVigo once first); change
   `max_cars` per account only when needed.
7. **Verify end to end** (the verification issue): with a listed account paste a request code from a built installer, paste the install
   code back, then try a second car (expect `car_limit`), the same car again (expect a new code, count unchanged), a typo (expect `bad_check`),
   an unlisted account (expect the notice) and a suspended account. Check the moderators' list and issues.

**Rotation / leak:** to retire the key, make key `N+1`, ship an installer that carries both public keys, switch the two secrets to `N+1`
and remove `N` when the last `N` code has expired (contract section 7.4). To find the account of a leaked code, search the issues list by
its `code_ref` (the installer logs it) or by the account tag (bytes 13 to 16 of the code).

## Open points and deviations from the contract (for the lead)

1. **`my_installer_activation()` and `cars_used` / `max_cars` in the answer** are additions: the contract says an account reads nothing
   about its limit except what the answers say. They let the page show «Autos habilitados: 1 de 2» and the not-on-the-list notice before
   a request is spent. Removing them is a one-line change each.
2. **The rate limit does not count a request it refused**, and an account over the limit can ask again 24 hours after its first counted
   request. The contract leaves this open («every request that got this far counts»).
3. **An unlisted account always gets `not_allowed`**, even for a malformed body: the allow list comes before the parse (rule order).
4. **`account_tag` is stored as `bigint` 0 to 2^32-1** (the contract says int4; the payload field is unsigned).
5. **Moderators see the e-mail of listed accounts** (to tell them apart). Deleting an account deletes its list row and car set; the
   audit rows stay with `user_id` null and the tag, so a leaked code can still be dated and counted.
6. The ranges (`max_cars` 1 to 50, `validity_days` 1 to 60, `daily_limit` 1 to 200) are choices; the contract fixes only the 60 days.
   To stop an account use «Suspender»: `max_cars` cannot be 0.
7. A moment of risk, accepted: a code is signed **before** the second database step. If that step refuses (a race for the last car, or a
   suspension in between) the signed code is thrown away unseen; nothing was recorded.
8. `issue_day` comes from the Edge runtime's clock; the database refuses a day more than one day away from its own clock.

## Test plan (all offline; none touches a real project)

- `supabase/functions/_shared/installerActivation.test.ts` (Vitest): base32, request-code parsing against the contract's vectors,
  a **verifier written from the contract** that gives the expected verdict on all the contract's install-code vectors, the anatomy vector
  byte by byte, the function's output (signed with a key generated in the test) accepted by that verifier for its car and refused for
  another, every error code and its text, the order of the calls, nothing logged (no code, hash, key or token), CORS, the configuration.
- `scripts/db-checks/installer_activation.mjs`: **runs migration 0096 in an in-memory Postgres (PGlite)**: every rule above, the
  moderators' functions, the immutable audit, the privileges and row level security (83 checks). Manual: `npm install --no-save
  @electric-sql/pglite` first (the project does not depend on it; adding it as a dev dependency would put this in `npm test`: a decision).
- `src/installerActivationMigration.test.ts`: the shape of the migration (RLS, no policy, no grant, who may execute what, assert_moderator).
- `src/lib/installerActivation.test.ts`, `src/pages/ActivateInstallerPage.test.tsx`, `src/components/InstallerActivationAdmin.test.tsx`.
- Interop (by hand, 2026-12-05): a code produced by the handler with a generated key was verified by the contract's reference
  implementation for the right car, the last day, the day after, another car and a clock behind.
- **Not tested:** a real Supabase project (nothing applied or deployed), the real `supabase.functions.invoke` path and CORS from the
  browser, the installer's own PowerShell verifier on a code from this function, and the pages' look on a screen.

## Addendum (#159): the car reports its code; moderator status and a one-click re-issue

**Status:** built on the branch of #159. Migration `0097` **not applied**, `car-device` and `installer-activation` **not redeployed**, site **not
deployed**; the car side (vigo-hack #734) is built offline and not on a car. Everything below is offline-tested only.

The lead's decision (2026-12-05): the car tells WikiVigo the **same opaque request code** the tester pastes, in two places it already uses, so
the site can (1) show moderators whether an activated car is really a linked car, and (2) let a tester ask for a new code for their own linked
car with nothing pasted. As before, the site never sees a car id and the code is an opaque string with check characters. **The first
activation still needs the paste** (a stock car runs no Mi Vigo yet): this is for detection and for after the install.

### How the car reports it (the wire; `car-device`)

| Where | Key | Rules |
|---|---|---|
| The orders poll (every 10 s while the car is awake, linked and online) | `act`: `{"req": "<five groups of four>"}` | exactly one key; sent in every poll; the reply is unchanged |
| The first part of «Enviar diagnóstico» (`diag_put`) | `car`: `"<five groups of four>"` | part 0 only, the owner pressed send |

- **Lenient.** A malformed `act` or `car` (another key, a wrong shape, a wrong check) is **dropped**: the poll or the upload goes on. Only a
  malformed `guest` still refuses a poll. The Edge Function checks the shape; **the database checks the 20 check bits** (the boundary).
- **Older car or server:** a car that sends nothing is unchanged; a server without this change ignores the keys. `car_poll_orders` and
  `car_submit_diag_part` each keep **one overload** (new parameters with defaults); without `act` the reply is byte-identical.
- **Stored per linked screen** (`car_devices.act_car_hash`, `act_seen_at`), written **only when it changes** (its timestamp is refreshed at
  most once an hour), and **cleared when the screen is unlinked** (a trigger on `revoked_at`); gone with the row. No client role can read the
  columns; nothing is logged beyond a shape error.
- **Pins** (`carDeviceAct.test.ts`; the car's tests carry the same bytes): `{"v":1,"action":"orders","device_id":"6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f","ts":1763640000000,"live":null,"act":{"req":"BYVS-TRMY-CGAQ-5FQR-AH6A"}}`
  (a made-up car).

### What the site does with it

| Who | What they see | Source |
|---|---|---|
| A moderator, per car of an allow-listed account (Moderación › Instalador) | **Vinculado** (a screen of the account's own vehicle reports it, with when it was seen) · **Visto en otra cuenta** (only another account's screen reports it) · **Sin ver** (no linked screen reports it now: never, or it was unlinked). A car that is also seen under another account carries a note («también visto en otra cuenta»): **a flag, never a block** | `admin_installer_activation_list` (`status`, `last_seen_at`, `other_account` per car) |
| A tester, on «Activar el instalador» | «Tu auto está activado y vinculado» with when it was seen, and the button **«Pedir un código nuevo para mi auto vinculado»** (for a linked car that was never activated: «Pedir el código para mi auto vinculado») | `my_installer_activation()` (`cars`, `linked_car`: **no hash, nothing about another account**) |
| A moderator, in the private reports repository | the report's issue header has one line `Car: <code>`; never the title, never a comment, nothing public | `car_claim_diag_issue` returns the stored hash; `diagIssues.ts` writes the line |
| Anyone in «Descargar» of a diagnostic (the vehicle's members and moderators, signed in) | a first line `car=<code>` in the text, when the report had one | the report JSON's `car` |

### The one-click re-issue (`issue_linked`)

`POST installer-activation` with `{"v":1,"action":"issue_linked"}` (no request code). The car is the hash that a **linked screen of the
caller's own vehicle** reports (the vehicle's creator or a member with the control role; the most recently reported screen wins). Then it is the
same function: signed in → allow list → not revoked → **daily limit (the request counts)** → the car → **distinct-car limit** (a car already in the
set is the same car and does not count twice; a new one counts) → sign → audit row. One more refusal, `no_linked_car` (409): «Todavía no vemos el
código de tu auto. Prendé el auto con internet y probá de nuevo en unos minutos, o pegá el código de pedido del instalador.» The trust is that of
a pasted code (the code came from a screen that signs its own calls, and the tester could paste any code anyway); the limits bound it.
`installer_activation_begin` gained `p_linked boolean default false` for this; a pasted code's call is unchanged.

### Decisions to confirm and what is not covered

1. **«Sin ver» cannot tell «never seen» from «was linked and then unlinked»**, because unlinking deletes the code (the lead's rule: per-device state,
   deleted on unlink). Keeping a history would need a separate table.
2. **The «other account» flag shows no names.** A moderator sees that another account's screen reports the car, not whose. Showing the vehicle's
   member names (as the diagnostics list does for moderators) is a small addition.
3. **The timestamp is refreshed hourly**, not on every poll: «last seen» for a car comes from the screen's own `last_seen_at`.
4. The diagnostics page's plain-text download shows `car=` to the vehicle's members and moderators only (they can read the report anyway).
5. **Targeting a release to one car** (the lead's future idea) is **not built**; the stored code lets a moderator find the vehicle of a poll or a
   report, and the existing per-vehicle mechanisms (the beta membership, rollout caps) could then be used.

### Owner steps to turn it on (none is done; each needs the lead's explicit OK)

1. **Apply `0097`** (after `0096`, which is applied): `npx supabase migration list`, `npx supabase db push`, then `npm run gen:types` (commit the
   regenerated `src/lib/database.types.ts`; it was extended by hand).
2. **Deploy both functions:** `npx supabase functions deploy car-device` and `npx supabase functions deploy installer-activation`
   (keep `verify_jwt = true` on the second). Order: the migration first; both functions are safe before the site.
3. **Deploy the site** (standing authorization after merge): `npm run deploy` from up-to-date `main`.
4. **A Mi Vigo release** with the car side (vigo-hack #734), then a car check: its log shows the first four characters of the code once; they
   equal the first four of the installer's «Código de pedido» for that car. Then, with a listed account linked to that car: the moderators' list
   shows **Vinculado**, and the tester's page shows the button.

### Test plan (offline)

- `supabase/functions/_shared/carDeviceAct.test.ts`: the parser (what is dropped), the byte pins, `p_act` / `p_car` only when well formed, the
  reply unchanged, nothing logged. `installerActivationLinked.test.ts`: the re-issue (the database's car is signed, the same rules, `no_linked_car`,
  the same errors). `diagIssues.test.ts`: the header line, never the title, absent without a code.
- `scripts/db-checks/installer_activation_car_code.mjs`: **migrations 0096 + 0097 in PGlite** (stubs of the older car tables): the parser against a
  reference written in the script over 300 random codes and typos, stored only on change, the hourly refresh, malformed ignored, the reply identical,
  unlink clears, the re-issue and its limits, the status views (nothing about other accounts for a tester), the report's code, privileges. Manual:
  `npm install --no-save @electric-sql/pglite` (or `PGLITE=<path to dist/index.js>`).
- `src/installerActivationCarCodeMigration.test.ts` (the shape of 0097), `src/lib/installerActivation.test.ts`, `src/lib/carDiagnostics.test.ts`,
  `src/pages/ActivateInstallerPage.test.tsx`, `src/components/InstallerActivationAdmin.test.tsx`.
- **Not tested:** a real project, the real poll from a car, the pages' look on a screen, `supabase.functions.invoke` against the deployed function.
