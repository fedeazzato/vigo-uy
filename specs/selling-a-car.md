# Selling or handing over a car

**Status:** R1 built 2026-12-18 (issue #210, branch `feat/210-release-car`); migration `0110_release_my_car.sql` **not applied** (needs
the lead's explicit OK). R3 built 2026-12-18 (issue #212, branch `feat/212-sell-car-pages`, on top of R1; no migration). R2 (#211, the
installer slot) and the remote «Quitar el PIN» (#220, `car-remote-e3.md`) are their own changes.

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
| S10 | The pages (R3): «Vender o entregar el auto» is reached from «Pantalla y mejoras» and from «Cuenta». Three pushing routes, each with an `AreaHeader`: `/mi-vigo/vender` («¿Cómo es la entrega?»: «Estoy con quien lo compra» / «Ya no tengo el auto»), `/mi-vigo/vender/antes?entrega=` («Antes de liberarlo»: what goes and what stays, the unticked «Borrar también los datos que mandó este auto», the danger button «Liberar el auto» with a confirmation that says what goes; a «view» member is told so and gets no button; «La pantalla ya está desconectada» when no screen is active; «apagá el modo invitado antes» when the buyer is present), `/mi-vigo/vender/listo?entrega=` («El auto quedó libre»: the seller's car-side checklist, ticked by the seller and stored nowhere, and «Compartir la guía»: the share sheet, or the address copied). The done page is reached with `replace`, so Back does not return to the button. |
| S11 | The buyer: on «Conectar la pantalla», right after a screen was connected (not when it replaced the family's own screen), the card «Si el auto ya tuvo dueño» with the buyer's checklist (the PIN through Controles, a new privacy key in the Bóveda, Bluetooth and wallpaper), «Ir a Controles» and the guide. Shown always (lead, 2026-12-18): the site never knows, and never says, whether the car had another account. Its title is conditional so it is true for a new car too (the study's mock-up says «Este auto ya tuvo dueño»; open question in the pull request). |
| S12 | The guide «Compré un Vigo usado» (`/aprender/auto-usado`, public, in Aprender › Conocé tu Vigo, in the sidebar and the site search through `GUIDE_LINKS`): create the account, connect the screen (and «Desconectar» on the car without the PIN if it still shows another account, Q2), the PIN through Controles (#220), a new privacy key, Bluetooth, Google and wallpaper, guest mode, what carries over and what does not. Only what the site already says about the screen, Mi Vigo and the PIN. |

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

- R3 web (no migration; needs R1 for the button to work, and says «todavía no está disponible» before 0110 is applied):
  `src/lib/carRelease.ts` (paths, `releaseMyCar` with `trackBusy`, the answers in words, `RELEASE_FACTS`, the two checklists,
  `shareUsedCarGuide`), `src/pages/SellCarPage.tsx`, `SellCarReviewPage.tsx`, `SellCarDonePage.tsx`, `UsedCarGuidePage.tsx`,
  `SellCar.module.css`, `src/components/UsedCarCard.tsx` (on `LinkCarPage`), the entry cards on `PantallaPage` and `CuentaPage`, the
  routes in `App.tsx` (the seller's behind `RequireAuth`, the guide public) and the `GUIDE_LINKS` entry. Glyph `handover` for the concept.
- R3 pictures: `specs/pictures/212/` (built pages at 360 and 1280 px, signed out with a throwaway entry that mounts the pages without the
  sign-in guard, light theme).

## Acceptance criteria

- [ ] One call releases the car: no active screen, no open consent, no waiting order or guest request, no location point of the family
      remain.
- [ ] Car data stays unless the option is passed; with it, the four kinds of «Privacidad» are deleted.
- [ ] A screen released this way is told on its next call that it is revoked (existing behaviour of the guard).
- [ ] The other members get one notice; no account other than the family's is named.
- [ ] A «view» member and an account with no family are refused; a second call records and notifies nothing.
- [ ] A member with control can again send and cancel remote orders (#224).
- [ ] R3: the flow works at 360 px and at 1280 px, 44 px targets, glyphs only, voseo, infinitive labels.
- [ ] R3: the data option is unticked by default and the review step says what is kept and what is deleted.
- [ ] R3: the seller is never shown who connects next; the buyer never who had the car.
- [ ] R3: the guide is reachable from Aprender and shareable by link.

## Test plan

- `node scripts/db-checks/release_my_car.mjs` (PGlite, manual, not in `npm test`): release by a member with control without the option and
  by an administrator with it; refusals (not signed in, no family, «view»); idempotent second call; another family untouched; finished orders
  keep their state; the hashes recorded; the notices; the 0070 trigger fixed (insert and update of `car_orders` by a member with control, a
  «view» member still refused, a non-revoke update of `car_devices` still passes); privileges.
- `npm test`: `notifications.test.ts` (the kind's link and glyph), `Icon.test.tsx` (the new glyph), `siteIcons.test.ts`.
- After the migration is applied, with a test screen: release, the screen's next call says revoked, the other member's notice.

- R3: `src/lib/carRelease.test.ts` (the call, refusals, missing function, never throws, the words, sharing) and `src/pages/SellCar.test.tsx`
  (each step, the confirmation, the data option, a refusal, a «view» member, an already disconnected screen, the checklist and sharing, the
  buyer's card, the public guide); `copy.test.ts`, `siteIcons.test.ts`, `touchTargets.test.ts`, `App.routes.test.tsx`.

## Deploy

1. Lead's OK, then `npx supabase db push` (applies 0110), then `npm run gen:types` (replaces the hand-written entry).
2. No Edge Function deploy. The site needs no deploy for R1 alone (nothing calls the function before R3).
