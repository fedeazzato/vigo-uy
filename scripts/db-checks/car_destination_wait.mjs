// Runs EVERY migration up to 0153 (a destination waits up to 15 minutes, specs/car-navigate-b2.md R1, issue #290) in an in-memory Postgres
// (PGlite) and checks both limits end to end: what create_car_order writes, and what the poll hands over just before and just after each
// limit, by the server's clock; what replaces what, and two orders handed over together; canceling a waiting destination; the refusals; the privileges; an order already waiting when
// 0153 is applied. Nothing is applied to any real project. A manual check, not part of "npm test" (the project does not depend on PGlite):
//   npm install --no-save @electric-sql/pglite     (or: PGLITE=<path to pglite/dist> node scripts/db-checks/car_destination_wait.mjs)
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
const MINE = '0153_destination_wait.sql'
const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_') && f < MINE).sort()
for (const f of files) await db.exec(read(f))
console.log(`${files.length} migrations applied (last ${files.at(-1)})`)

const same = (got, want, m) => {
  if (JSON.stringify(got) === JSON.stringify(want)) return console.log('ok  ', m)
  console.error('FAIL', m, '\n     got ', JSON.stringify(got), '\n     want', JSON.stringify(want))
  process.exitCode = 1
}
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const as = (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`)

const user = (await q(`insert into auth.users(email) values ('u1@example.invalid') returning id`)).id
const family = (await q('select vehicle_id v from public.vehicle_members where user_id = $1', [user])).v
const car = (await q('select id from public.cars where vehicle_id = $1', [family])).id
const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
const screen = (await q(`insert into public.car_devices(vehicle_id, car_id, public_key, name) values ($1, $2, $3, 'Vigo') returning id`, [family, car, key])).id

let ts = Date.now() - 200_000
const poll = async () => (await q('select public.car_poll_orders($1, $2, null) r', [screen, ++ts])).r
const order = async (kind, args = {}) => {
  await as(user)
  const r = (await q('select public.create_car_order($1, $2) r', [kind, JSON.stringify(args)])).r
  await as(null)
  return r
}
const PLACE = { lat: -34.9064, lon: -56.1999, label: 'Plaza Independencia' }
const wait = async (id) => Number((await q('select extract(epoch from expires_at - created_at) s from public.car_orders where id = $1', [id])).s)
const state = async (id) => { const o = await q('select state, result_code c from public.car_orders where id = $1', [id]); return o.state + (o.c ? '/' + o.c : '') }
/** Time passes: every order is that much older (expires_at moves with it, as it does on a real clock). */
const pass = (seconds) => db.query(`update public.car_orders set created_at = created_at - make_interval(secs => $1), expires_at = expires_at - make_interval(secs => $1)`, [seconds])
const hour = () => db.exec(`update public.car_orders set created_at = created_at - interval '2 hours'`)   // out of the rate limit's window

const before = await order('navigate', PLACE)
same(await wait(before.id), 120, 'before 0153 a destination waits 2 minutes')
await db.exec(read(MINE))
same([await wait(before.id), await state(before.id)], [120, 'queued'], 'an order already waiting keeps its time')
await hour()

const KINDS = [['windows_open_all'], ['windows_close_all'], ['ventilate'], ['charge_limit', { pct: 80 }], ['charge_stop'], ['clear_pin'], ['navigate', PLACE]]
for (const [kind, args] of KINDS) {
  const limit = kind === 'navigate' ? 900 : 120
  const late = await order(kind, args)
  same(await wait(late.id), limit, `${kind} waits ${limit / 60} minutes`)
  await pass(limit + 1)
  same((await poll()).orders, [], `${kind}: the car asks 1 s after the limit and gets nothing`)
  same(await state(late.id), 'expired/not_picked_up', `${kind}: it is expired`)
  await hour()
  const intime = await order(kind, args)
  await pass(limit - 5)
  const got = (await poll()).orders
  same(got.map((o) => [o.id, o.kind, o.expires_at - o.created_at]), [[intime.id, kind, limit * 1000]], `${kind}: the car asks 5 s before the limit and gets it`)
  same((await poll()).orders, [], `${kind}: only once`)
  await hour()
}

const first = await order('navigate', PLACE)
await pass(600)
const second = await order('navigate', { ...PLACE, label: 'Puerta de la Ciudadela' })
same([await state(first.id), await state(second.id)], ['expired/superseded', 'queued'], 'a newer destination replaces the waiting one')
same((await poll()).orders.map((o) => o.args.label), ['Puerta de la Ciudadela'], 'the car gets only the newer one')
await hour()

for (const [kind, args] of KINDS.filter(([k]) => k !== 'navigate')) {
  const place = await order('navigate', PLACE)
  await pass(60)
  const other = await order(kind, args)
  same([await state(place.id), await state(other.id)], ['queued', 'queued'], `${kind} leaves the waiting destination alone`)
  same((await poll()).orders.map((o) => o.id), [place.id, other.id], `${kind}: the car gets both in one answer, the older first`)
  await hour()
  const before2 = await order(kind, args)
  await pass(60)
  const place2 = await order('navigate', PLACE)
  same((await poll()).orders.map((o) => o.id), [before2.id, place2.id], `a new destination leaves a waiting ${kind} alone`)
  await hour()
}
const a1 = await order('navigate', PLACE), b1 = await order('windows_open_all'), a2 = await order('navigate', PLACE), b2 = await order('windows_close_all')
same([await state(a1.id), await state(b1.id), await state(a2.id), await state(b2.id)], ['expired/superseded', 'expired/superseded', 'queued', 'queued'],
  'each replaces the waiting one of its own sort: never more than two wait')
same((await poll()).orders.map((o) => o.kind), ['navigate', 'windows_close_all'], 'and the car gets those two')
await hour()
const both = [await order('navigate', PLACE), await order('windows_close_all')]
await pass(121)
same((await poll()).orders.map((o) => o.id), [both[0].id], 'after 2 minutes only the destination is left')
same(await state(both[1].id), 'expired/not_picked_up', 'and the other order is expired')
await hour()

const cancelled = await order('navigate', PLACE)
await pass(600)
await as(user)
same((await q('select public.cancel_car_order($1) r', [cancelled.id])).r, { ok: true }, 'a destination that has waited 10 minutes can be canceled')
await as(null)
same([(await poll()).orders, await state(cancelled.id)], [[], 'cancelled'], 'and the car never gets it')
await hour()

same(await order('navigate', { ...PLACE, wait: 60 }), { error: 'bad_request' }, 'nobody can ask for another time')
same(await order('navigate', { lat: 0, lon: 0, label: 'x' }), { error: 'bad_request' }, '(0, 0) is still refused')
const can = async (role) => (await q(`select has_function_privilege($1, 'public.create_car_order(text, jsonb, uuid)', 'execute') p`, [role])).p
same([await can('anon'), await can('authenticated')], [false, true], 'signed-in members only, as before')
same(Number((await q(`select count(*) n from pg_proc where proname = 'create_car_order'`)).n), 1, 'one create_car_order')
console.log(process.exitCode ? 'FAILED' : 'all checks passed')
