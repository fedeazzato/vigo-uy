# Bóveda: a screen asks what the account holds, and the owner confirms the inbox key (#41)

**Wording since the privacy-key change (fedeazzato/vigo-hack#491, #501):** the texts quoted below use the older names. Today's names are in `vault-keys.md` («Wording: one name for the owner's key»): «clave de privacidad», «las 24 palabras», «Bóveda», «Permitir que el auto envíe la clave», «Renovar el permiso».

**Status:** implemented on the branch of #41; migration `0093` **not applied**, `car-device` **not deployed**, site **not
deployed**. The pull request is held until the owner steps below. Step 2 of fedeazzato/vigo-hack#336, with
fedeazzato/vigo-hack#338. Follows `vault-keys.md` (step 1, live). The screens in the car are in the car repository
(`dashcam/VAULT_RESTORE.md`).

## Context

A linked car screen sends the dashcam's 24 words into the owner's vault (`vault-onboarding.md` Phase C). Read at `095182d`:

- `[code]` The screen cannot ask what the account already holds, so it cannot tell the owner that a key is saved before
  sending another one, for example after a factory reset.
- `[code]` The screen encrypts the words to whatever public key the server returns (`car_vault_inbox_key`, 0049). A server that
  answered with its own key could read what is sent from then on `[inferred]`, not tried.

Decisions (project lead): the car finds the saved key before sending and offers the choice; the car sends the words only to a
key the owner confirmed, checked with a one-time code shown as a QR (2026-12-01); the server's answer about the account is a
**narrow exception** to the vault rule, returning only counts, dates and key hashes, never ciphertext, enforced by a test
(2026-12-01).

Not in this change: sending a saved key back to the car.

## Requirements

### R1. A sending says which key it is (migration `0093_vault_find_key.sql`)

- `vault_inbox.ref text not null default ''`: the key reference of `vault-keys.md` R1, as the car computed it.
- `car_vault_inbox_put` gains `p_ref text default ''`; the old seven-argument signature is dropped, and calls with seven
  arguments still resolve. Nothing else changes: it adds, never replaces or deletes, and refuses the 7th waiting sending.
- `car-device` `inbox_put` takes an optional `ref` (`^[0-9a-f]{32}$`) and passes `p_ref` only when the car sent one.
- The database cannot check a reference against the ciphertext. The page still calls a key saved only after opening it.

### R2. What the account holds (`key_status`)

Signed action; body `{v, action:"key_status", device_id, ts, refs}` with 0 to 8 references. `car_vault_key_status` (service role)
runs `car_device_accept` and answers **only for the member who connected the screen** (`car_vault_recipient`; otherwise
`no_owner`, HTTP 404):

| Field | Meaning |
|---|---|
| `owner` | That member's display name (from `profiles`), or null |
| `saved`, `saved_at` | Dashcam keys in the vault, and the newest save date in ms (null with none) |
| `waiting` | Sendings to the current inbox key that are not saved yet |
| `refs[i]` | For the i-th reference asked: `saved`, `waiting`, `no`, or `unknown` (some stored key has no reference yet) |

**The narrow exception.** From the vault tables the function reads `user_id`, `kind`, `ref`, `key_id` and `updated_at`, and
answers the fields above. Never ciphertext, an IV, a wrapped key or anything of a passkey. `src/vaultAccess.test.ts` reads every
migration and fails when:

- any function or view other than the listed ones names a vault table (`vault_keys`, `vault_items`, `vault_inbox`,
  `vault_inbox_keys`), or a new table holds ciphertext without being listed;
- a listed function reads a column outside its list, a whole row, uses dynamic SQL, or (for `car_vault_key_status`) answers a key
  or a state outside the list.

The list is in `src/test/vaultAccess.ts`. The functions listed besides this one existed before (0046, 0049, 0092). The
`car-device` function also builds its reply field by field. Adding to the list is a decision of the project lead.

### R3. Confirming the inbox key

The screen accepts an inbox public key only when the owner's browser proved it, under a code the server never sees.

```
code     12 characters of ABCDEFGHJKMNPQRSTUVWXYZ23456789, uniform (about 59 bits), made by the screen
car tag  HMAC-SHA-256(utf8(code), "vigo-vault/inbox-confirm-request/v1" 0 request_id)
answer   HMAC-SHA-256(utf8(code), "vigo-vault/inbox-confirm/v1" 0 request_id 0 user_id 0 key_id 0 public_key)
```

`0` is a zero byte, ids are lower-case UUIDs, `public_key` is the SPKI base64 text, the tags are base64. A fixed vector pins the
page and the car (`src/lib/vault/carConfirmVectors.ts`).

1. The screen makes a request id and a code, sends `inbox_confirm` `{request_id, tag}` and shows a QR with
   `<site>#/mi-vigo/boveda/auto?k=<code>`, and the code as text. The request lives 10 minutes; a new one cancels the screen's
   previous one; at most 20 per screen in 24 hours (`confirm_limit`, 429).
2. The page (`/mi-vigo/boveda/auto`, signed in) takes `k` out of the address at once, finds among the owner's open requests the
   one whose car tag the code makes, and names the screen. A typed code works the same.
3. «Confirmar»: one passkey prompt; the page opens the vault's `vault_inbox_private_key` item, **derives the public key from the
   private half**, requires it to equal the published one with the same `key_id`, computes the answer tag and calls
   `answer_car_vault_confirm`. A mismatch confirms nothing and tells the owner to make a new inbox key. «No fui yo» rejects, with
   no passkey.
4. The screen polls `inbox_confirm_poll` (the `poll` budget of `car_device_accept`) and gets `state`, `expires_in` and, only while
   answered, `key_id` and `tag`. It fetches the inbox key as before, checks the tag with its code over **that** key, and keeps the
   key as confirmed. From then on it sends only to it; a different key (a new one made on the web, or another account) asks
   again.

Table `vault_inbox_confirms`: owners read their own rows without `key_id` and `tag`; every write goes through a function; rows
older than a day are deleted by the next request. These functions read no vault table.

### R4. The page

- The Bóveda shows «Tu auto espera tu confirmación» first when a screen waits, with «Escribir el código» and «No fui yo»; the
  «Recibir la frase desde el auto» steps mention the code. Behind `VITE_VAULT_INBOX`, like the rest of the inbox.
- Before `0093` is applied the Bóveda works as before (the card stays hidden); the confirmation page says it is not enabled.
- **Fits the Mi Vigo redesign** (`specs/my-vigo-ia.md` W3/W6/W7; `main` merged into the branch on 2026-12-02, after the hub and
  the area pages): `VaultPage` keeps its single `AreaHeader` (title «Bóveda», glyph `lock`); `CarRequestsCard` is the first card
  under it and takes the `screen` glyph (the car's screen), not an emoji. `VaultCarPage` is a page of its own under the Bóveda:
  one `AreaHeader` (`backTo` the Bóveda, «‹ Bóveda», glyph `lock`, title «Confirmar desde el auto») and a card with the `screen`
  glyph; no `PageHeader`, no emoji (`siteIcons.test.ts` scans every source, `VaultCarPage.tsx` too). The passkey is named from
  `lib/credentials` (`VAULT_KEY`: «llave de la Bóveda»), never «llave de acceso» (`credentials.test.ts`). The inbox key («Generar
  una llave nueva» on `VaultPage`) keeps its own wording and is not a «Llave de la Bóveda». The page needs nothing from
  `CarLinkProvider`: the request list already names the screen.
- **After #97** (`specs/vault-add-key-flow.md`): the cards on top of `VaultPage` (the request card, then the card of what the car sent) are
  rendered by `VaultInboxTop` from `src/pages/vault/`, and again on `/mi-vigo/boveda/agregar/auto`; `VaultCarPage` and its address
  `/mi-vigo/boveda/auto?k=` are unchanged, except that its «not ready» text now links to «Ir a recibir la clave» (`/agregar/auto`).

## Threat model

| Threat | What stops it | Left over |
|---|---|---|
| Database leak, operator, service key reading | Nothing new is secret: references and tags; the code is never stored | How many keys, their dates, which are equal |
| A server that answers its own public key | The screen needs the answer tag under the code; the server has neither the code nor a way to make the page vouch for another key | Denial of service |
| A server that guesses the code from the car tag within 10 minutes | 31¹² codes (about 59 bits), an HMAC each | Estimate: about 10¹⁵ HMACs a second would be needed |
| A stolen web session without the passkey | It cannot open the private half; it can publish another inbox key, which the next confirmation by the owner refuses | It can reject requests, and delete as before |
| A stolen session plus a view of the car's screen | The session could answer with a key of its own, made with the code it saw | Requires both at once |
| The QR link kept in the phone's history or sent by the camera app to its maker | One use, 10 minutes, taken out of the address | The code only; it opens nothing |
| A screen connected to the account asks `key_status` | Signed, revocable | It learns that keys exist, how many, since when, the display name, and whether a reference it holds is there |
| Someone in the car sends a key | Only adds, to the vault of the member who connected the screen | Clutter, up to the cap |

## Files

`supabase/migrations/0093_vault_find_key.sql`, `supabase/functions/_shared/carDevice.ts`, `src/lib/vault/{carConfirm,
carConfirmVectors,vault,vaultApi}.ts`, `src/pages/{VaultCarPage,VaultPage}.tsx` (and `VaultPage.module.css`), `src/App.tsx`,
`src/test/vaultAccess.ts`, `src/vaultAccess.test.ts`, `src/lib/database.types.ts` (**hand-edited** until `npm run gen:types`),
`src/types.ts`, `CLAUDE.md`.

## What installed cars and the deployed site do at each step

| State | Cars installed today | Cars with the new car release | Bóveda page |
|---|---|---|---|
| Today | Send as today | not released | Today's |
| `0093` applied | Send as today (the old function's call resolves to the new signature) | not released | Today's |
| `car-device` deployed | Send as today | The check answers; the confirmation cannot be answered yet | Today's |
| Site deployed | Send as today | Everything works | New |

A car release published before the three steps above would check and send nothing: **the car release comes last.**

## Known limits

- A reference on a waiting sending is the car's claim. A wrong one only makes `key_status` call a key waiting; saving it on the
  web writes the true reference.
- Sendings of cars installed today carry none, so `key_status` answers `unknown` for other keys while one waits.
- Removing the last passkey used to leave the inbox public key published (`vault-keys.md`); since #39 it withdraws it first
  (`vault-withdraw-inbox.md`): `inbox_key` and `inbox_put` answer `no_inbox`. `key_status` itself does not say «no inbox» (it
  answers `waiting: 0`); a screen finds out when it fetches the key.
- A screen connected by another family member is answered for that member's account.

## Acceptance criteria

- [x] `key_status` answers the connecting member's account with the fields of R2 and nothing else from the vault, and a test
      enforces it.
- [x] A sending may carry a reference; no sending replaces or deletes another.
- [x] The page confirms only after the passkey, with the key derived from the private half; wrong, expired, rejected or reused
      requests confirm nothing.
- [x] The deployed page and function keep working against `0093`.
- [ ] Applied and deployed (owner steps).
- [ ] With a real passkey and a car.

## Test plan

- Vitest: `carDeviceVault.test.ts`, `vaultAccess.test.ts`, `carConfirm.test.ts`, `VaultCarPage.test.tsx`,
  `VaultPage.inbox.test.tsx`.
- Run once during development against a throwaway PostgreSQL (harness outside the repository, as for earlier vault
  migrations): all migrations in order; the deployed page's statements and the deployed and new `car-device` code; the new
  functions, grants and row-level security.
- After deploy, on the owner's account: the Bóveda loads and lists the saved keys; then with the car release, the car's own check.

## Owner steps

Steps 2 and 4 need the owner's explicit OK. Do them in one sitting, in this order.

1. On the branch: merge `main` if it moved, check that no other migration took the number `0093`, run the checks. (Done on 2026-12-02 against `main` after the Mi Vigo redesign: `0092` is the latest on `main`, `0093` is free; check again if `main` moves.)
2. Apply, from a checkout of the branch linked to the project: `npx supabase migration list` (only `0093` pending), then
   `npx supabase db push`.
3. `npm run gen:types`. It should change nothing in `src/lib/database.types.ts` beyond formatting; commit any difference to the
   branch.
4. Deploy the function from the same checkout: `npx supabase functions deploy car-device --no-verify-jwt`.
5. Squash-merge the pull request.
6. From an up-to-date `main`: `npm run deploy`. Reload any Bóveda page left open.
7. Only then publish the car release.

## The way back

- **Car:** a car release that checks cannot send while the server cannot answer it: publish the previous car apps (or leave the
  server as it is) before rolling the server back.
- **Site:** revert the merge and deploy. The old page works with the new database. Cars with the new release then cannot be
  confirmed; confirmed ones keep sending.
- **Function:** deploy the previous `car-device`. Cars with the new release answer «no se pudo revisar» and send nothing; cars
  installed today are unaffected.
- **Database:** leave `0093` in place; it rewrote no data and the previous function works with it. A change goes in a new
  migration.
