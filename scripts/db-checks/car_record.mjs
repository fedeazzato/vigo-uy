// Runs EVERY migration up to 0150, puts families, screens, orders and requests in the database, applies 0151 (the car record,
// specs/several-cars-per-family.md step S1, issue #233) over them, and checks it end to end in an in-memory Postgres (PGlite): the backfill;
// that an order or a guest mode request reaches only its own car (creation, poll, cancel, a car replaced, disconnected or sold); where a new
// screen goes (by its code, adopting, a new car, asking); the caps; one car behaving as before; refusals and privileges; deleting a family;
// the licenses (0145 to 0149, switched on, as they are live): linking, replacing, unlinking with a choice, a car left with its license, a
// reset car linked again, a screen on another car;
// and the way back written in the spec, then 0151 again. Two calls at the same moment need a real server: car_record_concurrent.mjs.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/car_record.mjs)
// Exit code 1 when any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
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
`)
const MINE = '0151_car_record.sql'
const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_') && f < MINE).sort()
for (const f of files) await db.exec(read(f))
console.log(`${files.length} migrations applied (last ${files.at(-1)})`)

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const all = async (sql, params) => (await db.query(sql, params)).rows
const q = async (sql, params) => (await all(sql, params))[0]
const n = async (sql, params) => Number((await q(sql, params)).n)
const as = (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`)
const rpc = async (fn, args = {}) => {
  const names = Object.keys(args)
  try { return (await q(`select public.${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(', ')}) r`, Object.values(args))).r } catch (e) { return { raised: e.message } }
}
const by = async (user, fn, args) => { await as(user); const r = await rpc(fn, args); await as(null); return r }
const refused = async (sql, params) => { try { await db.query(sql, params); return false } catch { return true } }

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } return bits ? out + ALPHA[(acc << (5 - bits)) & 31] : out }
/** The request code a car shows for a hash (the shape installer_activation_parse_request accepts). */
const codeOf = (h) => b32(h) + b32(crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), h])).digest().subarray(0, 3)).slice(0, 4)
const hash = () => crypto.randomBytes(10)
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='

