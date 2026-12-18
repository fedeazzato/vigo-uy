# Promote a beta release to stable (checked paste, 10 % start)

**Status:** built 2026-12-18 (issue #218, branch `feat/218-promote-beta`). Web only, **no migration**, no Edge Function change.

See also `car-updates.md` (the release list and the publish form this extends), `car-updates-incremental.md` (steps),
`car-release-withdraw.md`, and the study `ux-account-car-lifecycle.md` §2.5, §3.6 and Q9 (the decision).

## Context

`release.ps1 -Promote rN` (private car repository) signs a **new stable** release made of the very bytes already released as beta up to
rN: new serial, new expiry, same files. The publisher then pastes manifest + signature into Moderación › Versiones del auto and picks
«Estable (todos)». The page did not say that the paste is the same files as a beta, nor how that beta did on the beta cars, and the
default limit was none (finding F8 of the study).

**Decided (lead, 2026-12-16, Q9 as corrected): «C: checked paste, staged».** Not in this work: a one-tap promotion without a new signature
(not decided; it would need a security review).

## Decisions

| # | Decision |
|---|---|
| P1 | Every live beta release row (not a kill switch, not withdrawn) shows its **beta record** and a button «Pasar a estable…». |
| P2 | The record: published «hace N días», «vence en N días»; «N de M autos beta la tienen» (beta cars whose reported serial is this one or newer); «vueltas atrás» (rollbacks, below); «todavía no la tomaron» (beta cars with an older or no serial) with the oldest last check among them. |
| P3 | A **rollback** of serial S is a car row reporting serial S with phase `ROLLING_BACK` or a last line starting «ROLLBACK» (the very rule `car_update_report` uses to notify, `0059_car_updates.sql`), plus the moderator's own `car_rollback` notifications titled «… (serial S)», which survive a later report. A rollback seen in the **last 7 days** shows a danger alert in the form that must be ticked before publishing. |
| P4 | «Pasar a estable…» opens «Pasar la versión N a estable»: the paste of the manifest made by `release.ps1 -Promote rN`, the signature, the download folder, a note, and «¿A cuántos autos primero?» 10 % (default) / 25 % / 50 % / Todos. The channel is fixed to stable. |
| P5 | On paste the page compares the new manifest's apps and `file` lines with the beta's, by package, versionCode, file name, **size and sha256**. Equal: «Son los mismos archivos que la beta N: K de K con el mismo tamaño y la misma huella (sha256). Cambian el número de versión (S), el vencimiento y la firma.» Different: the list of what differs, «No es una promoción», and the publish button stays off. A different manifest is **never** called a promotion; the general form below still publishes anything signed. |
| P6 | A beta that is a **step** (`after`) is compared with its whole chain (the fully contained base and each step up to it, the newest app version winning), because `-Promote rN` takes the files released as beta up to rN. A pasted manifest that is itself a step, a kill switch, or whose serial is not above the beta's is not a promotion. |
| P7 | The start is the server cap (`rollout_cap`, `p_cap` of `admin_publish_car_release`, 0087): 10 % by default; «Todos» = no cap. Raising it later needs no signature, but only up to the percent the manifest signs: `release.ps1 -Promote` signs 100 % (lead, 2026-12-18), so a promotion can reach every car and be narrowed again (Pausar, Limitar) without signing; a paste that signs less than 100 (signed by hand) gets a warning and only the choices at or under it. The list's limit actions read «Subir a N %» when N is above the current cap. |
| P8 | The browser checks the signature and the signed `source` line as the general form does; the server rules (serial above every published one, publisher only) are unchanged. |

## Requirements / files

- R1 `src/lib/carReleases.ts`: `ManifestApp.files[].sha256` (the 4th field of a `file` line, already in the signed text, was skipped);
  `releaseFiles(rows, serial)` (the files of a release with its chain); `compareForPromotion(beta, promo)`; `isRollback(car, serial)`;
  `betaRecord(release, cars, rollbackNotices, now)`; `fetchRollbackNotices()` (own `car_rollback` notifications, last 30 days; an error
  reads as none).
- R2 `src/components/CarReleasesAdmin.tsx`: the record on live beta rows, «Pasar a estable…», the `PromoteForm` card (opened in place of
  «Publicar una versión» while promoting), «Subir a N %».
- R3 No migration: publishing with a cap in one call exists since 0087, and the record reads `admin_list_car_updates` (0091) and the
  moderator's own notifications.

## Acceptance criteria

- Pasting a promotion manifest shows the same-files result before «Publicar como estable».
- The release is published with a 10 % cap by default; 25 / 50 / Todos raise it without signing.
- A manifest with different files is never labelled a promotion (publish button off).
- A rollback of the beta in the last 7 days shows a danger alert that must be confirmed.

## Test plan

- Unit (`carReleases.test.ts`): `file` sha256 parsed; comparison: same files, one file differs (size; sha256), a file added, a file
  removed, a different versionCode, a pasted step, a kill switch, a serial not above the beta, a beta step compared with its chain;
  `isRollback`; `betaRecord` counts (has it, newer, never took it, rollbacks within 7 days, notification titles).
- Component (`CarReleasesAdmin.test.tsx`): the record on a beta row; «Pasar a estable…» opens the form; a same-files paste says so and
  publishes with `p_cap: 10` on stable; «Todos» publishes without `p_cap`; a different paste says «No es una promoción» and the button is
  disabled; a recent rollback needs the tick.

## Settled

- `release.ps1 -Promote` signs a 100 % rollout, and the reach is then set and narrowed on the server, without signing again (lead,
  2026-12-18, on PR #227).

## Defaults taken (for the lead to confirm)

- A pasted step is never a promotion (a stable step would need its stable base first).
- The mock-up's «Revisé las notas» tick is not built: the page cannot see the car repository's notes; the note field stays.
- «La tienen» counts cars on this serial or newer; a car that jumped straight to a newer beta counts too.

## Screenshots

The real `CarReleasesAdmin` with sample data (a temporary harness, not the signed-in page): `audit-images/car-release-promote/`
(`218-list-*`: the list with the beta record; `218-promote-same-*` and `218-promote-diff-*`: the form after a same-files and a
different paste, at 360 and 1280 px). The shared `listPatterns.module.css .itemActions` now wraps: a release row's actions widened a
phone page before this change, and «Pasar a estable…» made the row longer.
