// Runs EVERY migration (0001 onwards; the seed 0034 is skipped: it names a real account) in an in-memory Postgres (PGlite) and checks
// publishing a trip sent from the car (0154, #292, specs/trip-publish.md): the contract of `drives`, the cut of the route, the rounding,
// the hidden places across trips, and above all who can read what, with the real roles (anon, authenticated) and not as the owner of
// the tables. Places are invented. Nothing is applied to any real project. A manual check, not part of "npm test":
//   PGLITE=<path to pglite/dist> node scripts/db-checks/trip_publish.mjs      (or a --no-save install of @electric-sql/pglite)
// Exit code 1 when any check fails.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema public, auth to anon, authenticated, service_role;
-- As a Supabase project does: what a migration does not revoke is open, so a missing revoke shows here.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`)
for (const f of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()) {
  if (f.startsWith('0034_')) continue
  await db.exec(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
}

let passed = 0
const assert = (c, m) => {
  if (!c) {
    console.error('FAIL', m)
    process.exitCode = 1
  } else {
    passed++
    console.log('ok  ', m)
  }
}
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const J = (v) => JSON.stringify(v)
/** Runs as a role of the API, as PostgREST does. `uid` null = signed out. */
async function as(uid, fn) {
  await db.exec(`select set_config('request.uid', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'}`)
  try {
    return await fn()
  } catch (e) {
    return { raised: e.message }
  } finally {
    await db.exec(`reset role; select set_config('request.uid', '', false)`)
  }
}
const preview = (uid, draft, choice = {}) => as(uid, async () => (await one('select public.trip_publish_preview($1, $2::jsonb) r', [draft, J(choice)])).r)
const FIELDS = { origin: 'Ciudad A', destination: 'Ciudad B', model: 'E2+' }
const publishRaw = (uid, draft, choice, fields, print) =>
  as(uid, async () => (await one('select public.trip_publish($1, $2::jsonb, $3::jsonb, $4) r', [draft, J(choice), J(fields), print])).r)
async function publish(uid, draft, choice = {}, fields = FIELDS) {
  const p = await preview(uid, draft, choice)
  return publishRaw(uid, draft, choice, fields, p.fingerprint)
}
const user = async (name) => (await one('insert into auth.users(email) values ($1) returning id', [`${name}@example.invalid`])).id
const vehicleOf = async (id) => (await one('select vehicle_id from public.vehicle_members where user_id = $1', [id]))?.vehicle_id

// ---- geometry of the checks ---------------------------------------------------------------------------------------------------------
const KM = 111.195
const rad = Math.PI / 180
const at = (p, e, n) => [+(p[0] + n / KM).toFixed(5), +(p[1] + e / (KM * Math.cos(p[0] * rad))).toFixed(5)]
const dist = (a, b) => Math.hypot((a[0] - b[0]) * KM, (a[1] - b[1]) * KM * Math.cos(((a[0] + b[0]) / 2) * rad))
function segDist(p, a, b) {
  const kx = KM * Math.cos(p[0] * rad)
  const [ax, ay, bx, by] = [(a[1] - p[1]) * kx, (a[0] - p[0]) * KM, (b[1] - p[1]) * kx, (b[0] - p[0]) * KM]
  const [dx, dy] = [bx - ax, by - ay]
  const t = dx || dy ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy))) : 0
  return Math.hypot(ax + t * dx, ay + t * dy)
}
/** The closest the published lines come to a place. */
const closest = (lines, p) => Math.min(Infinity, ...lines.flatMap((l) => l.slice(1).map((b, i) => segDist(p, l[i], b))))
const path = (a, b, n) => Array.from({ length: n }, (_, i) => [+(a[0] + ((b[0] - a[0]) * i) / (n - 1)).toFixed(5), +(a[1] + ((b[1] - a[1]) * i) / (n - 1)).toFixed(5)])

const HOME = [-33, -56]
const TOWN = at(HOME, 60, 40)
const NIGHT = at(HOME, 120, 90)
const END = at(HOME, 150, 140)
const H = 3600000
const T0 = Date.now() - 40 * H

