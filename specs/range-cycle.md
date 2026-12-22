# The test cycle of the car's range

**Status:** built 2026-12-22 (issue #260). **Migration 0141 NOT applied, `car-device` NOT deployed** (owner OK required).

## Context
The car can show its available range in more than one test cycle (CLTC, WLTP, NEDC): different numbers for the same battery. The owner chooses
one in the car. The site showed a number without saying which. The car app now sends the figure the owner chose and its cycle
(car side: vigo-hack#1910).

## R1. The status object
- Optional `range_cycle` in the status object (status call and `live`): `"CLTC"`, `"WLTP"` or `"NEDC"`. Any other value refuses the
  object, in the Edge Function and in `car_store_status` (migration `0141_car_status_range_cycle.sql`, column `car_status.range_cycle`).
- The car leaves it out when it is not certain of the name. Without `range_km` it is not stored.
- **It is replaced together with `range_km`, also by nothing**: unlike the odometer, the last known value is not kept, because an old name
  beside a new figure would be wrong.

## R2. The site
- Everywhere a car's range is shown («Tu auto ahora» on the hub and in Controles): the label reads «Autonomía (NEDC)»; «Autonomía» when the cycle is absent.
- Before 0141 the read falls back to the columns of 0054 (`fetchCarStatus`): the site can be deployed first.

## Order of the updates
| | Server of before | Server with 0141 and the new function |
|---|---|---|
| **Car app of before** | as today | works; no cycle, «Autonomía» |
| **New car app** | the snapshot is refused once, sent again without the cycle and accepted; the car leaves it out until its app starts again | the cycle is stored and shown |

Any order works. Recommended: migration, `car-device`, site, car app; then no car sends anything twice. The function before the migration is
also safe: the database refuses the key and the car sends the snapshot again without it.

## Tests
`carDevice.test.ts` (the exact body the car builds), `carStatus.test.ts`, `carStatusFetch.test.ts`, both cards; the migration:
`scripts/db-checks/car_range_cycle.mjs` (PGlite).

## Rollback
Site and function: deploy the previous version (the car falls back by itself). The column can stay.
