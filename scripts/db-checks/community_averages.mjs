// Runs EVERY migration up to 0155 (community averages, specs/community-averages.md, issue #299) in an in-memory Postgres (PGlite) and checks
// what is published, when, and that a published figure never changes; the car's two calls, through the real handler of car-device with a real
// signature; who can read what. Nothing is applied to any real project. A manual check, not part of "npm test" (the project does not
// depend on PGlite):
//   npm install --no-save @electric-sql/pglite     (or: PGLITE=<path to pglite/dist> node scripts/db-checks/community_averages.mjs)
// Exit code 1 when any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { handleCarDevice, SIGNATURE_HEADER, SIGNING_PREFIX } from '../../supabase/functions/_shared/carDevice.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, MIGRATIONS), 'utf8').replace(/\r/g, '')
const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema auth, public to anon, authenticated;
`)
const MINE = '0155_community_averages.sql'
const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_') && f < MINE).sort()
for (const f of files) await db.exec(read(f))
console.log(`${files.length} migrations applied (last ${files.at(-1)})`)

const same = (got, want, m) => {
  if (JSON.stringify(got) === JSON.stringify(want)) return console.log('ok  ', m)
  console.error('FAIL', m, '\n     got ', JSON.stringify(got), '\n     want', JSON.stringify(want))
  process.exitCode = 1
}
const rows = async (sql, params) => (await db.query(sql, params)).rows
const q = async (sql, params) => (await rows(sql, params))[0]
const as = (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`)

const b64 = (b) => Buffer.from(b).toString('base64')
async function newCar(i) {
  const user = (await q(`insert into auth.users(email) values ($1) returning id`, [`u${i}@example.invalid`])).id
  const family = (await q('select vehicle_id v from public.vehicle_members where user_id = $1', [user])).v
  const car = (await q('select id from public.cars where vehicle_id = $1', [family])).id
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const screen = (await q(`insert into public.car_devices(vehicle_id, car_id, public_key, name) values ($1, $2, $3, 'Vigo') returning id`,
    [family, car, b64(await crypto.subtle.exportKey('spki', pair.publicKey))])).id
  return { user, family, screen, pair, ts: Date.now() - 250_000 }
}
const C = []
for (let i = 0; i < 12; i++) C.push(await newCar(i))
// a choice made on the site before 0155
await as(C[0].user)
await db.query(`select public.set_vehicle_data_sharing('consumption_atlas', true)`)
await as(null)

await db.exec(read(MINE))
await db.exec(read(MINE).split('-- 2. The trip')[0])   // part 1 can run twice

const ARGS = { boolean: 'boolean', number: 'bigint', object: 'jsonb' }
const rpc = async (fn, args) => {
  const keys = Object.keys(args)
  try {
    const list = keys.map((k, i) => `${k} => $${i + 1}::${/_id$/.test(k) ? 'uuid' : (ARGS[typeof args[k]] ?? 'text')}`).join(', ')
    const r = await q(`select public.${fn}(${list}) r`, keys.map((k) => (args[k] !== null && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k])))
    return { data: r.r, error: null }
  } catch (e) {
    return { data: null, error: e.message }
  }
}
const logs = []
const call = async (c, action, extra = {}) => {
  const body = JSON.stringify({ v: 1, action, device_id: c.screen, ts: ++c.ts, ...extra })
  const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, c.pair.privateKey, new TextEncoder().encode(SIGNING_PREFIX + body)))
  const res = await handleCarDevice(new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: sig }, body }),
    { rpc, now: () => Date.now(), log: (m) => logs.push(m) })
  const out = await res.json()
  delete out.server_time
  return out
}