// ---- people ----------------------------------------------------------------------------------------------------------------------------
const OWNER = await user('owner')
const PARTNER = await user('partner')
const STRANGER = await user('stranger')
const MODERATOR = await user('moderator')
const V = await vehicleOf(OWNER)
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V, PARTNER])
await db.query('update public.profiles set is_moderator = true where id = $1', [MODERATOR])
const station = async (name, p) =>
  (await one(`insert into public.charging_stations(user_id, name, network, lat, lng, connector, current_type) values ($1, $2, 'ute', $3, $4, 'CCS2', 'DC') returning id`, [
    STRANGER, name, p[0], p[1]])).id
const STATION = await station('Cargador del pueblo', at(TOWN, 0.05, 0))

/** A draft written as the car's call does, straight into the table (the call itself is checked below). */
async function draft(drives, charges = [], { withDrives = true, vehicle = V } = {}) {
  const route = drives.flatMap((d) => d.pts)
  const list = drives.map(({ pts, ...d }) => ({ ...d, points: pts.length }))
  const sum = (k) => drives.reduce((s, d) => s + (d[k] ?? 0), 0)
  return (
    await one(
      `insert into public.car_trip_drafts(vehicle_id, client_id, started_at, ended_at, trip_count, distance_km, energy_kwh, start_soc, end_soc, avg_speed_kmh, route, charges, drives)
       values ($1, gen_random_uuid(), to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0), $4, $5, $6, $7, $8, 70, $9::jsonb, $10::jsonb, $11::jsonb) returning id`,
      [vehicle, drives[0].started_at, drives.at(-1).ended_at, drives.length, sum('distance_km'), sum('energy_kwh'), drives[0].start_soc, drives.at(-1).end_soc,
        J(route), J(charges), withDrives ? J(list) : null])
  ).id
}
const D = (h0, h1, a, b, o = {}) => ({ started_at: T0 + h0 * H, ended_at: T0 + h1 * H, driving_s: Math.round((h1 - h0) * 3600), distance_km: +dist(a, b).toFixed(1),
  energy_kwh: +(dist(a, b) * 0.16).toFixed(2), start_soc: 98, end_soc: 38, climate_pct: 82, temp_c: 27, pts: path(a, b, 60), ...o })
const JOURNEY = () => [
  D(0, 2, HOME, TOWN),
  D(3, 5, TOWN, NIGHT, { start_soc: 92, end_soc: 35, climate_pct: 100, temp_c: 31, temp_approx: true }),
  D(15, 16, NIGHT, END, { start_soc: 99, end_soc: 64, climate_pct: 0, temp_c: 18 }),
]
const CHARGES = () => [
  { started_at: T0 + 2.1 * H, ended_at: T0 + 2.9 * H, start_soc: 38, end_soc: 92, lat: TOWN[0], lon: TOWN[1] },
  { started_at: T0 + 5.1 * H, ended_at: T0 + 12 * H, start_soc: 35, end_soc: 99, lat: NIGHT[0], lon: NIGHT[1] },
]

// ---- 1. the contract of `drives` ---------------------------------------------------------------------------------------------------
console.log('\n-- the contract')
const wire = JOURNEY().map(({ pts, ...d }) => ({ ...d, points: pts.length }))
const total = wire.reduce((s, d) => s + d.distance_km, 0)
const okDrives = async (drives, o = {}) =>
  (await one('select public.car_trip_drives_ok($1::jsonb, $2, $3, $4, $5, $6) r', [J(drives), o.n ?? 3, o.km ?? total, T0, T0 + 16 * H, o.points ?? 180])).r
