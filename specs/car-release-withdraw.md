# Withdraw a published car release

**Status:** built offline 2026-11-28 (branch `feature/withdraw-releases`), merged; migration `0088_car_release_withdraw.sql`
**applied 2026-11-28 with the owner’s OK** and the site deployed. Needs 0087. It does not depend on the release-steps work
(`car-updates-incremental.md`, migration 0089), which builds on it.

See also `car-updates.md` (the release list this changes).

## Context

A published release could only be limited: "Pausar" sets the rollout cap to 0, and a beta car takes any percent. A bad
release could not be taken back from the beta cars (release 7 of November 2026 would have needed it).

## Decisions

| # | Decision |
|---|---|
| W1 | "Retirar" in Moderation › "Versiones del auto", for the release publisher only (0080), after a confirmation. |
| W2 | A withdrawn release is offered to **no car** (beta cars included) and is left out of "Novedades" and of the Google notices. The next older release takes its place, also among the newest 5 that `car_update_check` returns. |
| W3 | One way: no "undo". A new release replaces it. |
| W4 | A file version (package + versionCode) that only ever went out in withdrawn releases cannot be published again (the app needs a higher versionCode, also when it was not the faulty one). An expired release still counts as "went out". |
| W5 | A kill switch cannot be withdrawn: that would bring back what it stopped. A kill switch is never held back at publish. |
| W6 | It stops offers only; there is no new server-to-car channel (the car acts only on signed manifests). A car that installed it stays so (the kill switch undoes it only during the 15-minute trial); a car that downloaded it may still install it. The kill switch discards it. A newer release replaces it **only if it brings an app newer than the car has installed** (Mi Vigo hands nothing over otherwise). |
| W7 | The confirmation says: the above; what cars get instead (per group: stable / beta) when this was their newest release, and loudly when that is a kill switch coming back; other releases still offered that carry a file first published in this one; the files that could not be published again; and the line to add on the laptop. It is computed from the whole release history, read when the button is pressed. |
| W8 | With steps (0089, `car-updates-incremental.md`): the steps whose chain holds a withdrawn release are offered to no car either, and nothing chains after them; cars that installed it get out with the next fully contained release. The confirmation names those steps; "what cars get instead" follows `pickRelease` (a car without steps sees fully contained releases and kill switches only); the list warns on a step that depends on a withdrawn release. |

## Requirements / files

- R1 `supabase/migrations/0088_car_release_withdraw.sql`: `car_releases.withdrawn_at` / `withdrawn_by`;
  `car_manifest_apps`, `car_release_withdrawn` (internal); `admin_withdraw_car_release(p_release)`; `car_update_check`,
  `car_update_notices`, `car_release_notes` and `admin_publish_car_release` replaced with only the withdrawn rule added
  (publish also locks the table against a withdrawal during its check). Anon surface added: none.
- R2 `src/lib/carReleases.ts`: `withdrawImpact`, `withdrawQuestion`, `withdrawRelease`; `fetchReleases(limit)`.
- R3 `CarReleasesAdmin`: "Retirar" (hidden before 0088, on kill switches and on withdrawn rows), badge "Retirada" with
  the date, no pause / limit actions on a withdrawn row, the channel summary skips it.
- R4 `ConfirmDialog`: paragraphs (blank lines) and scrolling for a long question.
- No Edge Function change: `car-device` only chooses among the releases the SQL returns.
- The laptop side: vigo-hack `updater/withdrawn.txt` takes `release rN` lines, so the tool does not carry from it
  (`updater/RELEASING.md`).

## Deploy

1. `npx supabase db push` (owner OK). Cars and the current site behave exactly as before until something is withdrawn.
2. `npm run gen:types` (the types here were edited by hand to match), then deploy the site (owner OK).

The site deployed first shows no "Retirar" (the column is missing) and otherwise works as today.

## Acceptance criteria

- With nothing withdrawn, `car_update_check`, `car_release_notes`, `car_update_notices` and every refusal of publishing
  answer exactly as at 0087.
- A withdrawn release reaches no car, no member and no visitor; only moderators see it (badge "Retirada").
- Only the release publisher withdraws; anon has no new function.

## Test plan

- `src/lib/carReleases.test.ts`: impact (still offered, lost files, what cars get instead, kill switch back), question.
- `src/components/CarReleasesAdmin.test.tsx`: confirmation, refusal, withdrawn rows, kill switch, hidden before 0088.
- SQL on PGlite (2026-11-28, real migrations 0059/0072/0080/0087/0088 with stubs of the rest, Supabase-like default
  grants; a script outside the repo, 79 checks): same answers as before with nothing withdrawn; the replaced functions
  only gained lines and keep their grants; offers, notes, notices, publish refusals; privileges per role. **Not run
  against Supabase**; the table lock was not exercised with two sessions.
