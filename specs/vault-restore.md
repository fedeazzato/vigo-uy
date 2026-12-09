# Bóveda: the connected screen gets the saved privacy keys back, through WikiVigo (#175 #176 #177 #178)

**Status:** four parts, each its own issue and pull request, stacked in this order. **Nothing is applied or deployed:** migration `0098`
**not applied**, `car-device` **not deployed**, site **not deployed**. Step 3 of fedeazzato/vigo-hack#336 (the project lead decided on
2026-12-09 that retrieval is wanted; typing the 24 words on the screen was dropped on 2026-11-30). Follows `vault-keys.md` (step 1, live) and
`vault-find-key.md` (step 2, live). The screen's side is in the car repository.

| Part | Issue | What | Status |
|---|---|---|---|
| 1 | #175 | Migration `0098_vault_restore.sql`, its checks, the notice kind | In this pull request |
| 2 | #176 | The envelope library, the fixed vector and this spec's vector section | Pull request of #176 |
| 3 | #177 | `car-device` actions `restore_request`, `restore_poll`, `restore_done`; the browser's answering function | Pull request of #177 |
| 4 | #178 | The page on `#/mi-vigo/boveda/auto`, the «Tu auto pide la clave» card | Pull request of #178 |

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

### R2. The envelope (part 2)

Written when #176 is delivered: the tag, the key agreement, the key derivation, the sealing, the padding, the order of the keys, and the
fixed vectors that pin the screen's code to the page's.

### R3. The `car-device` actions (part 3)

Written when #177 is delivered: `restore_request` (`request_id`, `car_epk`, `tag`), `restore_poll` (`request_id`), `restore_done`
(`request_id`, `result`), the error names `no_secret` 404 and `restore_limit` 429, the strict bodies and the replies built field by field.

### R4. The answering function in the browser (part 3)

Written with R3.

### R5. The page (part 4)

Written when #178 is delivered.

## Owner steps

Needs the lead's explicit OK for each step (METHODOLOGY section 6). **Order: migration, `car-device`, site, then the car release.** All four
pull requests are reviewed first; nothing is applied before every part is merged.

1. Check that no other migration took `0098` (`main` is at `0097` today) and run the checks.
2. Apply: `npx supabase migration list` (only `0098` pending), then `npx supabase db push`.
3. `npm run gen:types`. It should change nothing in `src/lib/database.types.ts` beyond formatting (the file is hand-edited until then); commit any
   difference.
4. Deploy the function (part 3): `npx supabase functions deploy car-device --no-verify-jwt`.
5. Squash-merge the pull requests in order, deploy the site from an up-to-date `main` (`npm run deploy`), with `VITE_VAULT_RESTORE` on (part 4).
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
- [ ] Parts 2–4.
- [ ] Applied and deployed (owner steps).
- [ ] With a real passkey and a car (the verification issue after the deploy).

## Test plan

- Vitest: `vaultRestoreMigration.test.ts` (the migration's shape), `vaultAccess.test.ts` (the rule), `notifications.test.ts`.
- Manual, outside `npm test` (needs PGlite): `scripts/db-checks/vault_restore.mjs` — every migration but two (0032, 0034: an extension and a seed
  PGlite lacks) in order, then the requests, the three car calls with the real signed-device guard of 0045 / 0052, answering and refusing, the
  limits, expiry, privileges and row-level security.
- Not possible offline: applying to the real Supabase project; PostgREST's grants as seen by a browser; a real passkey; a car.

## Known limits

- The answer is stored for at most the request's life (10 minutes, plus up to 3 more once answered). Backups may keep it for longer; it stays
  sealed for the screen's one-time key and the code, neither of which the server ever holds.
- `[unverified]` The migration ran only on PGlite (not Supabase): triggers, grants and row-level security behave as in PostgreSQL there, but
  `supabase`'s own roles and PostgREST are stubs.