const edit = (i, o, drop) => wire.map((d, j) => {
  if (j !== i) return d
  const r = { ...d, ...o }
  if (drop) delete r[drop]
  return r
})
assert((await okDrives(wire)) === true, 'the example of the contract is accepted')
assert((await okDrives(wire, { km: total + 0.29 })) === true && (await okDrives(wire, { km: total + 0.4 })) === false, 'distances add up within 0.1 km per drive')
for (const k of ['energy_kwh', 'start_soc', 'end_soc', 'climate_pct']) assert((await okDrives(edit(0, {}, k))) === true, `${k} may be absent`)
for (const k of ['started_at', 'ended_at', 'driving_s', 'distance_km', 'points']) assert((await okDrives(edit(0, {}, k))) === false, `${k} may not`)
const BAD = {
  'not a list': {}, 'one missing': wire.slice(1), 'an unknown key': edit(0, { speed: 3 }), 'null for unknown': edit(0, { climate_pct: null }), 'a text number': edit(0, { climate_pct: '82' }),
  'climate over 100': edit(0, { climate_pct: 101 }), 'climate not whole': edit(0, { climate_pct: 82.5 }), 'temperature over 70': edit(0, { temp_c: 71 }), 'temperature below -40': edit(0, { temp_c: -41 }),
  'temp_approx false': edit(0, { temp_approx: false }), 'temp_approx alone': edit(1, {}, 'temp_c'), 'no driving time': edit(0, { driving_s: 0 }), 'points that do not add up': edit(0, { points: 59 }),
  'overlapping drives': edit(1, { started_at: T0 + 1 * H }), 'out of order': [wire[1], wire[0], wire[2]], 'after the draft': edit(2, { ended_at: T0 + 17 * H }), 'negative points': edit(0, { points: -1 }),
}
for (const [name, v] of Object.entries(BAD)) assert((await okDrives(v)) === false, `refused: ${name}`)
// the whole signed call, with the guard replaced by one that accepts (it has its own checks)
await db.exec(`create or replace function public.car_device_accept(p_device_id uuid, p_ts bigint, p_kind text default 'default', out accepted_vehicle uuid, out reject_reason text, out accepted_car uuid)
  returns record language sql as $$ select '${V}'::uuid, null::text, null::uuid $$;`)
const submit = async (o) => (await one('select public.car_submit_trip_draft(null, 1, $1::jsonb) r', [J({ client_id: crypto.randomUUID(), started_at: T0, ended_at: T0 + 16 * H, trip_count: 3, distance_km: +total.toFixed(1), route: JOURNEY().flatMap((d) => d.pts), charges: CHARGES(), ...o })])).r
assert((await submit({ drives: wire })).stored === true, 'car_submit_trip_draft stores a draft with drives')
assert((await one('select jsonb_array_length(drives) n from public.car_trip_drafts')).n === 3, 'the drives are there')
assert((await submit({})).stored === true, 'and one without them, as today')
assert((await submit({ drives: edit(0, { points: 1 }) })).error === 'bad_request', 'and refuses one that breaks the contract')
await db.exec('delete from public.car_trip_drafts')

// ---- 2. the preview ----------------------------------------------------------------------------------------------------------------
console.log('\n-- a journey of three drives')
const J1 = await draft(JOURNEY(), CHARGES())
let p = await preview(OWNER, J1)
assert(p.ok === true, `preview ${J(p).slice(0, 120)}`)
assert(closest(p.public.lines, HOME) >= 1 && closest(p.public.lines, END) >= 1, 'start and end are hidden by default, at least 1 km')
assert(closest(p.public.lines, NIGHT) >= 1, 'so is the night with a charge away from any station')
assert(closest(p.public.lines, TOWN) < 0.05, 'the charge at a known station is not')
assert(p.public.start_hidden && p.public.end_hidden && p.public.hidden_stops === 1 && p.public.distance_approx, 'and the trip says so')
assert(J(p.public.charging_stops.map((s) => s.name)) === J(['Cargador del pueblo', 'Parada sin mostrar el lugar']), 'the stops: one named, one without its place')
assert(!('station_id' in p.public.charging_stops[1]) && p.public.charging_stops[1].arrival_percentage === 35 && p.public.charging_stops[1].departure_percentage === 100, 'the hidden one rounded to 5 %')
assert(p.public.distance_km % 5 === 0 && p.public.starting_charge_percentage === 100 && p.public.ending_charge_percentage === 65, 'distance and both ends rounded')
assert(p.public.consumption_kwh_100km === 16, 'consumption of the three drives, without the energy charged')
assert(p.public.climate_pct === 75 && p.public.outside_temp_c === 27 && p.public.outside_temp_approx === true, `climate and temperature weighted by driving time, approximate because one is (${p.public.climate_pct}, ${p.public.outside_temp_c})`)
assert(J(p.public.drives) === J([
  { after_stops: 0, climate_pct: 80, outside_temp_c: 27, consumption_kwh_100km: 16 },
  { after_stops: 1, climate_pct: 100, outside_temp_c: 31, outside_temp_approx: true, consumption_kwh_100km: 16 },
  { after_stops: 2, climate_pct: 0, outside_temp_c: 18, consumption_kwh_100km: 16 }]) || p.public.drives.every((d, i) => d.climate_pct === [80, 100, 0][i] && d.after_stops === i), 'each drive with its figures')
