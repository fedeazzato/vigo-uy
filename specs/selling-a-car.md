# Selling or handing over a car

**Status:** R1 (issue #210, migration `0110_release_my_car.sql`) and R2 (issue #211, migration `0111_installer_slot_release.sql`) built,
merged and **applied 2026-12-18** (lead's OK). R3 built 2026-12-18 (issue #212, the pages; no migration). The remote «Quitar el PIN»
(#220, `car-clear-pin.md`) is its own change. R4 built 2026-12-23 (issue #262, migration `0142_release_after_disconnect.sql`), **not applied**.
The license of the car (issue #270, migration `0148_license_link.sql`, **not applied**, switched off): `licenses.md`, «Linking and unlinking a car».
Once licenses are in use, «Antes de liberarlo» asks whether to take the license along or leave it on the car, and the 30 days of S9 no longer apply.

Study: `ux-account-car-lifecycle.md` §3.5 (J4) and its decisions Q1, Q3, Q4, Q6, Q7, Q8 (lead, 2026-12-16). Lead's answers of 2026-12-18:
#210 «Also members with control» may release; #211 waiting period 30 days; #212 «Este auto ya tuvo dueño» always after a first connection;
#220 «Any time, PIN predates the link».

## Context

The «Vigo» of WikiVigo is a family of accounts; the car appears only through its connected screens (study §1.1). Selling a car therefore
moves nothing between accounts (Q1): the seller **releases** the car (every link between it and the seller's family ends) and the buyer
connects the screen to their own account like a new car. Until now the pieces were separate actions (revoke a screen, delete car data, the
7-day location retention) and nothing ended a family's hold on a sold car in one step (finding F1, study §2.6).

## Decisions

| # | Decision |
|---|---|
| S1 | One server function, `release_my_car(p_delete_data)`, does the whole release in one transaction (a seller never ends half-released). |
| S2 | Who: the family's administrator (`vehicles.created_by`) and members with control (`can_control_car`, 0070). A «view» member is refused (lead, #210, 2026-12-18). |
| S3 | What goes: every active screen of the family (one car per family, Q12), the family's open link consents (0103), its waiting remote orders (queued or taken) and its pending guest mode request, its stored location and parking spots **at once** (Q7). |
| S4 | What stays: the car data the car sent (battery, drives, faults, odometer: the four kinds of «Privacidad») unless the unticked option is passed (Q6); with it, those four kinds are deleted. Trips, charges and services the family wrote, drafts, diagnostics, the Bóveda, the family and the beta flag are untouched (study §3.5 table; proposals not decided: privacy keys, beta flag). |
| S5 | The other members get one notice, kind `car_released`, «{nombre} liberó el auto» (Q3; the name is the releaser's first name, cleaned like an order's sender). Nobody outside the family is named; the seller is never told who connects next. |
| S6 | Each release that disconnected at least one screen is recorded in `car_handovers` (family, who, when, the request-code hashes the released screens reported, whether the data went). No client reads it; the installer slot (R2) does. |
| S7 | A second call is harmless: with no active screen it records nothing and notifies nobody, and still deletes what is left (locations, and the data when asked). This is the «already disconnected» row of the study (§3.5, uncoordinated). |
| S8 | A released screen learns it on its next call (the guard `car_device_accept` refuses a revoked device), exactly as after «Desconectar»; no Edge Function change. |
| S9 | The installer slot (Q4, lead 2026-12-18: 30 days): a released car keeps counting in the distinct-cars allowance of every member of the releasing family whose set holds it, for **30 days** from the release, then stops counting with nobody acting (no scheduled job: the rule is applied when the allowance is counted). Asking again for that car inside the period puts it back (the release is forgotten); after it, the car is new for the limit. A moderator can remove it earlier as today. Both ways are audited (`installer_activation_car_events`, append-only). «Activar el instalador» says «Liberaste un auto: todavía cuenta. Se libera el {día}.»; Moderación › Instalador shows «Liberado: cuenta hasta el {día}» / «Liberado: ya no cuenta». |
| S10 | The pages (R3): «Vender o entregar el auto» is reached from «Pantalla y mejoras» and from «Cuenta». Three pushing routes, each with an `AreaHeader`: `/mi-vigo/vender` («¿Cómo es la entrega?»: «Estoy con quien lo compra» / «Ya no tengo el auto»), `/mi-vigo/vender/antes?entrega=` («Antes de liberarlo»: what goes and what stays, the unticked «Borrar también los datos que mandó este auto», the danger button «Liberar el auto» with a confirmation that says what goes; a «view» member is told so and gets no button; «La pantalla ya está desconectada» when no screen is active; «apagá el modo invitado antes» when the buyer is present), `/mi-vigo/vender/listo?entrega=` («El auto quedó libre»: the seller's car-side checklist, ticked by the seller and stored nowhere, and «Compartir la guía»: the share sheet, or the address copied). The done page is reached with `replace`, so Back does not return to the button. |
| S11 | The buyer: on «Conectar la pantalla», right after a screen was connected (not when it replaced the family's own screen), the card «Si el auto ya tuvo dueño» with the buyer's checklist (the PIN through Controles, a new privacy key in the Bóveda, Bluetooth and wallpaper), «Ir a Controles» and the guide. Shown always (lead, 2026-12-18): the site never knows, and never says, whether the car had another account. Its title is conditional so it is true for a new car too (the study's mock-up says «Este auto ya tuvo dueño»; open question in the pull request). |
| S12 | The guide «Compré un Vigo usado» (`/aprender/auto-usado`, public, in Aprender › Conocé tu Vigo, in the sidebar and the site search through `GUIDE_LINKS`): create the account, connect the screen (and «Desconectar» on the car without the PIN if it still shows another account, Q2), the PIN through Controles (#220), a new privacy key, Bluetooth, Google and wallpaper, guest mode, what carries over and what does not. Only what the site already says about the screen, Mi Vigo and the PIN. |
| S13 | **A screen disconnected first counts too** (#262, approved 2026-12-23; replaces «with no active screen it records nothing» of S7 for this case). When the family has no active screen, «Liberar el auto» counts the screens disconnected in the last **30 days**, from the car or from the site, since the family's last release, also when another family (the buyer) has connected that car meanwhile: that family is not touched (lead, 2026-12-23: «yes, it should count there too»). The record, the notice and the waiting period are the same as releasing first, and the period starts at the release. 30 days because the limit gives nobody a slot earlier (it only bounds how old a screen still speaks for the car) and equals the slot's own period; the 7 days of the location would leave out who sells first and tidies the account later. For this the screen's request-code hash is kept 30 days after a disconnect in `car_devices.left_car_hash`, which only the release reads; everything that says what is linked still forgets it at once (`installer-activation.md`). |

## Requirements / files

- R1 `supabase/migrations/0110_release_my_car.sql`:
  - `car_role_guard()` replaced with the same rules in a nested form (issue #224: 0070's version read `new.revoked_at` in an expression
    that PL/pgSQL plans for `car_orders` too, so every signed-in insert or update of `car_orders` raised; the release cancels orders, so it
    needs the fix);
  - table `car_handovers` (RLS on, no policy, no client grant);
  - the notification kind `car_released` (0098's list plus one);
  - `release_my_car(p_delete_data boolean default false) returns jsonb` (authenticated only): `{ok: true, screens, orders, data_deleted}`
    or `{ok: false, reason: no_vehicle | view_only}`; raises only «No autorizado.». It takes the family's order lock (the one
    `create_car_order` takes), reads the reported hashes before the revoke (0097's trigger clears them), then S3-S6.
  - Anon surface added: none.
- `src/lib/database.types.ts`: `release_my_car` added by hand (the generator needs the applied schema; regenerate after the migration).
- `src/lib/notifications.ts`: kind `car_released`, glyph `handover`, link `/mi-vigo/pantalla`.
- `src/components/iconGlyphs.tsx`: the glyph `handover` (two arrows passing each other), the one glyph of this concept: «Vender o
  entregar el auto», «Liberar el auto» and its notice. Not `exit` (leaving a family), `refresh` or `undo`.
- `scripts/db-checks/release_my_car.mjs`: the PGlite check (test plan).

- R2 `supabase/migrations/0111_installer_slot_release.sql` (needs 0096, 0097, 0110):
  - `installer_activation_cars.released_at`; `installer_activation_car_events` (RLS on, no policy, no client grant, append-only trigger:
    only the foreign keys' own `set null` passes);
  - `installer_activation_car_counts(released_at)` (the one place the 30 days live, with `installer_activation_car_frees_at`);
  - `installer_activation_mark_released(vehicle, hashes, by, at)` (internal; marks the sets of the family's members and administrator,
    keeps a first date, writes the audit) and the `after insert` trigger on `car_handovers` that calls it. #209's «Lo vendí o lo entregué»
    starts the period the same way;
  - replaced with the counting rule only: `installer_activation_begin`, `installer_activation_record` (also clears `released_at`),
    `my_installer_activation` (lists only cars that count, each with `frees_at`), `admin_installer_activation_list` (+ `released_at`,
    `frees_at`, `freed`); `admin_installer_activation_remove_car` also writes the audit. Same signatures: no Edge Function change.
- R2 web: `src/lib/installerActivation.ts` (`freesAt`, `releasedLines`, `releasedLabel`, `dayInWords` read in Uruguay's time zone),
  `ActivateInstallerPage` (the line under «Autos habilitados»), `InstallerActivationAdmin` (the badge; «autos N de M» counts only cars that
  still count). Before 0111 the fields are absent and nothing changes on screen.
- R2 tests: `scripts/db-checks/installer_slot_release.mjs` (PGlite), `src/installerSlotReleaseMigration.test.ts` (the migration's shape),
  `installerActivation.test.ts`, `ActivateInstallerPage.test.tsx`.
- R3 web (no migration; needs R1 for the button to work, and says «todavía no está disponible» before 0110 is applied):
  `src/lib/carRelease.ts` (paths, `releaseMyCar` with `trackBusy`, the answers in words, `RELEASE_FACTS`, the two checklists,
  `shareUsedCarGuide`), `src/pages/SellCarPage.tsx`, `SellCarReviewPage.tsx`, `SellCarDonePage.tsx`, `UsedCarGuidePage.tsx`,
  `SellCar.module.css`, `src/components/UsedCarCard.tsx` (on `LinkCarPage`), the entry cards on `PantallaPage` and `CuentaPage`, the
  routes in `App.tsx` (the seller's behind `RequireAuth`, the guide public) and the `GUIDE_LINKS` entry. Glyph `handover` for the concept.
- R3 pictures: `specs/pictures/212/` (built pages at 360 and 1280 px, signed out with a throwaway entry that mounts the pages without the
  sign-in guard, light theme).

- R4 `supabase/migrations/0142_release_after_disconnect.sql` (needs 0097, 0110, 0111): `car_devices.left_car_hash` (no client grant), written by
  `car_devices_forget_act()` and wiped after 30 days at the next disconnect; `release_my_car` with step 1b, otherwise 0110 word for word. No
  site change: the texts of `/mi-vigo/vender/antes` («Instalador», «Tu familia») become true for this case too.

## Acceptance criteria

- [ ] One call releases the car: no active screen, no open consent, no waiting order or guest request, no location point of the family
      remain.
- [ ] Car data stays unless the option is passed; with it, the four kinds of «Privacidad» are deleted.
- [ ] A screen released this way is told on its next call that it is revoked (existing behaviour of the guard).
- [ ] The other members get one notice; no account other than the family's is named.
- [ ] A «view» member and an account with no family are refused; a second call records and notifies nothing.
- [ ] A member with control can again send and cancel remote orders (#224).
- [ ] R2: after a release the car still counts in the seller's allowance until 30 days have passed, then no longer, with no action by anyone.
- [ ] R2: a moderator can free it earlier; the audit records both.
- [ ] R2: «Activar el instalador» says when the slot frees itself («Se libera el {día}»).
- [ ] R3: the flow works at 360 px and at 1280 px, 44 px targets, glyphs only, voseo, infinitive labels.
- [ ] R3: the data option is unticked by default and the review step says what is kept and what is deleted.
- [ ] R3: the seller is never shown who connects next; the buyer never who had the car.
- [ ] R3: the guide is reachable from Aprender and shareable by link.
- [ ] R4: disconnecting first (in the car or on the site) and then releasing records the same handover, notice and period as releasing first.
- [ ] R4: a car another family has connected since counts too, and that family is untouched.
- [ ] R4: releasing twice records, notifies and starts nothing the second time.

## Test plan

- `node scripts/db-checks/release_my_car.mjs` (PGlite, manual, not in `npm test`): release by a member with control without the option and
  by an administrator with it; refusals (not signed in, no family, «view»); idempotent second call; another family untouched; finished orders
  keep their state; the hashes recorded; the notices; the 0070 trigger fixed (insert and update of `car_orders` by a member with control, a
  «view» member still refused, a non-revoke update of `car_devices` still passes); privileges.
- `npm test`: `notifications.test.ts` (the kind's link and glyph), `Icon.test.tsx` (the new glyph), `siteIcons.test.ts`.
- After the migration is applied, with a test screen: release, the screen's next call says revoked, the other member's notice.

- R2: `node scripts/db-checks/installer_slot_release.mjs`: the family's sets marked (not another family's), a second release keeps the first
  date, still counted at 29 days (begin and record), freed at 30 (clock moved by back-dating), a freed car asked again needs a slot, a new code
  inside the period clears the release, frees_at 30 days out and no hash for the account, the moderators' fields, the removal audited, the
  audit immutable (and an account deletion still passes), privileges. The older checks `installer_activation*.mjs`, `car_activation_flags.mjs`
  and `car_link_consent.mjs` still pass (they do not apply 0111).
- R3: `src/lib/carRelease.test.ts` (the call, refusals, missing function, never throws, the words, sharing) and `src/pages/SellCar.test.tsx`
  (each step, the confirmation, the data option, a refusal, a «view» member, an already disconnected screen, the checklist and sharing, the
  buyer's card, the public guide); `copy.test.ts`, `siteIcons.test.ts`, `touchTargets.test.ts`, `App.routes.test.tsx`.
- R4: `node scripts/db-checks/release_after_disconnect.mjs` (the three criteria, the 30-day limit, the wipe, an active screen of another car,
  a screen without a code, privileges) and `src/releaseAfterDisconnectMigration.test.ts`.

## Deploy

1. Lead's OK, then `npx supabase db push` (applies 0110, then 0111), then `npm run gen:types` (replaces the hand-written entries).
2. No Edge Function deploy. The site needs no deploy for R1 alone (nothing calls the function before R3); R2's lines appear after a site
   deploy, and only once 0111 answers with `frees_at`.
