# Community averages: published once a month, for groups of 6 or more cars

**Status:** built 2027-01-01 (issue #299). Migration `0155_community_averages.sql` **NOT applied**, `car-device` **NOT deployed** (both need the
lead's OK). Replaces D4 and D7, and the community part of D6, of `car-data-a3-a9.md`. The car's side is in `vigo-hack`.

## Rules (lead, 2027-01-01)

| # | Rule |
|---|---|
| R1 | The consumption and the battery averages are **published once a month**, per group, when the group has **6 or more cars**. A published figure is never recalculated. |
| R2 | A month is published from day 8 of the next one. A group with fewer than 6 cars is looked at again every day, for 90 days. |
| R3 | A car that leaves, or that deletes its data, stops counting from the next month published. The rankings still drop it at once. |
| R4 | A family counts as one car, also when it has several. Every car weighs the same. |
| R5 | Figures are rounded: consumption and battery to 0.5, shares to 5 points, events to 1 per 100 km. The number of cars is 6, 10 or 20 «o más». |
| R6 | There is one way of grouping. The site's tables by season, temperature and speed are made from the published groups and from nothing else. |
| R7 | A linked car reads and changes **only its own family's participation in the consumption average** (`consumption_atlas`); the latest choice wins, made on the site or in the car. It reads the published averages only while it takes part. |

## Groups

| Average | Group | A car counts in it with |
|---|---|---|
| Consumption (`consumption_months`) | Month × mean speed of the trip (under 30, 30 to 60, 60 to 90, 90 km/h or more) × outside temperature (under 10, 10 to 25, over 25 °C) | 3 trips and 30 km. Trips of 5 km or more, with 3 to 60 kWh/100 km, speed, temperature and `pack_wh` |
| Battery (`battery_months`) | Month × model × 20 000 km band | 1 charge of 20 battery points or more; the car's median first, then the median of the cars |

A consumption group also carries, each only when 6 of its cars have it: share of time at 100 km/h or more, share of time with the climate control on, hard
accelerations and hard brakings per 100 km (from 30 km of `dense_km`).

Months are those of Montevideo. The site shows the groups of the last 12 months: consumption weighted by the cars shown, battery the last month of each group.

## Publishing

`community_averages_publish()` inserts what is due and never updates. The project has no scheduler: the first signed call of a day among `trip_draft` with car data,
`data_sharing` and `consumption_compare` runs it (`community_averages_due()`), and a failure never makes that call fail. Nobody else can call it, and the tables
have no direct access.

## Wire (`car-device`, signed, the device guard; an unknown key is `bad_request`)

| Action | Request | Answer |
|---|---|---|
| `data_sharing` | nothing (read), or `set` true / false with `chosen_at` (ms, when the owner chose) | `on`, `at` (ms or null), `by` (`web`, `car` or null), `drive`: 2 |
| `consumption_compare` | `have`? (the version the car has) | `off: true`, `same: true`, or `version` and `groups` |
| `trip_draft`, `draft.kind` = `drive` | the keys of `car-data-a3-a9.md` and, optional, `pack_wh` (44940 or 51870), `fast_pct`, `climate_pct` (0 to 100), `hard_accels`, `hard_brakes` (0 to 10000), `dense_km` (0 to 2000) | as before |

- `drive: 2` says that the six new keys are understood. A car sends them only after reading it: an older server refuses them.
- A `set` not newer than the choice in force is ignored; the answer always says what is in force. At most 10 changes a day per family (`rate_limited`).
- `groups`: the last 3 published months of each group, none older than 12 months: `{month "YYYY-MM", speed, temp, cars, kwh, fast?, climate?, accels?, brakes?}`.

## Files

`supabase/migrations/0155_community_averages.sql`, `supabase/functions/_shared/carDevice.ts`, `src/lib/carData.ts`, `src/components/CarDataCard.tsx`,
`src/components/CommunityCarData.tsx`, `src/lib/database.types.ts` (by hand).

## Tests

- `node scripts/db-checks/community_averages.mjs`: every migration in PGlite; what is published and when, that it never changes, the two actions through the real
  handler, the daily run, the privileges.
- `carDeviceAverages.test.ts`, `carDeviceData.test.ts`, `carData.test.ts`, `CarDataCard.test.tsx`, `CommunityCarData.test.tsx`.

## Going live

1. `npx supabase db push` (lead's OK). Until then the site's tables are as they were.
2. Deploy `car-device` (lead's OK). Before it, the new actions answer `bad_request`, and so do the new keys.
3. Deploy the site right after the migration: its texts describe 0155.
4. `npm run gen:types`, and compare with the file written by hand.

The cars' invitation to take part is switched on in the car's own release, after step 2.
