# Bóveda: the connected screen gets the saved privacy keys back, through WikiVigo (#175 #176 #177 #178)

**Status:** four parts, each its own issue and pull request, stacked in this order. **Nothing is applied or deployed:** migration `0098`
**not applied**, `car-device` **not deployed**, site **not deployed**. Step 3 of fedeazzato/vigo-hack#336 (the project lead decided on
2026-12-09 that retrieval is wanted; typing the 24 words on the screen was dropped on 2026-11-30). Follows `vault-keys.md` (step 1, live) and
`vault-find-key.md` (step 2, live). The screen's side is in the car repository.

| Part | Issue | What | Status |
|---|---|---|---|
| 1 | #175 | Migration `0098_vault_restore.sql`, its checks, the notice kind | In this pull request |
| 2 | #176 | The envelope library, the fixed vector and this spec's vector section | In its pull request |
| 3 | #177 | `car-device` actions `restore_request`, `restore_poll`, `restore_done`; the browser's answering function | In its pull request |
| 4 | #178 | The page on `#/mi-vigo/boveda/auto`, the «Tu auto pide la clave» card | In its pull request |

## Context

Read at `64d8112` (`main`):

- `[code]` A connected screen can already ask what the account holds (`key_status`, 0093) and prove the owner's inbox key (`inbox_confirm`,
  0093). It cannot get a saved key back: the vault is closed to everything but the owner's passkey in a browser.
- `[code]` After a data reset the screen has no key. Recordings made earlier open only with the key that made them, so the owner needs the
  saved keys back **on the screen**, without typing 24 words there.
- `[code]` One address already exists for a screen's QR: `#/mi-vigo/boveda/auto?k=<code>` (`VaultCarPage`, 0093). Step 3 reuses it: the
  page tries the code against every open request of the owner (confirmations and restore requests), so scanning and typing are one path.

Decisions (project lead, quoted in the car repository's design): the key comes back **only through WikiVigo's vault**; a **QR with a
one-time code** authenticates the exchange (no comparing short codes); **only the account that connected the screen may answer**; the vault
keeps up to 6 keys and a retrieval brings **all** of them; **the narrow exception** for server functions that test whether a key exists
(2026-12-01). Not re-asked here.

## Requirements

### R1. The requests (migration `0098_vault_restore.sql`, part 1)

Table `vault_restore_requests`: `id` (chosen by the screen), `user_id`, `device_id`, `car_epk` (the screen's one-time ECDH P-256 public key, SPKI
base64), `tag` (HMAC under the on-screen code, R2), `state`, the sealed answer `epk` / `iv` / `ciphertext`, `result`, dates.

States: `pending` → `answered` → `done` | `failed`; also `cancelled`, `rejected`, `expired`.

| Rule | Value |
|---|---|
| Life | 10 minutes; once answered, at least 3 more to collect |
| Open requests | One per screen (partial unique index); a new request cancels the previous one |
| Answer | One per request. **It exists only while the state is `answered`:** a check constraint says so, and a trigger (`vault_restore_10_wipe_answer`) wipes it whenever a row leaves `answered`, whichever function does it. Wiped by done, failed, cancelled, rejected and expired |
| Who answers | Only the account that connected the screen (`car_vault_recipient`), only for a screen not disconnected; the database refuses any other (a family member who did not connect it sees nothing) |
| Limits | 6 requests per screen and 10 per owner in 24 hours (`restore_limit`); an answer is one of the 20 vault writes a day (0046) |
| Collecting | Repeatable until the screen confirms; only that screen (signed) can |
| Rows | Deleted 30 days after creation (by the next request) |
| Expiry | Swept by the next car call; an `answered` request that was collected in time still accepts a late `ok` |
| Nothing to bring | `no_secret` when the account holds no saved key and no sending that can still be opened |
| Notice | On `ok`, one notification `car_vault_restore` for the owner: «La pantalla «…» recibió tu clave de privacidad. Si no fuiste vos, desconectala.» |

Clients read their own rows **without** `epk`, `iv`, `ciphertext` (not granted); every write goes through a function. Car functions
(`car_vault_restore_request`, `_poll`, `_finish`) run only for the service role after `car-device` verified the signature, and start with
`car_device_accept` (`_poll` on the `poll` budget, so waiting does not use up the 120 other calls an hour). The owner's functions
(`answer_car_vault_restore`, `reject_car_vault_restore`) are for `authenticated`.

#### The vault rule: what this adds, and what it is not (a decision for the project lead)

CLAUDE.md says no function reads a vault table except the listed exceptions, and the 2026-12-01 decision allows `SECURITY DEFINER` functions
that only test whether a key exists. This change touches the rule in two places, both visible in `src/test/vaultAccess.ts`:

1. **One function is added to `ALLOWED`:** `car_vault_restore_request`. It names `vault_items` (`user_id`, `kind`), `vault_inbox` (`user_id`,
   `kind`, `key_id`) and `vault_inbox_keys` (`user_id`, `key_id`) only in `exists (…)` tests, and answers `user_id`, `owner`, `expires_in` (the
   `returns` list). This is what the lead's decision foresaw («Appendix B's functions only test whether a key exists»).
