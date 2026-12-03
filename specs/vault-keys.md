# Bóveda: the vault keeps every dashcam key (#37)

**Status:** implemented on the branch of #37; migration `0092` **not applied**, `car-device` **not deployed**, site **not deployed**.
The pull request is held until the owner steps below. Step 1 of fedeazzato/vigo-hack#336.

**Wording (fedeazzato/vigo-hack#501):** every text below that says «Claves de la dashcam», «frase» or «Generar una llave nueva» now says what the section «Wording: one name for the owner's key» lists. The behavior, the migrations and the database messages are unchanged.

## Context

A dashcam key is the 24 words that open the recordings made with it (`secret-vault.md`). A car that is reset gets a new key. Until
this change the vault could lose the earlier one `[code]` (read at `48153ec`, not reproduced):

- one `dashcam_recovery` item per account, rewritten by every save; the page only asked before replacing it;
- one waiting sending per kind: a car's new sending deleted the one not yet saved.

Decision (project lead, 2026-12-01): «Keep every key». Up to 6, never replaced, enforced by the database also against the page
deployed today and cars installed today, removed only by hand on the web. No car release is needed.

Not in this change: telling the car what the account holds, and sending a saved key back to the car.

## Requirements

### R1. One row per key (migration `0092_vault_keys_kept.sql`)

- `vault_items.ref text not null default ''`; primary key `(user_id, kind, ref)`. `ref` is `''` for every kind but
  `dashcam_recovery`, so the other kinds stay one item per account. Existing rows keep their content and get `''`.
- `ref` = the first 32 hex characters of `SHA-256(utf8("vigo-vault/dashcam-key-ref/v1") ‖ 0x00 ‖ utf8(canonical 24 words))`,
  computed in the browser (`dashcamKeyRef`). The words carry 256 random bits, so the hash does not reveal them `[inferred]`. It
  says only whether two items are the same key. Fixed vectors in `recoveryCode.test.ts`.
- Trigger `vault_items_15_keep_dashcam_key`: any update of a dashcam row is refused (the database says «Las claves de la dashcam no se reemplazan.
  Actualizá la página y guardala de nuevo.»; the site shows «Las claves de privacidad no se reemplazan…», `errors.ts`) unless it only adds the missing `ref`; the saved date does not move. It applies to
  every role.
- Trigger `vault_items_05_dashcam_cap`: the 7th key is refused (the database says «Tu bóveda ya tiene 6 claves de la dashcam. Borrá una antes de
  guardar otra.»; the site shows «Tu Bóveda ya tiene 6 claves de privacidad…», `errors.ts`); one user's concurrent saves are serialized; a refused key uses none of the 20 daily writes.
- Grants: `authenticated` may insert and update `ref`. Nothing else changes in who can read or write.

### R2. A sending never deletes another (same migration)

- The `unique (user_id, kind)` constraint of `vault_inbox` is dropped (a plain index replaces it).
- `car_vault_inbox_put` keeps its signature. It no longer deletes; with 6 sendings to the **current** inbox key waiting it answers
  `inbox_full`. Sendings to an earlier inbox key hold no place and stay until discarded.
- `car-device` maps `inbox_full` to HTTP 429 `{"error":"inbox_full"}`. An installed car does not know the name and shows its
  message for 429 (wait and try again); the page says that the sendings are full. With the function not yet redeployed the car gets
  the generic server error. Nothing is dropped either way.

### R3. The page (`/mi-vigo/boveda` and the checklist after connecting a screen)

- Card «Claves de privacidad» (own glyph `privacyKey`; was «Claves de la dashcam»): a list «Clave guardada el {date}» (with the time when two share a date), newest first, each with
  «Ver» and «Borrar», and the one button **«Agregar una clave a la Bóveda»** (`specs/vault-add-key-flow.md`, #97: it opens the choice between
  «Recibir la clave desde el auto» and «Escribir las 24 palabras», each on its own page under `/mi-vigo/boveda/agregar`; the typing form is
  no longer in this card). With 6 keys it says the vault is full.
- Saving (typed, checklist or from a sending) **adds**: one passkey prompt, the saved keys are read again, the page says «Clave
  guardada. Las anteriores se conservaron.» or «Esa clave ya estaba guardada.». No question about replacing anywhere.
- A key counts as saved only after its stored copy was opened and compared, never because of its `ref` alone. A `ref` held by
  something else, or by a copy that cannot be opened, is an error and nothing is added or discarded.
- Missing refs are added when a key is opened: on «Ver», and for keys without one on every save.
- «Borrar» deletes that one key (addressed by its IV, which never changes), after «¿Borrar esta clave? Las grabaciones hechas con
  ella, en cualquiera de tus autos, no se van a poder abrir después de un reinicio de fábrica, salvo que la tengas en papel.»
  («No borrar» focused).
- A sending shows its screen's name, date and time («envió una clave de privacidad el …»). «Guardar en la Bóveda» adds its key, deletes the sending and every other
  waiting sending **that opens to the same key** (installed cars send nothing that identifies a key, so pressing the car's button
  twice leaves two). If the key cannot be saved, every sending stays.
- «Descartar» now asks first. With sendings waiting, «Renovar el permiso» (was «Generar una llave nueva») says they will not open any more. A sending to an
  earlier inbox key is marked. With 6 waiting the card says the car cannot send another.
- Removing the last passkey still empties the vault; its question names every dashcam key and the unsaved sendings.

## Wording: one name for the owner's key (fedeazzato/vigo-hack#491, #501)

One concept, one name, on every screen of the site (and the same on the car). The owner's key keeps the item kind `dashcam_recovery`
and the code prefix `vigovault:dashcam:1:`: those are protocol names, not user text, and do not change.

| Concept | Name on screen | Was |
|---|---|---|
| The owner's key that protects what the car records privately (recordings and trip routes) | **«clave de privacidad»** (short after the first mention on a screen: «la clave») | «clave de la dashcam», «clave de las grabaciones», «frase de recuperación», «la frase» |
| Its words | **«las 24 palabras»** | «la frase» |
| The place | **«Bóveda»** (capital B), «tu Bóveda» | «bóveda» |
| The card that lists the keys | **«Claves de privacidad»**, glyph `privacyKey` (a shield with a keyhole; not `shield` = Datos › Privacidad, not `key` = Llave de la Bóveda) | «Claves de la dashcam», glyph `video` |
| What lets the car send a key into the Bóveda | **«Permitir que el auto envíe la clave»**; renewing it: **«Renovar el permiso»**; the card: «Recibir la clave desde el auto» | «…envíe la frase», «Generar una llave nueva», «Recibir la frase desde el auto» |
| Not touched | «Llave de la Bóveda» (opens the Bóveda), «Entrar sin código» (signs in), «Clave de respaldo de ajustes» (the settings-backup passphrase) | |

The car's controls the site quotes, exactly: «Guardar mi clave en la Bóveda» (the car's first screen), the path
Ajustes › Clave de privacidad › «Guardar en WikiVigo» (the Dashcam's dialog; also «Ver las palabras»), and «Renovar el permiso»
(the web's own button). The settings-backup passphrase is a different thing: its card keeps the name «Clave de respaldo de
ajustes» and its buttons say «frase de respaldo» («Generar una frase de respaldo fuerte», «Tu frase de respaldo actual»), so
«clave» alone never names it.

What the texts promise: the key and the 24 words protect the owner's private data from the car, across its apps (recordings and trip
routes). They never promise that trips come back after a factory reset: only the recordings are named there.

## Files

`supabase/migrations/0092_vault_keys_kept.sql`, `supabase/functions/_shared/carDevice.ts`, `src/lib/vault/{vault,vaultApi,
recoveryCode,limits}.ts`, `src/pages/VaultPage.tsx` (and its CSS), `src/pages/vault/*` and `src/pages/VaultAddKey{,Car,Words}Page.tsx` (#95, #97), `src/components/VaultChecklist.tsx`, `src/pages/MyVigoPage.tsx`,
`src/lib/errors.ts`, `src/types.ts`, `src/lib/database.types.ts` (**hand-edited** until `npm run gen:types`).

## Known limits

- The page deployed before this change keeps working, but its «Borrar» deletes **every** dashcam key (it deletes by kind), after
  its own confirmation. It cannot overwrite one. This is why the site is deployed right after the merge.
- Two ways to lose a key stay, both by hand and both announced: «Renovar el permiso» with sendings waiting, and removing the
  last passkey.
- Removing the last passkey used to leave the inbox public key published, so a car could still send to a key nobody can open
  `[code]`; fixed in #39 (`vault-withdraw-inbox.md`): the key is withdrawn first.
- The server cannot check a `ref` against the encrypted words. For saved keys only the owner's browser writes it; a waiting
  sending's `ref` (0093, `vault-find-key.md`) is the car's claim.

## Acceptance criteria

- [x] The database refuses any change to a saved dashcam key except adding its missing `ref`.
- [x] Up to 6 saved keys and 6 waiting sendings; the next one is refused; nothing is dropped.
- [x] Existing rows are unchanged by the migration; the deployed page and the deployed function keep working against it.
- [x] The page adds, recognizes the same key, deletes one key at a time and never asks to replace a dashcam key.
- [x] The passphrase and the inbox private key behave as before.
- [ ] Applied and deployed (owner steps).

## Test plan

- Vitest: `vault.test.ts`, `vaultInbox.test.ts`, `vaultApi.keys.test.ts`, `recoveryCode.test.ts`, `VaultPage.test.tsx`,
  `VaultPage.inbox.test.tsx`, `VaultChecklist.test.tsx`, `carDevice.test.ts`. The in-memory stand-in with the database's rules is
  `src/test/fakeDashcamApi.ts`.
- Run once during development against a throwaway PostgreSQL 17 (harness outside the repository, as for earlier vault migrations):
  all migrations in order; rows written before `0092` unchanged; the deployed page's statements; signed `inbox_put` calls through
  the deployed and the new `car-device` code; the rules, privileges, row-level security, parallel saves and sendings (69 checks).
  Then the built site in a headless browser over PostgREST with a virtual passkey, and the deployed site against the migrated
  database (41 checks). Not run: the real Supabase project, a real passkey, a car.
- After deploy, on the owner's account: «Ver» the key saved before; save another from the car and check both are listed.

## Owner steps

Each of steps 2 and 4 needs the owner's explicit OK. Do them in one sitting, in this order. **Do not merge the pull request before
step 2**: the new page reads `ref`, so without the migration the Bóveda would not load.

1. On the branch: merge `main` if it moved, check that no other migration took the number `0092`, run the checks.
2. Apply, from a checkout of the branch linked to the project: `npx supabase migration list` (only `0092` pending), then
   `npx supabase db push`.
3. `npm run gen:types`. It should change nothing in `src/lib/database.types.ts`; if it does, commit that to the branch.
4. Deploy the function from the same checkout: `npx supabase functions deploy car-device --no-verify-jwt`.
5. Squash-merge the pull request.
6. From an up-to-date `main`: `npm run deploy`. Reload any Bóveda page left open.

## The way back

- **Site:** revert the merge and deploy. The old page works with the new database: it shows one of the keys and cannot overwrite
  any. Its «Borrar» deletes them all, so do not use it while an account holds several.
- **Function:** deploy the previous `car-device`. The only difference is the generic error instead of `inbox_full`.
- **Database:** leave `0092` in place; it rewrote no data. A change goes in a new migration. **Never drop
  `vault_items_15_keep_dashcam_key` while the old page is live:** its update targets every dashcam row of the account and would
  make all of an owner's keys copies of one.
