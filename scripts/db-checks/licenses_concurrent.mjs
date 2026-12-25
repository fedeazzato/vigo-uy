// Two calls at the same moment on the licenses (0145, specs/licenses.md, issue #267): PGlite has one connection, so this check needs a real,
// EMPTY, LOCAL Postgres 17 and the `pg` package. It applies every migration there and then races, round after round: one license and two cars,
// two accounts and one car (free, waiting, taken), a renewal against unlinking, a confirmation against linking again, a claim against the old
// screen, a suspension against leaving the license, a deletion against a link, and the conversion against today's codes. It fails on one
// license on two cars, two licenses in use on one car, an end day lost, or any deadlock. Then the same with the renewal call of the car (0146,
// issue #268): the same request twice, the call against unlinking, a confirmation against linking again, and calls that wipe each other's old
// times. And with installation codes (0147, issue #269): the switch against codes being given, two activations for the last license, the same car
// twice, and an account deleted while it asks for a code. And with the paths that link and unlink a car (0148, issue #270): two accounts with the
// same car, linking against the car's call, a choice sent twice, a choice against «Liberar el auto», unlinking against a renewal, and a license
// left on its car while it is used on another. And with moderators (0149, issue #271): two of them with the same license or the same car, and
// each action against the car's call, the holder's answer, a choice sent by the car and a code being asked for. Never point it at a real
// project: it refuses any host but this computer.
//   npm install --no-save pg       (or: PG_MODULE=<path to pg/lib/index.js>)
//   PGURL=postgres://postgres:x@localhost:5433/empty node scripts/db-checks/licenses_concurrent.mjs
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { requestCodeOf } from '../../supabase/functions/_shared/installerActivation.ts'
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
/** A statement on connection i. */
const q2 = async (i, sql, params) => { try { await clients[i].query(sql, params) } catch (e) { bad(`${sql}: ${e.code} ${e.message}`) } }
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

// 0b. the switch, twice at once, while codes are given: no car is left without its license, whichever comes first
const listed = async (max = 1) => { const p = await person(); await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), $2)', [p.u, max]); return p }
const begin = (i, p, h) => call(i, 'installer_activation_begin', p.u, h.toString('hex'), null)
const code = async (i, p, h) => { const a = await begin(i, p, h); return a.ok ? call(i, 'installer_activation_record', p.u, h.toString('hex'), 1, TODAY, a.expiry_day ?? TODAY + a.validity_days, 'abcdef01') : a }
for (let i = 0; i < 20; i++) {
  await q('truncate public.licenses, public.license_events'); await q('update public.license_settings set codes_on = false, codes_day = null')
  const p = await listed(), x = await listed(), h = hash(), h2 = hash(); await code(0, x, h2)
  // the switch starts a little later each round, so it falls before, between and after the two steps
  const later = async (c) => { await new Promise((r) => setTimeout(r, i / 2)); return call(c, 'license_codes_start') }
  const [first, second, a, b] = await Promise.all([later(0), later(1), code(2, p, h), code(3, x, h2)])
  if ([first, second].filter((n) => n === null).length !== 1) bad('the switch twice at once: not one of them')
  for (const [what, got, car] of [['a new car', a, h], ['a car it had', b, h2]]) {
    const on = (await q("select 1 from public.licenses where car_hash = $1 and state = 'in_use'", [car])).length
    add(outcomes, `the switch and ${what}: ${got.ok ? 'a code' : 'ask again'}`); if (got.ok && on !== 1) bad(`the switch and ${what}: a code without a license`)
  }
}

await q('update public.license_settings set calls_on = true')
const perCar = (await q(`select 1 from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).length > 0   // 0144
/** A linked screen of the family on the car, and its call. */
const screen = async (p) => {
  const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
  p.code = await requestCodeOf(p.h)
  const car = perCar ? (await q('insert into public.cars(vehicle_id, car_hash) values ($1, $2) returning id', [p.v, p.h]))[0].id : null
  return (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, created_by${perCar ? ', car_id' : ''}) values ($1, $2, 'Vigo', $3, $4${perCar ? ', $5' : ''}) returning id`, [p.v, key, p.h, p.u, ...(perCar ? [car] : [])]))[0].id
}
const carCall = (i, s, p, ack = null, ts = Date.now()) => call(i, 'car_license_call', s, ts, p.code, ack, null)