const same = await preview(OWNER, J1)
assert(same.fingerprint === p.fingerprint && J(same.own.areas) === J(p.own.areas), 'asking again gives the same area and fingerprint')
const two = await preview(OWNER, J1, { km: 2 })
const back = await preview(OWNER, J1)
assert(J(back.public.lines) === J(p.public.lines) && closest(two.public.lines, HOME) >= 2, 'trying 2 km and going back draws nothing new')
assert((await one('select count(*)::int c from public.trip_hidden_places where active')).c === 0, 'a preview activates no place')

const text = J(p.public)
assert(!/started_at|ended_at|driving_s|energy|"km"|"lat"|draft|client_id|stay_min/.test(text), 'nothing published carries times, driving time, energy, positions of charges, the distance chosen or the draft')
for (const [name, v] of Object.entries({ 'another key': { x: 1 }, 'km 3': { km: 3 }, 'km as text': { km: '1' }, 'a place key': { places: { casa: 'show' } }, 'a place value': { places: { start: 'no' } }, 'an unknown station': { stations: { 0: crypto.randomUUID() } }, 'a list': [], 'drives_out text': { drives_out: ['0'] } }))
  assert((await preview(OWNER, J1, v)).error === 'bad_choice', `choice refused: ${name}`)

let c = await preview(OWNER, J1, { places: { start: 'show', end: 'show', 'charge:1': 'show' } })
assert(c.own.areas.length === 0 && c.public.distance_approx === false && closest(c.public.lines, HOME) < 0.05 && c.public.lines.length === 1, 'nothing hidden: the whole line, when every place is shown on purpose')
assert(c.public.charging_stops[1].name === 'Carga' && c.public.climate_pct === 73, 'the stop has no place even then, and the figures are exact')
c = await preview(OWNER, J1, { places: { start: 'show' } })
assert(closest(c.public.lines, HOME) < 0.05 && closest(c.public.lines, END) >= 1, 'only the end')
c = await preview(OWNER, J1, { drives_out: [0] })
assert(closest(c.public.lines, TOWN) >= 1 && c.public.charging_stops.length === 1 && c.public.drives.length === 2, 'first drive out: the hiding applies to the new start, and the charge before it goes')
c = await preview(OWNER, J1, { drives_out: [1] })
assert(c.public.has_gap === true && c.public.lines.length === 2 && closest(c.public.lines, at(HOME, 90, 65)) > 10, 'a drive out of the middle leaves a gap, not a straight line')
assert((await preview(OWNER, J1, { drives_out: [0, 1, 2] })).error === 'nothing_left', 'all out: refused')
c = await preview(OWNER, J1, { stops_out: [1] })
assert(c.public.charging_stops.length === 1 && closest(c.public.lines, NIGHT) >= 1, 'a stop taken off the list stays hidden on the map')
c = await preview(OWNER, J1, { route: false })
assert(c.public.lines.length === 0 && c.public.distance_approx, 'without the route')
c = await preview(OWNER, J1, { km: 10 })
assert(c.public.distance_km % 50 === 0 && c.public.starting_charge_percentage === null, '10 km: distance to 50, no battery at the ends')

const missing = JOURNEY()
delete missing[1].climate_pct
delete missing[1].temp_c
delete missing[1].temp_approx
delete missing[2].energy_kwh
c = await preview(OWNER, await draft(missing, CHARGES()))
assert(c.public.climate_pct === null && c.public.outside_temp_c === null && c.public.consumption_kwh_100km === null, 'a drive without a figure: the journey has none')
assert(!('climate_pct' in c.public.drives[1]) && c.public.drives[2].climate_pct === 0 && !('consumption_kwh_100km' in c.public.drives[2]), 'absent for that drive only; 0 % is not «unknown»')

