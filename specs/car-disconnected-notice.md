# «Tu auto se desconectó»: telling the family when the car disconnects its screen

**Status:** built 2026-12-23 (issue #209, migration `0143_car_disconnected_notice.sql`), **not applied**. Since #270 the page also tells the holder of
the car's license that it came back, with «Dejarla en el auto», only once licenses are in use (`licenses.md`, «Linking and unlinking a car»).

## Context

The car's own «Desconectar» asks for no PIN, so a buyer whose seller is gone is never stuck (Q2 of `ux-account-car-lifecycle.md`). The price is
that nobody told the family that was connected: a sold car and a stolen one looked the same as a car that is switched off. The lead decided on
2026-12-16 (Q2, Q3, Q7): no PIN, notify at once, «Lo vendí o lo entregué» / «No fui yo», never where the car went or to which account, and the
last location stays visible to the family.

## Decisions

| # | Decision |
|---|---|
| D1 | Every member of the family gets the notice, once per disconnect, whatever their permission. The car does not say who pressed the button, so nobody can be left out as «the one who did it». |
| D2 | Only a disconnect **from the car** raises it. A member who disconnects on the site, «Liberar el auto» (which has its own notice, `car_released`) and a screen replaced by a new one of the same car raise nothing of this kind (settled in the pull request, as the issue asks). |
| D3 | After a disconnect from the car the **last location stays 7 days** (Q7). Migration 0083 deleted it at once, so this changes `car-location.md` L7. Only the last point: the parking spots still go at once. A disconnect on the site, a release and a new screen delete it at once. Who may read it does not change. |
| D4 | «Lo vendí o lo entregué» opens «Antes de liberarlo» (`selling-a-car.md` R3), which does what is left. It is not offered while the family has a screen connected: it would release that one. |
| D5 | «No fui yo» says what the site can and cannot do, shows the last location, and lets the person tell the moderators: one notice per disconnect, within 30 days, with the member's first name. It opens Moderación › Instalador, where the cars reported by two accounts are. Nothing happens to the car or to an account. |
| D6 | The pages say «No sabemos quién lo hizo, y si el auto se conecta a otra cuenta no mostramos a cuál», not the mock-up's «No sabemos (...) a qué cuenta se conectó después»: the site could find out, so it must not claim otherwise. They never say whether it was connected again. |

## Requirements / files

- `supabase/migrations/0143_car_disconnected_notice.sql`: the kinds `car_disconnected` and `car_disconnect_report`; `notifications.car_device_id`;
  `car_unpair` with the notice (a failure never blocks the disconnect); `car_location_purge_unlinked()`, called by the next location any car sends,
  by `get_car_location` and by the next disconnect (no scheduled job); `report_car_disconnect(p_device_id)` for signed-in members. Anon surface: none.
- `src/lib/carDisconnect.ts`; `src/pages/CarDisconnectedPage.tsx` (`/mi-vigo/desconexion?pantalla=`), `src/pages/CarNotMePage.tsx`
  (`/mi-vigo/desconexion/no-fui-yo?pantalla=`), both behind `RequireAuth`; `src/lib/notifications.ts` (glyphs `screen` and `shield`);
  `ModerationPage` opens `?tab=instalador`; `database.types.ts` by hand until `gen:types`.
- Pictures: `specs/pictures/209/` (built pages with made-up data, outside the site's frame; the point on the map is in the open sea).

## Acceptance criteria

- [x] A disconnect from the car notifies every member once (the bell asks every 60 s).
- [x] The notice and its pages never show another account, family, or a place other than the family's own last location.
- [x] «No fui yo» reaches the moderators; nothing happens to the car or any account.
- [x] The last location is gone 7 days after the disconnect.
- [ ] With the migration applied: disconnect a test screen from the car and see the notice.

## Test plan

- `node scripts/db-checks/car_disconnected_notice.mjs` (PGlite, manual): the notice, the location, the report, refusals, privileges.
- `src/pages/CarDisconnected.test.tsx`, `notifications.test.ts`, `notificationKindsMigrations.test.ts`.

## Deploy

1. Lead's OK, `npx supabase db push`, `npm run gen:types`. No Edge Function deploy.
2. The site, before or after: until the migration is applied no notice exists, and telling the team answers «todavía no está disponible».
