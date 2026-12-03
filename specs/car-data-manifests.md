# Car data manifests

**Status:** built offline 2026-12-03 (issue #134; car side: `vigo-hack` #524, work item W6). Migration `0095_car_data_manifests.sql`
**NOT applied** and the `car-device` Edge Function **NOT deployed**: both wait for the owner's explicit OK. Extends `car-updates.md`
(the release list) and does not change it. Nothing in the car sends the new request field yet; the car side comes later.

## Context

A release (`car-updates.md`) is a signed text that carries apps. A **data manifest** is a second kind of signed text, in its own
list, that the same updater can also take: its first line is `vigo-data 1`. A car asks for one only when its request says it
understands the format, so every car that does not (all of them today) keeps exactly the answers it had. The server never signs and
never decides what a data manifest may change on a car: that is decided by the car, with rules the server does not hold. The kit
names inside the text are opaque ids to the server.

## Decisions

| # | Decision |
|---|---|
| M1 | A data manifest is stored in its **own table**, `car_data_manifests`, with its own serial series (not the release serial). `car_releases` and every function that reads it are untouched. |
| M2 | The text is plain ASCII, LF, signed byte for byte by the maintainer, as for releases. The page checks the signature with the same trusted keys before publishing; the car checks it again (the real boundary). The server stores text and signature as pasted. |
| M3 | Wire: `update_check` also takes `have_data_serial` (the data serial the car already has). A car asks for data by listing `data` in the `formats` it already sends (`car-updates-incremental.md` S1). Without `data` in `formats` nothing below happens: no extra database call, no new key in the reply. `have_data_serial` is optional and, when sent without `data`, ignored. |
| M4 | Reply: the usual answer (`serial`/`same`/`none` for releases) plus, only for a car that said `data`, a `data` object: `{serial, channel, manifest, signature}`, or `{same: true, serial}` when its `have_data_serial` equals the pick, or `{none: true}`. The car uses only the signed `source` line of the text to download anything. If the server could not answer for data (error, malformed row), the `data` key is **absent** and the release answer is exactly what it would have been; the car asks again at its next check. |
| M5 | Choice: among the newest 5 not expired, not withdrawn data manifests of the car's channels (beta cars take both), newest first, the first whose rollout includes the car (the bucket of a release: sha256 of salt, ":" and the device id); a kill manifest always applies, a beta car takes any percent. There are no steps: a data manifest is always the complete current set, so no chain and no `after`. |
| M6 | Kill switch: a data manifest with `kill 1` and a higher serial, published like any other, never held back. Like releases, pre-signed kill manifests are kept offline by the maintainer. What the car does with `kill 1` is the car's rule (the way off). |
| M7 | Withdraw: "Retirar", for the release publisher only (migration 0080's rule), after a confirmation. A withdrawn manifest is offered to no car, beta cars included. It stops offers only, never undone, never for a kill manifest (publish a newer manifest instead). A car that already took it keeps what it applied: publish a newer manifest or the kill manifest. |
| M8 | Publish checks, in SQL (`car_data_manifest_header`, strict, Spanish messages): header `vigo-data 1` and a final `end` line; ASCII only; at most 64 KB and 1024 characters per line; `serial`, `issued`, `expires`, `kill`, `rollout` each exactly once and well formed; `source` at most once and a GitHub Releases download folder; only the records `firmware`, `kit`, `file`, `end` besides those; a `file` only after a `kit`, and every kit with at least one file; at least one kit; `expires` after `issued` and in the future; the serial above every published data serial. The car re-checks everything else (the kit table lives only in the car). Only the release publisher publishes. |
| M9 | Counts: moderators see how many linked cars understand data manifests and how many do not (`admin_car_data_counts`). A car counts as understanding them when its latest update check carried `data` (the server notes the time the car asked for data in `car_data_status`; no history). Cars that never checked count as "without". |
| M10 | No server-side cap or pause per manifest (unlike releases): to stop a data manifest, withdraw it or publish the kill manifest. Left out on purpose to keep the first version small. |

## Requirements / files

- R1 `supabase/migrations/0095_car_data_manifests.sql` (needs 0080): tables `car_data_manifests` (moderators read, no client
  write) and `car_data_status` (closed to clients); `car_data_manifest_header(text)` (not executable by clients);
  `admin_publish_car_data(p_channel, p_manifest, p_signature, p_note)` and `admin_withdraw_car_data(p_id)` (publisher only);
  `car_data_candidates(p_device_id)` (service role only: records that the car asked, returns the candidates);
  `admin_car_data_counts()` (moderators). Nothing existing is replaced, no existing table gains a column.
  Anon surface added: none.
- R2 `supabase/functions/_shared/carDevice.ts`: `have_data_serial` in the strict request parser, `FORMAT_DATA`, `pickData`,
  the `data` part of the `update_check` reply. For a car without `data` in `formats` the code path is the one it was.
- R3 `src/lib/carDataManifests.ts`, `src/components/CarDataAdmin.tsx` (Moderation › Versiones del auto › "Archivos de datos"):
  the counts, the list (kits, channel, rollout, expiry, "Kill switch", "Retirado"), "Retirar", and the publish form (it reads
  the text, verifies the signature in the browser, shows the kill button for a kill manifest). The section stays away on a
  database without 0095.
- R4 `src/lib/database.types.ts`: edited by hand to match 0095; regenerate with `npm run gen:types` after the migration.

## Deploy order (each step needs the owner's OK)

1. `npx supabase db push` (0095). Nothing changes for any car or for the current site.
2. Deploy `car-device`. Safe before step 1 for every car that does not send `data` (it never calls the new function); a car that
   sends `data` before 1 gets the release answer without a `data` key.
3. `npm run gen:types`, then deploy the site (the section is hidden until 1).
4. Only then the car side asks (it sends `data` in `formats`, and `have_data_serial` once it holds one). The car-side release
   waits until 1 and 2 are live: an older `car-device` refuses the unknown key `have_data_serial`.

## Acceptance criteria

- A car whose request has no `data` in `formats` gets the same database calls and a reply byte for byte the same as before.
- A car with `data` gets the newest data manifest it may take next to its usual answer; `same` and `none` as in M4.
- A withdrawn, expired or other-channel manifest is never offered; a kill manifest always applies.
- Only the release publisher publishes or withdraws; a malformed, expired or non-increasing manifest is refused with a message.
- Moderators see the counts.

## Test plan

- `supabase/functions/_shared/carDeviceDataManifests.test.ts`: request parsing (old request unchanged, new key, refusals), choice
  (rollout, kill, beta, none), the `data` part of the reply (newest, `same`, `none`, with `none` / `same` / steps for the release,
  failure leaves the release answer intact), and an old car: same calls, same bytes.
- `src/lib/carDataManifests.test.ts`: the reader (valid and every refusal), the withdraw question, what publishing and
  withdrawing send, a database without 0095.
- `src/components/CarDataAdmin.test.tsx`: hidden without the table, counts, list, withdraw (asked first), publish, wrong
  signature, malformed text, kill button, the server's refusal.
- SQL (not part of `npm test`: the repo has no database tests): 0095 run on PGlite with stubs of the rest of the schema and
  Supabase-like default grants (2026-12-03, a script outside the repo, 77 checks): nothing existing replaced or changed, the
  strict header reader, publish and withdraw rules, the candidates per channel, the five newest, expiry, the counts, privileges
  and RLS. **Not run against Supabase**; the table lock was not exercised with two sessions.