/** A function called on connection i by somebody who is signed in. */
const as = async (i, p, fn, ...args) => {
  await clients[i].query("select set_config('request.uid', $1, false)", [p.u])
  const r = await call(i, fn, ...args)
  await clients[i].query("select set_config('request.uid', '', false)")
  return r
}
const pairing = async (h, first = true) => { const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='; if (first) await q('delete from public.car_pairing_requests'); return (await call(0, 'request_car_pairing', key, 'Vigo', await requestCodeOf(h))).code }
/** Linked with a pairing code, as a person does; the license goes on the car by itself. */
const paired = async () => { const p = await person(); p.h = hash(); p.id = await grant(p); p.code = await requestCodeOf(p.h); p.s = (await as(0, p, 'claim_car_pairing', await pairing(p.h), null)).device_id; await carCall(0, p.s, p); return p }
const choose = (i, p, what) => call(i, 'car_license_call', p.s, Date.now() + i, p.code, null, what)
const mods = [await person(), await person()]; for (const m of mods) await q('update public.profiles set is_moderator = true where id = $1', [m.u])
/** Moderator m acts on connection i: 'ok', or the sentence that refuses. Anything the database itself raises is a problem. */
const moderate = async (i, m, fn, ...args) => {
  await clients[i].query("select set_config('request.uid', $1, false)", [mods[m].u])
  let answer = 'ok'
  try { await clients[i].query(`select public.${fn}(${args.map((_, j) => `$${j + 1}`).join(', ')})`, args) } catch (e) { answer = e.message; if (e.code !== 'P0001') bad(`${fn}: ${e.code} ${e.message}`) }
  await clients[i].query("select set_config('request.uid', '', false)")
  return answer
}
const told = async (p) => (await q('select kind from public.notifications where user_id = $1 order by kind', [p.u])).map((n) => n.kind)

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
  l = await row(p.id); add(outcomes, a === 1 ? 'suspended, then taken back to its holder' : 'left, then not suspended')
  if (!b.ok || l.state !== (a === 1 ? 'leaving' : 'waiting') || (l.suspended_at !== null) !== (a === 1)) bad('suspended and left at once')
  // the account is deleted while another one links the car
  p = await linked(); x = await person(); await Promise.all([q2(1, 'delete from auth.users where id = $1', [p.u]), call(2, 'license_link', x.u, x.v, p.h)])
  l = await row(p.id); if (l.state === 'in_use' ? l.holder !== x.u : l.state !== 'waiting') bad('deleted and linked at once: ' + l.state)

  // two activations at once for the last license, and the same car twice
  p = await listed(); id = await grant(p); const [h3, h4] = [hash(), hash()];
  [a, b] = await Promise.all([begin(1, p, h3), begin(2, p, h4)])
  if (oks(a, b) !== 1 || ![a.error, b.error].includes('no_license')) bad(`two activations, one license: ${JSON.stringify([a, b])}`)
  const had = a.ok ? h3 : h4; [a, b] = await Promise.all([code(1, p, had), code(2, p, had)])
  if (oks(a, b) !== 2 || (await row(id)).car_hash.compare(had) !== 0 || a.cars_used !== 1) bad(`the same car twice at once: ${JSON.stringify([a, b])}`)
  // the account is deleted while it asks for a code: one of the two may be refused by the database, and then it did nothing
  p = await listed(); id = await grant(p); h = hash()
  const both = await Promise.allSettled([clients[1].query('delete from auth.users where id = $1', [p.u]), clients[2].query('select public.installer_activation_begin($1, $2, null) r', [p.u, h.toString('hex')])])
  for (const e of both.filter((o) => o.status === 'rejected')) if (e.reason.code !== '40P01' && e.reason.code !== '23503') bad(`deleted while asking: ${e.reason.code} ${e.reason.message}`)
  const gone = both[0].status === 'fulfilled', asked = both[1].status === 'fulfilled' && both[1].value.rows[0].r.ok; l = await row(id)
  add(outcomes, `deleted while asking: ${gone ? 'deleted' : 'not deleted'}, ${asked ? 'a license was put on the car' : 'no license was used'}`)
  if (gone ? (asked ? l?.state !== 'waiting' : l !== undefined) : l?.holder !== p.u || (l.state === 'in_use') !== asked) bad(`deleted while asking: ${JSON.stringify([gone, asked, l])}`)

  // the same request of the car twice at once
  p = await linked(); let s = await screen(p); const ts = Date.now();
  [a, b] = await Promise.all([carCall(1, s, p, null, ts), carCall(2, s, p, null, ts)])
  if ([a.license, b.license].filter((x) => x === 'active').length !== 1 || ![a.error, b.error].includes('replay')) bad(`the same request twice: ${JSON.stringify([a, b])}`)
  // the call against unlinking the license, while another car's call wipes old times and calls itself
  await q('update public.licenses set issue_day = issue_day - 20, expiry_day = expiry_day - 20 where id = $1', [p.id]); y = await linked(); const s2 = await screen(y)
  await carCall(0, s2, y); await q('update public.car_devices set license_ts = license_ts - 4000000 where id = any($1)', [[s, s2]]);
  [a, b] = await Promise.all([carCall(1, s, p), call(2, 'license_unlink', p.v, p.h, 'take', null), carCall(3, s2, y)])
  l = await row(p.id); add(outcomes, a.license === 'active' ? 'the car renewed, then taken' : 'taken, then the car got the notice')
  if (l.state !== 'leaving' || l.expiry_day !== (a.license === 'active' ? a.expiry_day : TODAY + 10) || !['active', 'deactivated'].includes(a.license)) bad(`the car's call against unlinking: ${JSON.stringify(a)}`)
  // the car confirms its notice while the holder links it again
  a = await carCall(0, s, p); const nonce = crypto.randomBytes(16).toString('hex'); await call(0, 'car_license_notice', s, a.id, a.event, nonce);
  [a, b] = await Promise.all([carCall(1, s, p, nonce), call(2, 'license_link', p.u, p.v, p.h)])
  l = await row(p.id); add(outcomes, a.license === 'active' ? 'linked again, then a late confirmation' : 'confirmed, then linked again')
  if (!b.ok || l.state !== 'in_use') bad(`the car's confirmation against linking: ${JSON.stringify([a, b, l.state])}`)

  // the same car typed in by two accounts at once: one has it; the other links too, and the holder is asked once
  x = await person(); y = await person(); await grant(x); await grant(y); h = hash(); const k1 = await pairing(h), k2 = await pairing(h, false);
  [a, b] = await Promise.all([as(1, x, 'claim_car_pairing', k1, null), as(2, y, 'claim_car_pairing', k2, null)])
  l = (await q("select * from public.licenses where car_hash = $1 and state = 'in_use'", [h]))[0]
  if (!a?.device_id || !b?.device_id || !l?.claim_at) bad(`one car typed in twice at once: ${JSON.stringify([a, b, l?.claim_at])}`)
  if (JSON.stringify((await told(l.holder === x.u ? x : y))) !== '["license_claim"]' || (await told(l.holder === x.u ? y : x)).length) bad('one car typed in twice at once: not one question to the holder')
  // the holder answers while the other account calls and links again
  const [mine, its] = l.holder === x.u ? [x, y] : [y, x]; its.s = its === x ? a.device_id : b.device_id; its.code = await requestCodeOf(h); const c3 = await pairing(h)
  await Promise.all([as(1, mine, 'answer_license_claim', l.id, 'leave'), choose(2, its, null), as(3, its, 'claim_car_pairing', c3, null)])
  l = await row(l.id); if (l.state !== 'in_use' || l.holder !== its.u) bad('left to the other account while it links again: ' + l.state)
  // the same screen linked again while the old one calls
  p = await paired(); const c4 = await pairing(p.h); await Promise.all([as(1, p, 'claim_car_pairing', c4, null), carCall(2, p.s, p)])
  l = await row(p.id); if (l.state !== 'in_use' || l.holder !== p.u) bad('a new screen of the same car against the old one: ' + l.state)
  // a choice sent twice at once, and against another choice
  for (const [one, two] of [['take', 'take'], ['leave', 'leave'], ['take', 'leave']]) {
    p = await paired(); [a, b] = await Promise.all([choose(1, p, one), choose(2, p, two)]); l = await row(p.id)
    const want = l.state === 'leaving' ? 'deactivated' : 'waiting', got = [a, b].filter((n) => n.error !== 'replay')
    add(outcomes, `a choice twice at once (${one}, ${two}): ${l.state}`)
    if (!['leaving', 'waiting'].includes(l.state) || got.some((n) => n.license !== want) || (await told(p)).filter((n) => n === 'car_disconnected').length !== 1) bad(`a choice twice at once: ${JSON.stringify([a, b, l.state])}`)
  }
  // the choice of the car against the one of the site
  p = await paired(); [a, b] = await Promise.all([choose(1, p, 'take'), as(2, p, 'release_my_car_with_license', false, 'leave')]); l = await row(p.id)
  add(outcomes, `«Me llevo» in the car, «La dejo» on the site: ${l.state}`); if (!['leaving', 'waiting'].includes(l.state) || !b.ok) bad(`two choices at once: ${JSON.stringify([a, b, l.state])}`)
  // disconnecting on the site against a renewal, and two who release at once
  p = await paired(); await q('update public.licenses set issue_day = issue_day - 20, expiry_day = expiry_day - 20 where id = $1', [p.id]);
  [a, b] = await Promise.all([carCall(1, p.s, p, null, Date.now() + 5), as(2, p, 'revoke_car_device', p.s), as(3, p, 'release_my_car', false)]); l = await row(p.id)
  if (l.state !== 'leaving' || l.expiry_day !== (a.license === 'active' ? a.expiry_day : TODAY + 10)) bad(`disconnected against a renewal: ${JSON.stringify([a, l.state, l.expiry_day - TODAY])}`)
  // left on its car while the holder links another
  const c5 = await pairing(hash()); [a, b] = await Promise.all([as(1, p, 'leave_license_on_car', p.id), as(2, p, 'claim_car_pairing', c5, null), call(3, 'license_confirm', p.id, p.h)]); l = await row(p.id)
  add(outcomes, `left on its car while another is linked: ${l.state}`); if (a.ok !== (l.state === 'waiting') || !b?.device_id) bad(`left while another car is linked: ${JSON.stringify([a, b, l.state])}`)
  // a waiting license: an installation code against a link
  p = await paired(); await choose(0, p, 'leave'); x = await person(); y = await person(); const c6 = await pairing(p.h);
  [a, b] = await Promise.all([code(1, x, p.h), as(2, y, 'claim_car_pairing', c6, null)]); l = await row(p.id)
  add(outcomes, `a waiting license, a code and a link: ${a.ok ? 'the code' : 'the link'}`); if (l.state !== 'in_use' || !b?.device_id || a.ok !== ((await q('select 1 from public.license_events where license = $1 and kind = \'received\' and actor = $2', [p.id, x.u])).length === 1)) bad(`a waiting license, a code and a link: ${JSON.stringify([a, b, l.state])}`)

  // moderators. A question settled in both ways at once: one of them, and the other is refused
  const asking = async () => { const c = await paired(), o = await person(); o.h = c.h; o.code = c.code; o.s = (await as(0, o, 'claim_car_pairing', await pairing(c.h), null)).device_id; return [c, o] }
  let [m, o] = await asking(); [a, b] = await Promise.all([moderate(1, 0, 'admin_license_give', m.id, o.u), moderate(2, 1, 'admin_license_return', m.id)]); l = await row(m.id)
  add(outcomes, `a question settled in both ways at once: ${l.state}`)
  if (l.claim_at !== null || (l.state === 'in_use' ? l.holder !== o.u || a !== 'ok' : l.state !== 'leaving' || b !== 'ok')) bad(`settled in both ways at once: ${JSON.stringify([a, b, l.state])}`);
  // settled while the holder answers and both cars call
  [m, o] = await asking(); [a, b] = await Promise.all([moderate(1, 0, 'admin_license_give', m.id, o.u), as(2, m, 'answer_license_claim', m.id, 'take'), carCall(3, o.s, o), carCall(0, m.s, m, null, Date.now() + 5)]); l = await row(m.id)
  add(outcomes, `given while the holder takes it: ${l.state}`); if (a === 'ok' && !b.ok ? l.state !== 'in_use' || l.holder !== o.u : !['in_use', 'leaving'].includes(l.state)) bad(`given while the holder answers: ${JSON.stringify([a, b, l.state])}`)
  // returned while the car renews: the end day of the renewal is kept
  p = await paired(); await q('update public.licenses set issue_day = issue_day - 20, expiry_day = expiry_day - 20 where id = $1', [p.id]);
  [a, b] = await Promise.all([carCall(1, p.s, p, null, Date.now() + 5), moderate(2, 0, 'admin_license_return', p.id)]); l = await row(p.id)
  if (b !== 'ok' || l.state !== 'leaving' || l.expiry_day !== (a.license === 'active' ? a.expiry_day : TODAY + 10)) bad(`returned against a renewal: ${JSON.stringify([a, b, l.state])}`)
  // suspended by two while the car sends its choice, and withdrawn while it is lifted
  p = await paired(); [a, b] = await Promise.all([moderate(1, 0, 'admin_license_suspend', p.id, true), moderate(2, 1, 'admin_license_suspend', p.id, true), choose(3, p, 'leave')]); l = await row(p.id)
  add(outcomes, `suspended while the car leaves it: ${l.state}${l.suspended_at ? ', suspended' : ''}`)
  if (!['leaving', 'waiting'].includes(l.state) || (await q("select 1 from public.license_events where license = $1 and kind = 'suspended'", [p.id])).length > 1) bad(`suspended while the car leaves it: ${JSON.stringify([a, b, l.state])}`)
  p = await paired(); await moderate(0, 0, 'admin_license_suspend', p.id, true);
  [a, b] = await Promise.all([moderate(1, 0, 'admin_license_deactivate', p.id), moderate(2, 1, 'admin_license_suspend', p.id, false), carCall(3, p.s, p, null, Date.now() + 5)]); l = await row(p.id)
  if (b !== 'ok' || l.suspended_at !== null || l.deactivate_at !== null || l.state !== 'in_use') bad(`withdrawn while it is lifted: ${JSON.stringify([a, b, l.state])}`)
  // received by the wrong account: moved back while that account takes it along and another one links the car
  p = await paired(); await choose(0, p, 'leave'); x = await person(); x.h = p.h; x.code = p.code; x.s = (await as(0, x, 'claim_car_pairing', await pairing(p.h), null)).device_id; y = await person(); const c7 = await pairing(p.h);
  [a, b] = await Promise.all([moderate(1, 0, 'admin_license_move_back', p.id), as(2, y, 'claim_car_pairing', c7, null), choose(3, x, 'take')]); l = await row(p.id)
  add(outcomes, `moved back while another links the car: ${l.state}${l.holder === y.u ? ', theirs' : ''}`); if (!b?.device_id || (a === 'ok' && l.holder === x.u)) bad(`moved back while another links the car: ${JSON.stringify([a, b, l.state])}`)
  // one car without a license, given one by two
  p = await listed(); p.h = hash(); p.s = await screen(p); const one = [p.u, p.h.toString('hex')];
  [a, b] = await Promise.all([moderate(1, 0, 'admin_license_grant', ...one), moderate(2, 1, 'admin_license_grant', ...one)])
  if ([a, b].filter((r) => r === 'ok').length !== 1 || (await q('select 1 from public.licenses where holder = $1', [p.u])).length !== 1) bad(`one car, given a license by two: ${JSON.stringify([a, b])}`)
  // an account suspended while it asks for a code and its car calls, then restored by two
  p = await paired(); await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), 2)', [p.u]); await grant(p)
  await Promise.all([moderate(1, 0, 'admin_installer_activation_set_revoked', p.u, true), code(2, p, hash()), carCall(3, p.s, p, null, Date.now() + 5)])
  if ((await q('select 1 from public.licenses where holder = $1 and suspended_at is null', [p.u])).length) bad('an account suspended while it asks for a code: a license is not');
  [a, b] = await Promise.all([moderate(1, 0, 'admin_installer_activation_set_revoked', p.u, false), moderate(2, 1, 'admin_installer_activation_set_revoked', p.u, false), carCall(3, p.s, p, null, Date.now() + 10)])
  if (a !== 'ok' || b !== 'ok' || (await q('select 1 from public.licenses where holder = $1 and suspended_at is not null', [p.u])).length) bad(`an account restored by two: ${JSON.stringify([a, b])}`)

  if ((await q(`select 1 from public.licenses where state in ('in_use', 'waiting') group by car_hash having count(*) > 1`)).length) bad('two licenses in use on one car')
}
for (const [what, times] of outcomes) console.log(`     ${what}: ${times}`)
for (const [what, times] of problems) console.error('FAIL', what, `(${times} times)`)
console.log(problems.size ? 'FAILED' : `all checks passed (${ROUNDS} rounds)`)
await Promise.all(clients.map((c) => c.end()))
process.exitCode = problems.size ? 1 : 0
