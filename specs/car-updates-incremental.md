# Car updates by steps ("after <serial>")

**Status:** built offline 2026-11-28; the car side was tested with a cable on 2026-11-29 (U11.1). Merged, migration
`0091_car_release_steps.sql` applied, types regenerated and site deployed on 2026-11-29 (owner's OK); `car-device` deployed on
2026-11-30 (owner's OK). **No step release exists**, and Mi Vigo 2.36 is not released yet. Extends `car-updates.md`. Car side and
release tool: vigo-hack `updater/PLAN_INCREMENTAL.md` and `updater/RELEASING.md`.

## Context

Every release so far is **fully contained**: it carries the newest published file of every app, and a car takes the newest
one it may take. That covers every app we have. A release that only works when an earlier one was applied first (a data
conversion from the version just before, a new ability the next version relies on) needs an order.

A signed manifest may now carry one more line, `after N`: a **step**, only for a car that applied release N or a newer one.
No line = fully contained, exactly as before.

Cars built before steps refuse a manifest with that line, and the server refused unknown request fields, so the server
ships first and keeps those cars on fully contained releases.

## Decisions

| # | Decision |
|---|---|
| S1 | Wire: `update_check` also takes `applied` (the release the car applied) and `formats` (`["after"]`). Both optional; the report stored for a car without them is byte-for-byte what it was. |
| S2 | A car takes steps only when it sends **both** `formats` containing `after` and `applied`. Everyone else is never offered one, beta cars included. |
| S3 | `after` is read from the **signed manifest text** by the Edge Function, so the order holds on any database version. The `after_serial` column is for the SQL rules and the page. |
| S4 | Choice for a car that takes steps, among the releases it may take (channel, rollout, not expired), newer than `applied` and than the newest kill switch: the newest fully contained release; otherwise the **oldest** step whose `after` is at most `applied`. One at a time: the car asks again after confirming it. |
| S5 | With nothing newer, such a car gets the newest fully contained release or kill switch as before (so an up-to-date car keeps getting `same` and the Google notices); a kill switch older than `applied` is not sent again. |
| S6 | The reply to such a car carries `pending`: the installs left, this one included (the releases of its chain that bring an app newer than it reported). The car shows "Actualización 1 de 2". |
| S7 | Kill switch unchanged: nothing older than the newest kill is offered, and it applies to every car. A kill switch cannot be a step. |
| S8 | `car_update_check` returns the **newest 5 fully contained** releases (kill switches among them) to every car, exactly as before steps. A car that sends both `formats` containing `after` and `applied` also gets the steps newer than `applied` and than the newest live kill switch of its channels, at most **50, oldest first** (it installs one at a time, so the oldest are the ones it needs; the window moves up as it goes). |
| S9 | The order rules are checked at publish (`car_release_check`), the same ones the release tool checks before signing (below). A step is published with `p_after`, which only the new function takes: an older database refuses it. |
| S10 | Google notices ("Estado del auto") come from the newest fully contained release. |
| S11 | Expiry never strands a chain silently: when a release that a live step still needs expires within 30 days (and no later fully contained release replaces the step, and no kill switch or withdrawal already stopped it), the release publishers get the notification `car_chain_expiring` (opens "Versiones del auto"), at most one per release per week. It is raised from `car_update_check`, so it needs cars that keep asking; there is no scheduled job. |
| S12 | A step never depends on a release older than a kill switch: a car is offered nothing older than the newest kill switch it sees, so a car that had not installed that release would get neither it nor the step. Publishing refuses a step when any release of its chain is below a live kill switch of **any** channel (beta cars take stable releases too). An expired kill switch does not count. Publishing a kill switch is never refused. |
| S13 | Withdrawn releases (0088): a step whose chain holds one is offered to no car, nothing chains after it, and its files do not come back. |

## The order rules

"Content" of a release = for each app the highest version of its chain (the release, what it comes after, and so on).
A car that applied a release is meant to have at least its content: `after N` relies on that.

**A step** `after N`:

1. N is published, not a kill switch, older than the step; a stable step only follows a stable release.
2. N and the releases it comes after are not withdrawn, are newer than every live kill switch (S12) and expire more than
   7 days from now (the tool asks 30 days when signing).
3. N is the newest live release the step's cars can take (beta step: any channel; stable step: stable).
4. Every release published since N includes N's content (a car that took one of them takes this step too).
5. The step brings something N's content does not.
6. A new file version does not jump over an earlier step of the same app that N's content lacks.
7. A file version published again (a re-issued or promoted step) finds in N's content what it needed the first time.

**A fully contained release** goes to any car. For each app that went out as a step and that no fully contained release has
had since: carrying a newer version, or leaving the step's version out, is refused with `Confirmación necesaria: …` until
the publisher confirms (`p_confirm`). The release tool asks for the same statement (`--any-car`, `--leave-behind`) and
`wikivigo.txt` says which one to confirm.

## Requirements / files

- R1 `supabase/migrations/0091_car_release_steps.sql` (needs 0088, whose `car_release_withdrawn` and
  `car_manifest_apps` it uses): `car_releases.after_serial`; `car_update_status.applied`, `accepts_after`;
  `car_manifest_after`, `car_release_chain`, `car_release_content`, `car_release_check` (all not executable by clients;
  it holds 0088's refusal of a withdrawn file); `admin_publish_car_release(..., p_after, p_confirm)` replaces the
  6-argument one (defaults keep old calls working); `car_update_check`, `admin_list_car_updates` (+ `applied`,
  `accepts_after`), `car_update_notices`, `car_release_notes`. Anon surface: unchanged.
- R2 `supabase/functions/_shared/carDevice.ts`: `applied` / `formats`, `releaseAfter`, `pickRelease(..., applied)`,
  `pendingInstalls`.
- R3 Moderation › "Versiones del auto": the publish form says "Versión completa" or "Paso: se instala solo en autos que
  ya aplicaron la versión N", shows the server's confirmation question with a checkbox (dropped when the manifest or the
  channel changes); the list shows "Paso después de N", the chain "20 → 21 → 22", a warning when a release a step still
  needs expires within 30 days, was withdrawn, or is out of reach behind a kill switch; per channel the newest release cars
  can be offered and, when it is a step, the newest fully contained one; each car "admite pasos, aplicada N".
- R4 `src/lib/carReleases.ts`: the `after` line (refused when repeated, not a positive number, not earlier, or on a kill
  switch), `releaseAfter`, `releaseChain`, `cutBy`, `chainWarning`, `publishRelease`; `withdrawImpact` /
  `withdrawQuestion` name the steps that stop with a withdrawal.
- R5 `car_notify_expiring_chains()` + notification kind `car_chain_expiring` (0091, `src/lib/notifications.ts`).

## Deploy order (each step needs the owner's OK)

0. The standalone withdraw first: done (0088 applied and the site deployed 2026-11-28, `car-release-withdraw.md`).
1. `npx supabase db push` (0091). Safe with the deployed `car-device`: it sends no `formats`, so no car is offered a step.
2. Deploy `car-device`. Safe even before 1: it reads `after` from the manifest text.
3. `npm run gen:types`, then deploy the site. Safe even before 1: it sends the new arguments only for a step or a
   confirmation, and an older database refuses a step with a clear message.
4. Only then the car side (Mi Vigo 2.36 by release; the root helper by installer / cable), and later the first step.

`db push` before the function deploy is the preferred order. Mi Vigo 2.36 must not reach cars before the new
`car-device` is deployed (it would ask again without the new fields, but only because of that fallback).

## Acceptance criteria

- A car that sends no `formats` gets exactly the releases it got before, and never a step.
- A car that takes steps walks r20 → r21 → r22 one request at a time; a later full release replaces the steps before it.
- Publishing refuses every case of the order rules; the current site keeps publishing full releases after 0091.
- The new site publishes full releases on a database without 0091.
- With no step published, `car_update_check`, "Novedades" and the Google notices answer exactly as at 0088.

## Test plan

- `supabase/functions/_shared/carDeviceUpdates.test.ts`: choice (old car, chain, rollout, beta, kill, nothing newer),
  `pending`, request parsing and refusals, old-database rows.
- `src/lib/carReleases.test.ts`, `src/lib/carReleasesPublish.test.ts`: manifest, chain, warning, publish arguments.
- `src/components/CarReleasesAdmin.test.tsx`: step / full texts, confirmation flow, chain and warnings in the list.
- SQL (not part of `npm test`: the repo has no database tests): 0059, 0072, 0080, 0087, 0088 and 0091 run on PGlite
  with stubs for the rest of the schema and Supabase-like default grants (2026-11-28, a script outside the repo, 143
  checks): the same answers as at 0088 with no step; publish refusals and confirmations; kill switches; the bounded step
  list, with the main and the new `car-device` choosing on the answers; withdrawals; notifications; privileges. **Not run
  against Supabase**; the table lock was not exercised with two sessions.
