// Runs car_store_status of migration 0141 on the car_status table of 0048 + 0052 + 0054 in an in-memory Postgres (PGlite) and checks
// specs/range-cycle.md R1: the three names are stored, anything else is refused, a snapshot without the key works as before and clears
// the stored name with the figure, the wave-2 values are kept, a late snapshot changes nothing, nobody may call the function.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_range_cycle.mjs)
// The vehicles and devices tables are STUBS. Exit code 1 when any check fails.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const read = (f) => fs.readFileSync(new URL('../../supabase/migrations/' + f, import.meta.url), 'utf8')
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table public.vehicles (id uuid primary key default gen_random_uuid());
create table public.car_devices (id uuid primary key default gen_random_uuid());
create table public.car_status (
  vehicle_id uuid primary key references public.vehicles(id), device_id uuid references public.car_devices(id), event text not null,
  soc smallint, range_km integer, charging boolean, plugged boolean, charge_end_reason text, remain_charge_min integer, limit_pct integer,
  observed_at timestamptz not null, received_at timestamptz not null default now());
`)
await db.exec(read('0054_car_status_wave2.sql'))
await db.exec(read('0141_car_status_range_cycle.sql'))
await db.exec(read('0141_car_status_range_cycle.sql')) // twice: safe to repeat
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const V = (await one('insert into public.vehicles default values returning id')).id
const D = (await one('insert into public.car_devices default values returning id')).id
let t = Date.now() - 3_600_000
const store = async (o, live = true) => {
  t += 1000
  const s = { event: live ? 'live' : 'trip_end', observed_at: t, ...o }
  return (await one('select public.car_store_status($1, $2, $3::jsonb, $4) as r', [V, D, JSON.stringify(s), live])).r
}
const row = () => one('select range_km, range_cycle, odometer_km from public.car_status')

for (const c of ['CLTC', 'WLTP', 'NEDC']) {
  const r = await store({ range_km: 212, range_cycle: c, odometer_km: 12345 })
  assert(r.stored === true && (await row()).range_cycle === c, c + ' is stored')
}
for (const bad of ['WLTC', 'nedc', '', 5, true, {}]) {
  assert((await store({ range_km: 212, range_cycle: bad })).error === 'bad_request', 'refused: ' + JSON.stringify(bad))
}
assert((await store({ range_km: 212, other: 1 })).error === 'bad_request', 'other unknown keys are still refused')
assert((await row()).range_cycle === 'NEDC', 'a refused snapshot changes nothing')
await store({ range_km: 250 })
let r = await row()
assert(r.range_km === 250 && r.range_cycle === null && r.odometer_km === 12345, 'without the key: the name goes with the old figure, the odometer stays')
await store({ range_km: 251, range_cycle: null }, false)
assert((await row()).range_cycle === null, 'null is «not known»')
await store({ range_km: null, range_cycle: 'WLTP' })
r = await row()
assert(r.range_km === null && r.range_cycle === null, 'no figure: no name')
await store({ range_km: 200, range_cycle: 'CLTC' })
assert((await store({ observed_at: Date.now() - 7_200_000, range_km: 100, range_cycle: 'NEDC' })).stored === false && (await row()).range_cycle === 'CLTC', 'a late older snapshot is ignored')
for (const role of ['anon', 'authenticated', 'service_role']) {
  const p = await one("select has_function_privilege($1, 'public.car_store_status(uuid, uuid, jsonb, boolean)', 'execute') as p", [role])
  assert(p.p === false, role + ' cannot call car_store_status')
}
