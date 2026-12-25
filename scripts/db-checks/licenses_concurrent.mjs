// Two calls at the same moment on the licenses (0145, specs/licenses.md, issue #267): PGlite has one connection, so this check needs a real,
// EMPTY, LOCAL Postgres 17 and the `pg` package. It applies every migration there and then races, round after round: one license and two cars,
// two accounts and one car (free, waiting, taken), a renewal against unlinking, a confirmation against linking again, a claim against the old
// screen, a suspension against leaving the license, a deletion against a link, and the conversion against today's codes. It fails on one
// license on two cars, two licenses in use on one car, an end day lost, or any deadlock. Never point it at a real project: it refuses any
// host but this computer.
//   npm install --no-save pg       (or: PG_MODULE=<path to pg/lib/index.js>)
//   PGURL=postgres://postgres:x@localhost:5433/empty node scripts/db-checks/licenses_concurrent.mjs
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
const url = new URL(process.env.PGURL ?? '')
if (!['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('only a database on this computer')
const pg = (await import(process.env.PG_MODULE ? pathToFileURL(process.env.PG_MODULE).href : 'pg')).default
const ROUNDS = Number(process.env.ROUNDS ?? 60)
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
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
for (const f of fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_')).sort()) await db.query(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
console.log('migrations applied')

const problems = new Map(), outcomes = new Map()
const add = (map, what) => map.set(what, (map.get(what) ?? 0) + 1)
const bad = (what) => add(problems, what)
/** One call in its own transaction on connection i. */
const call = async (i, fn, ...args) => {
  const c = clients[i]
  try { return (await c.query(`select public.${fn}(${args.map((_, j) => `$${j + 1}`).join(', ')}) r`, args)).rows[0].r } catch (e) { bad(`${fn}: ${e.code} ${e.message}`); return { error: 'raised' } }
}
const q = async (sql, params) => (await db.query(sql, params)).rows
const hash = () => crypto.randomBytes(10)
const person = async () => { const u = (await q('insert into auth.users(email) values ($1) returning id', [crypto.randomUUID() + '@example.invalid']))[0].id; return { u, v: (await q('select vehicle_id v from public.vehicle_members where user_id = $1', [u]))[0].v } }
const grant = async (p) => (await q('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [p.u]))[0].id
const linked = async () => { const p = await person(), h = hash(), id = await grant(p); await call(0, 'license_link', p.u, p.v, h); await call(0, 'license_renew', p.v, h); return { ...p, h, id } }
const row = async (id) => (await q('select *, public.license_state(l) now from public.licenses l where id = $1', [id]))[0]
const oks = (...r) => r.filter((x) => x?.ok).length
const TODAY = (await q('select public.license_today() d'))[0].d

// 0. the conversion, twice at once, while codes are given (nothing was used yet)
const old = []
for (let i = 0; i < 5; i++) { const p = await person(); await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), 3)', [p.u]); old.push(p) }
for (let i = 0; i < 20; i++) {
  await Promise.all([call(0, 'licenses_convert'), call(1, 'licenses_convert'), call(2, 'installer_activation_record', old[i % 5].u, hash().toString('hex'), 1, TODAY, TODAY + 14, 'abcdef01'), call(3, 'account_delete_prepare', old[(i + 1) % 5].u)])
}
await call(0, 'licenses_convert')
if ((await q(`select 1 from public.licenses l group by holder having count(*) <> 3`)).length || (await q('select count(*)::int n from public.licenses where holder is not null'))[0].n !== 15) bad('converted at once: not three licenses for each account')

for (let round = 0; round < ROUNDS; round++) {
  // one license, two cars
  let p = await person(), id = await grant(p); const [h1, h2] = [hash(), hash()]
  let [a, b] = await Promise.all([call(1, 'license_link', p.u, p.v, h1), call(2, 'license_activate', p.u, h2)])
  if (oks(a, b) !== 1) bad(`one license, two cars: ${oks(a, b)} have it`)
  // two licenses, two cars: both get one
  p = await person(); await grant(p); await grant(p); [a, b] = await Promise.all([call(1, 'license_link', p.u, p.v, hash()), call(2, 'license_link', p.u, p.v, hash())])
  if (oks(a, b) !== 2) bad('two licenses, two cars: not both')
  // two accounts, one car without a license
  let x = await person(), y = await person(); await grant(x); await grant(y); let h = hash();
  [a, b] = await Promise.all([call(1, 'license_link', x.u, x.v, h), call(2, 'license_link', y.u, y.v, h)])
  if (oks(a, b) !== 1 || ![a.error, b.error].includes('claim')) bad(`two accounts, one car: ${JSON.stringify([a, b])}`)
  // two accounts, one waiting license
  p = await linked(); await call(0, 'license_unlink', p.v, p.h, 'leave', null); x = await person(); y = await person();
  [a, b] = await Promise.all([call(1, 'license_link', x.u, x.v, p.h), call(2, 'license_link', y.u, y.v, p.h)])
  if (oks(a, b) !== 1) bad('two accounts, one waiting license: not one')
  // two cars whose holders link each other's car: the locks are taken in one order
  x = await linked(); y = await linked(); await Promise.all([call(1, 'license_link', x.u, x.v, y.h), call(2, 'license_link', y.u, y.v, x.h)])

  // a renewal against unlinking: never free before the end the renewal wrote
  p = await linked(); await q('update public.licenses set issue_day = issue_day - 20, expiry_day = expiry_day - 20 where id = $1', [p.id]);
  [a, b] = await Promise.all([call(1, 'license_renew', p.v, p.h), call(2, 'license_unlink', p.v, p.h, 'take', null)])
  let l = await row(p.id); add(outcomes, a.ok ? 'renewed, then taken' : 'taken, then not renewed')
  if (l.state !== 'leaving' || l.expiry_day !== (a.ok ? a.expiry_day : TODAY + 10)) bad('a renewal against unlinking: the end day was lost');
  // the car confirms while the holder links it again, and while the license is asked for another car
  [a, b] = await Promise.all([call(1, 'license_confirm', p.id, p.h), call(2, 'license_link', p.u, p.v, p.h), call(3, 'license_link', p.u, p.v, h1)])
  l = await row(p.id); if (l.state !== 'in_use' && l.state !== 'free') bad('a confirmation against linking: ' + l.state)

  // the holder answers while the old screen calls and the other account unlinks
  p = await linked(); x = await person(); await call(0, 'license_link', x.u, x.v, p.h)
  await Promise.all([call(1, 'license_claim_answer', p.id, p.u, 'leave'), call(2, 'license_renew', p.v, p.h), call(3, 'license_unlink', x.v, p.h, 'leave', null)])
  l = await row(p.id); if (l.claim_at !== null || !['in_use', 'waiting'].includes(l.state)) bad('a claim left open')
  // a suspension against leaving the license on the car
  p = await linked(); [a, b] = await Promise.all([call(1, 'license_suspend_account', p.u, true, null), call(2, 'license_unlink', p.v, p.h, 'leave', null)])
  l = await row(p.id); add(outcomes, a === 1 ? 'suspended, then not left' : 'left, then not suspended')
  if ((a === 1) === Boolean(b.ok) || (l.suspended_at !== null) !== (a === 1)) bad('suspended and left at once')
  // the account is deleted while another one links the car
  p = await linked(); x = await person(); await Promise.all([call(1, 'account_delete_prepare', p.u), call(2, 'license_link', x.u, x.v, p.h)])
  l = await row(p.id); if (l.state === 'in_use' ? l.holder !== x.u : l.state !== 'waiting') bad('deleted and linked at once: ' + l.state)

  if ((await q(`select 1 from public.licenses where state in ('in_use', 'waiting') group by car_hash having count(*) > 1`)).length) bad('two licenses in use on one car')
}
for (const [what, times] of outcomes) console.log(`     ${what}: ${times}`)
for (const [what, times] of problems) console.error('FAIL', what, `(${times} times)`)
console.log(problems.size ? 'FAILED' : `all checks passed (${ROUNDS} rounds)`)
await Promise.all(clients.map((c) => c.end()))
process.exitCode = problems.size ? 1 : 0
