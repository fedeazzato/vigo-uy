# Bóveda: the last passkey takes the inbox key with it (#39)

**Wording since the privacy-key change (fedeazzato/vigo-hack#491, #501):** the texts quoted below use the older names. Today's names are in `vault-keys.md` («Wording: one name for the owner's key»): «clave de privacidad», «las 24 palabras», «Bóveda», «Permitir que el auto envíe la clave», «Renovar el permiso».

**Status:** implemented on the branch of #39. **No migration, no Edge Function change**: the site only. Deploy the site after
the merge (standing authorization).

## Context

The Bóveda lets a linked car send the dashcam's 24 words encrypted to the owner's **inbox public key** (`vault_inbox_keys`,
0049); the private half is a vault item (`vault_inbox_private_key`), openable only with a passkey. Read at `1140871`:

- `[code]` `removePasskey` (`src/lib/vault/vault.ts`) deletes every vault item when the **last** passkey goes (without a wrap
  nobody can open them), including the inbox private half, and never touched `vault_inbox_keys`.
- `[code]` So the public key stayed published. `car_vault_inbox_key` kept handing it to the car and `car_vault_inbox_put` kept
  accepting what the car encrypted to it: sendings nobody could open, while the owner believed the key was saved.
- `[unverified on the live site]` Reproduced here only against a database (see the test plan).

The two credentials are different (`CLAUDE.md`, `src/lib/credentials.ts`): only the vault's passkey («Llave de la Bóveda»)
matters. The login passkeys («Entrar sin código», Cuenta) do not touch the vault.

## Decision and options

Recommended and done: **withdraw the inbox key together with the last passkey**, so the car gets the answer it already knows,
`no_inbox` (HTTP 404 from `car-device`), from `inbox_key` and `inbox_put`.

| Option | Where | Needs | Verdict |
|---|---|---|---|
| Client withdraws first, then wipes, then removes the passkey | `deleteStoredItems` | nothing: 0049 already lets the owner delete their own `vault_inbox_keys` row (`grant select, delete`, policy `user_id = auth.uid()`; the page already runs this exact statement to rotate the key) | **Chosen** |
| Trigger on `vault_keys` delete | database | a migration, and the vault rule test would have to list a new function naming vault tables (the lead's decision) | Not needed; would also cover an old page left open in a tab |
| `key_status` also reporting «no inbox» | database + `car-device` + the car | a migration, a function deploy and a car release | Open for the lead; the car already learns it from `inbox_key` / `inbox_put` |

## Requirements

1. `deleteStoredItems(items)` (called by removing the last passkey and by «Borrar lo guardado» on an orphaned vault) calls
   `deleteInboxKey()` **first**. If that fails nothing else is deleted: not the items, not the passkey. A failure leaves the
   safe state «key published, passkey present».
2. `deleteInboxKey()` is idempotent (nothing published is not an error) and treats a missing inbox table (`42P01`, `PGRST205`)
   as «nothing was published».
3. Saved keys, the backup passphrase and the waiting sendings are **not** touched by the withdrawal. Removing the last passkey
   still deletes the vault items as before (unchanged: `secret-vault.md`); the confirmation already says so. A waiting sending
   cannot be opened any more, so the question says it again (flag on) and now adds that no car can send until the owner
   activates the inbox again.
4. **Re-adding a passkey does not republish by itself.** A new passkey makes a new vault; the inbox stays «Sin activar.» until
   the owner presses «Permitir que el auto envíe la frase» (a passkey prompt and a new key pair). This flow already exists; making
   it automatic would need another prompt and decides for the owner, so it is not done.
5. `InboxCard` reloads when the number of passkeys changes, so it shows «Sin activar.» right after the removal.
6. A key already left published by the old behavior (published key, no passkey): `InboxCard` says so and offers **«Dejar de
   recibir desde el auto»**, which only withdraws the key. Nothing else is deleted; the page does not do it unasked.

## Wording (Latin American Spanish)

- Question when the last passkey goes and the inbox is on: «…también se borra lo guardado (todas las claves de la dashcam y la
  clave de respaldo). Lo que el auto envió y no guardaste tampoco se va a poder abrir, y ningún auto podrá mandarte claves hasta
  que vuelvas a activar «Recibir la frase desde el auto». La clave que usa hoy la dashcam sigue en el auto; …»
- After the removal the card says «Sin activar.» The stop button's message: «Listo: ningún auto puede enviar claves a tu bóveda
  hasta que vuelvas a activarlo.»

## Files

`src/lib/vault/{vault,vaultApi}.ts`, `src/pages/VaultPage.tsx`, tests (`vault.test.ts`, `vaultApi.inbox.test.ts`,
`VaultPage.inbox.test.tsx`, `VaultPage.test.tsx`, `src/vaultInboxWithdraw.test.ts`), `specs/vault-{keys,find-key}.md`, `CLAUDE.md`.
No change to WebAuthn, encryption, stored keys or the vault rule (`src/vaultAccess.test.ts` is untouched).

## Known limits

- The two requests (withdraw, then delete) are not one transaction. The order makes every failure fall on the safe side:
  withdrawal first; a later failure leaves no inbox key and a still usable or already empty vault, never a published key with no
  vault. A page opened before this deploy still has the old behavior until it is reloaded.
- A screen that confirmed the old inbox key keeps that confirmation on the car, but a new key is a new `key_id`: it asks the
  owner again (`vault-find-key.md` R3).
- Sendings already waiting when the key is withdrawn stay in the inbox (nobody can open them); the card lists them with
  «Descartar».

## Acceptance criteria

- [x] With no passkey left, a car's sending is refused with the existing «no inbox» answer (database run below).
- [x] The confirmation says what happens; saved keys are deleted only as before, never by the withdrawal itself.
- [x] A failed withdrawal deletes nothing.
- [x] Re-publishing after a new passkey works (existing «Permitir que el auto envíe la frase»).
- [ ] Car check: with the vault emptied on the web, the car's «Guardar la clave en mi WikiVigo» says there is nothing to send to
      (tracked in its own issue).

## Test plan

- Vitest: `vault.test.ts` (order: inbox key, items, passkey; not the last passkey; failure), `vaultApi.inbox.test.ts`
  (`deleteInboxKey`), `VaultPage.inbox.test.tsx` (the question, the card, re-enabling, failure, orphan, the stop button),
  `vaultInboxWithdraw.test.ts` (the grant and policy of 0049 are not revoked later; the two car functions answer `no_inbox`).
- Once, against a PostgreSQL (PGlite, harness outside the repository): the real `0049`, `0086` and the `0093` functions; as the
  owner the page's own `delete … where key_id is not null` removes the row, as another account it removes nothing; then
  `car_vault_inbox_key` and `car_vault_inbox_put` answer `{"error":"no_inbox"}` and store nothing; deleting again is a no-op;
  saved items are untouched; publishing again makes the car able to send. Stubs: `auth.uid()`, the roles, the helpers of
  0045/0046 and `car_device_accept`.