let people = 0
const person = async () => { await as(null); return (await q('insert into auth.users(email) values ($1) returning id', [`u${++people}@example.invalid`])).id }
const familyOf = async (u) => (await q('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v
/** A family: its administrator and a member who may only view. */
const family = async () => {
  const admin = await person(), viewer = await person(), v = await familyOf(admin), old = await familyOf(viewer)
  await db.query(`update public.vehicle_members set vehicle_id = $1, car_role = 'view' where user_id = $2`, [v, viewer])
  await db.query('select public.cleanup_orphan_vehicle($1)', [old])
  return { v, admin, viewer }
}
let ts = Date.now() - 200000
const poll = async (d, extra = {}) => { await as(null); return rpc('car_poll_orders', { p_device_id: d, p_ts: ++ts, p_live: null, ...extra }) }
const guest = (state = 'off', last = null) => ({ p_guest: { state, since: null, last_id: last, last_code: last ? 'ok' : null } })
const pollGuest = (d, last) => poll(d, guest('off', last))
const act = (h) => ({ p_act: { req: codeOf(h) } })
const request = async (h) => { await as(null); return (await rpc('request_car_pairing', { p_public_key: key(), p_device_name: 'Vigo', p_act: h ? codeOf(h) : null })).code }
/** Connects a screen through the site; answers the claim's reply. */
const claim = async (user, h, args = {}) => by(user, 'claim_car_pairing', { p_code: await request(h), ...args })
const link = async (user, h, args) => { const r = await claim(user, h, args); if (!r?.device_id) throw new Error('claim: ' + JSON.stringify(r)); return r.device_id }
const order = (user, args = {}) => by(user, 'create_car_order', { p_kind: 'ventilate', p_args: {}, ...args })
const ids = (r) => (r.orders ?? []).map((o) => o.id)
const orderState = async (id) => { const o = await q('select state, result_code c from public.car_orders where id = $1', [id]); return o.state + (o.c ? '/' + o.c : '') }
const reqState = async (id) => (await q('select state from public.car_guest_requests where id = $1', [id])).state
const relax = () => db.exec(`update public.car_orders set created_at = created_at - interval '2 hours'; update public.car_guest_requests set created_at = created_at - interval '2 hours'; delete from public.car_pairing_requests where claimed_at is not null`)

// 0. what is there before 0151 --------------------------------------------------------------------------------------------------------------------
await db.exec('update public.license_settings set codes_on = true, calls_on = true')   // from here on every path below also moves licenses
const grant = async (u) => (await q('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [u])).id
const licensesNow = async () => JSON.stringify([await all('select * from public.licenses order by id'), await all('select * from public.license_events order by id'), await all('select id, act_car_hash, left_car_hash, license_link, revoked_at from public.car_devices order by id')])
const old = async (f, h, daysAgo, revoked = false) => {
  await as(null)
  const d = (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, created_at) values ($1, $2, 'Vigo', $3, now() - make_interval(days => $4)) returning id`, [f.v, key(), h, daysAgo])).id
  if (revoked) await db.query('update public.car_devices set revoked_at = now() where id = $1', [d])
  return d
}
const oldOrder = async (f, state, d = null) => (await q(`insert into public.car_orders(vehicle_id, created_by, kind, state, device_id, taken_at, finished_at) values ($1, $2, 'ventilate', $3, $4, case when $4::uuid is null then null else now() end, case when $3 in ('done') then now() end) returning id`, [f.v, f.admin, state, d])).id
const oldGuest = async (f) => (await q(`insert into public.car_guest_requests(vehicle_id, want, created_by) values ($1, 'off', $2) returning id`, [f.v, f.admin])).id
const B0 = await family(), B1 = await family(), B1n = await family(), B2 = await family()
const HA = hash(), HB = hash(), H1 = hash()
const b1old = await old(B1, H1, 30, true), b1 = await old(B1, H1, 9), b1more = await old(B1, H1, 5), b1none = await old(B1, null, 40)
const b1nd = await old(B1n, null, 3)
const b2none = await old(B2, null, 50), b2b = await old(B2, HB, 5), b2a = await old(B2, HA, 20), b2gone = await old(B2, HB, 60, true)
const q1 = await oldOrder(B1, 'queued'), g1 = await oldGuest(B1), done2 = await oldOrder(B2, 'done', b2b), q2 = await oldOrder(B2, 'queued'), g2 = await oldGuest(B2)

const licensed = await person(), lh = hash(); await grant(licensed); const ld = await link(licensed, lh)
assert((await q('select state from public.licenses where holder = $1', [licensed])).state === 'in_use', 'before 0151: a car with its license')
const licensesBefore = await licensesNow()
const notices = []
await db.exec(read(MINE), { onNotice: (x) => notices.push(x.message) })

// 1. the backfill ------------------------------------------------------------------------------------------------------------------------------------
const cars = (v) => all(`select id, encode(car_hash, 'hex') h from public.cars where vehicle_id = $1 order by created_at, id`, [v])
const carOf = async (d) => (await q('select car_id c from public.car_devices where id = $1', [d])).c
assert((await licensesNow()) === licensesBefore, 'the migration moves no license, writes no event and changes no code of a screen')
assert((await q('select c.car_hash = d.act_car_hash same from public.car_devices d join public.cars c on c.id = d.car_id where d.id = $1', [ld])).same, 'the car of the record and the car of the license have the same code')
assert(notices.includes('families with more than one car: 1'), 'the migration says how many families got more than one car: ' + notices.join(' | '))
assert((await n('select count(*) n from public.vehicles v where not exists (select 1 from public.cars c where c.vehicle_id = v.id)')) === 0, 'every family has a car')
let c = await cars(B0.v); assert(c.length === 1 && c[0].h === null, 'a family with no screen: one car, no code')
c = await cars(B1.v); assert(c.length === 1 && c[0].h === H1.toString('hex'), 'one code: one car, with it')
assert((await Promise.all([b1, b1more, b1none, b1old].map(carOf))).every((x) => x === c[0].id), 'all its screens are in it, also those without a code and the disconnected ones')
c = await cars(B1n.v); assert(c.length === 1 && c[0].h === null && (await carOf(b1nd)) === c[0].id, 'screens without a code: one car, no code')
c = await cars(B2.v); assert(c.length === 2 && c[0].h === HA.toString('hex') && c[1].h === HB.toString('hex'), 'two codes: two cars, the first one is that of the oldest screen with a code')
assert((await carOf(b2a)) === c[0].id && (await carOf(b2b)) === c[1].id && (await carOf(b2none)) === c[0].id && (await carOf(b2gone)) === c[1].id, 'each screen by its code, also a disconnected one while its code is kept; without one: the first car')
assert((await q('select car_id c from public.car_orders where id = $1', [done2])).c === c[1].id, 'an old order goes with the screen that took it')
assert((await orderState(q2)) === 'cancelled' && (await reqState(g2)) === 'cancelled', 'two cars: what was waiting for no car in particular is cancelled, not guessed')
let r = await pollGuest(b1); assert(ids(r).join() === q1 && r.guest?.id === g1, 'one car: what was waiting is still delivered')

// 2. one car: as before ------------------------------------------------------------------------------------------------------------------------------
await relax()
const F = await family()
assert((await order(F.admin)).error === 'no_car', 'no screen: no_car'); assert((await by(F.admin, 'set_car_guest_mode', { p_on: true })).error === 'no_car', 'no screen: no guest mode request')
const HF = hash(), HG = hash()
const f1 = await link(F.admin, HF)
assert((await cars(F.v)).length === 1 && (await cars(F.v))[0].h === HF.toString('hex'), 'the first screen of a family takes the car it already had, and gives it its code')
r = await poll(f1); assert(Object.keys(r).join() === 'ok,orders' && r.orders.length === 0, 'the poll answers what it did: {ok, orders}')
let o1 = await order(F.admin), o2 = await order(F.admin)
assert(o1.ok && o2.ok && (await orderState(o1.id)) === 'expired/superseded', 'a newer order replaces the waiting one, with no car named')
r = await poll(f1); assert(ids(r).join() === o2.id && Object.keys(r.orders[0]).sort().join() === 'args,created_at,expires_at,id,kind,sender', 'the screen gets it, with the same fields')
assert(ids(await poll(f1)).length === 0, 'once')
assert((await rpc('car_order_result', { p_device_id: f1, p_ts: ++ts, p_id: o2.id, p_state: 'done', p_code: 'ok', p_text: null })).ok, 'and reports it')
assert((await order(F.viewer)).raised?.startsWith('Tu permiso en este vehículo es solo ver'), 'a «view» member is refused as before')
await pollGuest(f1); let g = await by(F.admin, 'set_car_guest_mode', { p_on: true })
r = await pollGuest(f1); assert(g.ok && r.guest.id === g.id, 'guest mode: asked and handed over'); await pollGuest(f1, g.id)
assert((await reqState(g.id)) === 'done', 'and settled'); await by(F.admin, 'set_car_guest_mode', { p_on: false })
assert((await by(F.admin, 'cancel_car_guest_request')).ok && (await by(F.admin, 'cancel_car_guest_request')).error === 'not_pending', 'cancelled with no car named, once')
const f2 = await link(F.admin, null), f3 = await link(F.admin, null)
assert((await cars(F.v)).length === 1 && (await claim(F.admin, null)).raised === 'Tu Vigo ya tiene 3 pantallas conectadas. Desconectá una antes de conectar otra.', 'screens without a code join the only car; the fourth is refused with the same words')
r = await claim(F.admin, HF); assert(r.replaced === 1, 'reinstalled (same code): it replaces its old screen, also at the cap')
const f1b = r.device_id; await relax()
await by(F.admin, 'revoke_car_device', { p_device_id: f2 }); await by(F.admin, 'revoke_car_device', { p_device_id: f3 })

// 3. two cars: an order reaches only its own ------------------------------------------------------------------------------------------------------------
const gA = await link(F.admin, HG); const [A, B] = (await cars(F.v)).map((x) => x.id)
assert((await cars(F.v)).length === 2 && (await carOf(gA)) === B && (await carOf(f1b)) === A, 'a screen with another code is another car, at once (Q1)')
assert((await order(F.admin)).error === 'choose_car', 'two cars and none named: the order is refused')
assert((await by(F.admin, 'set_car_guest_mode', { p_on: false })).error === 'choose_car', 'and so is the guest mode request')
assert((await n(`select count(*) n from public.car_orders where vehicle_id = $1 and state = 'queued'`, [F.v])) === 0, 'and nothing is left waiting')
o1 = await order(F.admin, { p_car: A })
assert(ids(await poll(gA)).length === 0, "car A's order: B's screen, asking first, gets nothing")
o2 = await order(F.admin, { p_car: B })
assert((await orderState(o1.id)) === 'queued', "an order for B does not replace A's")
assert(ids(await poll(f1b)).join() === o1.id && ids(await poll(gA)).join() === o2.id, 'each screen gets its own')
assert((await rpc('car_order_result', { p_device_id: gA, p_ts: ++ts, p_id: o1.id, p_state: 'done', p_code: 'ok', p_text: null })).error === 'bad_request', "B's screen cannot report A's order")
o1 = await order(F.admin, { p_car: A }); o2 = await order(F.admin, { p_car: B })
assert((await by(F.admin, 'cancel_car_order', { p_id: o1.id })).ok && (await orderState(o2.id)) === 'queued', "cancelling A's order leaves B's")
assert(ids(await poll(f1b)).length === 0 && ids(await poll(gA)).join() === o2.id, 'and a cancelled order reaches nobody')
await pollGuest(f1b); let ga = await by(F.admin, 'set_car_guest_mode', { p_on: false, p_car: A })
assert(ga.ok && (await pollGuest(gA)).guest === null, "A's guest mode request is not handed to B"); await pollGuest(gA, ga.id)
assert((await reqState(ga.id)) === 'pending', 'B cannot settle it either')
const gb = await by(F.admin, 'set_car_guest_mode', { p_on: false, p_car: B })
assert((await reqState(ga.id)) === 'pending' && gb.ok, "a request for B does not replace A's")
assert((await by(F.admin, 'cancel_car_guest_request')).error === 'choose_car', 'two waiting and no car named: cancelling asks')
assert((await by(F.admin, 'cancel_car_guest_request', { p_car: B })).ok && (await reqState(ga.id)) === 'pending' && (await reqState(gb.id)) === 'cancelled', "cancelling B's leaves A's")
assert((await pollGuest(f1b)).guest.id === ga.id, 'and A still gets its own')
assert((await by(F.admin, 'cancel_car_guest_request')).ok && (await reqState(ga.id)) === 'cancelled', 'only one waiting: cancelled without naming the car')

// 4. another family ---------------------------------------------------------------------------------------------------------------------------------------
const O = await family(); const od = await link(O.admin, hash()); await pollGuest(od)
assert((await order(O.admin, { p_car: A })).error === 'no_car' && (await by(O.admin, 'set_car_guest_mode', { p_on: true, p_car: A })).error === 'no_car', "another family's car: the same answer as one that does not exist")
assert((await order(O.admin, { p_car: crypto.randomUUID() })).error === 'no_car', '(one that does not exist)')
assert((await claim(O.admin, null, { p_car: A })).raised === 'No autorizado.' && (await claim(O.admin, hash(), { p_car: A })).raised === 'No autorizado.', "a screen cannot be put in another family's car")
assert(await refused(`update public.car_devices set car_id = $1 where id = $2`, [A, od]), 'the database refuses a row that names a car of another family')
assert((await order(O.admin)).ok, 'and that family is not affected')

// 5. replaced, disconnected, sold -------------------------------------------------------------------------------------------------------------------------
await relax()
o1 = await order(F.admin, { p_car: A }); ga = await by(F.admin, 'set_car_guest_mode', { p_on: false, p_car: A })
await by(F.admin, 'revoke_car_device', { p_device_id: f1b })
assert((await reqState(ga.id)) === 'cancelled', "A's only screen disconnected: its guest mode request does not wait for whatever comes next")
assert(ids(await poll(gA)).length === 0, "and B does not get A's order")
assert((await order(F.admin, { p_car: A })).error === 'no_car', 'a car with no screen takes no orders')
o2 = await order(F.admin); assert(ids(await poll(gA)).join() === o2.id, 'only B is connected: no car named means B, as with one car')
const HR = hash(), fr = await link(F.admin, HR)
assert((await cars(F.v)).length === 3 && (await order(F.admin)).error === 'choose_car', "A's head unit replaced (a new code): a new car, and with B it is two again")
assert(ids(await poll(fr)).length === 0, "the new one does not get the old A's order")
const f1c = await link(F.admin, HF); assert((await carOf(f1c)) === A && (await cars(F.v)).length === 3, 'A connected again: the same car')
const HX = hash(); const cap = await claim(F.admin, HX)
assert(cap.raised === 'Tu familia ya tiene 3 autos conectados. Desconectá la pantalla de uno antes de conectar otro.' && (await cars(F.v)).length === 3, 'a fourth connected car is refused and leaves no record')
await by(F.admin, 'revoke_car_device', { p_device_id: fr })
assert((await claim(F.admin, HX)).device_id, 'a car with no screen does not count for the cap')
{
  // one car, sold, and its buyer; then the seller's next car
  const S = await family(), Y = await family(), H = hash()
  const s1 = await link(S.admin, H); await order(S.admin); await by(S.admin, 'release_my_car', { p_delete_data: false })
  const y1 = await link(Y.admin, H); assert(ids(await poll(y1)).length === 0, "sold: the buyer's screen gets no order of the seller")
  assert((await order(S.admin)).error === 'no_car' && (await poll(s1)).error === 'revoked', 'the seller has no car to send orders to')
  const oy = await order(Y.admin), s2 = await link(S.admin, hash()), os = await order(S.admin)
  assert(oy.ok && os.ok && ids(await poll(y1)).join() === oy.id && ids(await poll(s2)).join() === os.id, "the seller's next car works with no car named, and each family's order stays in it")
  // released by the family with two cars: both go, as before S9
  const T = await family(); await link(T.admin, hash()); await link(T.admin, hash()); const both = await by(T.admin, 'release_my_car', { p_delete_data: false })
  assert(both.ok && both.screens === 2, '«Liberar el auto» still releases the whole family')
}

// 6. where a screen goes -------------------------------------------------------------------------------------------------------------------------------------
await relax()
const P = await family(), HP = hash(), HQ = hash(), HS = hash()
const p1 = await link(P.admin, null); assert((await cars(P.v))[0].h === null, 'an older screen: the car has no code yet')
r = await poll(p1, act(HP)); assert(r.ok && (await cars(P.v))[0].h === HP.toString('hex'), 'its first poll with a code gives it to the car')
await poll(p1, act(HQ)); assert((await cars(P.v))[0].h === HP.toString('hex') && (await cars(P.v)).length === 1, 'another code later changes nothing of the car')
await link(P.admin, HS); const [PA, PB] = (await cars(P.v)).map((x) => x.id)
const code = await request(null); r = await by(P.admin, 'claim_car_pairing', { p_code: code })
assert(r.error === 'choose_car' && r.cars.map((x) => x.id).join() === [PA, PB].join() && r.cars.every((x) => Object.keys(x).sort().join() === 'id,name,screens'), 'no code and several cars: it asks, and lists only the cars of the family: ' + JSON.stringify(r.cars.map((x) => x.screens)))
r = await by(P.admin, 'claim_car_pairing', { p_code: code, p_car: PB }); assert(r.device_id && (await carOf(r.device_id)) === PB, 'the same code, with the car chosen')
assert((await by(P.viewer, 'claim_car_pairing', { p_code: await request(null), p_car: PB })).raised?.startsWith('Tu permiso'), 'a «view» member connects nothing')
await poll(r.device_id, act(HP)); assert((await carOf(r.device_id)) === PB && (await cars(P.v)).length === 2, "a screen that reports another car's code does not move to it")
o1 = await order(P.admin, { p_car: PA }); assert(ids(await poll(r.device_id)).length === 0, 'and does not get its orders')
{
  // one car whose code changed, then its screen app is reinstalled: a new record, and still the only connected car
  const N = await family(), n1 = await link(N.admin, hash()), HN = hash(); await poll(n1, act(HN)); r = await claim(N.admin, HN)
  assert(r.replaced === 1 && (await cars(N.v)).length === 2 && (await order(N.admin)).ok && ids(await poll(r.device_id)).length === 1, 'a reinstall after the code changed: orders go on with no car named')
}
{
  // a car with no code whose screen reports one that another car of the family has: ignored, the poll goes on
  const W = await family(), HW = hash(), w0 = await link(W.admin, null)
  await db.query('insert into public.cars(vehicle_id, car_hash) values ($1, $2)', [W.v, HW])
  r = await poll(w0, act(HW)); assert(r.ok && (await n('select count(*) n from public.cars where vehicle_id = $1 and car_hash is null', [W.v])) === 1, "a code another car has is not taken, and the poll is not refused")
}
{
  // the silent link of the installer (0103)
  const consent = (f, h) => db.query(`insert into public.car_link_consents(user_id, car_hash, vehicle_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')`, [f.admin, h, f.v])
  const K = await family(), k1 = hash(), k2 = hash(); const linked = async () => (await all(`select car_id from public.car_devices where vehicle_id = $1 and revoked_at is null`, [K.v])).map((x) => x.car_id)
  await consent(K, k1); await request(k1); assert((await cars(K.v)).length === 1 && (await linked()).length === 1, 'the silent link: the first car takes the code')
  await consent(K, k2); await request(k2); assert((await cars(K.v)).length === 2 && new Set(await linked()).size === 2, 'the silent link of another car: a new car')
  await link(K.admin, hash()); const k4 = hash(); await consent(K, k4); const waiting = await request(k4)
  assert((await cars(K.v)).length === 3 && (await linked()).length === 3 && waiting && (await q('select used_at from public.car_link_consents where car_hash = $1', [k4])).used_at === null, 'at the cap of cars nothing is linked: a normal pending code')
}

{
  // two physical cars in one record (both screens said nothing at first): connecting one again takes it out, whichever it is
  const D = await family(), Da = hash(), Db = hash(), d1 = await link(D.admin, null), d2 = await link(D.admin, null)
  await poll(d1, act(Da)); await poll(d2, act(Db)); assert((await carOf(d1)) === (await carOf(d2)), 'two screens that reported their code late are one car')
  const d1b = await link(D.admin, Da); const list = await cars(D.v)
  assert(list.length === 2 && (await carOf(d1b)) !== (await carOf(d2)), 'the first one connected again: now they are two')
  assert(list.find((x) => x.h === Db.toString('hex')).id === (await carOf(d2)) && list.find((x) => x.h === Da.toString('hex')).id === (await carOf(d1b)), 'and each record has the code of its screen')
  o1 = await order(D.admin, { p_car: await carOf(d2) }); assert(ids(await poll(d1b)).length === 0 && ids(await poll(d2)).join() === o1.id, 'each with its own orders')
}

// 6b. the licenses, in use ------------------------------------------------------------------------------------------------------------------------------------
{
  const lic = async (id) => { const l = await q('select state, holder, vehicle_id v, car_hash h from public.licenses where id = $1', [id]); return { ...l, h: l.h ? Buffer.from(l.h).toString('hex') : null } }
  const call = async (d, h, choice = null) => { await as(null); return rpc('car_license_call', { p_device_id: d, p_ts: Date.now(), p_car: codeOf(h), p_choice: choice }) }
  const together = async () => (await n(`select count(*) n from public.licenses l where l.state = 'in_use' and l.vehicle_id is not null
     and (select count(distinct d.car_id) from public.car_devices d where d.vehicle_id = l.vehicle_id and d.act_car_hash = l.car_hash and d.revoked_at is null) > 1`)) === 0
  const L = await family(), a = hash(), b = hash(), la = await grant(L.admin)
  const sa = await link(L.admin, a), sb = await link(L.admin, b); const [ca, cb] = [await carOf(sa), await carOf(sb)]
  assert((await lic(la)).h === a.toString('hex') && ca !== cb, 'one license and two cars: the first car has it, and the second is connected all the same, as its own car')
  assert((await call(sa, a)).license === 'active' && (await call(sb, b)).license === 'none', 'each screen hears about its own car')
  const lb = await grant(L.admin); assert((await call(sb, b)).license === 'active' && (await lic(lb)).h === b.toString('hex'), 'with a second license the second car gets it at its next call')
  r = await claim(L.admin, a); const sa2 = r.device_id
  assert(r.replaced === 1 && (await carOf(sa2)) === ca && (await lic(la)).state === 'in_use', 'reset and linked again (the same code): the same car, and its license stays')
  await pollGuest(sa2); const ga = await by(L.admin, 'set_car_guest_mode', { p_on: true, p_car: ca }); const oa = await order(L.admin, { p_car: ca })
  assert((await call(sa2, a, 'leave')).license === 'waiting' && (await lic(la)).holder === null, 'the car unlinks itself and leaves its license')
  assert((await reqState(ga.id)) === 'cancelled' && ids(await poll(sb)).length === 0 && (await orderState(oa.id)) === 'queued', "its guest mode request goes with it, and its order does not reach the other car")
  const od = await order(L.admin); assert(od.ok && ids(await poll(sb)).join() === od.id && (await lic(lb)).state === 'in_use', 'the other car is now the only one connected, with its license')
  const M = await family(), sm = await link(M.admin, a)
  assert((await lic(la)).holder === M.admin && (await lic(la)).v === M.v && (await carOf(sm)) !== ca, 'left with its license and linked by another family: a car of that family, and the license is theirs')
  await relax(); const sa3 = await link(L.admin, a)
  assert((await carOf(sa3)) === ca && (await call(sa3, a)).license === 'none' && (await lic(la)).holder === M.admin, 'the first family links it again: its own record, and no license moves')
  await by(L.admin, 'revoke_car_device', { p_device_id: sa3 })
  assert((await call(sb, b, 'take')).license !== 'active' && (await lic(lb)).state === 'leaving', 'the other car unlinks itself and takes its license')
  const sb2 = await link(L.admin, b); assert((await carOf(sb2)) === cb && (await lic(lb)).state === 'in_use', 'linked again: the same car and the same license')

  // a linked screen that reports another car: for the licenses it is on another car, and so it is when the first car comes back
  const X = await family(), x1 = hash(), x2 = hash(); await grant(X.admin); await grant(X.admin); const s1 = await link(X.admin, x1), c1 = await carOf(s1)
  await poll(s1, act(x2)); assert((await carOf(s1)) === c1 && (await cars(X.v)).length === 1, 'a screen that reports another code stays in its car')
  const back1 = await link(X.admin, x1), list = await cars(X.v)
  assert(list.length === 2 && (await carOf(back1)) !== c1 && list.find((c) => c.id === c1).h === x2.toString('hex') && list.find((c) => c.id !== c1).h === x1.toString('hex'), 'the first car linked again: it is another car, and each record has the code its screen reports')
  o1 = await order(X.admin, { p_car: c1 }); assert(ids(await poll(back1)).length === 0 && ids(await poll(s1)).join() === o1.id, 'an order for one never reaches the other')
  assert((await n(`select count(*) n from public.licenses where holder = $1 and state = 'in_use'`, [X.admin])) === 2, 'and each has a license')

  // «Liberar el auto» with the choice, and the installer's automatic link
  await relax(); r = await by(X.admin, 'release_my_car_with_license', { p_delete_data: false, p_license: 'leave' })
  assert(r.ok && r.screens === 2 && (await n(`select count(*) n from public.licenses where car_hash = any ($1) and state = 'waiting'`, [[x1, x2]])) === 2, '«Liberar el auto» with the choice: every car of the family, until S9')
  const Y = await family(); await db.query(`insert into public.car_link_consents(user_id, car_hash, vehicle_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')`, [Y.admin, x1, Y.v]); await request(x1)
  assert((await cars(Y.v)).length === 1 && (await n(`select count(*) n from public.licenses where holder = $1 and state = 'in_use'`, [Y.admin])) === 1, 'the automatic link after an installation: one car, and the license that waited on it')
  assert(await together(), 'no license covers two cars of a record')
}

// 7. reading and privileges -----------------------------------------------------------------------------------------------------------------------------------
const asRole = async (role, user, sql, params) => { await as(user); await db.exec(`set role ${role}`); try { return await all(sql, params) } catch (e) { return e.message } finally { await db.exec('reset role'); await as(null) } }
r = await asRole('authenticated', F.viewer, 'select id, vehicle_id, name, created_at, released_at from public.cars'); assert(r.length === (await cars(F.v)).length && r.every((x) => x.vehicle_id === F.v), 'a member reads the cars of the family, and only those')
assert(/permission denied/.test(await asRole('authenticated', F.admin, 'select car_hash from public.cars')) && /permission denied/.test(await asRole('anon', null, 'select id from public.cars')), 'nobody reads the code of a car; signed out, nothing')
assert(/permission denied/.test(await asRole('authenticated', F.admin, `insert into public.cars(vehicle_id) values ('${F.v}')`)) && /permission denied/.test(await asRole('authenticated', F.admin, 'update public.cars set name = null')), 'nobody writes it')
assert(Array.isArray(await asRole('authenticated', F.admin, 'select id, car_id from public.car_devices')), 'a member reads which car a screen is in')
const grants = () => all(`select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' f, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('service_role', p.oid, 'execute') s from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any ($1) order by 1`, [NAMES])
const NAMES = ['car_connected', 'car_place_screen', 'car_device_accept', 'car_act_store', 'car_guest_store', 'car_poll_orders', 'request_car_pairing', 'claim_car_pairing', 'create_car_order', 'cancel_car_order', 'set_car_guest_mode', 'cancel_car_guest_request', 'vehicle_first_car', 'car_guest_forget_unlinked']
const got = await grants(); const may = (k) => got.filter((x) => x[k]).map((x) => x.f.split('(')[0]).join()
assert(got.length === NAMES.length, 'one definition of each function')
assert(may('a') === 'request_car_pairing', 'signed out: only the pairing code, as before')
assert(may('u') === 'cancel_car_guest_request,cancel_car_order,claim_car_pairing,create_car_order,request_car_pairing,set_car_guest_mode', 'signed in: the calls of the site')
assert(['car_connected', 'car_place_screen', 'car_device_accept', 'car_act_store', 'car_guest_store'].every((f) => !got.find((x) => x.f.startsWith(f + '(')).s), 'the internal ones: nobody, not even the service role')

// 8. deleting a family ------------------------------------------------------------------------------------------------------------------------------------------
const Z = await person(), zv = await familyOf(Z); await link(Z, hash()); await order(Z)
await db.query('delete from public.vehicles where id = $1', [zv])
assert((await n('select count(*) n from public.cars where vehicle_id = $1', [zv])) + (await n('select count(*) n from public.car_devices where vehicle_id = $1', [zv])) === 0, 'a family with a screen and an order is deleted with its car')
const creator = await person(); const cv = await familyOf(creator); await db.query('delete from auth.users where id = $1', [creator])
assert((await n('select count(*) n from public.cars where vehicle_id = $1 and created_by is not null', [cv])) === 0, 'a deleted person leaves no trace in the car')

// 9. the way back ------------------------------------------------------------------------------------------------------------------------------------------------
await relax()
for (const p of [PA, PB]) { await pollGuest((await q('select id from public.car_devices where car_id = $1 and revoked_at is null limit 1', [p])).id); if (!(await by(P.admin, 'set_car_guest_mode', { p_on: false, p_car: p })).ok) throw new Error('guest') }
const spec = fs.readFileSync(new URL('../../specs/several-cars-per-family.md', import.meta.url), 'utf8').replace(/\r/g, '')
const back = /<!-- way back S1 -->\s*```sql\n([\s\S]*?)```/.exec(spec)[1].replace(/^-- @run (\S+) (\w+)$/gm, (_, f, fn) => {
  const m = new RegExp(`create (or replace )?function public\\.${fn}\\([\\s\\S]*?\\$\\$;`).exec(read(f)); if (!m) throw new Error(`${f}: ${fn}`); return m[0]
})
const shape = async () => JSON.stringify([
  await all(`select table_name t, column_name c, is_nullable from information_schema.columns where table_schema = 'public' order by 1, 2`),
  await all(`select p.proname f, pg_get_function_identity_arguments(p.oid) a, md5(replace(p.prosrc, chr(13), '')) b from pg_proc p where p.pronamespace = 'public'::regnamespace order by 1, 2`),
  await all(`select indexdef from pg_indexes where schemaname = 'public' order by 1`), await all(`select conname, pg_get_constraintdef(oid) d from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`),
  await all(`select tgname, tgrelid::regclass::text t from pg_trigger where not tgisinternal order by 1, 2`),
])
const withIt = await shape(), grantsWith = JSON.stringify(got)
const licensesThen = await licensesNow(); await db.exec(back)
assert((await licensesNow()) === licensesThen, 'the way back moves no license and changes no code of a screen')
const plain = new PGlite({ extensions: { unaccent, pgcrypto } })
await plain.exec(`create role anon; create role authenticated; create role service_role; create role supabase_auth_admin; create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$; create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
for (const f of files) await plain.exec(read(f))
const swap = db.query; const here = [await shape(), JSON.stringify(await grants())]
db.query = plain.query.bind(plain); const before = [await shape(), JSON.stringify(await grants())]; db.query = swap
assert(here[0] === before[0], 'the way back leaves the tables, functions, indexes and triggers of 0150'); assert(here[1] === before[1], 'and their privileges')
o1 = await order(P.admin); assert(o1.ok && ids(await poll(p1)).join() === o1.id, 'and the calls work as before 0151')
await db.exec(read(MINE))
assert((await shape()) === withIt && JSON.stringify(await grants()) === grantsWith, '0151 applies again, to the same result')
assert((await cars(F.v)).length >= 2 && (await n('select count(*) n from public.car_devices d join public.cars c on c.id = d.car_id where d.revoked_at is null and d.act_car_hash is not null and d.act_car_hash is distinct from c.car_hash')) === 0, 'and finds the cars again by their codes')

console.log(process.exitCode ? 'FAILED' : 'all checks passed')