const old = await draft(JOURNEY(), CHARGES(), { withDrives: false })
c = await preview(OWNER, old)
assert(c.ok && closest(c.public.lines, HOME) >= 1 && closest(c.public.lines, NIGHT) >= 1 && c.public.drives === null && c.public.climate_pct === null && c.public.average_speed_kmh === 70, 'a draft without drives works')
const noRoute = JOURNEY().map((d) => ({ ...d, pts: [] }))
c = await preview(OWNER, await draft(noRoute, CHARGES().map(({ lat, lon, ...x }) => x)))
assert(c.ok && c.own.places.length === 0 && c.public.lines.length === 0 && c.public.charging_stops.every((s) => s.name === 'Parada sin mostrar el lugar') && !c.public.has_gap, 'without route: nothing to hide, stops without their place')
c = await preview(OWNER, await draft(JOURNEY(), []))
assert(closest(c.public.lines, NIGHT) >= 1 && c.own.places.some((x) => x.key === 'halt:1' && x.reason === 'long_stay'), 'a night without a charge is hidden too')
c = await preview(OWNER, await draft([D(0, 1, HOME, at(HOME, 1.5, 0))]))
assert(c.ok && c.public.lines.length === 0, 'a short trip ends up without a route')
// a charge at home, 200 m from a station
const NEAR = at(HOME, 40, -40)
await station('Cargador de la esquina', at(NEAR, 0.2, 0))
c = await preview(OWNER, await draft([D(0, 1, HOME, NEAR), D(9, 10, NEAR, TOWN)], [{ started_at: T0 + 1.1 * H, ended_at: T0 + 8 * H, lat: NEAR[0], lon: NEAR[1] }]))
assert(closest(c.public.lines, NEAR) >= 1 && c.public.charging_stops[0].name === 'Parada sin mostrar el lugar', 'a night near a station, not at it, is hidden')

// ---- 3. many random places ------------------------------------------------------------------------------------------------------------
console.log('\n-- the cut, at random')
let worst = Infinity
let nested = true
let tightest = 0
for (let i = 0; i < 400; i++) {
  const centers = (await one('select public.trip_draw_centers() r')).r
  const km = [1, 2, 5, 10][i % 4]
  const ks = ['1', '2', '5', '10']
  for (const k of ks) tightest = Math.max(tightest, Math.hypot(...centers[k]) / Number(k))
  for (let j = 1; j < 4; j++) {
    const [A, B] = [centers[ks[j - 1]], centers[ks[j]]]
    if (Math.hypot(A[0] - B[0], A[1] - B[1]) + 2 * Number(ks[j - 1]) > 2 * Number(ks[j]) + 1e-3) nested = false
  }
  // a wandering line, with long stretches, that comes back past the place
  const r = (s) => (Math.random() - 0.5) * s
  const place = [HOME[0] + r(4), HOME[1] + r(4)]
  const other = at(place, 0.29 * Math.cos(i), 0.29 * Math.sin(i)) // another end at the same place
  const line = [place, ...Array.from({ length: 60 }, () => at(place, r(i % 2 ? 12 * km : 80), r(i % 2 ? 12 * km : 80))), other]
  const cut = (await one('select public.trip_cut_lines($1::jsonb, jsonb_build_array(public.trip_area($2, $3, $4::jsonb, $5))) r', [J([line]), place[0], place[1], J(centers), km])).r
  worst = Math.min(worst, Math.min(closest(cut, place), closest(cut, other)) / km)
}
assert(worst >= 1, `no published line closer than the chosen distance, over 400 places and lines (closest: ${worst.toFixed(3)} times it)`)
assert(nested && tightest <= 1, 'each area contains the smaller ones, and its centre is never further than the distance')

