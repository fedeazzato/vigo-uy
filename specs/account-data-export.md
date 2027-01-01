# «Descargar mis datos»: the account's data in one file

**Status:** built (issue #215). Web only: no migration, no Edge Function. Study: `specs/ux-account-car-lifecycle.md` §3.7 row 3 (Q13).

## Context

There was no way to take one's data out of WikiVigo `[code]`. The lead decided (Q13, 2026-12-16): «Descargar mis datos» on the account
page, one JSON file with everything, plus CSV for trips and charges. On 2026-12-18 the lead added: a member who is not the family's
administrator also gets **the family car's data** («they can see it on the site today»). Account deletion (#216,
`specs/account-deletion.md`) offers this download first.

## Decisions

| # | Question | Decision |
|---|---|---|
| E1 | Where | A card «Tus datos» on `/mi-vigo/cuenta` (`CuentaPage`), as mock-up `08-cuenta-1280.png`; glyph `download`. |
| E2 | What is built where | **In the browser**, from what Row Level Security already lets the person read. No server change: nothing new becomes readable. |
| E3 | One tap, one file | One ZIP, `wikivigo-mis-datos-AAAA-MM-DD.zip` (the local date), with `datos.json`, `viajes.csv`, `viajes-del-auto.csv` and `cargas-del-auto.csv`. One file, because several downloads from one tap are blocked or asked about by phone browsers. The ZIP is written by a small store-only writer (`src/lib/zipStore.ts`, CRC-32, no compression): no new dependency, and every phone and computer opens it. |
| E4 | Which rows | **The person's own rows** of the tables keyed by person (`user_id = me`: the public entries too, not other people's), and **the family car's rows** of the tables keyed by family (RLS gives exactly the caller's family). Other members' own published entries are theirs, not exported. |
| E5 | CSV format | UTF-8 with BOM, **comma** separator and decimal point: the same as the CSV the «Costos» dashboard already downloads (`src/lib/csvExport.ts`, with its formula guard, A4). Dates and times in the CSV as local «AAAA-MM-DD HH:MM» (what a spreadsheet reads as a date); `datos.json` keeps the database's ISO 8601 values. Open question for the lead (the issue left it to the pull request): semicolon and decimal comma, which a Spanish-language Excel opens without the import dialog. |
| E6 | The CSV files | `viajes.csv`: the person's published trips, the same columns as the dashboard's «Exportar viajes» (one builder for both). `viajes-del-auto.csv`: the car's trips (`car_drive_samples`, one row per trip, no location). `cargas-del-auto.csv`: the car's charges (`car_battery_samples`, one row per charge). A CSV with no rows still has its header. |
| E7 | Incomplete answers | A table the database does not have yet (a migration not applied: `42P01`, `PGRST205`, `42703`) is listed in `omitted` with the reason `no_disponible` and the file is still made. Any other failure stops the download and says «No pudimos preparar tus datos. Probá de nuevo en un rato.»: a file that silently lacks a table is worse than none. |
| E8 | Large sets | Every table is read in pages of 1000 rows (`range`), ordered by its key, up to 50 000 rows per table; past that the table is marked `truncated: true` in `datos.json` (none comes close today `[inferred]`). |

## What `datos.json` holds

`{ format: "wikivigo-mis-datos", version: 1, created_at, account: { id, email }, tables: { <name>: rows[] }, truncated: [...],
omitted: [{ table, reason }] }`. Values are the database's own (column names in English, as the database).

| Kind | Tables |
|---|---|
| Yours | `profiles` (your row), `service_entries`, `trip_logs`, `trip_routes`, `part_purchases`, `insurance_quotes`, `insurance_quote_addons` (of your quotes), `charging_stations` (the ones you added), `station_reports`, `content_comments`, `content_reactions`, `content_follows`, `notifications`, `route_plans`, `vehicle_config_snapshots`, `installer_reports` (the summary of each report) |
| Your family's car | `vehicles` (your family, with the plate), `vehicle_members` (with each member's public name), `vehicle_data_sharing`, `cars` (without the car's code), `car_devices` (the columns members may read), `car_status`, `car_orders`, `car_trip_drafts`, `trip_hidden_places`, `trip_hidden_uses`, `car_charge_drafts`, `car_odometer_log`, `car_battery_samples`, `car_drive_samples`, `car_fault_events`, `car_diagnostics` (the summary of each report), `car_update_status` |

**Left out, and why** (also written into `omitted` of the file):

| Left out | Why |
|---|---|
| Bóveda (`vault_*`) | Ciphertext only your passkey opens; useless in a file (study Q13). |
| The car's location and parking spot (`car_location`, `car_parking_spots`) | No table read for clients (0083): the site asks a function for the last point only; the points are kept 7 days. |
| Guest mode, link consents, activation records, invites, pairing requests | No client read (server-only tables), or a one-time code. |
| The parts of diagnostic and installer reports (`car_diagnostic_parts`, `installer_report_parts`) | The compressed logs themselves; the report summary is in the file and the full report is on its page. |
| Moderator tables, catalogues (networks, insurers, add-ons) and the community's rows | Not the person's data. |

## Files

- `src/lib/accountExport.ts` — the source list, the paged reader, the JSON and CSV builders, the file name; `src/lib/accountExport.test.ts`.
- `src/lib/zipStore.ts` — the store-only ZIP writer; `src/lib/zipStore.test.ts`.
- `src/lib/csvExport.ts` — `downloadBlob` shared with the CSV download; the trip rows builder moved here from `DashboardPage`.
- `src/components/DataExportCard.tsx` (+ test) — the card; `src/pages/CuentaPage.tsx` mounts it.

## Acceptance criteria

- One tap on «Descargar mis datos» downloads `wikivigo-mis-datos-<date>.zip` with the JSON and the three CSV files.
- Every table the person can read is in the JSON, or in «Left out» above with the reason.
- Works on a phone (the browser's download) and on a laptop; the button says «Preparando…» while it reads, and is disabled.

## Test plan

- Unit: CSV escaping (commas, quotes, newlines, formulas), an empty set gives the header only, BOM; the ZIP's bytes (local headers,
  central directory, CRC-32 of a known string, UTF-8 names) and a 5 000-row JSON; the paged reader (two pages, a missing table goes to
  `omitted`, another error throws, the 50 000 cap marks `truncated`); the file name uses the local date.
- Component: the card's button, the busy state, the error message.
- Manual (not done in the pull request): a real download on Android and on a laptop against the live database.

## Pictures

The built page against the audit harness's mock backend (`scripts/audit`, fictional data), after one tap (night) and at rest (day):

![Cuenta, phone, night, after the download](pictures/215/cuenta-360-dark-descargado.png)
![Cuenta, laptop, day](pictures/215/cuenta-1280-light.png)