// ---- dates: M = two months ago; its publishing starts on day 8 of the next one ----------------------------------------------------------------
const today = (await q(`select (now() at time zone 'America/Montevideo')::date::text d`)).d
const month = (back) => { const d = new Date(today.slice(0, 7) + '-15T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 7) }
const plus = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const M = month(2), NEXT = month(1), DUE = `${NEXT}-08`
const publish = async (day) => Number((await q('select public.community_averages_publish($1::date) n', [day])).n)

/** n trips of a car, 20 km each at `kwh` kWh/100 km. */
const trips = async (c, n, { m = M, day = 10, km = 20, kwh = 15, speed = 45, temp = 18, pack = 51870, extra = {} } = {}) => {
  for (let i = 0; i < n; i++)
    await db.query(
      `insert into public.car_drive_samples(vehicle_id, client_id, started_at, ended_at, distance_km, energy_kwh, avg_speed_kmh, temp_c, pack_wh,
         fast_pct, climate_pct, hard_accels, hard_brakes, dense_km)
       values ($1, gen_random_uuid(), ($2::text || ' 12:00-03')::timestamptz + $3 * interval '1 hour', ($2::text || ' 12:30-03')::timestamptz + $3 * interval '1 hour',
         $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [c.family, `${m}-${String(day).padStart(2, '0')}`, i, km, (km * kwh) / 100, speed, temp, pack, extra.fast ?? null, extra.climate ?? null,
        extra.accels ?? null, extra.brakes ?? null, extra.dense ?? null])
}
const share = (c, on = true, key = 'consumption_atlas') =>
  db.query(`insert into public.vehicle_data_sharing(vehicle_id, ${key}) values ($1, $2) on conflict (vehicle_id) do update set ${key} = $2`, [c.family, on])
const published = () => rows(`select month::text m, speed_band s, temp_band t, cars, kwh_per_100km::float k, fast_pct f, climate_pct c, hard_accels a, hard_brakes b
  from public.consumption_months order by 1, 2, 3`)

// ---- consumption ---------------------------------------------------------------------------------------------------------------------------------
for (let i = 0; i < 5; i++) {
  await share(C[i])
  await trips(C[i], 3, { kwh: 14 + i, extra: { fast: 10, climate: 52, accels: 1, brakes: 2, dense: 20 } })
}
same([await publish(DUE), await published()], [0, []], '5 cars publish nothing')
await trips(C[5], 3, { kwh: 19 })
same(await publish(DUE), 0, 'a 6th car that does not take part does not count')
await share(C[5])
for (const [what, t] of [['2 trips', [2, {}]], ['less than 30 km', [3, { km: 9 }]], ['trips under 5 km', [20, { km: 4 }]], ['trips without the battery size', [3, { pack: null }]],
  ['implausible trips', [3, { kwh: 80 }]], ['trips of another month', [3, { m: NEXT }]]]) {
  await db.query('delete from public.car_drive_samples where vehicle_id = $1', [C[5].family])
  await trips(C[5], ...t)
  same(await publish(DUE), 0, `a 6th car with ${what} does not count`)
}
await db.query('delete from public.car_drive_samples where vehicle_id = $1', [C[5].family])
await trips(C[5], 3, { kwh: 19.2 })
same(await publish(plus(DUE, -1)), 0, 'nothing on day 7')
same(await publish(plus(DUE, 90)), 0, 'nothing after 90 days')
same(await publish(plus(DUE, 89)), 1, 'published on the last day, once the 6th car is there')
const first = await published()
same(first, [{ m: `${M}-01`, s: '30_60', t: '10_25', cars: 6, k: 16.5, f: null, c: null, a: null, b: null }],
  'rounded to 0.5 (16.53), «6», and a figure only 5 cars have is left out')

await trips(C[6], 9, { kwh: 30, km: 200 })
await share(C[6])
await trips(C[0], 5, { kwh: 30, day: 20 })
same([await publish(DUE), await published()], [0, first], 'a 7th car and late trips change nothing')
await share(C[1], false)
await db.query('delete from public.car_drive_samples where vehicle_id = $1', [C[2].family])
same([await publish(DUE), await published()], [0, first], 'a car that leaves and one that deletes its data change nothing')
await share(C[1])

// every car weighs the same, all four extra figures, 10 cars, the limits of the groups
await db.exec('delete from public.car_drive_samples')
for (let i = 0; i < 11; i++) {
  await share(C[i])
  await trips(C[i], i === 0 ? 30 : 3, { kwh: i === 0 ? 26 : 15, speed: 90, temp: 26, extra: { fast: 33, climate: 58, accels: 2, brakes: 1, dense: 20 } })
}
same(await publish(DUE), 1, 'another group of the same month')
same((await published()).find((r) => r.s === 'ge90'), { m: `${M}-01`, s: 'ge90', t: 'gt25', cars: 10, k: 16, f: 35, c: 60, a: 10, b: 5 },
  '11 cars are shown as 10; a car with 10 times the km weighs the same; shares to 5 points, events per 100 km')
await db.exec('delete from public.car_drive_samples')
for (let i = 0; i < 6; i++) for (const [speed, temp] of [[29.9, 9], [30, 10], [60, 25], [89.9, 26]]) await trips(C[i], 3, { speed, temp })
await publish(DUE)
same((await published()).map((r) => `${r.s} ${r.t}`), ['30_60 10_25', '60_90 10_25', '60_90 gt25', 'ge90 gt25', 'lt30 lt10'], 'the limits of the groups')
same((await published())[0], first[0], 'and the first group is still as it was published')

// ---- what the site reads -------------------------------------------------------------------------------------------------------------------------
const atlas = await rows('select dimension d, bucket b, vehicles v, trips t, km, kwh_per_100km::float k from public.consumption_atlas()')
same(atlas.filter((r) => r.d === 'speed'), [
  { d: 'speed', b: '30_60', v: 6, t: null, km: null, k: 16.5 }, { d: 'speed', b: '60_90', v: 6, t: null, km: null, k: 15 },
  { d: 'speed', b: 'ge90', v: 10, t: null, km: null, k: 16 }, { d: 'speed', b: 'lt30', v: 6, t: null, km: null, k: 15 },
], 'the table by speed comes from the published groups, without trips or km')
same([...new Set(atlas.map((r) => r.d))].sort(), ['season', 'speed', 'temp'], 'and so do season and temperature')
await db.exec('create temp table kept as select * from public.consumption_months; update public.consumption_months set month = month - interval \'13 months\'')
same(await rows('select * from public.consumption_atlas()'), [], 'months older than 12 are not shown')
await db.exec('delete from public.consumption_months; insert into public.consumption_months select * from kept')

// ---- battery -------------------------------------------------------------------------------------------------------------------------------------
const charge = (c, cap, m = M, odo = 12000) => db.query(
  `insert into public.car_battery_samples(vehicle_id, client_id, started_at, ended_at, energy_kwh, start_soc, end_soc, odometer_km)
   values ($1, gen_random_uuid(), ($2::text || '-12 10:00-03')::timestamptz, ($2::text || '-12 12:00-03')::timestamptz, $3, 20, 70, $4)`, [c.family, m, cap / 2, odo])
const battery = () => rows('select km_band b, vehicles v, median_capacity_kwh::float k from public.battery_health_community()')
for (let i = 0; i < 5; i++) { await share(C[i], true, 'battery_community'); await charge(C[i], 44 + i) }
same([await publish(DUE), await battery()], [0, []], 'battery: 5 cars publish nothing')
await share(C[5], true, 'battery_community')
await charge(C[5], 50)
same([await publish(DUE), await battery()], [1, [{ b: 0, v: 6, k: 46.5 }]], 'battery: 6 cars do')
await share(C[6], true, 'battery_community')
await charge(C[6], 20)
await charge(C[0], 20)
await share(C[1], false, 'battery_community')
await db.query('delete from public.car_battery_samples where vehicle_id = $1', [C[2].family])
same([await publish(DUE), await battery()], [0, [{ b: 0, v: 6, k: 46.5 }]], 'battery: joining, leaving, late charges and deleting change nothing')

// ---- the car: data_sharing ---------------------------------------------------------------------------------------------------------------------
const X = C[11], now = Date.now()
same(await call(X, 'data_sharing'), { ok: true, on: false, at: null, by: null, drive: 2 }, 'a car reads its choice: nothing chosen yet')
same(await call(C[0], 'data_sharing'), { ok: true, on: true, at: null, by: null, drive: 2 }, 'a choice made on the site before 0155 is kept')
same(await call(X, 'data_sharing', { set: true, chosen_at: now - 60_000 }), { ok: true, on: true, at: now - 60_000, by: 'car', drive: 2 }, 'the car turns it on')
const sharing = () => q('select verified_km_public v, battery_community b, consumption_atlas c, eco_league e, fault_matching f from public.vehicle_data_sharing where vehicle_id = $1', [X.family])
same(await sharing(), { v: false, b: false, c: true, e: false, f: false }, 'and only that choice changes')
await as(X.user)
await db.query(`select public.set_vehicle_data_sharing('consumption_atlas', false)`)
await as(null)
const late = await call(X, 'data_sharing', { set: true, chosen_at: now - 30_000 })
same([late.on, late.by], [false, 'web'], 'a choice made in the car before the one on the site is ignored')
await as(X.user)
await db.query(`select public.set_vehicle_data_sharing('eco_league', true)`)
await as(null)
same((await call(X, 'data_sharing')).at, late.at, 'another switch does not move the time of this one')
await db.query(`update public.vehicle_data_sharing set consumption_atlas_at = now() - interval '1 hour' where vehicle_id = $1`, [X.family])
let n = 1, r
for (let on = true; ; on = !on) { r = await call(X, 'data_sharing', { set: on, chosen_at: now - 50_000 + n * 1000 }); if (r.error) break; n++ }
same([n, r.error, (await sharing()).c], [10, 'rate_limited', true], '10 changes a day')
same((await call(X, 'data_sharing', { set: true, chosen_at: Date.now() })).ok, true, 'repeating the same choice is not a change')
await db.exec(`update public.car_sharing_changes set day = day - 1`)
same((await call(X, 'data_sharing', { set: false, chosen_at: Date.now() })).on, false, 'and the next day it can change again')
for (const [what, e] of [['a time in the future', { set: true, chosen_at: Date.now() + 3600_000 }], ['no time', { set: true }], ['a time alone', { chosen_at: now }],
  ['another key', { set: true, chosen_at: now, key: 'eco_league' }]])
  same((await call(X, 'data_sharing', e)).error, 'bad_request', `data_sharing refuses ${what}`)

// ---- the car: consumption_compare -----------------------------------------------------------------------------------------------------------------
await call(X, 'data_sharing', { set: true, chosen_at: Date.now() })
const cmp = await call(X, 'consumption_compare')
same([cmp.ok, cmp.groups.length], [true, 5], 'a car that takes part reads the published groups')
same(cmp.groups.find((g) => g.speed === 'ge90'), { month: M, speed: 'ge90', temp: 'gt25', cars: 10, kwh: 16, fast: 35, climate: 60, accels: 10, brakes: 5 }, 'with every figure')
same(cmp.groups.find((g) => g.speed === 'lt30'), { month: M, speed: 'lt30', temp: 'lt10', cars: 6, kwh: 15 }, 'and without those not published')
same(await call(X, 'consumption_compare', { have: cmp.version }), { ok: true, same: true }, 'nothing again when it has that version')
await db.exec(`insert into public.consumption_months(month, speed_band, temp_band, cars, kwh_per_100km)
  select (month - make_interval(months => i))::date, speed_band, temp_band, 6, 12 from public.consumption_months, generate_series(1, 4) i where speed_band = 'ge90'`)
same((await call(X, 'consumption_compare', { have: cmp.version })).groups.filter((g) => g.speed === 'ge90').map((g) => g.month), [M, month(3), month(4)], 'the last 3 months of a group')
await call(X, 'data_sharing', { set: false, chosen_at: Date.now() })
same(await call(X, 'consumption_compare'), { ok: true, off: true }, 'a car that does not take part gets none')
await db.query('update public.car_devices set revoked_at = now() where id = $1', [X.screen])
same([(await call(X, 'consumption_compare')).ok, (await call(X, 'data_sharing')).ok], [false, false], 'an unlinked screen gets nothing')

// ---- the daily run, from a car's call ------------------------------------------------------------------------------------------------------------
same((await q('select last_run::text d from public.community_averages_state')).d, today, 'the first call of the day looked at the averages')
await db.exec('update public.community_averages_state set last_run = last_run - 1; delete from public.consumption_months; delete from public.battery_months; delete from public.car_drive_samples')
const DM = Number(today.slice(8)) >= 8 ? month(1) : M     // the newest month that is due today
for (let i = 0; i < 6; i++) await trips(C[i], 3, { m: DM })
const DRAFT = { kind: 'drive', client_id: crypto.randomUUID(), started_at: now - 3600_000, ended_at: now - 600_000, distance_km: 42.3, energy_kwh: 6.1, avg_speed_kmh: 51.2,
  temp_c: 12, pack_wh: 44940, fast_pct: 5, climate_pct: 100, hard_accels: 3, hard_brakes: 0, dense_km: 41.9 }
same(await call(C[7], 'trip_draft', { draft: DRAFT }), { ok: true, stored: true }, 'a trip with the six figures is stored')
same(await q('select pack_wh p, fast_pct f, climate_pct c, hard_accels a, hard_brakes b, dense_km::float d from public.car_drive_samples where client_id = $1', [DRAFT.client_id]),
  { p: 44940, f: 5, c: 100, a: 3, b: 0, d: 41.9 }, 'as it was sent')
same((await published()).map((g) => g.m), [`${DM}-01`], "and that call published what was due")
await db.exec('delete from public.consumption_months')
await call(C[7], 'data_sharing')
same(await published(), [], 'only once a day')
const old = { ...DRAFT, client_id: crypto.randomUUID() }
for (const k of ['pack_wh', 'fast_pct', 'climate_pct', 'hard_accels', 'hard_brakes', 'dense_km']) delete old[k]
same(await call(C[7], 'trip_draft', { draft: old }), { ok: true, stored: true }, 'a trip of an older car is stored as before')
same((await rpc('car_submit_data', { p_device_id: C[7].screen, p_ts: ++C[7].ts, p_draft: { ...old, client_id: crypto.randomUUID(), pack_wh: 50000 } })).data, { error: 'bad_request' }, 'another battery size is refused')
await db.exec(`update public.community_averages_state set last_run = last_run - 1; alter table public.consumption_months rename to gone`)
same((await call(C[7], 'trip_draft', { draft: { ...old, client_id: crypto.randomUUID() } })).stored, true, 'a failure while publishing never loses the trip')
await db.exec('alter table public.gone rename to consumption_months')

// ---- who can do what -----------------------------------------------------------------------------------------------------------------------------
const INTERNAL = ['community_cars(bigint)', 'community_averages_publish(date)', 'community_averages_due()']
const CARS = ['car_data_sharing(uuid, bigint, boolean, bigint)', 'car_consumption_compare(uuid, bigint, text)', 'car_submit_data(uuid, bigint, jsonb)']
for (const f of [...INTERNAL, ...CARS])
  for (const role of ['anon', 'authenticated'])
    same((await q('select has_function_privilege($1, $2, \'execute\') p', [role, `public.${f}`])).p, false, `${role} cannot call ${f}`)
for (const f of CARS) same((await q(`select has_function_privilege('service_role', $1, 'execute') p`, [`public.${f}`])).p, true, `car-device can call ${f}`)
for (const t of ['consumption_months', 'battery_months', 'community_averages_state', 'car_sharing_changes'])
  for (const role of ['anon', 'authenticated'])
    same((await q(`select has_table_privilege($1, $2, 'select') or has_table_privilege($1, $2, 'insert, update, delete') p`, [role, `public.${t}`])).p, false, `${role} has no access to ${t}`)
for (const f of ['consumption_atlas()', 'battery_health_community()'])
  same((await q(`select has_function_privilege('anon', $1, 'execute') p`, [`public.${f}`])).p, true, `${f} stays public`)
same((await q(`select has_function_privilege('anon', 'public.set_vehicle_data_sharing(text, boolean)', 'execute') p`)).p, false, 'the site switch needs a signed-in member')
same(logs, [], 'the function logged no error')
console.log(process.exitCode ? 'FAILED' : 'all checks passed')
