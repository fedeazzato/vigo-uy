// Two calls at the same moment on the confirmation of a new PIN (0150, issue #272, specs/car-pin-confirm.md): PGlite has one connection, so this
// check needs a real, EMPTY, LOCAL Postgres 17 and the `pg` package. It applies every migration there and then races, round after round: accept
// and refuse, two people who accept, accept while it ends, accept while the screen asks again, two requests, the same call twice, and unlinking the
// screen while a person accepts and while it asks. It fails on two answers to one request, an answer that reaches another request or an unlinked
// screen, two open codes for one screen, or any error of the database (a deadlock). Never point it at a real project: it refuses any host but this
// computer.
//   npm install --no-save pg       (or: PG_MODULE=<path to pg/lib/index.js>)
//   PGURL=postgres://postgres:x@localhost:5433/empty node scripts/db-checks/car_pin_concurrent.mjs
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
const url = new URL(process.env.PGURL ?? '')
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('only a database on this computer')
const pg = (await import(process.env.PG_MODULE ? pathToFileURL(process.env.PG_MODULE).href : 'pg')).default
const ROUNDS = Number(process.env.ROUNDS ?? 100)
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
const clients = await Promise.all(Array.from({ length: 4 }, async () => { const c = new pg.Client({ connectionString: url.href }); await c.connect(); return c }))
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
for (const f of files) await db.query(fs.readFileSync(f, 'utf8'))
console.log('migrations applied')

const problems = new Map(), outcomes = new Map()
const add = (map, what) => map.set(what, (map.get(what) ?? 0) + 1)
const bad = (what) => add(problems, what)
const q = async (sql, params) => (await db.query(sql, params)).rows
/** One call in its own transaction on connection i, as a person or as the function (nobody). */
const call = async (i, p, fn, ...args) => {
  const c = clients[i]
  await c.query("select set_config('request.uid', $1, false)", [p?.u ?? ''])
  try { return (await c.query(`select public.${fn}(${args.map((_, j) => `$${j + 1}`).join(', ')}) r`, args)).rows[0].r } catch (e) { bad(`${fn}: ${e.code} ${e.message}`); return { error: 'raised' } }
}
const person = async () => { const u = (await q('insert into auth.users(email) values ($1) returning id', [crypto.randomUUID() + '@example.invalid']))[0].id; return { u, v: (await q('select vehicle_id v from public.vehicle_members where user_id = $1', [u]))[0].v } }
const perCar = (await q(`select 1 from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).length > 0   // 0144
let ts = Date.now() - 250000
const nonce = () => crypto.randomBytes(16).toString('hex')
/** A family of two with control, and a linked screen. */
const setUp = async () => {
  const a = await person(), b = await person()
  await q("update public.vehicle_members set vehicle_id = $1, car_role = 'control' where user_id = $2", [a.v, b.u])
  const h = crypto.randomBytes(10), car = perCar ? (await q('insert into public.cars(vehicle_id, car_hash) values ($1, $2) returning id', [a.v, h]))[0].id : null
  const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
  const s = (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, created_by${perCar ? ', car_id' : ''}) values ($1, $2, 'Vigo', $3, $4${perCar ? ', $5' : ''}) returning id`, [a.v, key, h, a.u, ...(perCar ? [car] : [])]))[0].id
  return { a, b, s }
}
const ask = async (i, s, n = nonce(), at = ++ts) => ({ ...(await call(i, null, 'car_pin_request', s, at, n)), n })
const poll = async (s, n) => { const r = await call(0, null, 'car_pin_poll', s, ++ts, n); return r.error ?? r.state }
const answer = (i, p, code, yes) => call(i, p, 'answer_pin_request', code, yes)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

