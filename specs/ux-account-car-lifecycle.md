# UX study: the account and car lifecycle on WikiVigo (#207)

**Status:** design study, 2026-12-16, issue #207. **Nothing is built, applied or deployed by this document.** Every product behaviour below is
a **proposal**; the lead decides (section 5 lists the open questions, each with a recommendation). Implementation, if accepted, gets its own
issues (section 6).

**Request (lead, 2026-12-16):** «we also need a UX design expert to work on WikiVigo user profile, to streamline the experience, from the
account linking with the car setup, to synchronization of vault keys, and inviting family members to a shared car. also consider what happens
when a car is sold? how does the previous car owner transfer ownership to the new owner? does it have to be a coordinated transfer? can the
previous owner unlink their account from the car, and leave it available for a new owner? how can a release uploaded as a beta release, be
promoted (without changing a thing) to all non-beta car owners? what other scenarios does the UX design expert propose? Always consider users
may access from a laptop, but most will do it with a mobile device.»

**Evidence tags** (`docs/METHODOLOGY.md` §3 of the car repository, `CLAUDE.md` here): `[code]` read in source (`path:line` in `vigo-uy`
`main` at `ea05b66`, or in the private car repository, named `vigo-hack`), `[doc]` documentation, `[inferred]` reasoned from those,
`[unverified]` not checked. `[car]` is not used: no car was involved.

**What was not checked:** which migrations and Edge Functions are live. Several specs say «not applied» in their status lines and some of
those lines are older than the deploys that followed. This study describes the code on `main`; where a journey depends on a migration being
live, it says so.

**Public repository.** Nothing here describes the car's internals beyond what the site already says (the screen, «Mi Vigo», the PIN, guest
mode, the privacy key and its 24 words, the installer). The car-side work this study needs is listed for the car repository in section 6, in
outline only.

**Mock-ups** (labelled «Mock-up» in every image; placeholders for every name, code and date): `specs/audit-images/ux-lifecycle/`, made from
static HTML that reuses the site's tokens and glyphs (`src/build.mjs` there; `node specs/audit-images/ux-lifecycle/src/build.mjs` writes
them again). Index in section 8.

---

## 0. Summary

- **The «Vigo» of WikiVigo is a family of accounts, not a car** `[code]`. The car appears only through its connected screens. Selling a car,
  two cars in one family and a replaced head unit all come from that (section 1.1).
- **Highest risk found: nothing tells anyone that a sold car is still connected.** Until someone presses «Desconectar», the seller's family
  keeps getting the car's status and notices, members with control see where it is (if the car shares its location) and can send it orders
  (windows, charging, guest mode) `[inferred]` from `can_control_car` (`0070_family_car_roles.sql:48-60`) and the device binding
  (`0045_car_link.sql`). The buyer *can* end it from the car (no PIN asked, `[code]` vigo-hack `LaunchActivity.java:939-943`), but nothing
  tells them to, and the seller is not told when it happens (`car_unpair`, `0045_car_link.sql:549`, sends no notice) `[code]`.
- **The family has no handover.** Its creator cannot be changed (`0070_family_car_roles.sql:38` pins `created_by`), yet the creator can still
  leave by typing another family's code (`join_vehicle_by_code`, `0082_family_invite_codes.sql:141-205`, has no creator check; the form is
  shown to the creator, `VehicleCard.tsx:260`), which leaves a family nobody can manage (F2) `[code]`.
- **There is no «delete my account»** and no «sign out everywhere» `[code]` (no such function in `supabase/migrations/` or `src/`).
- **Promoting a beta** already works with the same files: `release.ps1 -Promote rN` signs a **new** stable release made of the beta's exact
  bytes, and it is pasted into «Versiones del auto» `[code]` (vigo-hack `updater/tools/release.ps1:54-58`; `CarReleasesAdmin.tsx`). What the
  publisher lacks is a view that says «same files as beta 19, installed on 3 of 4 beta cars, no rollback» before publishing, and a cautious
  default limit. Recommendation: that view (option C, section 3.6). A one-tap promotion with **no new signature** is also possible, because the
  channel is a database column, not part of the signed text (option B).