2. **One table is named in a new list, `TRANSIT_TABLES`:** `vault_restore_requests` holds a ciphertext (the answer), so the test that refuses
   a new table with ciphertext would refuse it. It is **not** a vault table: it holds no vault data at rest, only an answer sealed for one
   request, readable with the screen's one-time private key and the code on its screen, kept at most minutes and wiped. `car_vault_restore_poll`
   is the one function that hands it over (only to the screen that asked, only while `answered`). The lead decides whether this is acceptable;
   `src/vaultRestoreMigration.test.ts` holds the table to its own rules (no client grant of the answer, the constraint and the trigger, the
   poll's branch, no other function reading the answer columns).

### R2. The envelope (part 2, `src/lib/vault/restore.ts`)

The screen shows a one-time **code** (12 characters of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, uniform, about 59 bits; the alphabet and
normalizing are those of `carConfirm.ts`) and makes a one-time ECDH P-256 key. Both exist only in the screen's memory. The browser proves
the code to itself with a **tag**, seals the keys for that one request and answers. The server only ever sees public values and the sealed answer.

`0` is a zero byte, ids are lower-case UUIDs, `car_epk` / `epk` are SPKI base64, the kind is `dashcam_recovery`, tags and ciphertexts are base64.

```
tag    = HMAC-SHA-256(key = utf8(code), "vigo-vault/restore-tag/v1" 0 request_id 0 kind 0 car_epk)                      44 characters
shared = ECDH-P256(browser one-time private, car one-time public)                                                        32 bytes
aesKey = HKDF-SHA-256(ikm = shared ‖ utf8(code), salt = utf8(request_id),
                      info = "vigo-vault/restore/v1" 0 user_id 0 kind)                                                   32 bytes
ct     = AES-256-GCM(aesKey, random 12-byte IV, plaintext,
                     aad = "vigo-vault/restore-aad/v1" 0 user_id 0 kind 0 request_id 0 car_epk)                         ciphertext ‖ 16-byte tag
```

- **Plaintext:** 1 to 6 distinct canonical keys (24 lower-case words, single spaces), one per line (`
`), padded with spaces (`0x20`) to
  **1024 bytes**. Six keys need at most 863 bytes. The ciphertext is therefore always 1040 bytes: **1388 base64 characters**, which hides
  how many keys are saved. The screen removes trailing spaces, splits on `
` and checks each key (the 24 words and their checksum) as it
  does for any key it receives.
- **The browser checks the tag first.** A request whose tag does not come out under the code (the server swapped the screen's key, or the code
  is another request's) gets nothing sealed. The tag binds the request id, the kind and the screen's one-time key; the AAD binds the user, the
  kind, the request and the screen's key, so an answer cannot be replayed to another request, user or screen.
- **Order, set by the browser** (`orderRestoreKeys`): keys saved before the request, newest first; then those saved during this answer, from
  other screens first and from the requesting screen last. **The screen applies them from last to first**, so the first one ends as the key in
  use and every other one is kept. After a reset this makes the newest old key the one in use, not an unsaved one the screen made meanwhile.
- `RestoreError` codes `bad_tag`, `bad_keys`, `cannot_open`, `bad_input`; their messages never contain a code or a word.

#### Fixed vector (public test data)

Made with Node's `crypto` by `scripts/vault-vectors/restore_vector.mjs`, **apart from the library** (`restore.test.ts` seals to exactly this
ciphertext with the one-time key and the IV below, and opens it). The keys are those of `inboxVectors.ts`, the words entries 3, 4 and 5 of
`testVectors.ts`. None of it protects anything. The screen's code pins the same values (a later job in the car repository).

| Field | Value |
|---|---|
| code | `K7QM2XWDH4RT` |
| request id | `9c4e2a10-7b3d-4f6a-8e15-2d0b7a6c1f38` |
| user id | `6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f` |
| kind | `dashcam_recovery` |
| screen's one-time private key (PKCS#8) | `MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgcXBnoHvJPyrJHv5D8zBCm8XKujfUgslXNoYpFb815tmhRANCAARBAKYYJDrvZ6YL0z/wWmfTtbwej6k3gVqH0T7Ke6/5BNZpfbARStZSMo+SGl0C2ADqhlqt8g7d60lcb5aHSijF` |
| screen's one-time public key (`car_epk`) | `MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEQQCmGCQ672emC9M/8Fpn07W8Ho+pN4Fah9E+ynuv+QTWaX2wEUrWUjKPkhpdAtgA6oZarfIO3etJXG+Wh0ooxQ==` |
| browser's one-time private key (PKCS#8) | `MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg1q5G8SpQbfuh64iNQR7KcUhrZvXQexL7wVpBUgU1QqGhRANCAAQxYIGkP/Hc1pP61jGwM3n66XnsFEGfos19MR+L5Jyqj5tCiMZENriZMioX2Y8sg64n/URw0XEpT/VvXWFyqwJD` |
| browser's one-time public key (`epk`) | `MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEMWCBpD/x3NaT+tYxsDN5+ul57BRBn6LNfTEfi+Scqo+bQojGRDa4mTIqF9mPLIOuJ/1EcNFxKU/1b11hcqsCQw==` |
| key 1 | `rivup tebap zidob batug lemuk nomiz bukeg kutas genek sadif pefop gisiz kevon mugos zutof salu gakav galom bumu guler tidiz defu vamep rarab` |
| key 2 | `fisin musut gokud sepo gakav zavol zofab nupog tipo tisab vamep pofa fivub redub fazuv nokir bopaz moliz vizuv durip tepe vuvon pomab tileb` |
| key 3 | `resek gater telo nizif figap pumel nita larur vukuv zami goder zemab fenob retev marum lire mokut pokur gamad nenu takug bolaf zaniz ridev` |
| IV | `AQIDBAUGBwgJCgsM` |
| **tag** | `lcDiMFqojmSVq9TGsrP55PQ0W2Z/gWR9DH9nn5KEh0Q=` |
| shared secret (hex) | `49b8d172094cf033a01e3a5e477f6055315fd1f5eaf008a36b2fb589cb9ff306` |
| AES key (hex) | `7944fefc8a25e6beb58d612d40b1e8e13a30f74ca850c69d20589d3c01e3d81b` |
| **ciphertext** (1388 characters) | `vxnT14wxt+WF5vpfrOkNb6yP/r0rbRls38nNroFqHNeeR+aP0fz7bUwYN1PsyE0oniO1/b+ezwafth2noWqsBnk5i7Lp4aitzB9S4JwLFhsUtdXL4D0XbIEmPLgwBlwjZ9aeflqNZbtb6CTrvnMyDadkyF3jgIodx1ACDI/DJX+IzSMkkTO4hKgHd/vO92VAIkiL9Nmtn6ZkHVhkPP3ZJ/MgIMMOB2bD5lnDpnRAFCeEP3hB89YfK7qusgChAFzL5CXsHIOGj3fYz8aKyRrnUTUfE1atIrevnXyB77SMo/JWqWFzR3MoZGHLfv7U7tWGDf81X6/qQ3JAxw89nnfMw0aIltIXUemD1DH2gWLHUNY1s4uYygQaYygrTmh5al0Co1UPLQsY/N243IHF0C0OEvJtrXmjDdvsAZ/dGNg2NYMV8hbjmNq5kjAZOKWGn11QMbnMyceL6HnAsYEPnuzcgOnhVY1WVxkIlaKFE+R/pQTUuf4oG7qSEgNqPigYZtYoTlIQ87Did9YPlrr12w0S8nT2mzjvuWdTJZkCZM9491BVh8C/3YUgYAgX38v64N/1FR45egaDc6NjE5Ek5b4t66QYk1fXDMlpTNHwfPFM7tHK5tDp1K0oXqeTU98QCAmyu9kjPA/9hHQOarak+S1bztT+y5dAAJFqWOWX6VfSgIf5dnuSOzFU1m78iXYywkY4CJGd2bfS3iHAHxEiG9RhWMa3NmU7Bn+VLYTckzrwnrKWdu9v9YrCWlxZvcICX4RSm3y4UbitomPIrnLzMHGczxxqnmtAQIzeBcCUlx4ACGCiADk0AhbD/hLWKfbKblxS43FxuyMyIuXQFRM3IKH9JGfJaLJK1QLcRU6LM7NkU9gSQiNQs4JW3DfoLGDGKrlPU7Afh8LAUJmCzNAW+OLpsaSr0TaokMAOSRDzp3DYNNWhktyNLlebA10f915yJefqAHivTdsPfUVPglWYm2RDlAr4BAtmckb03cGK1PUkSja9E9rgip3LbzSy6AMR0DJL1jY/GM++aWv9AVhxWHLQ9wsp0KmDn3iBXeDsIMRcx8oRAc8UNBWnVInybXCXDdHpF/JZtUaOqz1TcWq/f072HXgSiVnLpxocJYMtuYsvOf/2Imiu1YssZm8pYCBJRfHdLyrSO/XGZSh1yydEbZf7PcaFkEIYpEQIsxzny+TMl+7hOwcr8SWaYyax3eHvayy2QaP1rsURLlLQDgOQv6ZinBkZTxSw0UIsBHJbhXpKsKb6x9FZczrqBjtGYSTOiyFo1G+h4D6FuRd+i3I+DM9e8aC+oINxRt2UYeE4fmb3q3A/gFMpLmUAfh1a+Ui1ZcD6lpzwqkdtl/CmkG3rPSb7Exiswee9M6uruEOEK/M+zCw=` |

Plaintext: the three keys joined with `
`, then spaces up to 1024 bytes.

### R3. The `car-device` actions (part 3, `supabase/functions/_shared/carDevice.ts`)

Three more actions of the signed `car-device` function. Every body is signed by the screen's device key and checked (signature, then clock,
then the budget) **before** any database call, like the other actions; every body is strict (an unknown key is a refusal) and every reply is
built field by field, so nothing the database row happens to hold can leave. Bodies, logs and answers are never logged.