for (let round = 0; round < ROUNDS; round++) {
  const { a, b, s } = await setUp()
  // accept and refuse at once: one of them, and the screen learns that one
  let r = await ask(0, s)
  let [x, y] = await Promise.all([answer(1, a, r.code, true), answer(2, b, r.code, false)])
  let got = await poll(s, r.n)
  add(outcomes, `accept and refuse at once: ${got}`)
  if (x.ok === y.ok || got !== (x.ok ? 'accepted' : 'refused')) bad(`accept and refuse at once: ${JSON.stringify([x, y, got])}`)

  // two who accept
  r = await ask(0, s)
  ;[x, y] = await Promise.all([answer(1, a, r.code, true), answer(2, b, r.code, true)])
  if (x.ok === y.ok || (await poll(s, r.n)) !== 'accepted') bad(`accepted twice at once: ${JSON.stringify([x, y])}`)

  // accept while it ends
  r = await ask(0, s)
  await q('update public.car_pin_requests set expires_at = clock_timestamp() + make_interval(secs => 0.004) where device_id = $1', [s])
  await wait(round % 7)
  x = await answer(1, a, r.code, true)
  got = await poll(s, r.n)
  add(outcomes, `accept while it ends: ${got}`)
  if (got !== (x.ok ? 'accepted' : 'expired')) bad(`accept while it ends: ${JSON.stringify([x, got])}`)

  // accept while the screen asks again: the new request is never answered by it
  r = await ask(0, s)
  let n
  ;[x, n] = await Promise.all([answer(1, a, r.code, true), ask(2, s)])
  got = [await poll(s, r.n), await poll(s, n.n)]
  add(outcomes, `accept while the screen asks again: ${x.ok ? 'accepted, then replaced' : 'replaced, then nothing to accept'}`)
  if (!n.code || got[0] !== 'no_request' || got[1] !== 'pending') bad(`accept while the screen asks again: ${JSON.stringify([x, n.error, got])}`)

  // two requests at once: one code is open, and it is the one of the later call
  ts += 2
  ;[x, y] = await Promise.all([ask(1, s, nonce(), ts - 1), ask(2, s, nonce(), ts)])
  const open = []
  for (const c of [x, y]) if (c.code && (await call(3, a, 'my_pin_request', c.code)).state === 'open') open.push(c)
  add(outcomes, `two requests at once: ${x.code ? 'both given, the later one is open' : 'the earlier one is late'}`)
  if (open.length !== 1 || open[0] !== y || (!x.code && x.error !== 'replay')) bad(`two requests at once: ${JSON.stringify([x, y])}`)

  // the same call twice at once
  ts += 1
  const twice = nonce()
  ;[x, y] = await Promise.all([ask(1, s, twice, ts), ask(2, s, twice, ts)])
  if ([x, y].filter((c) => c.code).length !== 1 || ![x.error, y.error].includes('replay')) bad(`the same call twice: ${JSON.stringify([x, y])}`)

  // a screen's first request ever, twice at once, while another screen's call deletes old ones
  const o = await setUp()
  await q('update public.car_pin_requests set last_ts = last_ts - 4000000 where device_id <> $1', [s])
  ts += 2
  const first = ts
  ;[x, y] = await Promise.all([ask(1, o.s, nonce(), first - 1), ask(2, o.s, nonce(), first), ask(3, s)])
  if (!y.code || (await q('select 1 from public.car_pin_requests where device_id = $1', [o.s])).length !== 1) bad(`the first request twice: ${JSON.stringify([x, y])}`)

  // the screen is unlinked while a person accepts, and while it asks: it never gets an answer afterwards
  r = await ask(0, s)
  ts += 1
  ;[x, , y] = await Promise.all([answer(1, a, r.code, true), call(2, b, 'revoke_car_device', s), call(3, null, 'car_pin_poll', s, ts, r.n)])
  add(outcomes, `unlinked while accepting: ${x.ok ? 'accepted, then unlinked' : 'unlinked, then nothing to accept'}`)
  got = await poll(s, r.n)
  if (got !== 'revoked' || !(x.ok || x.error === 'gone') || !['pending', 'accepted', 'revoked'].includes(y.state ?? y.error)) bad(`unlinked while accepting: ${JSON.stringify([x, y, got])}`)
  await ask(0, o.s)
  ;[x] = await Promise.all([ask(1, o.s), call(2, o.a, 'release_my_car', false)])
  add(outcomes, `released while it asks: ${x.code ? 'asked, then released' : 'released, then refused'}`)
  if (!(x.code || x.error === 'revoked') || (x.code && (await answer(1, o.a, x.code, true)).error !== 'gone')) bad(`released while it asks: ${JSON.stringify(x)}`)
}
for (const [what, times] of outcomes) console.log(`     ${what}: ${times}`)
for (const [what, times] of problems) console.error('FAIL', what, `(${times} times)`)
console.log(problems.size ? 'FAILED' : `all checks passed (${ROUNDS} rounds)`)
await Promise.all(clients.map((c) => c.end()))
process.exitCode = problems.size ? 1 : 0