Recommended order of work, by value: (1) selling a car (release flow, the notice to the previous family, the buyer's guide), (2) the family
handover and closing F2, (3) «Empezar con tu Vigo», (4) account safety (sign out everywhere, delete account, export), (5) the promotion view,
(6) family invites by link, (7) the rest of section 3.6.

---

## 1. The model as built

| Object | What it is | Who sees it | Where |
|---|---|---|---|
| **Account** | e-mail + 6-digit code (no password, ever); profile (name, city, model, colour); login passkeys «Entrar sin código» | the person | `CLAUDE.md` «Backend & auth»; `CuentaPage.tsx:17-53` |
| **«Tu Vigo» = the family** (`vehicles` + `vehicle_members`) | created for every account at sign-up; **one per account** (unique `user_id`); members are the creator («owner» in `my_car_role`), `control` or `view` | its members | `0012_vehicles.sql:10-27`; `0070_family_car_roles.sql:65-79` |
| **Screens** (`car_devices`) | the car's head unit, by its own key; bound to the **family**, at most 3 active; linked by code/QR or silently after activation; unlinked from the web or from the car | members (unlink: creator and control) | `car-link-phase0.md` R1, R6, R7 |
| **Installer activation** | an allow list of accounts; per account a set of car hashes (default 1 car); a 14-day install code per car | the account; moderators | `installer-activation.md` |
| **Bóveda** | per **account**, never shared with the family: passkeys («Llave de la Bóveda», one per device or synced), privacy keys (up to 6), the backup passphrase | the account only | `secret-vault.md`, `vault-keys.md` |
| **The car's privacy key, on its way** | the car sends it to the Bóveda of **the member who connected the screen**, while that person is still a member | that member | `0093_vault_find_key.sql:83`, `0049_vault_inbox.sql:99-105` |
| **Car data** | status, orders, location (7 days, creator and control only), trips and charges, car data, diagnostics, beta flag | members (location: control) | `0083_car_location.sql:3,187`; `CarDataCard.tsx:178` |
| **Releases** | signed manifests on GitHub; WikiVigo serves the list; `channel` per row; a car flagged beta takes both channels | publishers (moderators) | `car-updates.md` D1-D8 |

### 1.1 The key consequence

The physical car is never an object of the database `[code]`. It is known only through a screen's key and the request code the screen reports
(stored as a hash per screen, `installer-activation.md` addendum #159). So:

- **«Selling the car» has nothing to transfer.** What a seller can do is end the link of the screen to their family; what a buyer does is link
  the screen to theirs. The seller's history stays in the seller's family, because it is attached to the family, not to the car. This study
  recommends keeping it that way (Q1).
- **Two cars in one family are one «Vigo».** Their screens share one status, one location and one data set (`VehicleFacts` reads «the newest
  report among the active screens», `CLAUDE.md` «User preferences») `[code]`. See 3.7.
- **A family member is not a car user.** Members see the car of the family they are in, whichever car that is.

---

## 2. The journeys as they are, and their friction

### 2.1 Account and car setup

Today, for an allow-listed owner (`installer-activation.md`; `PrepareCarPage.tsx`; PR #166, draft, describes the one-exe installer):

1. Sign up on WikiVigo (e-mail, code). A family of one is created.
2. «Preparar mi Vigo»: turn on the car's hidden menu, download the installer.
3. The installer shows a **request code**; the owner pastes it on «Activar el instalador» (`/mi-vigo/activar-instalador`), gets an **install
   code**, pastes it back. A checkbox (on by default) gives the consent for the screen to connect by itself for 48 hours (0103).
4. The installer installs; at its «Tu PIN» step Mi Vigo shows «Elegí el PIN de desbloqueo» first (car repository #1432).
5. After the PIN, the screen asks for a pairing code by itself; with the consent it is linked with no tap. Without it, the owner scans the QR
   or types the 6-character code on `/mi-vigo/vincular` (10 minutes, single use).
6. The Bóveda: create a passkey, then «Permitir que el auto envíe la clave» and confirm the car's one-time code, or type the 24 words.
7. Optionally invite the family (8-character code, 24 hours, one person).

Friction:

- **Six kinds of code** cross three devices: request code, install code, PIN, pairing code, the Bóveda's confirmation code, the family code
  `[code]`. 0103 and #1432 removed the pairing code from the normal path; the rest remain.
- **Nothing shows the whole path.** The hub's «Para hacer» lists drafts, service, the name and the Bóveda (`hubSummary.ts:79-89`), never
  «activate», «install» or «connect». A new account sees the «Conectá la pantalla» card on the hub (`MyVigoHub.tsx`, `hasCar === false`) but
  not the steps before it `[code]`.
- **The consent waits silently.** After the install code, the site says the screen «se va a conectar sola … hasta el {día}» once
  (`installer-activation.md`, addendum #202) and then nothing until the screen appears; there is no «waiting» or «expired» state anywhere
  `[code]`.
- **Not allow-listed accounts** see a notice and no form: owners who are not testers have no path yet `[code]` (rule 2). Expected while the
  installer is in beta.

### 2.2 Vault keys across devices and the car

- A passkey is per authenticator; it syncs only if the phone's password manager syncs it (Google, Apple) `[doc]` (`secret-vault.md` R2).
  A new device unlocks with an existing passkey (synced, or another phone through the browser's cross-device QR) and adds its own.
- **There is deliberately no password fallback** (`secret-vault.md` context). Losing every passkey loses the Bóveda's content. The site
  already warns about a single passkey: «Tenés una sola llave…» in the hub's «Para hacer» (`hubSummary.ts:87-88`) and in «Llaves de la
  Bóveda» (`src/pages/vault/KeysCard.tsx:129-130`) `[code]`.
- The car side: the car sends its key to the inbox of the member who connected the screen; the owner saves it; a reinstalled screen can get
  the saved keys back (`vault-restore.md`, behind `VITE_VAULT_RESTORE`).

Friction:

- **Which account gets the car's key is invisible** on the web: the screen card does not say who connected it (`CarDevicesCard.tsx`)
  `[code]`. In a family, the key goes to whoever linked the screen, which after a silent link is whoever activated the installer `[inferred]`.
- **No page answers «I have a new phone and no passkey»**: the paths exist (cross-device QR, the car resending, the paper words) but are spread
  over the Bóveda's texts `[inferred]` from `src/pages/vault/`.

### 2.3 Family

- Invite: «Sumar a tu familia» makes an 8-character code shown once (copy, share to WhatsApp or the system share sheet), 24 hours, one person,
  a new one voids the old (`VehicleCard.tsx:210-250`; `0082_family_invite_codes.sql`) `[code]`. The joiner types it in «¿Te pasaron un código?»
  and confirms «Vas a dejar tu familia actual…» (`VehicleCard.tsx:123-131`).
- New members get `view`; the creator changes roles with a select per member and removes members («Quitar»); a removed member gets a new family
  of their own (`0015_vehicle_identity.sql:113-160`) `[code]`.
- Members who are not the creator see «Dejar esta familia» (`VehicleCard.tsx:288`).

Friction:

- **Typing a code** someone sent you, on the phone you received it on, is the slowest path; a link would open the page with the code filled
  (the screen link already works this way: `?c=` on `/mi-vigo/vincular`) `[inferred]`.
- **The role is chosen after joining.** The creator has to come back and raise a member to «control» (`specs/family-car-roles.md` R1) `[code]`.
- **What each role sees is not said in one place.** The invite text says «Ve el estado del auto y los avisos; para mandarle órdenes, dale
  permiso de control» (`VehicleCard.tsx:212-214`), and location being control-only is not said anywhere on the page `[code]`.
- **F2, the headless family.** The creator cannot hand over the family, and can still leave it by joining another one (above), or by calling
  `reset_my_vehicle`, which the page hides from the creator but the server allows (`0015_vehicle_identity.sql:71-103`) `[code]`. The family
  is left with a `created_by` that is no member: nobody can change roles or remove members (`set_vehicle_member_role`,
  `0070_family_car_roles.sql:101`; `remove_vehicle_member`, `0015_vehicle_identity.sql:141`), while members with control keep acting on the car.
  Whether this already happened to a real family was not checked `[unverified]`.

### 2.4 Selling a car: what happens today

There is no flow and no text about it on the site; no issue or pull request in either repository covers it (searched 2026-12-16 for «sold»,
«sale», «previous owner», «ownership», «transfer», «second-hand») `[code]`.

| Case | What happens today |
|---|---|
| **Seller disconnects first** (Pantalla y mejoras › «Desconectar», `CarDevicesCard.tsx:26-27`) | The screen is revoked; on its next call it is told so and clears its link (`car-link-phase0.md` R4, threats table) `[code]`. The buyer then connects it like a new owner. The seller's installer activation keeps the car in their set, so with the default of one car the seller cannot activate their next car until a moderator removes it (`admin_installer_activation_remove_car`, `0096_installer_activation.sql:414`) `[code]`. |
| **Buyer disconnects from the car** (Mi Vigo › Mi cuenta › «Desconectar») | Allowed without the PIN; refused only while guest mode is on (vigo-hack `LaunchActivity.java:939-943`) `[code]`. The seller's family is not told (`0045_car_link.sql:549`) `[code]`. |
| **Nobody disconnects** | The seller's family keeps the car's status, notices and data; members with control keep location (if the car shares it) and remote orders `[inferred]`. The buyer cannot see this from WikiVigo. |
| **The car was left in guest mode** | Leaving guest mode needs the owner PIN on the car, or the remote «off» from a control member of the **linked** family, which is the seller's (`guest-mode.md`; vigo-hack `docs/GUEST_MODE.md:160-162`) `[doc]`. The buyer is stuck until the seller helps `[inferred]`. |
| **The seller's PIN** | The buyer does not know it; it guards leaving guest mode and incognito, among others (vigo-hack `MIVIGO.md` §59) `[code]`. A forgotten PIN is recovered only through the remote guest «off», which needs the car linked to the buyer first `[inferred]`. |
| **The privacy key** | The car keeps encrypting recordings to the key whose 24 words the seller holds (and has in their Bóveda): the seller could open what the buyer records, if they got the files `[inferred]` from `secret-vault.md` context. A new key is made today after a factory reset or on a fresh first start (vigo-hack `dashcam/VAULT_RESTORE.md` §5, `:71`, `:134`) `[doc]`; whether an owner can ask for a new key at any other time was not found `[unverified]`. |
| **Installer activation for the buyer** | A buyer on the allow list can activate the same car; a car hash seen under two accounts is information for moderators, not a block (`installer-activation.md`, rule 6 and addendum #192) `[code]`. |
| **Stolen car** | A thief can disconnect the screen from the car, and the owner is not told `[code]` (same two lines). WikiVigo keeps the last location for 7 days (`0083_car_location.sql:117,126`) `[code]`. |

### 2.5 Promoting a beta release

- `release.ps1 -Promote rN` makes a **stable** release from the files already released as beta up to rN, the very same bytes, with no build;
  it writes a new manifest (new serial, new expiry) and composes the notes from the beta releases' notes (vigo-hack
  `updater/tools/release.ps1:54-58`, `:654-659`) `[code]`. Its blobs come from `build/release/<tag>/blobs` of the publisher's PC.
- The publisher pastes manifest + signature into Moderación › Versiones del auto, chooses «Estable (todos)», optionally a limit, and publishes
  (`CarReleasesAdmin.tsx:44,125-128`; `admin_publish_car_release`, `0059_car_updates.sql:132-170`) `[code]`. The browser checks the signature
  first; the database refuses a serial that is not above every published one.
- **The channel is not signed.** `channel` is a column chosen in the form (`0059_car_updates.sql:21`, `:146`), and the car's own channel is
  recorded, not trusted (`car-updates.md` D8) `[code]`. The manifest has no channel line (`src/lib/carReleases.ts:69-106`) `[code]`.

Friction: two tools and a paste; the form does not say that a pasted stable manifest is the same files as a beta, nor how that beta did on
the beta cars (the data is there: `admin_list_car_updates` lists per car the serial and phase, and rollbacks notify, `car-updates.md` R1-R3)
`[code]`; the default limit is none.

### 2.6 Findings, ranked

| # | Finding | Severity |
|---|---|---|
| F1 | A sold car stays connected to the seller's family, with location and orders, until someone acts; nobody is told either way | High (privacy and safety) |
| F2 | The family cannot be handed over; the creator can leave it headless | High |
| F3 | No account deletion, no «sign out everywhere» | High (trust) |
| F4 | A car left in guest mode, or with the seller's PIN, locks the buyer out of features until the seller helps | Medium |
| F5 | Setup has no single view of where the owner is; the 48-hour consent has no waiting or expired state | Medium |
| F6 | Family invites by typed code; role chosen after joining; what each role sees is not said | Medium |
| F7 | The web does not say which account receives the car's privacy key | Medium |
| F8 | Promotion: no «same files» check, no beta field record, no cautious default | Medium |
| F9 | Two cars in one family are merged into one «Vigo» | Low now, grows with owners |
| F10 | A screen offline for weeks gives no hint (reinstalled? replaced? sold?) | Low |

---

## 3. Proposed journeys

### 3.1 Principles (from the project's own rules)

- Phone first (360-412 px), laptop second: one column, the main action at the bottom of the card, 44 px targets; at 900 px and wider the
  area buttons and two columns (`specs/my-vigo-ia.md` W3a, W7).
- One concept, one name, one glyph (`CLAUDE.md`). New words proposed here: «Vender o entregar el auto» (the flow), «Liberar el auto» (its
  action), «Empezar con tu Vigo» (setup), «Administra» (the creator's role label, replacing «creador»).
- Say what happens before it happens, and what does **not** happen («Tu historial queda con vos»).
- Never reveal one account to another: the seller is never told who connected the car next, the buyer never who had it.
- Nothing irreversible without a confirmation that names the consequence; nothing automatic against a person on a suspicion.

### 3.2 J1 «Empezar con tu Vigo» (setup)

**Where:** a card at the top of the hub while any step is open (it replaces today's «Conectá la pantalla» card there, `MyVigoHub.tsx`), and
its own page `/mi-vigo/empezar` for the details; it disappears when the five steps are done (a link stays in Cuenta). Mock-up `01-empezar-390.png`.

**Steps and how each is known** (only what the site can see):

| # | Step | Done when | Source |
|---|---|---|---|
| 1 | Tu cuenta | a name that is not the placeholder | `isPlaceholderName` |
| 2 | Activar el instalador | an install code was issued to the account (or the account is not allow-listed: the step reads «Preparar mi Vigo» and links the guide) | `my_installer_activation()` |
| 3 | Instalar las mejoras en el auto | a screen of the family reported once, or the consent was used | `car_devices`, `car_link_consents` (needs a read for the owner: see below) |
| 4 | Conectar la pantalla | an active screen | `useCarLink` |
| 5 | Guardar la clave de privacidad | the Bóveda holds the key of the connected screen | `car_vault_key_status` already answers this for the car; the web reads its own vault |
| – | Sumar a tu familia (optional, not counted) | more than one member | `useHubSummary` |

The PIN is a car step the site cannot see `[inferred]`; it is not listed as a site step (the installer already makes it a gate, #1432), only
named in step 3's text.

**States**

- *Loading:* the card's skeleton, as «Para hacer» (`HubTodo.tsx`).
- *Waiting for the screen* (consent open): «Esperando al auto, hasta el {día} a las {hora}. Prendé el auto con internet…», plus the text
  button «¿No se conecta? Usar el código de la pantalla» → `/mi-vigo/vincular`. Needs the consent's end time readable by the account that gave
  it: a small `my_link_consent()` returning `{expires_at, used}` for the caller only (new; migration).
- *Consent expired, nothing linked:* a warning alert above the card («La pantalla no se conectó sola…») and step 4 opens the QR path.
- *Screen linked but offline:* step 4 is done; the hub's «Tu auto ahora» shows its usual offline line.
- *Error loading:* a danger alert with «Reintentar»; steps never shown as done on a guess.
- *View-only member:* steps 2-4 read «Lo hace quien administra la familia» and are not actionable.

**Edge cases:** the consent was given by another member of the family (shown as waiting, with their name); a screen linked to another family
(silent link refused: `linked` / cap) → the step says «Conectala con el código» and links the list of screens; an account in two steps at once
(installed before activating, for example a car installed by cable before activation existed) → step 3 done from the screen report.

### 3.3 J2 Vault across devices and the car

Keep what exists; add two things. Mock-up `04-boveda-390.png`.

1. **The single-passkey warning goes to the top of the Bóveda as a warning alert** (today it is a sentence inside «Llaves de la Bóveda»,
   `KeysCard.tsx:129`), with the button «Agregar otra llave». The hub item stays.
2. **«Abrir la Bóveda en este teléfono»**: what a device without a passkey of this account shows, with the three paths that exist: «Con la llave
   de otro dispositivo» (the browser's cross-device QR, `secret-vault.md` R2), «Ya tengo la llave en este teléfono» (a synced passkey), «Perdí
   todas mis llaves» → what can be recovered (the car can send its current key again; the paper words) and «Empezar una Bóveda nueva» (with a
   confirmation that the old content cannot be opened by anyone, the site included).
3. **On the screen card, who gets the car's key:** «La clave de privacidad de este auto se guarda en la Bóveda de {nombre}» (mock-up
   `02-pantalla-390.png`, first frame). Needs `car_devices.created_by` mapped to a display name (members can already read `created_by`,
   `car-link-phase0.md` R1) `[code]`.

No sync of the Bóveda to family members is proposed: the vault is per person by design (`CLAUDE.md`, «Bóveda»), and a member who needs a
car's key can be the one who connects its screen.

### 3.4 J3 Family

Mock-up `03-familia-390.png`.

- **Invite with a link and a QR**, the role chosen first: «¿Qué va a poder hacer?» Solo ver / Ver y controlar. The link opens a new page
  `/mi-vigo/familia/unirse?c=XXXXXXXX` that keeps the code across the login detour (as `RequireAuth` does for `vincular`). The code stays the
  0082 code (one use, 24 hours, hash only); the role rides with the invite (new column `vehicle_invites.car_role`, migration). The typed code
  stays as a fallback.
- **The invitee's page says what changes before joining**: who invited, what they will see and do, that they leave their current Vigo and
  that their logged trips stay where they are (`trip_logs.vehicle_id` is frozen, `CLAUDE.md`) `[code]`.
- **«Qué puede hacer cada uno»**: one table on Familia (mock-up), from the real rules: status, notices and data (all); location and orders
  (creator and control, `0083_car_location.sql:187`, `0070`); invite and connect the screen (creator and control, `0082:183-184`, R6);
  roles and removing (creator, `0070:101`, `0015:141`) `[code]`.
- **Label the creator «Administra la familia»** instead of «creador» (the person who manages, not the one who happened to sign up first).
- **Hand over the family** («Pasar la administración»): the creator picks a member; the member accepts on their phone (a notification and a
  page); then `created_by` moves (a new SECURITY DEFINER function, migration). Until a handover exists, close F2 on the server: the creator
  cannot join another family or reset while other members remain (`join_vehicle_by_code`, `reset_my_vehicle`; a migration), with the page
  saying «Antes de irte, elegí quién administra la familia».
- **Removing a member** stays as it is (confirmation, the member gets their own Vigo). Add a notice to the removed person: no notification
  kind for it was found in the migrations `[code]` (searched for the kinds of `0058_notifications.sql:60` and its later additions).

### 3.5 J4 Selling or handing over the car

#### Concepts

- **Liberar el auto** (the seller): end every link between this car and the seller's account: disconnect the family's screens of that car,
  withdraw an open consent, take the car out of the seller's installer activation set, and tell the seller's family. The seller's history,
  privacy keys and family stay theirs. This is the answer to «can the previous owner unlink their account from the car and leave it available»:
  yes, and most of it exists today as separate buttons.
- **Conectar** (the buyer): the existing pairing, plus a short «auto usado» checklist.
- **No account-to-account transfer** (recommended, Q1): nothing personal moves from the seller to the buyer. It keeps the model simple, avoids
  moving location and trip history between strangers, and needs no coordination between the two people.

#### What happens to each object

| Object | Recommended | Alternative (lead decides) |
|---|---|---|
| Screens of that car in the seller's family | disconnected at «Liberar» (the same revoke as today) | — |
| Location points (7 days) | deleted at «Liberar» for that car's screens | kept until they age out |
| Car data, trips, charges, drafts, diagnostics | kept in the seller's account; the existing per-kind delete is offered as one checkbox in the flow (`delete_my_car_data`) | delete by default |
| Remote orders waiting | cancelled at «Liberar» | — |
| Family members | unchanged; notified «{nombre} liberó el auto» | — |
| The seller's privacy keys (Bóveda) | kept: they open the seller's own recordings | offered for deletion |
| Installer activation slot | released by the seller (self-service version of `admin_installer_activation_remove_car`; the audit row stays, it is immutable) | stays with moderators |
| Beta flag of the family | unchanged (it is the family's) | cleared |
| The car's apps and their activation | stay on the car; the buyer keeps them | — |
| Seller's PIN, guest mode, recordings, Google account, Bluetooth phones, wallpaper photos | the seller's car-side checklist (the site cannot see the car) | a car-side «Entregar el auto» in Mi Vigo (car repository) |
| The buyer's privacy key | the buyer makes a new one (car-side «clave nueva», see section 6) | — |

#### Coordinated (both present)

Mock-ups `05-vender-390.png`, `09-vender-1280.png`.

1. Seller: Pantalla y mejoras › «Vender o entregar el auto» (also from Cuenta) → «Estoy con quien lo compra».
2. «Antes de liberarlo»: the table above in plain words, one optional checkbox (delete the car's data), the danger button «Liberar el auto»
   with a confirmation that names the car's screen.
3. «El auto quedó libre»: the car-side checklist (the seller ticks it themselves: «Las marcás vos: el sitio no puede ver el auto»), and
   «Compartir la guía» for the buyer (a public page «Compré un Vigo usado» in Aprender).
4. Buyer: signs up, opens Mi Vigo › Mi cuenta on the car, taps «Conectar la pantalla» (a screen that was linked once does not ask by itself
   again, vigo-hack `MIVIGO.md` §53) and scans the QR. The success page adds «Este auto ya tuvo dueño» with the buyer's checklist (mock-up `06-comprador-390.png`, first frame).

The order matters only in one place: the seller should leave guest mode and remove the PIN before handing over (step 3), because afterwards
only the buyer's family can recover the PIN remotely.

#### Uncoordinated

| Case | Flow |
|---|---|
| The seller released the car, then left | The buyer connects as in step 4. Nothing to coordinate. |
| The seller is gone and never released it | The buyer presses «Desconectar» on the car (no PIN needed today), then connects. **New:** the seller's family gets «Tu auto se desconectó desde el propio auto» (mock-up `06-comprador-390.png`, second frame) with «Lo vendí o lo entregué» (closes the notice, offers the rest of «Liberar»: the activation slot, the data checkbox) and «No fui yo». |
| The car is in guest mode, or has the seller's PIN | The buyer cannot leave guest mode or use what the PIN guards. **Proposal (car repository):** a member with control of the **now** linked family can remove the PIN remotely (a new order, like the remote guest «off»), so the buyer, once connected, recovers without the seller. In guest mode «Desconectar» is blocked on the car, so a car sold in guest mode needs the seller (remote «off»), or a reinstall with the cable `[inferred]`. Q8. |
| Bought used from someone who never used WikiVigo | Nothing is linked; the buyer installs or connects as a new owner. |
| The seller wants to release the car after the buyer already disconnected it | «Vender o entregar» shows the screen as already disconnected and offers only what is left (slot, data). |

#### Disputes and a stolen car

- WikiVigo **cannot know who owns a car** `[inferred]`; physical access to the screen is the only proof it sees. It never decides a dispute.
- The previous family's «No fui yo» page (mock-up `06-comprador-390.png`, third frame) says what the site can and cannot do: it cannot locate,
  block or stop the car; it shows the last location the car sent (as today, 7 days); it suggests a police report; it lets the person tell the
  WikiVigo team (a moderator notification). It never shows who connected the car afterwards.
- Moderators already see a car reported by two accounts (`car_activation_flags`, `installer-activation.md` addendum #192) `[code]`; a «No fui
  yo» report would point to that record. No automatic action (consistent with the lead's rule for flags, 2026-12-11).
- **The trade-off (Q2):** «Desconectar» without the PIN is what lets a buyer start without the seller; it also lets a thief stop the owner's
  view. Recommendation: keep it without the PIN, and add the notice, so the owner learns at once; the last location stays visible to them.

### 3.6 J5 Promoting a beta to every non-beta car (the publisher's view)

Three options. All keep the files byte for byte; they differ in what is signed again.

| | A. Today | B. Change the channel of the beta row | C. Today's signing + a promotion view (recommended) |
|---|---|---|---|
| What the publisher does | `release.ps1 -Promote rN` on the PC, paste manifest + signature, choose «Estable» | one button on the beta row: «Pasar a estable», confirm | `-Promote rN` on the PC, paste; the page recognises it as beta rN and shows its record |
| What is signed again | the manifest (new serial, expiry; same blobs) | **nothing** | the manifest |
| Car protocol | unchanged | unchanged `[inferred]`: the server picks by channel (`0059_car_updates.sql:268,345`); the car verifies the same signature | unchanged |
| From a phone | no | yes | no |
| Cost | none | a migration (`admin_promote_car_release`) and the release record (`updater/releases.log`) updated by hand or by the tool | web only, no migration `[inferred]`: the record comes from `admin_list_car_updates` |
| Risks | — | the expiry is the beta's (90 days at most from its signing, so less left); several betas are not merged (works only when the newest beta is fully contained, the tool's default); a beta **step** (`after`) needs its stable base; the car repository's release record and notes drift unless the tool learns it | — |

**Recommendation: C, with a cautious default.** Mock-up `07-promover-1280.png`. On the beta row: its age and expiry, «3 de 4 autos beta la
tienen», rollbacks, cars that never took it; the button «Pasar a estable…» opens the form with the paste; on paste, the page compares the new
manifest's files with the beta's (`file` lines: size and sha256) and says «Son los mismos archivos que la beta 19» or lists what differs
(and refuses to call it a promotion). The limit defaults to 10 % (the server already caps, `car-updates.md` D6, «publish with a limit»), with
25 / 50 / Todos one tap away later. A rollback reported for that beta in the last days shows a danger alert that must be confirmed.

B is the only way to promote **from a phone without signing** (the lead's «without changing a thing», taken literally). It is a reasonable
second step if the lead wants it; it needs the release tool to learn that a promotion happened on the site (Q9).

### 3.7 J6 Other scenarios, ranked by value

| Rank | Scenario | Today | Proposal |
|---|---|---|---|
| 1 | **Lost or stolen phone** | sign-out is local only (`AuthContext.tsx:90-92`, `supabase.auth.signOut()`) `[code]`; login passkeys can be removed from another device (`LoginPasskeysCard`) | «Cerrar sesión en todos los dispositivos» (supabase-js `signOut({ scope: 'global' })`, `@supabase/auth-js` `types.d.ts:1555`) `[code]`; a Bóveda passkey of the lost phone removable from another device (exists in «Llaves de la Bóveda») |
| 2 | **Delete my account** | not possible `[code]`; deleting needs the admin API (`auth.admin.deleteUser`, service role) → an Edge Function | «Borrar mi cuenta» in Cuenta (mock-up `08-cuenta-1280.png`): what goes (profile, Bóveda, car data, published entries: today's foreign keys **cascade** service, trips and parts, `0002:6`, `0003:6`, `0016:13`), the family handover first if the person administers one with other members. 50 references to `auth.users` found, all `cascade` or `set null` `[code]`; a full audit belongs to the work item. Q11 |
| 3 | **Data export** | none | «Descargar mis datos»: one JSON (and CSV for records) of what the account and its car sent; no Bóveda content (ciphertext is useless). Q13 |
| 4 | **Head unit replaced or reinstalled** | a reinstall replaces the old screen (0102); a replaced unit reports another code, so the old screen stays listed and moderators may see a `changed_code` flag (#192) `[code]` | a screen offline for 7+ days shows «¿Pasó algo con el auto?» with three answers (mock-up `02-pantalla-390.png`, second frame); no automatic unlink |
| 5 | **Two cars in one family** | merged into one «Vigo» (1.1) | not now; say it on the screen list («Una familia, un auto») and open a research issue on a family with several cars (large: every car table is keyed by family). Q12 |
| 6 | **One account shared by two people** | works (same e-mail inbox), but one Bóveda and one name | discourage in the invite copy («Cada persona con su cuenta»); nothing to build |
| 7 | **The family's administrator is gone** (death, conflict, lost access) | nobody can manage the family (F2) | a moderator can hand over the administration on request (the same function as 3.4, behind `assert_moderator()`) |
| 8 | **Change of e-mail address** | not in the site `[code]` (no `updateUser` call in `src/`) | «Cambiar e-mail» with the new address's code; low |
| 9 | **A member leaves with the car** (separation) | the members who stay keep the car's screen; the one who leaves gets their own empty Vigo `[code]` | the leaver connects the screen again with the code; the family gets «La pantalla se desconectó» (the same notice as J4) |

---

## 4. Screens and states, in one list

| Screen | Phone | Laptop | States drawn |
|---|---|---|---|
| Hub «Empezar con tu Vigo» | 01 | — | in progress, waiting for the screen (consent open), consent expired, load error |
| Pantalla y mejoras | 02 | — | online with «who gets the key», offline 12 days with the three answers, link page with an expired code and the cap |
| Familia, invitar, unirse | 03 | — | roles table, invite with the role first and a QR, the invitee's page |
| Bóveda | 04 | — | a single passkey warning, a new device without a passkey |
| Vender o entregar (seller) | 05 | 09 | start, «Antes de liberarlo», done with the car-side checklist |
| Auto usado (buyer, previous family) | 06 | — | connected «este auto ya tuvo dueño», the previous family's notice, «No fui yo» |
| Versiones del auto (publisher) | — | 07 | beta record, «same files» check, limit, notes |
| Cuenta | — | 08 | sign out everywhere, export, delete with the family handover first |

Not drawn (described in the text): the loading skeletons (as `HubTodo`), the family handover request and acceptance, the moderator view of a
«No fui yo» report, light theme on the phone (tokens are shared; the laptop mock-ups are the day theme).

---

## 5. Open questions for the lead

Each is the lead's decision; the recommendation is the study's.

| # | Question | Recommendation | Alternatives |
|---|---|---|---|
| Q1 | Selling: release + the buyer's own connection, or an account-to-account transfer of the «Vigo» (history included)? | **Release + connect.** Nothing personal moves; no coordination needed | transfer of the family with its history; a «handover code» the seller gives the buyer that carries only the installer slot and beta flag |
| Q2 | The car's «Desconectar» without the PIN (a buyer can start alone; a thief can cut the owner's view) | **Keep it without the PIN, and notify the previous family at once** | require the PIN (the buyer then needs the seller or a cable reinstall) |
| Q3 | Notify the family when its screen is disconnected from the car, or connected elsewhere? | **Yes, at the disconnect; never say where it went** | no notice; notice only to the creator |
| Q4 | Self-service release of the installer activation slot in «Vender o entregar» | **Yes** (today it is the moderator's `_remove_car`) | keep it with moderators |
| Q5 | Family handover, and refusing that the creator leaves a family with other members without one | **Yes to both; the server refusal first** (it closes F2) | handover only by moderators |
| Q6 | The seller's car data after the sale | **Kept; deletion offered in the flow** | deleted by default |
| Q7 | Location points at «Liberar» | **Deleted for that car's screens** | kept 7 days as today |
| Q8 | A remote «quitar el PIN» order for a control member of the linked family (car repository) | **Yes**, and the PIN removed from the seller's checklist | only the seller can remove it on the car |
| Q9 | Promotion | **C (view + same-files check + 10 % default)**; B later if a phone-only path is wanted | A as today; B now |
| Q10 | Family invite by link/QR with the role chosen first | **Yes**, the typed code stays | typed code only |
| Q11 | Account deletion: published entries | **Delete them, as the foreign keys do today, and say so** | keep them anonymous (changes 0002/0003/0016 semantics and the leaderboard) |
| Q12 | Several cars per family | **Not now**; say «una familia, un auto» and open a research issue | design it now |
| Q13 | Data export | **Yes, JSON + CSV** | not now |
| Q14 | «Empezar con tu Vigo» on the hub | **Yes** | a page only, linked from «Para hacer» |
| Q15 | Label of the creator | **«Administra la familia»** | keep «creador» |

Defaults if a question is left open: none of these is built without the lead's answer; Q5's server refusal and Q3's notice are the two that
reduce risk without changing what owners see day to day.

---

## 6. Work items if accepted (proposed, not opened)

`vigo-uy` (each its own issue, pull request and, where noted, a migration that needs the lead's OK):

1. Notice on a disconnect from the car + «Lo vendí» / «No fui yo» (migration: notification kind, `car_unpair` change; `car-device` unchanged
   `[inferred]`).
2. «Vender o entregar el auto» (migration: a `release_car` function that revokes, cancels orders, deletes location points, releases the
   activation slot, notifies; page; the public guide «Compré un Vigo usado»).
3. Close F2 on the server; then the family handover (migration each).
4. «Empezar con tu Vigo» (migration: `my_link_consent()`; hub card and page).
5. «Cerrar sesión en todos los dispositivos» (web only).
6. «Borrar mi cuenta» (Edge Function with the service role, cascade audit) and «Descargar mis datos».
7. Promotion view on «Versiones del auto» (web only).
8. Family invite link/QR with role (migration: `vehicle_invites.car_role`; route `/mi-vigo/familia/unirse`).
9. Bóveda: «Abrir la Bóveda en este teléfono», the warning on top, «who gets the car's key» on the screen card.
10. Screen offline for 7+ days: «¿Pasó algo con el auto?».

Car repository (for the lead to file; this study opens nothing there): a car-side «Entregar el auto» checklist in Mi Vigo; a remote «quitar el
PIN» order; an owner-facing «clave de privacidad nueva» for a used car; the «auto usado» path in the installer's guide.

---

## 7. What was not verified

- Which migrations and functions are live (0082, 0083, 0085, 0093, 0098, 0102, 0103 among them) `[unverified]`; the journeys assume `main`.
- That the car's screen, once unlinked from the car, asks for a code by itself again for the buyer: the automatic request stops after a screen
  was linked once (vigo-hack `MIVIGO.md` §53), so the buyer taps «Conectar la pantalla» `[code]`; the buyer's exact screens were not seen.
- Whether an owner can make a new privacy key on request on the car today `[unverified]`.
- The Supabase admin API and the global sign-out were read in the installed `@supabase/auth-js` types, not run.
- No real account, car or browser session was used; the mock-ups were never shown on a phone; no accessibility check (screen reader) was done.
- Legal duties around deleting or exporting personal data were not reviewed.

---

## 8. Mock-ups

All in `specs/audit-images/ux-lifecycle/`, each labelled «Mock-up» with placeholder names, codes and dates. Phone at 390 px (night theme),
laptop at 1280 px (day theme).

| File | What |
|---|---|
| `01-empezar-390.png` | «Empezar con tu Vigo»: in progress, waiting for the screen, consent expired and an error |
| `02-pantalla-390.png` | The screen card online and long offline; the link page with an expired code and the cap |
| `03-familia-390.png` | Roles and what each sees; invite with the role first; the invitee's page |
| `04-boveda-390.png` | One passkey warning; a new phone without a passkey |
| `05-vender-390.png` | The seller: start, review, done with the car checklist |
| `06-comprador-390.png` | The buyer connected; the previous family's notice; «No fui yo» |
| `07-promover-1280.png` | The publisher: beta record and «same files» check (option C) |
| `08-cuenta-1280.png` | Cuenta: sign out everywhere, export, delete with the handover first |
| `09-vender-1280.png` | The seller's review step at laptop width |

![Empezar con tu Vigo](audit-images/ux-lifecycle/01-empezar-390.png)
![Pantalla del auto](audit-images/ux-lifecycle/02-pantalla-390.png)
![Familia](audit-images/ux-lifecycle/03-familia-390.png)
![Bóveda](audit-images/ux-lifecycle/04-boveda-390.png)
![Vender o entregar, quien vende](audit-images/ux-lifecycle/05-vender-390.png)
![Auto usado](audit-images/ux-lifecycle/06-comprador-390.png)
![Versiones del auto](audit-images/ux-lifecycle/07-promover-1280.png)
![Cuenta](audit-images/ux-lifecycle/08-cuenta-1280.png)
![Vender o entregar, computadora](audit-images/ux-lifecycle/09-vender-1280.png)
