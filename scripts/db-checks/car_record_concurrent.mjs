// Two calls at the same moment on the car record and the per-car orders (0151, specs/several-cars-per-family.md step S1, issue #233): PGlite
// has one connection, so this check needs a real, EMPTY, LOCAL Postgres 17 and the `pg` package. It applies every migration there and then
// races, round after round: two claims, a claim and the first poll of another screen, orders for two cars with both screens polling, two
// screens of one car polling, an order and «Liberar el auto», guest mode requests. The licenses are switched on (0145 to 0149), as they are live,
// and also race: a screen that unlinks itself with a choice, a screen that reports another car, two families with the same car. It fails on an
// order in the wrong car or delivered twice, a car or a cap broken, a license on two cars, or any deadlock. Never point it at a real project: it refuses any host but this computer.
//   npm install --no-save pg       (or: PG_MODULE=<path to pg/lib/index.js>)
//   PGURL=postgres://postgres:x@localhost:5433/empty node scripts/db-checks/car_record_concurrent.mjs
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
const url = new URL(process.env.PGURL ?? '')
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('only a database on this computer')
const pg = (await import(process.env.PG_MODULE ? pathToFileURL(process.env.PG_MODULE).href : 'pg')).default
const ROUNDS = Number(process.env.ROUNDS ?? 60)
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const clients = await Promise.all(Array.from({ length: 6 }, async () => { const c = new pg.Client({ connectionString: url.href }); await c.connect(); return c }))
const db = clients[0]
if ((await db.query(`select 1 from pg_tables where schemaname not in ('pg_catalog', 'information_schema')`)).rowCount) throw new Error('the database is not empty')
await db.query(`
do $$ declare r text; begin foreach r in array array['anon', 'authenticated', 'service_role', 'supabase_auth_admin'] loop
  if not exists (select 1 from pg_roles where rolname = r) then execute 'create role ' || r; end if; end loop; end $$;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
for (const f of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_')).sort()) await db.query(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
await db.query('update public.license_settings set codes_on = true, calls_on = true')
console.log('migrations applied')

const problems = new Map()
const bad = (what) => problems.set(what, (problems.get(what) ?? 0) + 1)
/** One call in its own transaction on connection i, as `user` (null: the car). */
const call = async (i, user, fn, args) => {
  const c = clients[i], names = Object.keys(args)
  try {
    await c.query('begin'); await c.query(`select set_config('request.uid', $1, true)`, [user ?? ''])
    const r = (await c.query(`select public.${fn}(${names.map((k, j) => `${k} => $${j + 1}`).join(', ')}) r`, Object.values(args))).rows[0].r
    await c.query('commit'); return r
  } catch (e) { await c.query('rollback'); if (e.code !== 'P0001') bad(`${fn}: ${e.code} ${e.message}`); return { raised: e.message } }
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const n = async (sql, params) => Number((await one(sql, params)).n)
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } return bits ? out + ALPHA[(acc << (5 - bits)) & 31] : out }
const codeOf = (h) => b32(h) + b32(crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), h])).digest().subarray(0, 3)).slice(0, 4)
const hash = () => crypto.randomBytes(10)
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
/** A family whose administrator holds a license for each of three cars. */
const family = async () => { const u = (await one('insert into auth.users(email) values ($1) returning id', [crypto.randomUUID() + '@example.invalid'])).id; await db.query('insert into public.licenses(holder, tag) select $1, public.license_new_tag() from generate_series(1, 3)', [u]); return { u, v: (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v } }
const request = async (h) => { await db.query(`update public.car_pairing_requests set created_at = created_at - interval '2 hours'`); return (await call(0, null, 'request_car_pairing', { p_public_key: key(), p_act: h ? codeOf(h) : null })).code }
const claim = (i, f, code) => call(i, f.u, 'claim_car_pairing', { p_code: code })
const link = async (f, h) => { const r = await claim(0, f, await request(h)); if (!r.device_id) throw new Error(JSON.stringify(r)); return r.device_id }
let ts = Date.now() - 250000
const poll = (i, d, extra = {}) => call(i, null, 'car_poll_orders', { p_device_id: d, p_ts: (ts = Math.max(ts + 1, Date.now() - 250000)), p_live: null, ...extra })
const order = (i, f, car = null) => call(i, f.u, 'create_car_order', { p_kind: 'ventilate', p_args: {}, p_car: car })
const carOf = async (d) => (await one('select car_id c from public.car_devices where id = $1', [d])).c
const linkedCars = (f) => n('select count(distinct car_id) n from public.car_devices where vehicle_id = $1 and revoked_at is null', [f.v])

const licenseCall = (i, d, h, choice = null) => call(i, null, 'car_license_call', { p_device_id: d, p_ts: Date.now(), p_car: codeOf(h), p_choice: choice })
const act = (h) => ({ p_act: { req: codeOf(h) } })

for (let round = 0; round < ROUNDS; round++) {
  // two claims of two cars, the family's car still without a code: one takes it, the other is a new car
  const f = await family(), c1 = await request(hash()), c2 = await request(hash())
  const [a, b] = await Promise.all([claim(1, f, c1), claim(2, f, c2)])
  if (!a.device_id || !b.device_id || (await carOf(a.device_id)) === (await carOf(b.device_id)) || (await n('select count(*) n from public.cars where vehicle_id = $1', [f.v])) !== 2) bad('two claims: not two cars')
  // the same code claimed twice: one screen
  const again = await request(hash()), twice = await Promise.all([claim(1, f, again), claim(2, f, again)])
  if (twice.filter((x) => x?.device_id).length !== 1) bad('one code: not one screen')
  // at three cars: two more at once are both refused
  const over = [await request(hash()), await request(hash())]; await Promise.all(over.map((c, i) => claim(1 + i, f, c)))
  if ((await linkedCars(f)) !== 3) bad('the cap of cars was passed')

  // a claim with a code and the first poll that reports the same code, on the car that has none yet
  const g = await family(), g1 = await link(g, null), h = hash(), gc = await request(h)
  const [gp] = await Promise.all([poll(1, g1, { p_act: { req: codeOf(h) } }), claim(2, g, gc)])
  if (!gp.ok && gp.error !== 'revoked') bad('the poll was refused: ' + JSON.stringify(gp))
  if ((await n('select count(*) n from public.cars where vehicle_id = $1 and car_hash = $2', [g.v, h])) !== 1) bad('one code: not one car')

  // orders for two cars while both screens ask
  const A = await carOf(a.device_id), B = await carOf(b.device_id)
  const [oa, ob, , , pa, pb] = [...(await Promise.all([order(0, f, A), order(1, f, B), poll(2, a.device_id), poll(3, b.device_id)])), await poll(2, a.device_id), await poll(3, b.device_id)]
  if (!oa.ok || !ob.ok || !pa.ok || !pb.ok) bad('an order or a poll failed')
  if (await n('select count(*) n from public.car_orders o join public.car_devices d on d.id = o.device_id where o.vehicle_id = $1 and o.car_id <> d.car_id', [f.v])) bad('an order in the wrong car')
  if ((await n(`select count(*) n from public.car_orders where vehicle_id = $1 and state = 'taken'`, [f.v])) !== 2) bad('an order was lost')

  // two orders for one car at once, then its two screens ask at once: one is replaced, the other is delivered once
  const o = await family(), H = hash(), s1 = await link(o, H), s2 = await link(o, null)
  await Promise.all([order(1, o), order(2, o)])
  const got = (await Promise.all([poll(1, s1), poll(2, s2)])).flatMap((x) => x.orders ?? [])
  if (got.length !== 1) bad(`one car, two screens: delivered ${got.length} times`)

  // an order while the family lets the car go: nothing stays waiting
  await Promise.all([order(1, o), call(2, o.u, 'release_my_car', { p_delete_data: false }), poll(3, s1), order(4, o)])
  if (await n(`select count(*) n from public.car_orders where vehicle_id = $1 and state = 'queued'`, [o.v])) bad('an order waits after the release')

  // guest mode: two requests per car at once leave one waiting per car, and each screen gets its own
  const guest = { p_guest: { state: 'off', since: null, last_id: null, last_code: null } }
  await poll(1, a.device_id, guest)
  await Promise.all([A, A, B, B].map((car, i) => call(1 + i, f.u, 'set_car_guest_mode', { p_on: i % 2 === 0, p_car: car })))
  const [ga, gb] = await Promise.all([poll(1, a.device_id, guest), poll(2, b.device_id, guest)])
  const waiting = (await db.query(`select id, car_id from public.car_guest_requests where vehicle_id = $1 and state = 'pending'`, [f.v])).rows
  if (waiting.length !== 2 || waiting.find((x) => x.car_id === A)?.id !== ga.guest?.id || waiting.find((x) => x.car_id === B)?.id !== gb.guest?.id) bad('guest mode requests crossed')

  // a screen that reports its car for the first time while a reinstall of the same car is connected, each a little before or after the other
  const j = await family(), j1 = await link(j, null), hj = hash(), jc = await request(hj)
  const later = async (ms, run) => { await new Promise((go) => setTimeout(go, ms)); return run() }
  await Promise.all([later(round % 5, () => poll(1, j1, act(hj))), later((round >> 2) % 5, () => claim(2, j, jc)), poll(3, a.device_id)])
  if ((await n('select count(*) n from public.cars where vehicle_id = $1', [j.v])) !== 1) bad('the same car, reported and connected at once: not one car')

  // a screen that says it is on another car while the first one is connected again: an order for one never reaches the other
  const k = await family(), ha = hash(), hb = hash(), k1 = await link(k, ha), kc = await request(ha)
  const [, k2] = await Promise.all([poll(1, k1, act(hb)), claim(2, k, kc)])
  const kept = await n('select count(*) n from public.car_devices where id = $1 and revoked_at is null', [k1])
  if (kept && k2.device_id && (await carOf(k1)) === (await carOf(k2.device_id))) bad('two cars in one record')

  // a car unlinks itself with a choice while it is asked for something, connected again, and connected by another family
  const m = await family(), w = await family(), hm = hash(), m1 = await link(m, hm); await poll(1, m1, { p_guest: { state: 'off', since: null, last_id: null, last_code: null } })
  const mc = await request(hm), wc = await request(hm)
  await Promise.all([licenseCall(1, m1, hm, round % 2 ? 'take' : 'leave'), order(2, m), claim(3, m, mc), claim(4, w, wc), call(5, m.u, 'set_car_guest_mode', { p_on: true })])
  if ((await n(`select count(*) n from public.licenses where car_hash = $1 and state in ('in_use', 'waiting')`, [hm])) > 1) bad('a car with two licenses')
  if (await n(`select count(*) n from public.car_guest_requests r where r.vehicle_id = $1 and r.state = 'pending' and not exists (select 1 from public.car_devices d where d.car_id = r.car_id and d.revoked_at is null)`, [m.v])) bad('a guest mode request waits for a car that left')

  // everything at once on one family: only deadlocks matter here
  const last = await request(H)
  await Promise.all([claim(1, f, last), poll(2, a.device_id, { p_act: { req: codeOf(hash()) } }), order(3, f, B), call(4, f.u, 'release_my_car', { p_delete_data: false }), poll(5, b.device_id, guest)])
}
for (const [what, times] of problems) console.error('FAIL', what, `(${times} times)`)
console.log(problems.size ? 'FAILED' : `all checks passed (${ROUNDS} rounds)`)
await Promise.all(clients.map((c) => c.end()))
process.exitCode = problems.size ? 1 : 0
