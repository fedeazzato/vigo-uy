# UX study: the account and car lifecycle on WikiVigo (#207)

**Status:** design study, 2026-12-16, issue #207; **decided** the same day: the lead answered all 15 questions (section 5, quoted from the
comments on #207). **Nothing is built, applied or deployed by this document.** The journeys below describe the decided design; what no
question covered is marked «proposal, not decided». Implementation is filed as its own issues (section 6).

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
  default limit. **Decided (Q9): that view (option C, section 3.6)**, starting at 10 %. A one-tap promotion with **no new signature** is
  technically possible, because the channel is a database column, not part of the signed text (option B); it is **not decided**.
- **Decided (lead, 2026-12-16):** the seller releases the car and the buyer connects it as a new car (Q1); the car's «Desconectar» stays
  without the PIN and the previous family is told at once (Q2, Q3); the family is handed over and the server refuses a headless one (Q5);
  invites by link or QR (Q10); account deletion and export (Q11, Q13); the setup checklist (Q14). Section 5 has all 15.

Suggested order of work, by value (the study's suggestion; the issues carry their own priority): (1) selling a car (release flow, the notice to
the previous family, the buyer's guide), (2) the family handover and closing F2, (3) «Empezar con tu Vigo», (4) account safety (delete
account, export), (5) the promotion view, (6) family invites by link.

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
  the screen to theirs. The seller's history stays in the seller's family, because it is attached to the family, not to the car. Decided
  (Q1): it stays that way.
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
- One concept, one name, one glyph (`CLAUDE.md`). New words: «Vender o entregar el auto» (the flow), «Liberar el auto» (its action, Q1),
  «Empezar con tu Vigo» (setup, Q14), «Administra la familia» (the creator's role label, replacing «creador», Q15), «Pasar la
  administración» (the handover, Q5).
- Say what happens before it happens, and what does **not** happen («Tu historial queda con vos»).
- Never reveal one account to another: the seller is never told who connected the car next, the buyer never who had it.
- Nothing irreversible without a confirmation that names the consequence; nothing automatic against a person on a suspicion.

### 3.2 J1 «Empezar con tu Vigo» (setup)

**Decided (Q14):** «Yes». A card at the top of the hub while any step is open (it replaces today's «Conectá la pantalla» card there,
`MyVigoHub.tsx`): five steps ticked from real data, the next step's link, the waiting and expired states; it cannot be dismissed and is gone
once all five are done. **Decided (lead, 2026-12-18, #217): «Page yes, Cuenta link no»**: its own page `/mi-vigo/empezar` for the details,
no link to it in Cuenta after it is gone. Mock-up `01-empezar-390.png`. **As built:** `specs/setup-checklist.md` (the consent read became
`my_setup_progress()`, migration 0140, which also carries the installer status so the hub pays one request).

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

**Proposal, not decided** (none of the 15 questions covered it, so no issue was filed; section 6). Keep what exists; add three things.
Mock-up `04-boveda-390.png`.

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

- **Invite with a link and a QR, the permission chosen first** (decided, Q10: «Link/QR, permission first»): «¿Qué va a poder hacer?» Solo
  ver / Ver y controlar, then a single-use link or QR valid 24 hours. The link opens a new page `/mi-vigo/familia/unirse?c=XXXXXXXX`, where
  the invitee taps «Sumarme», signing up on the way if needed (the page keeps the code across the login detour, as `RequireAuth` does for
  `vincular`). The link carries the 0082 code (one use, 24 hours, hash only); the permission rides with the invite (new column
  `vehicle_invites.car_role`, migration). **The typed family code goes away**: «¿Te pasaron un código?» (`VehicleCard.tsx:123-131`) is
  removed. Not chosen: keeping the typed code as a second way; the code only.
- **The invitee's page says what changes before joining**: who invited, what they will see and do, that they leave their current Vigo and
  that their logged trips stay where they are (`trip_logs.vehicle_id` is frozen, `CLAUDE.md`) `[code]`.
- **«Qué puede hacer cada uno»**: one table on Familia (mock-up), from the real rules: status, notices and data (all); location and orders
  (creator and control, `0083_car_location.sql:187`, `0070`); invite and connect the screen (creator and control, `0082:183-184`, R6);
  roles and removing (creator, `0070:101`, `0015:141`) `[code]`.
- **Label the creator «Administra la familia»** instead of «creador» (decided, Q15): under the administrator's name in the member list, and
  an «Administra» column in the permissions table (mock-up 03).
- **Hand over the family** (decided, Q5: «Hand over + refuse»): «Pasar la administración» to another member, then `created_by` moves (a new
  SECURITY DEFINER function, migration). The server refuses that the administrator leaves a family that still has other members until they
  hand it over: joining another family, `reset_my_vehicle` and account deletion (`join_vehicle_by_code`, `reset_my_vehicle`; a migration),
  with the page saying «Antes de irte, pasale la administración a alguien». Not chosen: automatic promotion on leave; refusing only. Whether
  the chosen member must accept on their phone first (a notification and a page) is a proposal, not decided: it is an open question of the
  implementation issue.
- **Removing a member** stays as it is (confirmation, the member gets their own Vigo). Add a notice to the removed person: no notification
  kind for it was found in the migrations `[code]` (searched for the kinds of `0058_notifications.sql:60` and its later additions).

### 3.5 J4 Selling or handing over the car

#### Concepts

- **Liberar el auto** (the seller; decided, Q1: «Seller releases», with or without the buyer present): end every link between this car and
  the seller's account: disconnect the family's screens of that car, withdraw an open consent, delete its locations (Q7), start the waiting
  period that frees the seller's installer slot (Q4), and tell the seller's family. The seller's history, privacy keys and family stay theirs.
  This is the answer to «can the previous owner unlink their account from the car and leave it available»: yes, and most of it exists today
  as separate buttons.
- **Conectar** (the buyer): the existing pairing from the car, like a new car, plus a short «auto usado» checklist.
- **No account-to-account transfer** (decided, Q1; not chosen: transferring the whole Vigo with its history): nothing personal moves from the
  seller to the buyer. It keeps the model simple, avoids moving location and trip history between strangers, and needs no coordination.
- **Nothing deactivates a sold car's apps** `[doc]`: activation is per car hash, checked offline, never by account (vigo-hack
  `installer/ACTIVATION.md` 4.1, 13.3), so the buyer's apps keep working (asked before Q4, 2026-12-16).

#### What happens to each object

| Object | At «Liberar el auto» | Decided by |
|---|---|---|
| Screens of that car in the seller's family | disconnected (the same revoke as today) | Q1 |
| Location points (7 days) | **deleted at once** for that car's screens. A car disconnected from the car side is not a release: the previous family's «No fui yo» path still shows the last location it sent (mock-up 06) | Q7 («Delete on release»; not chosen: keep until the 7 days expire) |
| Car data, trips, charges, notices, odometer, drafts, diagnostics | **kept** in the seller's account; the release screen has an **unticked** «Borrar también los datos que mandó este auto» (the existing per-kind delete, `delete_my_car_data`) | Q6 («Keep, offer to delete»; not chosen: keep with no option; delete on release) |
| Remote orders waiting | cancelled | proposal, not decided (follows from the revoke) |
| Family members | unchanged; notified «{nombre} liberó el auto» | Q3 (the notice); wording a proposal |
| The seller's privacy keys (Bóveda) | kept: they open the seller's own recordings | proposal, not decided |
| Installer activation slot | **frees itself after a waiting period** (proposed 30 days), so it cannot be cycled to install other owners' cars; within that period a moderator can free it as today (`admin_installer_activation_remove_car`; the audit row stays, it is immutable) | Q4 («Frees after a delay») |
| Beta flag of the family | unchanged (it is the family's) | proposal, not decided |
| The car's apps and their activation | stay on the car; the buyer keeps them (activation is per car hash, checked offline) | fact, not a choice `[doc]` |
| Seller's PIN, guest mode, recordings, Google account, Bluetooth phones, wallpaper photos | the seller's car-side checklist (the site cannot see the car) and a car-side handover checklist in Mi Vigo (car repository, section 6) | section 6 |
| The buyer's privacy key | the buyer makes a new one (an owner-facing «clave nueva» on the car, car repository, section 6) | section 6 |

#### Coordinated (both present)

Mock-ups `05-vender-390.png`, `09-vender-1280.png`.

1. Seller: Pantalla y mejoras › «Vender o entregar el auto» (also from Cuenta) → «Estoy con quien lo compra».
2. «Antes de liberarlo»: the table above in plain words, one optional checkbox (delete the car's data), the danger button «Liberar el auto»
   with a confirmation that names the car's screen.
3. «El auto quedó libre»: the car-side checklist (the seller ticks it themselves: «Las marcás vos: el sitio no puede ver el auto»), and
   «Compartir la guía» for the buyer (a public page «Compré un Vigo usado» in Aprender).
4. Buyer: signs up, opens Mi Vigo › Mi cuenta on the car, taps «Conectar la pantalla» (a screen that was linked once does not ask by itself
   again, vigo-hack `MIVIGO.md` §53) and scans the QR. The success page adds «Este auto ya tuvo dueño» with the buyer's checklist (mock-up `06-comprador-390.png`, first frame).

The order matters only in one place: the seller should leave guest mode before handing over (step 3), because in guest mode the car refuses
«Desconectar». Removing the PIN stays on the seller's checklist as a courtesy; a buyer who gets the car with the seller's PIN clears it
remotely once connected (Q8).

#### Uncoordinated

| Case | Flow |
|---|---|
| The seller released the car, then left | The buyer connects as in step 4. Nothing to coordinate. |
| The seller is gone and never released it | The buyer presses «Desconectar» on the car (no PIN, decided Q2), then connects. **New (Q2, Q3):** the seller's family is told at once, «Tu auto se desconectó» (mock-up `06-comprador-390.png`, second frame), with «Lo vendí o lo entregué» (closes the notice and offers the rest of «Liberar»: the data checkbox, and the slot's waiting period starts then `[inferred]` from Q4) and «No fui yo». Never where the car went or to which account. |
| The car is in guest mode, or has the seller's PIN | The buyer cannot leave guest mode or use what the PIN guards. **Decided (Q8: «Yes, new family only»):** a control member of the family the car is **newly** linked to can clear the owner PIN remotely; the car then asks for a new one (car repository, section 6; not chosen: at any time; no). In guest mode «Desconectar» is blocked on the car, so a car sold in guest mode needs the seller (remote «off»), or a reinstall with the cable `[inferred]`. |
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
  view. Decided («No PIN, notify»): it stays without the PIN (still refused in guest mode), and the notice tells the owner at once; the last
  location stays visible to them. Not chosen: requiring the PIN; the PIN with a waiting period.

### 3.6 J5 Promoting a beta to every non-beta car (the publisher's view)

Three options. All keep the files byte for byte; they differ in what is signed again.

| | A. Today | B. Change the channel of the beta row (not decided) | C. Today's signing + a promotion view (**decided**, Q9) |
|---|---|---|---|
| What the publisher does | `release.ps1 -Promote rN` on the PC, paste manifest + signature, choose «Estable» | one button on the beta row: «Pasar a estable», confirm | `-Promote rN` on the PC, paste; the page recognises it as beta rN and shows its record |
| What is signed again | the manifest (new serial, expiry; same blobs) | **nothing** | the manifest |
| Car protocol | unchanged | unchanged `[inferred]`: the server picks by channel (`0059_car_updates.sql:268,345`); the car verifies the same signature | unchanged |
| From a phone | no | yes | no |
| Cost | none | a migration (`admin_promote_car_release`) and the release record (`updater/releases.log`) updated by hand or by the tool | web only, no migration `[inferred]`: the record comes from `admin_list_car_updates` |
| Risks | — | the expiry is the beta's (90 days at most from its signing, so less left); several betas are not merged (works only when the newest beta is fully contained, the tool's default); a beta **step** (`after`) needs its stable base; the car repository's release record and notes drift unless the tool learns it | — |

**Decided (lead, 2026-12-16, Q9 as corrected): «C: checked paste, staged».** Mock-up `07-promover-1280.png`. On the beta row: its age and
expiry, «3 de 4 autos beta la tienen», rollbacks, cars that never took it; the button «Pasar a estable…» opens the form with the paste of the
manifest made by `release.ps1 -Promote rN`; on paste, the page compares the new manifest's files with the beta's (`file` lines: size and
sha256) and says «Son los mismos archivos que la beta 19» or lists what differs (and refuses to call it a promotion). It starts at a 10 %
rollout, raised later without signing again: the server's cap does that (`rollout_cap`, `0059_car_updates.sql:34-35,186`: the effective
percent is the lower of the signed one and the cap) `[code]`, so it works up to the percent the manifest signs, and the promotion manifest
signs 100 (lead, 2026-12-18: confirmed for `release.ps1 -Promote`; the reach is then narrowed on the server without signing). A rollback reported for that beta in the last days shows a danger alert that must be confirmed.