// ---- 4. publish, and who reads what ---------------------------------------------------------------------------------------------------
console.log('\n-- publish')
p = await preview(OWNER, J1)
assert((await publishRaw(OWNER, J1, {}, FIELDS, 'x')).error === 'changed', 'a fingerprint of something else is refused')
assert((await publishRaw(OWNER, J1, { km: 2 }, FIELDS, p.fingerprint)).error === 'changed', 'and so is another choice than the one seen')
assert((await publishRaw(OWNER, J1, {}, { ...FIELDS, origin: ' ' }, p.fingerprint)).error === 'missing_city', 'a missing city')
assert((await publishRaw(OWNER, J1, {}, { ...FIELDS, model: null }, p.fingerprint)).error === 'missing_model', 'a missing model')
assert((await one('select count(*)::int c from public.trip_logs')).c === 0, 'nothing was written by those')
const r1 = await publishRaw(OWNER, J1, {}, FIELDS, p.fingerprint)
assert(r1.ok === true, `published ${J(r1)}`)
const T1 = r1.trip_id
const tripRow = (uid, id) => as(uid, () => one('select * from public.trip_logs where id = $1', [id]))
const routeRow = (uid, id) => as(uid, () => one('select * from public.trip_routes where trip_id = $1', [id]))
const pub = await tripRow(null, T1)
const rt = await routeRow(null, T1)
assert(J(rt.lines) === J(p.public.lines) && pub.distance_km === p.public.distance_km && J(pub.charging_stops) === J(p.public.charging_stops) && J(pub.drives) === J(p.public.drives) && pub.climate_pct === p.public.climate_pct, 'what anyone reads is what the preview showed')

console.log('\n-- who can read')
const people = { 'signed out': null, 'a signed-in stranger': STRANGER, 'a moderator': MODERATOR }
for (const [who, uid] of Object.entries(people)) {
  for (const t of ['car_trip_drafts', 'trip_hidden_places', 'trip_hidden_uses']) {
    const r = await as(uid, () => q(`select * from public.${t}`))
    assert(r.raised ? /permission denied/.test(r.raised) : r.length === 0, `${who}: no row of ${t}`)
  }
  const pv = await preview(uid, J1)
  assert(pv.error === 'not_found' || /permission denied/.test(pv.raised ?? ''), `${who}: no preview of the draft`)
  const pb = await publishRaw(uid, J1, { places: { start: 'show' } }, FIELDS, p.fingerprint)
  assert(pb.error === 'not_found' || /permission denied/.test(pb.raised ?? ''), `${who}: cannot publish it`)
  const all = J([await tripRow(uid, T1), await routeRow(uid, T1)])
  assert(!all.includes(J1), `${who}: the trip and its route do not name the draft`)
}
const HIDDEN = (await q('select id from public.trip_hidden_places')).map((x) => x.id)
for (const [who, uid] of Object.entries(people)) {
  const r = await as(uid, async () => (await one('select public.trip_hidden_place_forget($1) r', [HIDDEN[0]])).r)
  assert(r.error === 'not_found' || /permission denied/.test(r.raised ?? ''), `${who}: cannot forget a place`)
}
// every table and view that others can read, searched for what must not be there
const secrets = [J1, ...HIDDEN, String(HOME[0].toFixed(5)), `${NIGHT[0]}`, `${END[0]}`, `${T0}`, "[-33, -56]"]
const rels = (await q(`select c.relname n from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind in ('r', 'v', 'm')`)).map((x) => x.n)
for (const [who, uid] of Object.entries(people)) {
  const found = []
  for (const n of rels) {
    const rows = await as(uid, () => q(`select to_jsonb(x)::text t from public.${n} x`))
    if (rows.raised) continue
    for (const s of secrets) if (rows.some((x) => x.t.includes(s) && !(s === String(HOME[0].toFixed(5)) && n === 'charging_stations'))) found.push(`${n}:${s}`)
  }
  assert(found.length === 0, `${who}: nothing in the ${rels.length} tables and views leads back to the draft or the hidden part ${found.join(' ')}`)
}
// the internal functions
const internal = (await q(`select oid::regprocedure::text f from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'trip\\_%' or proname = 'car_trip_drives_ok') and prorettype <> 'trigger'::regtype`)).map((x) => x.f)
const OPEN = ['trip_publish_preview(uuid,jsonb)', 'trip_publish(uuid,jsonb,jsonb,text)', 'trip_hidden_place_forget(uuid)']
for (const f of internal) {
  const g = await one(`select has_function_privilege('anon', '${f}', 'execute') a, has_function_privilege('authenticated', '${f}', 'execute') b`)
  assert(!g.a && g.b === OPEN.includes(f), `${f}: ${OPEN.includes(f) ? 'signed-in people only' : 'internal'}`)
}
// writes
for (const [who, uid] of Object.entries({ ...people, 'the owner': OWNER })) {
  for (const sql of [
    `update public.trip_routes set lines = '[]'`, `delete from public.trip_routes`, `insert into public.trip_routes(trip_id) values ('${T1}')`,
    `update public.trip_hidden_places set km = 1`, `delete from public.trip_hidden_places`, `delete from public.trip_hidden_uses`,
    `insert into public.trip_hidden_places(vehicle_id, lat, lng, km, centers) values ('${V}', 0, 0, 1, '{}')`,
    `update public.car_trip_drafts set trip_id = null`, `update public.car_trip_drafts set choice = '{}'`, `update public.car_trip_drafts set drives = null`,
  ]) {
    const r = await as(uid, () => q(sql))
    if (!/permission denied/.test(r.raised ?? '')) assert(false, `${who} could run: ${sql}`)
  }
  assert(true, `${who}: no direct write to routes, hidden places or the draft's new columns`)
}
// family
assert((await as(PARTNER, () => q('select id from public.trip_hidden_places where active'))).length === 3 && (await as(PARTNER, () => q('select id from public.car_trip_drafts where id = $1', [J1]))).length === 1, 'a member of the family reads the draft and the places')
assert((await publish(PARTNER, J1)).error === 'other_author', "but does not publish over another member's trip")

