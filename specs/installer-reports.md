# Installer reports: «Enviar informe» from the Windows installer to WikiVigo

**Status:** built offline on branch `feat/180-installer-report` (issue #180). **Migration 0099 is not applied and
`installer-report` is not deployed.** The page is reachable as soon as the site is deployed, and shows an empty state until the
migration exists. The installer side (private repository) ships its «Enviar informe» button switched off until this is deployed.

## Context

The Windows installer (one `.exe`) already redacts and packs its installation logs on the owner's computer. This is the website half:
the owner signs the installer in to their WikiVigo account without typing a password, presses «Enviar informe» when something fails,
and the report arrives here. The owner and the maintainers read it; a completed report also opens **one** issue in the private reports
repository (the one the car diagnostics use). The design follows `specs/car-diagnostics.md` (parts, limits, the private issue) and the
6-character code of `specs/car-link-phase0.md`.

Lead decisions (project lead, via the car repository's issues): build after the first real install (2026-12-01, done 2026-12-08);
a sign-in valid **30 days**, **3** reports per user per day, **90** days kept; the notice sentence is approved when built (2026-12-01);
the exe keeps the account **in memory only** and asks again on each run (2026-12-09).

## Decisions

| # | Question | Decision |
|---|---|---|
| R1 | Who signs in | The installer, with a random 32-byte secret it makes itself (base64url, 43 characters). Only its SHA-256 reaches the server; the database never holds the secret. The owner, signed in on the site, confirms a 6-character code («Permitir»): no e-mail or password is typed into the installer. |
| R2 | What the secret can do | Upload reports (action `report`) and ask whether its own sign-in was confirmed (`status`). Nothing else: it reads nothing and has no WikiVigo session. |
| R3 | Credential lifetime | 30 days from the confirmation; the owner can disconnect it at any time (`revoke_installer_sign_in`), then the installer gets `410` and asks for a new one. The exe keeps the secret in memory only, so in practice it lasts until the exe is closed. |
| R4 | Limits | At most 3 new reports per user per 24 h; 120 calls per hour per sign-in; 200 new codes per hour in total; 10 failed code confirmations per user per hour; 40 parts of 24 000 characters per report; body ≤ 32 KB. **The 3 a day are counted in an append-only ledger (`installer_report_starts`, no grants), not in the live reports**: «Borrar» removes a report, never its place in the day (a review found that counting live rows let 9 attempts through when the owner deleted in between). A new report takes `pg_advisory_xact_lock(hashtext(user_id::text))` before reading the count, so two sign-ins of one owner cannot both pass. A retry of a report under the **same** upload id (a lost reply, a flaky line) replaces its part and never counts again; an upload that is abandoned half-way still took its one place. The 429 answer says which limit it is (`"limit":"hour"` or `"day"`). |
| R5 | Retention | **Global housekeeping runs inside `request_installer_sign_in`** (so without any user sending anything): reports older than 90 days (their issues are queued for closing), incomplete uploads older than 24 h, ledger rows older than 2 days, failed claims older than a day, old sign-ins. Starting a new report also cleans that user's own, and keeps at most 20. The owner and moderators can delete one at any time. Housekeeping therefore runs whenever *anybody* asks for a code; with nobody using the feature nothing is stored either. |
| R6 | Readers | The owner, and non-banned moderators. Never `anon`. A banned user's sign-in stops working. |
| R7 | Redaction | Done **on the owner's computer** (the installer removes passwords, codes, keys, serial numbers and phone identifiers, number plates, Windows user and computer names, e-mail addresses, private IP and MAC addresses, Wi-Fi names, coordinates). The server stores what it gets and does not inspect the logs. The page says so. Redaction works on patterns: a name typed in free text can pass; the installer's note field asks not to write names or numbers. |
| R8 | The private issue | As D8-D12 of `specs/car-diagnostics.md`: one issue per completed report (claimed first, so one at most), made with the same GitHub App and repository, holding the report code, a link to the page, the package, last step, result, Windows version and the **masked** note (e-mail addresses and numbers of 6+ digits replaced, control characters removed, inside a code block it cannot close). **No logs, names, user ids or secrets.** A removed report queues its issue number in `car_diagnostic_issue_closures`, which `diag-issues` already closes; closing **blanks the issue's body** (the title, which holds no text of the owner, stays) so the masked note does not outlive its report. GitHub keeps an issue's edit history for people with access to the private repository, so the old text is not erased there, only no longer shown. |
| R10 | Flooding `pair` (availability risk, accepted) | `pair` is unauthenticated by design, and the whole feature allows 200 codes an hour (R4), so someone who calls it 200 times an hour keeps every other installer from getting a code. **Decision: no per-source limit, accepted and documented.** The Edge Function could only count by caller address, and what Supabase puts in `x-forwarded-for` / `cf-connecting-ip` at the edge was **not verified** (a client can send its own `X-Forwarded-For`; only a header the platform overwrites is trustworthy), so a limit built on it would look like protection without being any. The damage is bounded: the cost is «no report for an hour», nothing is exposed, nothing is stored (a code without a confirmation holds a hash only and goes after a day), and the feature ships off. If it is ever abused: check the headers on a live request (log only which header is present), then add the limit in `request_installer_sign_in` with a `p_source` argument. This is on the live-check list. |
| R9 | The known risk | Someone can send an owner a link with *their own* code and ask them to press «Permitir»: the attacker's installer could then upload reports under that owner's name (it can read nothing). The page's sentence is the counter-measure: «Tocá "Permitir" solo si el instalador de tu computadora muestra este mismo código. Va a poder mandar informes a tu nombre durante 30 días; no puede ver nada de tu cuenta.» The owner can disconnect it. |

## Wire contract: Edge Function `installer-report`

`POST {SUPABASE_URL}/functions/v1/installer-report`, `verify_jwt = false`, header `apikey` (public key; the function does not rely on
it). No CORS headers on purpose: only the installer calls it, not a web page. Body: a JSON object of at most 32 KB with `v = 1`.

| `action` | Fields | 200 answer |
|---|---|---|
| `pair` | `secret_hash` (64 lower-case hex) | `{"code":"K7Q2M9","expires_in":600}` |
| `status` | `code` (6 characters of `ABCDEFGHJKMNPQRSTUVWXYZ23456789`), `secret` (43 base64url characters) | `{"status":"pending"}` / `{"status":"claimed","token_expires_at":"<ISO, whole seconds, Z>"}` / `{"status":"expired"}` |
| `report` | `secret`, `upload_id` (uuid), `part` (0..parts-1), `parts` (1..40), `data` (base64, a multiple of 4, 4..24000). Part 0 also `summary` = `{bundle ≤ 80, step ≤ 40, ok bool, windows ≤ 40, note ≤ 500}` (characters, not bytes); later parts have none | `{"ok":true,"complete":bool}` |

Errors, always `{"error":"<code>"}`: `400 bad_request`, `401 unauthorized` (unknown or unconfirmed secret, banned owner), `410 expired`
(30 days passed or disconnected), `413 too_large`, `429 rate_limited` (with `"limit":"hour"` or `"day"`: the hourly limits of R4 pass by themselves, the daily one does not), `500 server`. A wrong secret or code on `status` answers
`expired` (no way to probe codes). The report is `gzip + base64` of one JSON, split in parts (as the car's diagnostics):

```json
{"schema":1,"kind":"installer","created_at":"2026-12-09T12:00:00Z","bundle":"…","windows":"10.0.26300.0","step":"instalar","ok":false,
 "message":"…","note":"…","parts":[{"id":"waze","state":"skipped","why":"…"}],"files":[{"name":"<run>/instalador.log","text":"…"}]}
```

## Files

| File | What |
|---|---|
| `supabase/migrations/0099_installer_reports.sql` | Stops first with a clear message if 0090's `car_diagnostic_issue_closures` is missing. Tables `installer_sign_ins`, `installer_claim_attempts`, `installer_reports`, `installer_report_parts`, `installer_report_starts` (the day's ledger); RLS; `can_read_installer_report`; `request_installer_sign_in`, `claim_installer_sign_in`, `revoke_installer_sign_in`, `my_installer_sign_ins`, `installer_sign_in_status`, `installer_submit_report_part`; the issue calls and the closure trigger. **Anon surface added: none.** Authenticated: claim / revoke / list their own sign-ins, select and delete their own reports (moderators everyone's), read their parts. |
| `supabase/functions/_shared/installerReport.ts`, `supabase/functions/installer-report/index.ts`, `supabase/config.toml` | The parser, the handler and the issue text (injected database, fetch, clock); the wiring and `verify_jwt = false`. `diagIssues.ts` now exports the helpers it shares (`cell`, `github`, `installationToken`, `record`). |
| `src/lib/installerReports.ts`, `src/pages/InstallerReportsPage.tsx` (+ `.module.css`), `src/App.tsx`, `src/lib/routeTitles.ts` | The page `#/mi-vigo/instalador` (inside `RequireAuth`, which keeps `?c=`). The path and the query are part of the installer's contract. |
| `scripts/db-checks/installer_reports.mjs` | A manual check of the migration in PGlite (118 checks): `npm install --no-save @electric-sql/pglite` then `node scripts/db-checks/installer_reports.mjs`. Not part of `npm test`. |

A report is read with a cap: `gunzipBase64` (`src/lib/carDiagnostics.ts`, shared with the car diagnostics) reads the unpacked text piece by piece and stops at 4 MB, so a few KB of gzip that claim gigabytes cannot fill the browser's memory; the page then says «Informe demasiado grande» and shows nothing of it.

The page: `?c=CODE` shows the code, the sentence of R9 and «Permitir»; the account's connected installers with «Desconectar»; the reports
(date, code, last step, result, note; «Ver registros», «Descargar .txt», «Borrar» with a second tap, as «Diagnósticos del auto»); a
paragraph saying what a report holds, what is removed, the limits and what is copied to the private repository; moderators see whose
account each report is and can search by name. `?codigo=` (the link in the maintainer's issue) fills the search box.
Until `npm run gen:types` has run after the migration, the library calls the new tables through a small hand-written interface
(`src/lib/installerReports.ts`); switch it to the typed client in the commit that regenerates the types.

## Test plan

- `installerReport.test.ts` (node): the parser (every refusal, the 24 000 / 24 004 boundary, summary limits in characters, no summary
  after part 0, unknown fields dropped); the handler (what each action asks the database, the secret is hashed and never stored,
  logged or answered, refusals mapped to 400 / 401 / 410 / 413 / 429 / 500, only POST, no CORS, 32 KB by declared and real size);
  the follow-up (after the first and the completing part only, never changes the reply); the issue (inert text, masked note, no
  logs / ids, once, claim given back only when GitHub certainly created nothing, nothing without the secrets).
- `installerReports.test.ts`, `InstallerReportsPage.test.tsx`: the code as pasted, claim / revoke / list answers, the parts joined and
  gunzipped, plain text, delete and the closing call, «Permitir» (success, failure, incomplete code), the warning sentence, who sees whose
  report, search, `?codigo=`; `carDiagnostics.test.ts` and `installerReports.test.ts`: the 4 MB cap (a small payload that unpacks past it is refused, exactly the cap is read, normal reports still open, the car diagnostics' reader unchanged), «Informe demasiado grande» on the page.
- `scripts/db-checks/installer_reports.mjs` (manual, PGlite): the code alphabet, the 200-an-hour cap, single use, 10 failed claims an
  hour, banned users, revoke, expiry, 3 reports per day **even when the owner deletes between attempts and with two sign-ins of one user** (9 attempts give 3), retries under one upload id counting once, the per-user lock (PGlite has one connection and cannot race two, so the function text is checked: the honest limit of this check), housekeeping that runs with nobody sending, the missing-0090 stop, 120 calls per hour, a report of another user, the parts counters, the 90-day and
  20-report clean-up, the issue claim / release / set and the closure queue, who reads, and the privileges (service role only for the
  function calls, no grants on the sign-in tables).
- **Redaction against a real installation log** is the installer's (private repository, issue #849 / #366): it was run locally on the
  log of a real install; nothing from it is in any repository.
- Live (after the deploy, with the installer): one sign-in, one report, the issue appears in the private repository, «Borrar» closes it **and its body is blank**; log which forwarding header a request carries (R10).

## Owner steps (production; each needs the lead's explicit OK)

Order: this pull request merged → database → function → types → site → live check → only then the installer's switch.

```
cd C:\Projects\vigo-wiki
git pull
npx supabase db push --dry-run          # must list only 0099_installer_reports.sql (re-check the number against main: 0098 is the vault restore, merged; 0090 must already be applied: 0099 stops without it)
npx supabase db push
npx supabase functions deploy installer-report --no-verify-jwt
npm run gen:types                       # commit through a pull request
npm run deploy                          # from up-to-date main, after the types
```

The function reuses the car diagnostics' secrets (`DIAG_GITHUB_APP_ID`, `DIAG_GITHUB_INSTALLATION_ID`, `DIAG_GITHUB_PRIVATE_KEY`,
`DIAG_GITHUB_REPO`): nothing new to set if the diagnostics' private issue already works (`npx supabase secrets list`). Without them
reports are still stored and readable; only the issue is not opened. `diag-issues` must be deployed (it closes the removed reports' issues).