B is the only way to promote **from a phone without signing** (the lead's «without changing a thing», taken literally). The lead first chose
«C, then one-tap later», then corrected it the same day: the later one-tap promotion without a new signature is **not decided**. It would
need a security review and the release tool to learn that a promotion happened on the site.

### 3.7 J6 Other scenarios, ranked by value

Rows 2, 3 and 5 are decided (Q11, Q13, Q12); the others are proposals that no question covered, not decided and not filed (section 6).

| Rank | Scenario | Today | Design |
|---|---|---|---|
| 1 | **Lost or stolen phone** | sign-out is local only (`AuthContext.tsx:90-92`, `supabase.auth.signOut()`) `[code]`; login passkeys can be removed from another device (`LoginPasskeysCard`) | «Cerrar sesión en todos los dispositivos» (supabase-js `signOut({ scope: 'global' })`, `@supabase/auth-js` `types.d.ts:1555`) `[code]`; a Bóveda passkey of the lost phone removable from another device (exists in «Llaves de la Bóveda») |
| 2 | **Delete my account** | not possible `[code]`; deleting needs the admin API (`auth.admin.deleteUser`, service role) → an Edge Function | **Decided (Q11: «Delete them, say so»):** «Borrar mi cuenta» in Cuenta (mock-up `08-cuenta-1280.png`) deletes the person's published entries as the database does today (foreign keys **cascade** service, trips and parts, `0002:6`, `0003:6`, `0016:13`); before confirming, the page lists what goes with counts (profile, Bóveda, car data, published entries) and offers the export first; the family handover first if the person administers one with other members (Q5). 50 references to `auth.users` found, all `cascade` or `set null` `[code]`; a full audit belongs to the work item. Not chosen: keep them anonymous; the person chooses. **Built:** #216, `specs/account-deletion.md` (migration 0130 and the function `account-delete`; the audit found 50 references, all `cascade` or `set null`) |
| 3 | **Data export** | none | **Decided (Q13: «Yes, JSON + CSV»):** «Descargar mis datos» in the account page: one JSON file with everything the account and its car sent, plus CSV for trips and charges; no Bóveda content (ciphertext is useless). **Built:** #215, `specs/account-data-export.md` (one ZIP) |
| 4 | **Head unit replaced or reinstalled** | a reinstall replaces the old screen (0102); a replaced unit reports another code, so the old screen stays listed and moderators may see a `changed_code` flag (#192) `[code]` | a screen offline for 7+ days shows «¿Pasó algo con el auto?» with three answers (mock-up `02-pantalla-390.png`, second frame); no automatic unlink |
| 5 | **Two cars in one family** | merged into one «Vigo» (1.1) | **Decided (Q12: «Not now, research issue»):** one car per family stays; a research issue covers what several cars per family would take (large: every car table is keyed by family). Saying «Una familia, un auto» on the screen list is a proposal, part of that issue |
| 6 | **One account shared by two people** | works (same e-mail inbox), but one Bóveda and one name | discourage in the invite copy («Cada persona con su cuenta»); nothing to build |
| 7 | **The family's administrator is gone** (death, conflict, lost access) | nobody can manage the family (F2) | a moderator can hand over the administration on request (the same function as 3.4, behind `assert_moderator()`); listed as an option in the Q5 issue |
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

Not drawn (described in the text): the loading skeletons (as `HubTodo`), the family handover («Pasar la administración»), the moderator view of a
«No fui yo» report, light theme on the phone (tokens are shared; the laptop mock-ups are the day theme).

---

## 5. Decisions (lead, 2026-12-16)

The lead answered all 15 questions on 2026-12-16, one comment per decision on #207; those comments are the source. The answers are quoted
(«…»); «Not chosen» lists the options offered and not taken.

| # | Question | Decision (lead, 2026-12-16) | Not chosen |
|---|---|---|---|
| Q1 | Selling: release + the buyer's own connection, or an account-to-account transfer of the «Vigo» (history included)? | **«Seller releases».** The seller taps «Liberar el auto» (with or without the buyer present); the car leaves the seller's account and the history stays with the seller; the buyer connects the screen to their own account from the car, like a new car | transferring the whole Vigo with its history |
| Q2 | The car's «Desconectar» without the PIN (a buyer can start alone; a thief can cut the owner's view) | **«No PIN, notify».** Mi Vigo › Mi cuenta › «Desconectar» stays without the owner PIN (still refused in guest mode), so a buyer whose seller is gone is never stuck | requiring the PIN; the PIN with a waiting period |
| Q3 | Notify the family when its screen is disconnected from the car? | (with Q2) WikiVigo notifies the previous family at once, «Tu auto se desconectó», with «Lo vendí o lo entregué» / «No fui yo», never saying where the car went or to which account | no notice; notice only to the creator |
| Q4 | The seller's installer activation slot | **«Frees after a delay».** «Liberar el auto» frees the seller's slot (their distinct-cars allowance, `installer-activation.md` rule 6) by itself after a waiting period (proposed 30 days), so it cannot be cycled to install other owners' cars; within that period a moderator can free it as today. Asked after the lead's question of what deactivates a sold car: nothing; activation is per car hash, checked offline, never by account (vigo-hack `installer/ACTIVATION.md` 4.1, 13.3) | the comment names none; the study had offered a self-service release at once, or keeping it with moderators |
| Q5 | Family handover, and refusing that the administrator leaves a family with other members | **«Hand over + refuse».** «Pasar la administración» to another member; the server refuses that the administrator leaves a family that still has other members until they hand it over | automatic promotion on leave; refusing only |
| Q6 | The seller's car data after the sale | **«Keep, offer to delete».** The seller keeps the car data it sent (trips, charges, notices, odometer); the release screen has an unticked «Borrar también los datos que mandó este auto» | keep with no option; delete on release |
| Q7 | Location points at «Liberar» | **«Delete on release».** Releasing deletes its stored locations at once. A car disconnected from the car side (Q2) is not a release: «No fui yo» still shows the last location it sent (mock-up 06) | keep until the 7 days expire |
| Q8 | A remote «Quitar el PIN» order (car repository) | **«Yes, new family only».** A control member of the family the car is newly linked to can clear the owner PIN remotely; the car then asks for a new one | at any time; no |
| Q9 | Promotion of a beta | **«C: checked paste, staged»** (the lead's correction of the same day, which stands). Moderación › Versiones del auto takes the manifest made by `release.ps1 -Promote rN`, confirms «same files as beta N» (size and sha256), shows how the beta did on the beta cars, and starts at a 10 % rollout raised later without signing again | the earlier answer «C, then one-tap later»: the later one-tap promotion without a new signature is **not decided**; A as today; B now |
| Q10 | Family invites | **«Link/QR, permission first».** The administrator chooses «Solo ver» / «Ver y controlar» before sharing a single-use link or QR valid 24 hours; the invitee taps «Sumarme» (signing up on the way if needed); the typed family code goes away | keeping the code as a second way; code only |
| Q11 | Account deletion: published entries | **«Delete them, say so».** A future «Borrar mi cuenta» deletes the person's published entries as the database does today; the page lists what goes (with counts) before confirming and offers the export first | keep them anonymous; the person chooses |
| Q12 | Several cars per family | **«Not now, research issue».** One car per family stays; a research issue covers what several cars per family would take | design it now |
| Q13 | Data export | **«Yes, JSON + CSV».** «Descargar mis datos» in the account page: one JSON file with everything, plus CSV for trips and charges | not now |
| Q14 | «Empezar con tu Vigo» on the hub | **«Yes».** The checklist at the top of Mi Vigo (mock-up 01): five steps ticked from real data, the next step's link, waiting and expired states; gone once all five are done | dismissable; no |
| Q15 | Label of the creator | **«Administra la familia»** under the administrator's name in the member list, and an «Administra» column in the permissions table | keep «creador» |

**Not covered by a question, so not decided** (proposals of the study; no issue filed): «Cerrar sesión en todos los dispositivos» (3.7, 1);
the Bóveda additions (3.3); a screen offline for 7+ days (3.7, 4); «Cambiar e-mail» (3.7, 8); cancelling waiting orders, keeping the beta
flag and the privacy keys at a release (3.5, table); whether the chosen member accepts a handover first, and a moderator handover (Q5 issue).

---

## 6. Work items (filed 2026-12-16)

`vigo-uy`, one issue per independently deliverable item (each its own pull request; a migration or an Edge Function deploy needs the lead's
OK). Each issue lists the questions the decisions left open for its own design.

| Issue | Item | Decision | Kind of change | Priority |
|---|---|---|---|---|
| #209 | Notice on a disconnect from the car, «Lo vendí o lo entregué» / «No fui yo» | Q2, Q3 | migration (notification kind, `car_unpair`) + pages | High |
| #210 | «Liberar el auto» server function: revoke, withdraw the consent, delete locations, optional data delete, notify | Q1, Q6, Q7 | migration | High |
| #211 | A released car frees the seller's installer slot after a waiting period (proposed 30 days) | Q4 | migration + text | Medium |
| #212 | «Vender o entregar el auto» pages, the buyer's «Este auto ya tuvo dueño», the guide «Compré un Vigo usado» | Q1, Q6, Q7, Q4 | pages | High |
| #213 | «Pasar la administración», the server refusal, «Administra la familia» and the permissions table | Q5, Q15 | migration + pages | High |
| #214 | Invites by a single-use link or QR, permission first; the typed code removed | Q10 | migration (`vehicle_invites.car_role`) + route `/mi-vigo/familia/unirse` | Medium |
| #215 | «Descargar mis datos»: JSON + CSV for trips and charges | Q13 | web | Medium |
| #216 | «Borrar mi cuenta» with counts and the export first | Q11 | Edge Function (service role), cascade audit, page | Medium |
| #217 | «Empezar con tu Vigo» on the hub | Q14 | migration (`my_setup_progress()`, 0140) + hub card + `/mi-vigo/empezar` (`specs/setup-checklist.md`) | Medium |
| #218 | Promotion of a beta: checked paste, beta record, 10 % start (built: `car-release-promote.md`) | Q9 | web | Medium |
| #219 | Research: several cars in one family | Q12 | study | Low |
| #220 | Remote «Quitar el PIN» for the newly linked family (web and server) | Q8 | migration (order kind) + Controles | Medium |

Car repository (`vigo-hack`, private), each cross-linked to its `vigo-uy` issue:

| Issue | Item | Milestone | Priority |
|---|---|---|---|
| vigo-hack #1463 | Mi Vigo clears the owner PIN on the remote order from the newly linked family (Q8; with #220) | M12 | Medium |
| vigo-hack #1464 | «Entregar el auto», the handover checklist on the car (with #212) | M13 | Low |
| vigo-hack #1465 | An owner-facing new privacy key on request, for a used car (with #212) | M12 | Medium |
| vigo-hack #1466 | The used-car path in the installer's guide (with #212, #211) | M13 | Low |

**Not filed** (no question covered them, so they are not decided): «Cerrar sesión en todos los dispositivos»; the Bóveda additions of 3.3
(«Abrir la Bóveda en este teléfono», the single-passkey warning on top, «who gets the car's key» on the screen card); a screen offline for 7+
days («¿Pasó algo con el auto?»); «Cambiar e-mail». They stay proposals of this study until the lead asks for them.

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
| `07-promover-1280.png` | The publisher: beta record and «same files» check (option C, decided Q9) |
| `08-cuenta-1280.png` | Cuenta: sign out everywhere (proposal), export, delete with the counts, the export and the handover first |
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