// visibility of the trip
await as(OWNER, () => q('update public.trip_logs set is_public = false where id = $1', [T1]))
assert(!(await routeRow(null, T1)) && !(await routeRow(STRANGER, T1)) && !(await routeRow(MODERATOR, T1)) && !!(await routeRow(OWNER, T1)), 'a private trip: only its author reads the route')
await as(OWNER, () => q('update public.trip_logs set is_public = true where id = $1', [T1]))
await db.query('update public.trip_logs set hidden = true where id = $1', [T1])
assert(!(await routeRow(null, T1)) && !(await routeRow(STRANGER, T1)) && !!(await routeRow(MODERATOR, T1)), 'a trip hidden by a moderator: no route for others')
await db.query('update public.trip_logs set hidden = false where id = $1', [T1])
await db.exec(`update public.profiles set banned_at = now() where id = '${OWNER}'`)
assert(!(await routeRow(null, T1)) && !(await routeRow(STRANGER, T1)), 'the author suspended: no route')
assert(/suspendida/.test((await publish(OWNER, J1)).raised ?? ''), 'and no publishing')
await db.exec(`update public.profiles set banned_at = null where id = '${OWNER}'`)

// ---- 5. again, and from the same places ----------------------------------------------------------------------------------------------
console.log('\n-- the same places again')
const again = await publish(OWNER, J1, { places: { start: 'show' } }, { ...FIELDS, notes: 'hola' })
assert(again.trip_id === T1 && (await one('select count(*)::int c from public.trip_logs')).c === 1, 'publishing the draft again updates the same trip')
assert(closest((await routeRow(null, T1)).lines, HOME) < 0.05, 'the only trip that hid home can show it')
await publish(OWNER, J1)
const area1 = (await one('select lat, lng, centers from public.trip_hidden_places where active order by abs(lat - $1) + abs(lng - $2) limit 1', HOME)).centers
const NEAR_HOME = at(HOME, 0.15, 0.1)
const J2 = await draft([D(20, 21, NEAR_HOME, at(HOME, -50, 30))])
p = await preview(OWNER, J2, { places: { start: 'show' } })
assert(p.own.places[0].locked && p.own.places[0].hidden && closest(p.public.lines, HOME) >= 1 && closest(p.public.lines, NEAR_HOME) >= 1, 'another trip from home cannot show it')
const r2 = await publish(OWNER, J2)
assert(J((await one('select centers from public.trip_hidden_places where active order by abs(lat - $1) + abs(lng - $2) limit 1', HOME)).centers) === J(area1), 'and uses the same area')
const before = (await routeRow(null, T1)).lines
const J3 = await draft([D(22, 23, HOME, at(HOME, 10, -60))])
await publish(OWNER, J3, { km: 5 })
const wider = await routeRow(null, T1)
const wt = await tripRow(null, T1)
assert(closest(wider.lines, HOME) >= 5 && closest((await routeRow(null, r2.trip_id)).lines, HOME) >= 5, 'a larger distance cuts the trips already published')
const keys = new Set(before.flat().map(String))
assert(wider.lines.flat().every((x) => keys.has(String(x))), 'and only takes away')
assert(wt.distance_km % 20 === 0 && wt.starting_charge_percentage % 10 === 0 && wt.charging_stops[0].name === 'Cargador del pueblo', 'their figures follow')
p = await preview(OWNER, J2, { km: 1 })
assert(closest(p.public.lines, HOME) >= 5, 'a smaller distance does not undo it')
// passing by, and a place hidden later
const J4 = await draft([D(24, 25, at(HOME, -40, 0.5), at(HOME, 40, 0.5))])
p = await preview(OWNER, J4)
assert(closest(p.public.lines, HOME) >= 5 && p.public.lines.length === 2, 'a trip that only passes by home hides it too')
const FRIEND = at(HOME, -45, -20)
const J5 = await draft([D(26, 27, FRIEND, at(HOME, -45, -70))])
const r5 = await publish(OWNER, J5, { places: { start: 'show' } })
assert(closest((await routeRow(null, r5.trip_id)).lines, FRIEND) < 0.05, 'a place shown once')
await publish(OWNER, await draft([D(28, 29, FRIEND, at(HOME, -80, -20))]))
const r5b = await routeRow(null, r5.trip_id)
assert(closest(r5b.lines, FRIEND) >= 1 && r5b.start_hidden, 'and hidden in a later trip: the earlier one hides it as well')
// forget
const friendPlace = (await one('select id from public.trip_hidden_places where active order by abs(lat - $1) + abs(lng - $2) limit 1', FRIEND)).id
const forget = (uid, id) => as(uid, async () => (await one('select public.trip_hidden_place_forget($1) r', [id])).r)
assert((await forget(OWNER, friendPlace)).error === 'in_use', 'a place in use is not forgotten')

