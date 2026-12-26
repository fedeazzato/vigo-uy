# «Borrar mi cuenta»: delete the account, with the counts and the export first

**Status:** built (issue #216). Migration 0130 applied and the Edge Function `account-delete` deployed on 2026-12-18 (lead's OK:
«ok all»). Before them the page said deletion was not available yet; it still does if they are missing. Study:
`specs/ux-account-car-lifecycle.md` §3.7 row 2 (Q11); the export it offers first is `specs/account-data-export.md`.

## Context

There was no way to delete an account `[code]`. Lead decisions: Q11 (2026-12-16) «Delete them, say so»: the person's published entries
are deleted (as the foreign keys already do), the page lists what goes **with counts** and **offers the export first**; Q5: an
administrator of a family with other members hands it over first (#213); 2026-12-18: **no fresh e-mail code**, «undoable actions don't
require extra codes, just maybe typing something visible on the screen to prevent accidental triggering».

## Decisions

| # | Question | Decision |
|---|---|---|
| D1 | Where | A card «Borrar mi cuenta» at the end of `/mi-vigo/cuenta`, after «Tus datos» (mock-up `08-cuenta-1280.png`). |
| D2 | Order on the page | 1. the text and «Descargar mis datos primero» (the #215 download, same hook) · 2. «Borrar mi cuenta…» asks the counts · 3. refused with «Administrás una familia con N personas más. Antes de borrar tu cuenta, pasale la administración a alguien.» and a link to Mi familia, **or** the list «Se borra para siempre:» · 4. «Para confirmar, escribí BORRAR»: the danger button stays disabled until the word is typed (spaces and case ignored) · 5. «Tu cuenta se borró. Cerramos la sesión.», the session is closed 2.5 s later and the page goes home. |
| D3 | The counts | `account_deletion_summary()` (0130, signed-in only, the caller's own): published entries per kind, the family (`others`, `admin`) and, **only when the person is alone in the family**, the car's data (trips, charges, other records, linked screens). The Bóveda (its keys and saved items) is counted **by the page** through RLS (own rows, head requests): no database function may name a vault table beyond the lead's list (`src/vaultAccess.test.ts`). Kinds with nothing are not listed; the profile always is. |
| D4 | Who deletes | The Edge Function `account-delete` (`verify_jwt = true`). The account is the session's, never one named in the body; the body is `{"v":1,"confirm":"BORRAR"}` so no stray call deletes an account. 1. `account_delete_prepare(user)` (service role): refuses `admin_with_members` (409), lists the families that go and withdraws their open invites; 2. the Auth admin API (`DELETE /auth/v1/admin/users/{id}`, what `auth.admin.deleteUser` calls); 3. `account_delete_finish(families)` deletes those of them nobody is in. |
| D5 | The family | **Alone** in it (administrator or not): the family goes with the account, so the car's data, its screens (unlinked), its location and its plate go (every car table cascades from `vehicles`). **A member** of a family with others: the family and the car's data stay; only the person's own rows go. **The administrator with members**: refused until the handover (#213 builds «Pasar la administración»; until then the link goes to Mi familia). A family the person created and left, kept only because their entries pointed at it (`cleanup_orphan_vehicle`, 0016), also goes. |
| D6 | Failure between the steps | Prepare fails → nothing is deleted (500). The Auth API fails → nothing is deleted (500; the page says «No se borró nada»). Finish fails after the account is gone → the answer is still ok and the stage is logged: a family with no members remains; `account_delete_finish` only ever deletes families nobody is in, so it can be run again. Someone joining between prepare and finish is impossible through an invite (withdrawn at prepare) and, if it happened, finish leaves that family alone. |
| D7 | Re-check | No e-mail code (lead, 2026-12-18): typing the word shown on the screen. |
| D8 | Logs | The function logs only the stage that failed: never an id, an e-mail or a database message. |

**Licenses** (0145 and 0147, `licenses.md`, issues #267 and #269; **not applied**): the licenses the person holds are settled by a trigger on the deletion of
the account itself (step 2 of D4): a car that stays with the family passes to its administrator, alone it stays on the car, a free or suspended one goes
with the account. If the Auth API fails, nothing moved. The three functions keep their arguments, answers and refusals. Once licenses are in use the review also
says what happens to them, from `my_licenses_on_delete()` (0149, issue #271); until then it says nothing of licenses.

## The audit: every reference to a person

`scripts/db-checks/account_deletion.mjs` applies **every** migration (the seed 0034 aside) and 0130 in PGlite and reads the foreign
keys from `pg_constraint`: **50 references to `auth.users`, all `cascade` or `set null`**; none to `profiles`; the 27 references to
`vehicles` are `cascade` or `set null`. It then deletes people and checks that no column of those 50 still holds the deleted id.

**Set to null by design** (the row is somebody else's or the family's, and stays without the person's id): `vehicles.created_by`
(only when the family stays: the administrator rule makes that a family without others or with a handed-over administrator),
`vehicle_data_sharing.updated_by`, `vehicle_invites.used_by`, `car_devices.created_by / revoked_by`, `car_orders.created_by`,
`car_guest_requests.created_by`, `car_pairing_requests.claimed_by`, `notifications.actor_id` (another person's notice about a comment
or reaction keeps its title, without who), `car_beta_requests.requested_by / decided_by`, `car_activation_flags.reviewed_by`,
`car_data_manifests.created_by / withdrawn_by`, `car_releases.created_by / withdrawn_by`, `car_update_beta.set_by`,
`installer_activation_accounts.created_by`, `installer_activation_issues.user_id` (the moderators' log of issued install codes).
**Everything else cascades**, including the Bóveda (`vault_*`: a car that sends a key to this person's inbox gets `no_inbox`, the
existing behaviour) and the car link consents.

Entries of former members that still point at a deleted family keep themselves (`trip_logs / service_entries / part_purchases.vehicle_id`
are `set null`): they drop out of that family's totals.

## Files

- `supabase/migrations/0130_account_deletion.sql` — the three functions; `src/lib/database.types.ts` extended by hand.
- `supabase/functions/_shared/accountDelete.ts` (+ test), `supabase/functions/account-delete/index.ts`, `supabase/config.toml`.
- `src/lib/accountDeletion.ts` (+ test), `src/components/AccountDeletionCard.tsx` (+ test, CSS); `CuentaPage` mounts it.
- `scripts/db-checks/account_deletion.mjs` — the audit and the SQL rules against all migrations.

## Acceptance criteria

- The page lists each kind with its count and offers «Descargar mis datos» before the confirmation.
- An administrator of a family with other members is refused until the handover (the page and the server).
- After deletion nothing of the person remains but the rows set to null above; the audit runs against every migration.

## Test plan

- PGlite (`node scripts/db-checks/account_deletion.mjs`): the audit; the counts (signed-out refused, alone, administrator with a member,
  a member); privileges (counts for `authenticated`, prepare and finish for `service_role` only); the refusal; a person alone (family,
  car data, plate, invites and entries gone, no reference left); a member (the family and its car data stay); a left family kept by an
  entry goes; finish never deletes a family someone is in, and can run twice.
- Function (Vitest): the order prepare → delete → finish, no session, the body and its word, 409, failures of each stage, CORS.
- Client (Vitest): the counts' lines and plurals, not ready before 0130 / before the deploy, the refusal; the card: export first, the
  word gate, the refusal and its link, a member's note, failure keeps the session, cancel.
- Not done: the live deletion of a test account against a branch database (needs the migration and the deploy).

## Pictures

The built card against the audit harness's mock backend (fictional data; the counts answered by the test browser, since 0130 is not
applied): a person alone in the family with the word typed, an administrator with members (refused) and a member.

![Alone, phone, night](pictures/216/borrar-alone-360-dark.png)
![Administrator with members, laptop, day](pictures/216/borrar-blocked-1280-light.png)
![A member, phone, day](pictures/216/borrar-member-360-light.png)