| Action | Body (besides `v`, `action`, `device_id`, `ts`) | Reply (besides `ok`, `server_time`) |
|---|---|---|
| `restore_request` | `request_id` (UUID the screen made), `car_epk` (its one-time P-256 public key, SPKI base64), `tag` (R2, 44 characters of base64) | `user_id`, `owner` (the name or null), `expires_in` (seconds) |
| `restore_poll` | `request_id` | `state`, `expires_in`; **only while `state` is `answered`** also `epk`, `iv`, `ciphertext` (1388 characters, checked) |
| `restore_done` | `request_id`, `result` ∈ `ok`, `cannot_open`, `bad_words`, `save_failed`, `cancelled` | nothing more |

- The code is never part of any body: only the tag, which cannot be reversed into the code.
- A poll of any other state never carries an answer, whatever the row holds; an `answered` row whose answer is malformed is a server error and
  is not handed over.
- Errors: the existing ones, plus `no_secret` 404 (nothing saved to bring back), `restore_limit` 429 (too many requests in a day) and, from the
  three new functions, `no_request` 404, `no_owner` 404 and `bad_request` 400. A name the function does not know is `server` 500.
- Polling spends the same per-screen budget as every other signed call (`car_device_accept(device, ts, 'poll')`).
- Tests: `carDeviceRestore.test.ts` (parsers, signature before the database, field-by-field replies, the answer only while answered, the logs).