// ---- 6. leaving, deleting ----------------------------------------------------------------------------------------------------------------
console.log('\n-- leaving and deleting')
await as(PARTNER, () => q('select public.reset_my_vehicle()'))
assert((await as(PARTNER, () => q('select 1 from public.car_trip_drafts'))).length === 0 && (await as(PARTNER, () => q('select 1 from public.trip_hidden_places'))).length === 0 && (await as(PARTNER, () => q('select 1 from public.trip_hidden_uses'))).length === 0, 'who leaves the family reads nothing more')
assert((await preview(PARTNER, J1)).error === 'not_found' && (await forget(PARTNER, friendPlace)).error === 'not_found', 'by any call')
await as(OWNER, () => q('delete from public.trip_logs where id = $1', [r5.trip_id]))
const ret = await one('select status, trip_id from public.car_trip_drafts where id = $1', [J5])
assert(ret.status === 'pending' && ret.trip_id === null && !(await one('select 1 from public.trip_routes where trip_id = $1', [r5.trip_id])), 'deleting the trip deletes its route and gives the draft back')
await as(OWNER, () => q('delete from public.car_trip_drafts where id = $1', [J1]))
assert(!!(await routeRow(null, T1)), 'deleting the draft leaves the published trip')
await publish(OWNER, await draft([D(30, 31, HOME, at(HOME, 10, -60))]), { km: 10 })
assert(closest((await routeRow(null, T1)).lines, HOME) >= 10, 'which can still be cut further')
const t0 = performance.now()
const big = path(HOME, END, 1200)
await preview(OWNER, await draft([{ ...D(0, 9, HOME, END), pts: big }]))
console.log(`     a preview of 1200 points: ${Math.round(performance.now() - t0)} ms`)
await db.query('delete from auth.users where id = $1', [OWNER])
assert((await one('select count(*)::int c from public.trip_routes')).c === 0, 'the account deleted: no route is left')
await db.query('delete from public.vehicles where id = $1', [V])
assert((await one('select (select count(*) from public.trip_hidden_places) + (select count(*) from public.trip_hidden_uses) + (select count(*) from public.car_trip_drafts) as c')).c == 0, 'the family deleted: no hidden place or draft is left')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all ${passed} checks passed`)
