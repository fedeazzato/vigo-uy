# Selling or handing over a car

**Status:** R1 built 2026-12-18 (issue #210, branch `feat/210-release-car`); migration `0110_release_my_car.sql` **not applied** (needs
the lead's explicit OK). R2 (#211, the installer slot), R3 (#212, the pages) and the remote «Quitar el PIN» (#220, `car-remote-e3.md`)
are their own changes.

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

## Acceptance criteria

- [ ] One call releases the car: no active screen, no open consent, no waiting order or guest request, no location point of the family
      remain.
- [ ] Car data stays unless the option is passed; with it, the four kinds of «Privacidad» are deleted.
- [ ] A screen released this way is told on its next call that it is revoked (existing behaviour of the guard).
- [ ] The other members get one notice; no account other than the family's is named.
- [ ] A «view» member and an account with no family are refused; a second call records and notifies nothing.
- [ ] A member with control can again send and cancel remote orders (#224).

## Test plan

- `node scripts/db-checks/release_my_car.mjs` (PGlite, manual, not in `npm test`): release by a member with control without the option and
  by an administrator with it; refusals (not signed in, no family, «view»); idempotent second call; another family untouched; finished orders
  keep their state; the hashes recorded; the notices; the 0070 trigger fixed (insert and update of `car_orders` by a member with control, a
  «view» member still refused, a non-revoke update of `car_devices` still passes); privileges.
- `npm test`: `notifications.test.ts` (the kind's link and glyph), `Icon.test.tsx` (the new glyph), `siteIcons.test.ts`.
- After the migration is applied, with a test screen: release, the screen's next call says revoked, the other member's notice.

## Deploy

1. Lead's OK, then `npx supabase db push` (applies 0110), then `npm run gen:types` (replaces the hand-written entry).
2. No Edge Function deploy. The site needs no deploy for R1 alone (nothing calls the function before R3).