### R4. The answering function in the browser (part 3, `src/lib/vault/vault.ts`, `vaultApi.ts`)

`answerCarRestore(user, keys, privateItem, request, code, ticked)`, in this order, with **one** passkey prompt:

1. The request's tag is checked under the code first. A code that is not this request's, or a screen key the server swapped, stops here:
   nothing is saved and nothing is sealed.
2. The passkey opens the data key. Every saved Dashcam key is opened; one that cannot be opened (or is not a recovery code) is left where it is
   and not sent.
3. Each ticked waiting sending is opened with the inbox private key, saved like any other key (`source: 'car'`; one already saved is not added
   twice) and removed from the waiting list. A sending that cannot be saved stops everything: nothing is sent, and the result says how many were
   saved before it.
4. The keys are ordered (R2: saved before the request, newest first; then those saved now, other screens first, the requesting screen's last),
   sealed for this request and stored with `answer_car_vault_restore`.

`fetchCarRestores` lists the owner's pending, unexpired requests (the answer columns are not readable by the browser); `answerCarRestore` and
`rejectCarRestore` call the two functions of R1. A server without 0098 answers that bringing the key is not enabled yet.
Tests: `vaultRestore.test.ts` (fake passkey, fake vault, the screen's half through `openRestoreAnswer`).

### R5. The page (part 4, `src/pages/VaultCarPage.tsx`, `src/pages/vault/CarRestorePanel.tsx`, `CarRestoreCard.tsx`)

**Switch.** `VITE_VAULT_RESTORE=1` (`src/lib/vault/restoreFlag.ts`). Off, the page and the card never read `vault_restore_requests` and behave as
before. It is **not** set in `.env.production` by these pull requests: merging deploys the site, and the page must not appear before `0098`
and the function are live. Turning it on is one line in `.env.production`, committed at the owner steps with the lead's OK. It sits on top of
the car way (`VITE_VAULT_INBOX`); both are on in production.

**The address.** The screen's QR is `<site>#/mi-vigo/boveda/auto?k=<code>`, the same route as «Confirmar desde el auto» (the car prints `?k=`, never
change it). The code is taken out of the address at once and kept only in the page's state; it is never sent or stored. The owner can also type
the 12 characters («Código de la pantalla del auto»), in any layout. The code is matched against the tags of the owner's **pending** restore
requests (`findRestoreRequest`) and against the pending confirmations (`findCarRequest`) alike; the two tags differ, so one code is one kind.

**What the owner sees** (plain Latin American Spanish, voseo; buttons are infinitives; no emoji; 44 px targets):

| Situation | Text |
|---|---|
| Request found | «La pantalla «{name}» pide la clave de privacidad de tu dashcam.» · «Tenés {n} claves guardadas en tu Bóveda.» |
| Waiting sendings the published inbox key opens | One tick box each, **unticked**: «Guardar y enviar también la que envió «{name}» el {date} a las {time}» |
| Warning | «Seguí solo si estás frente a esa pantalla y vos tocaste «Traer» en el auto. La clave viaja cifrada: solo esa pantalla, con el código que muestra, la puede abrir.» |
| Buttons | «Enviar a mi auto» (one passkey prompt) · «No fui yo» (rejects; no prompt) |
| Sent | «Enviada. Mirá la pantalla del auto.» (+ «Se guardó 1 clave más en tu Bóveda.» when sendings were ticked) |
| No match | «Ese código no corresponde a ningún pedido abierto de tu cuenta. Puede haber vencido (10 minutos), estar mal escrito, o la pantalla estar conectada con otra cuenta.» |
| No passkey | «Primero activá la Bóveda con una llave de la Bóveda…» (nothing to send) |
| No saved key and nothing ticked | «No hay claves guardadas en tu Bóveda.»; «Enviar a mi auto» is disabled |
| Passkey cannot be used here | the existing notice; «Enviar a mi auto» is disabled |

- A request for the saved keys needs a passkey and a saved key (or a ticked sending), **not** the permission for the car's sendings; a
  confirmation still needs it.
- What the page calls «sent» is «stored for the screen». That the screen received it is told by the notice of R1 («El auto recibió la clave»,
  `car_vault_restore`), which the page does not poll for.
- A ticked sending counts as coming from the requesting screen when its screen's name equals the request's (a name match: it only changes
  the order of the answer, R2).
- **The card.** On top of the Bóveda (`CarTopCards`): «Tu auto pide la clave», one block per pending request, with «Escribir el código» (to this
  page) and «No fui yo». Nothing is shown when no screen asks or the list cannot be read.
- The title of the page is «Pedido del auto» with the feature on, «Confirmar desde el auto» with it off.
- Tests: `VaultCarPageRestore.test.tsx` (17 tests: real vault crypto and envelope, a fake passkey, the screen's half through
  `openRestoreAnswer`; also that a confirmation still works with the feature on and that nothing is read with it off).

## Owner steps

Needs the lead's explicit OK for each step (METHODOLOGY section 6). **Order: migration, `car-device`, site, then the car release.** All four
pull requests are reviewed first; nothing is applied before every part is merged.

1. Check that no other migration took `0098` (`main` is at `0097` today) and run the checks.
2. Apply: `npx supabase migration list` (only `0098` pending), then `npx supabase db push`.
3. `npm run gen:types`. It should change nothing in `src/lib/database.types.ts` beyond formatting (the file is hand-edited until then); commit any
   difference.
4. Deploy the function (part 3): `npx supabase functions deploy car-device --no-verify-jwt`.
5. Squash-merge the pull requests in order (merging does not turn the page on: `VITE_VAULT_RESTORE` is not set yet), then add
   `VITE_VAULT_RESTORE=1` to `.env.production` and deploy the site from an up-to-date `main` (`npm run deploy`) (part 4).
6. Only then publish the car release that brings the screen's side.

## The way back

- **Database:** leave `0098` in place; it rewrote no data and no earlier function changed. The table is empty after a month; a change goes in a
  new migration.
- **Function:** deploy the previous `car-device`: a screen with the new release then gets `bad_request` for the new actions and keeps working
  for everything else.
- **Site:** revert and deploy: the page and the card disappear; a screen's request just expires.
- **Car:** publish the previous apps first if the server is rolled back.

## What installed cars and the deployed site do at each step

| State | Cars installed today | Cars with the new release | Page |
|---|---|---|---|
| Today | Unchanged | not released | Today's |
| `0098` applied | Unchanged (no earlier function changed) | not released | Today's |
| `car-device` deployed | Unchanged | Can ask; nobody can answer yet | Today's |
| Site deployed | Unchanged | Everything works | New |

## Acceptance criteria

- [x] Part 1: migration, table, functions, grants, trigger and constraint; run end to end on a scratch Postgres (all earlier migrations, then
      the 140 checks of `scripts/db-checks/vault_restore.mjs`).
- [x] Part 1: `vaultAccess.test.ts` lists the new function and table; `vaultRestoreMigration.test.ts` holds the shape.
- [x] Part 1: `database.types.ts` (hand-edited) and the notice kind in `src/lib/notifications.ts`.
- [x] Part 2: the envelope, with a vector made apart from the library.
- [x] Parts 3 and 4: the actions, the answering function, the page and the card (behind `VITE_VAULT_RESTORE`).
- [ ] Applied and deployed (owner steps).
- [ ] With a real passkey and a car (the verification issue after the deploy).

## Test plan

- Vitest: `vaultRestoreMigration.test.ts` (the migration's shape), `vaultAccess.test.ts` (the rule), `notifications.test.ts`.
- Vitest (part 4): `VaultCarPageRestore.test.tsx`.
- Vitest (part 3): `carDeviceRestore.test.ts` (the three actions, signed, with a fake database), `vaultRestore.test.ts` (answering end to end with a fake passkey).
- Vitest (part 2): `restore.test.ts` (31 tests, real WebCrypto in Node): the fixed vector both ways, a round trip with 1, 2, 3 and 6 keys, the swapped screen key, wrong code, other request, other user, tampering and replay, the padding, the order.
- Manual, outside `npm test` (needs PGlite): `scripts/db-checks/vault_restore.mjs` — every migration but two (0032, 0034: an extension and a seed
  PGlite lacks) in order, then the requests, the three car calls with the real signed-device guard of 0045 / 0052, answering and refusing, the
  limits, expiry, privileges and row-level security.
- Not possible offline: applying to the real Supabase project; PostgREST's grants as seen by a browser; a real passkey; a car.

## Known limits

- The answer is stored for at most the request's life (10 minutes, plus up to 3 more once answered). Backups may keep it for longer; it stays
  sealed for the screen's one-time key and the code, neither of which the server ever holds.
- `[unverified]` The migration ran only on PGlite (not Supabase): triggers, grants and row-level security behave as in PostgreSQL there, but
  `supabase`'s own roles and PostgREST are stubs.
