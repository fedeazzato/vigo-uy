// Runs every migration up to 0098 (Bóveda: restore requests) in an in-memory Postgres (PGlite) and checks its rules end to end: the
// car's three calls (the signed-device guard comes from the real 0045 / 0052), the owner's answer and refusal, one open request per
// screen, the daily limits, the ten-minute life and expiry, the answer that exists only while «answered» and is wiped by every way a
// request ends, the account that connected the screen being the only one that may answer, the vault write limit, the privileges and
// row-level security (what a client can read), the notice for the owner and the cleaning of old rows.
// Nothing is applied to any real project. It is a manual check, not part of "npm test" (it needs PGlite, which the project does not
// depend on):
//   npm install --no-save @electric-sql/pglite
//   node scripts/db-checks/vault_restore.mjs
// (or PGLITE=<path to a pglite install's dist/index.js> node scripts/db-checks/vault_restore.mjs)
// A stub of the Supabase pieces the migrations rely on (auth.users, auth.uid(), the roles) is created first. Two old migrations are
// skipped because PGlite lacks what they need and nothing here depends on them: 0032 (extension unaccent) and 0034 (a seed of stations
// owned by a user). Exit code 1 when any check fails. See specs/vault-restore.md. No real data: every key, tag and ciphertext below is a
// made-up string of the right shape.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'

const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const SKIP = ['0032_', '0034_']
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
grant usage on schema public to anon, authenticated, service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
`)
for (const f of fs.readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
  if (SKIP.some((s) => f.startsWith(s))) continue
  try {
    await db.exec(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
  } catch (e) {
    console.error('migration', f, 'failed:', e.message.split('\n')[0])
    process.exit(1)
  }
}
console.log('migrations applied')

let failures = 0
const assert = (c, m) => {
  if (!c) {
    failures++
    console.error('FAIL', m)
  } else console.log('ok  ', m)
}
// Every statement runs as the database owner unless it goes through web() (a signed-in client) or role().
const q = async (sql, params) => (await db.query(sql, params)).rows
const q1 = async (sql, params) => (await q(sql, params))[0]
const as = (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const role = (r) => db.exec(`reset role; ${r ? `set role ${r}` : ''}`)
/** Runs fn as the signed-in account `user` (or with no session) under the client role, then goes back to the owner. */
async function web(user, fn, r = 'authenticated') {
  await as(user?.id ?? null)
  await role(r)
  try {
    return await fn()
  } finally {
    await role(null)
    await as(null)
  }
}
// Raised messages come back as { raised }; anything else is the function's result (a void function gives null or '').
const rpc = async (fn, params = []) => {
  try {
    const r = await db.query(`select public.${fn}(${params.map((_, i) => `$${i + 1}`).join(',')}) as r`, params)
    return r.rows[0].r
  } catch (e) {
    return { raised: e.message }
  }
}
const fails = async (sql, params) => {
  try {
    await db.query(sql, params)
    return null
  } catch (e) {
    return e.message
  }
}

// Made-up values of the right shape.
const SPKI = (n) => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + String(n).padStart(86, 'A').slice(-85) + 'A=='
const TAG = (n) => String(n).padStart(43, 'B').slice(-43) + '='
const IV = 'AAAAAAAAAAAAAAAA'
const CT = 'C'.repeat(1388 - 2) + '=='
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const newUser = async (name) => {
  const id = (await q1('insert into auth.users(email) values ($1) returning id', [`${name}@example.com`])).id
  const vehicle = (await q1('select vehicle_id from public.vehicle_members where user_id = $1', [id])).vehicle_id
  return { id, vehicle }
}
let deviceCount = 0
const newDevice = async (owner, name = 'Pantalla') => {
  deviceCount++
  const r = await q1(
    'insert into public.car_devices(vehicle_id, car_id, public_key, name, created_by) values ($1, (select id from public.cars where vehicle_id = $1), $2, $3, $4) returning id',
    [owner.vehicle, SPKI(1000 + deviceCount), name, owner.id]
  )
  return r.id
}
const addKey = async (user, n) => {
  await q(
    "insert into public.vault_items(user_id, kind, ref, iv, ciphertext) values ($1, 'dashcam_recovery', $2, $3, $4)",
    [user.id, String(n).padStart(32, '0'), IV, 'D'.repeat(704 - 2) + '==']
  )
}
const done = (x) => x === null || x === ''
// Signed-car timestamps must increase strictly per device.
const clock = new Map()
const ts = (device) => {
  const next = Math.max(Date.now(), (clock.get(device) ?? 0) + 1)
  clock.set(device, next)
  return next
}
// The first account's earlier requests are moved two days back so the daily limits (checked on their own below, with other accounts)
// do not stop the long run of scenarios that follow.
let alice = null
const request = async (device, id, epk = SPKI(1), tag = TAG(1)) => {
  if (alice) await q("update public.vault_restore_requests set created_at = now() - interval '2 days' where user_id = $1 and state not in ('pending','answered')", [alice])
  return rpc('car_vault_restore_request', [device, ts(device), id, epk, tag])
}
const poll = (device, id) => rpc('car_vault_restore_poll', [device, ts(device), id])
const finish = (device, id, result) => rpc('car_vault_restore_finish', [device, ts(device), id, result])
const row = (id) => q1('select * from public.vault_restore_requests where id = $1', [id])
const answer = (user, id, epk = SPKI(2), iv = IV, ct = CT) => web(user, () => rpc('answer_car_vault_restore', [id, epk, iv, ct]))
const reject = (user, id) => web(user, () => rpc('reject_car_vault_restore', [id]))


const ALICE = await newUser('alice')
const BOB = await newUser('bob')
await q("update public.profiles set display_name = 'Alicia' where id = $1", [ALICE.id])
const DEV = await newDevice(ALICE, 'Pantalla de Alicia')
alice = ALICE.id

// ── nothing to bring back ──
let r = await request(DEV, uuid(1))
assert(r.error === 'no_secret', 'an account with no key and no sending: no_secret')
await q('insert into public.vault_inbox_keys(user_id, public_key) values ($1, $2)', [ALICE.id, SPKI(50)])
const inboxKey = await q1('select key_id from public.vault_inbox_keys where user_id = $1', [ALICE.id])
const sending = (keyId) =>
  q(
    "insert into public.vault_inbox(user_id, device_id, kind, key_id, epk, iv, ciphertext) values ($1,$2,'dashcam_recovery',$3,$4,$5,$6)",
    [ALICE.id, DEV, keyId, SPKI(51), IV, 'E'.repeat(40)]
  )
await sending('11111111-1111-4111-8111-111111111111')
r = await request(DEV, uuid(1))
assert(r.error === 'no_secret', 'a sending to a rotated inbox key cannot be opened: still no_secret')
await q('delete from public.vault_inbox where user_id = $1', [ALICE.id])
await sending(inboxKey.key_id)
r = await request(DEV, uuid(1))
assert(r.owner === 'Alicia' && r.user_id === ALICE.id && r.expires_in === 600, 'a waiting sending counts; the answer names the owner, the account and 600 s')
assert(Object.keys(r).sort().join() === 'expires_in,owner,user_id', 'the answer has these three fields and no other')
let st = await row(uuid(1))
assert(st.state === 'pending' && st.device_id === DEV && st.car_epk === SPKI(1) && st.tag === TAG(1), 'the request is stored as pending')
assert(st.epk === null && st.iv === null && st.ciphertext === null, 'no answer yet')
await addKey(ALICE, 1)
await addKey(ALICE, 2)

// ── the guard of the signed device (the real 0052) ──
const t0 = ts(DEV)
assert((await rpc('car_vault_restore_request', [DEV, t0, uuid(2), SPKI(1), TAG(1)])).owner === 'Alicia', 'a fresh timestamp is accepted')
assert((await rpc('car_vault_restore_request', [DEV, t0, uuid(3), SPKI(1), TAG(1)])).error === 'replay', 'the same timestamp again is a replay')
assert((await rpc('car_vault_restore_request', [DEV, 1000, uuid(3), SPKI(1), TAG(1)])).error === 'clock', 'an old timestamp is refused (clock)')
assert((await rpc('car_vault_restore_request', [uuid(9999), Date.now(), uuid(3), SPKI(1), TAG(1)])).error === 'unknown', 'an unknown device is refused')
assert((await row(uuid(3))) === undefined, 'a refused call stores nothing')

// ── malformed bodies ──
assert((await request(DEV, null)).error === 'bad_request', 'no request id: bad_request')
assert((await request(DEV, uuid(4), 'not-a-key')).error === 'bad_request', 'a car key that is not a P-256 key: bad_request')
assert((await request(DEV, uuid(4), SPKI(1), 'short')).error === 'bad_request', 'a tag of the wrong shape: bad_request')
assert((await request(DEV, uuid(4), SPKI(1), null)).error === 'bad_request', 'no tag: bad_request')
assert((await row(uuid(4))) === undefined, '… and nothing was stored')

// ── a request sent again, and one open request per screen ──
r = await request(DEV, uuid(2))
assert(r.owner === 'Alicia' && r.expires_in > 590, 'the same request sent again after a lost reply: the same answer')
assert((await q1('select count(*)::int n from public.vault_restore_requests where id = $1', [uuid(2)])).n === 1, '… and no second row')
assert((await request(DEV, uuid(2), SPKI(1), TAG(2))).error === 'bad_request', 'the same id with another tag: bad_request')
assert((await row(uuid(1))).state === 'cancelled' && (await row(uuid(2))).state === 'pending', "a new request cancelled the screen's previous one")
assert((await row(uuid(1))).finished_at !== null, '… and gave it a finish time')
assert((await q1("select count(*)::int n from public.vault_restore_requests where device_id = $1 and state in ('pending','answered')", [DEV])).n === 1, 'one open request per screen')
const dupe = await fails(
  "insert into public.vault_restore_requests(id, user_id, device_id, car_epk, tag, expires_at) values ($1,$2,$3,$4,$5, now() + interval '1 minute')",
  [uuid(5), ALICE.id, DEV, SPKI(1), TAG(1)]
)
assert(dupe && /unique/i.test(dupe), 'the database itself refuses a second open request for a screen')

// ── polling ──
const OTHER_DEV = await newDevice(ALICE, 'Otra pantalla')
let p = await poll(DEV, uuid(2))
assert(p.state === 'pending' && p.expires_in > 580 && !('epk' in p) && !('iv' in p) && !('ciphertext' in p), 'poll: pending, the seconds left, no answer')
assert((await poll(DEV, uuid(1))).state === 'cancelled', 'poll of the cancelled request says so')
assert((await poll(DEV, uuid(777))).error === 'no_request', 'poll of an unknown request: no_request')
assert((await poll(OTHER_DEV, uuid(2))).error === 'no_request', 'another screen of the same account cannot poll this request')
assert((await rpc('car_vault_restore_poll', [DEV, ts(DEV), null])).error === 'bad_request', 'poll without a request id: bad_request')
assert((await q1('select poll_window_count n from public.car_devices where id = $1', [DEV])).n >= 4, 'polls are counted on the poll budget')

// ── what a client can read ──
await web(ALICE, async () => {
  const own = await q('select id, state, car_epk, tag, expires_at from public.vault_restore_requests')
  assert(own.length >= 2 && own.every((x) => x.tag && x.car_epk), 'the owner reads their requests (state, screen key, tag)')
  for (const col of ['epk', 'iv', 'ciphertext'])
    assert((await fails(`select ${col} from public.vault_restore_requests`)) !== null, `the owner cannot select ${col}`)
  assert((await fails('select * from public.vault_restore_requests')) !== null, 'select * is refused too')
  assert((await fails("update public.vault_restore_requests set state = 'done'")) !== null, 'a client cannot update the table')
  assert((await fails('delete from public.vault_restore_requests')) !== null, 'a client cannot delete from it')
})
await web(BOB, async () => {
  assert((await q('select id from public.vault_restore_requests')).length === 0, 'another account sees none of them')
  assert((await fails('insert into public.vault_restore_requests(id,user_id,device_id,car_epk,tag,expires_at) values ($1,$2,$3,$4,$5,now())', [uuid(8), BOB.id, DEV, SPKI(1), TAG(1)])) !== null, 'a client cannot insert')
})
await web(null, async () => {
  assert((await fails('select id from public.vault_restore_requests')) !== null, 'anon reads nothing')
}, 'anon')
assert((await q1("select count(*)::int n from pg_constraint where conrelid = 'public.vault_restore_requests'::regclass and confrelid = 'public.car_devices'::regclass and contype = 'f'")).n === 1, 'the table has the foreign key to the screen (PostgREST can embed its name)')
const canRun = async (who, fn) => (await q1(`select has_function_privilege('${who}', 'public.${fn}', 'execute') as p`)).p
for (const fn of ['car_vault_restore_request(uuid,bigint,uuid,text,text)', 'car_vault_restore_poll(uuid,bigint,uuid)', 'car_vault_restore_finish(uuid,bigint,uuid,text)']) {
  const name = fn.split('(')[0]
  assert(!(await canRun('authenticated', fn)) && !(await canRun('anon', fn)), `no client runs ${name}`)
  assert(await canRun('service_role', fn), `service_role runs ${name}`)
}
for (const fn of ['vault_restore_sweep()', 'vault_restore_wipe_answer()']) {
  const name = fn.split('(')[0]
  assert(!(await canRun('authenticated', fn)) && !(await canRun('anon', fn)) && !(await canRun('service_role', fn)), `nobody runs ${name} directly`)
}
for (const fn of ['answer_car_vault_restore(uuid,text,text,text)', 'reject_car_vault_restore(uuid)']) {
  const name = fn.split('(')[0]
  assert(!(await canRun('anon', fn)), `anon cannot run ${name}`)
  assert(await canRun('authenticated', fn), `a signed-in account runs ${name}`)
}

// ── the owner answers ──
const logBefore = (await q1('select count(*)::int n from public.vault_write_log where user_id = $1', [ALICE.id])).n
assert((await answer(ALICE, uuid(777))).raised?.includes('ya no está disponible'), 'answering an unknown request is refused')
assert((await answer(BOB, uuid(2))).raised?.includes('ya no está disponible'), 'another account cannot answer: it looks like no request')
assert((await answer(null, uuid(2))).raised?.includes('No autorizado'), 'no session: No autorizado')
assert((await answer(ALICE, uuid(2), 'bad')).raised?.includes('No se pudo enviar'), 'a malformed key is refused')
assert((await answer(ALICE, uuid(2), SPKI(2), 'short')).raised?.includes('No se pudo enviar'), 'a malformed IV is refused')
assert((await answer(ALICE, uuid(2), SPKI(2), IV, 'AAAA')).raised?.includes('No se pudo enviar'), 'a ciphertext that is too short is refused')
assert((await answer(ALICE, uuid(2), SPKI(2), IV, 'A'.repeat(1404))).raised?.includes('No se pudo enviar'), 'a ciphertext that is too long is refused')
assert((await row(uuid(2))).state === 'pending', '… none of them changed the request')
assert(done(await answer(ALICE, uuid(2))), 'the owner answers')
st = await row(uuid(2))
assert(st.state === 'answered' && st.epk === SPKI(2) && st.iv === IV && st.ciphertext === CT && st.answered_at !== null, 'the answer is stored with the request, as «answered»')
assert((await q1('select count(*)::int n from public.vault_write_log where user_id = $1', [ALICE.id])).n === logBefore + 1, 'an answer is one vault write')
assert((await answer(ALICE, uuid(2))).raised?.includes('ya no está disponible'), 'a second answer is refused')
const left = (await q1('select extract(epoch from (expires_at - now()))::int s from public.vault_restore_requests where id = $1', [uuid(2)])).s
assert(left >= 170, `an answered request keeps at least about 3 minutes to collect (${left} s)`)
await q("update public.vault_restore_requests set expires_at = now() + interval '30 seconds' where id = $1 and expires_at > now() + interval '1 hour'", [uuid(2)])

// ── the screen collects it ──
p = await poll(DEV, uuid(2))
assert(p.state === 'answered' && p.epk === SPKI(2) && p.iv === IV && p.ciphertext === CT, 'poll hands the answer to the screen that asked')
assert(Object.keys(p).sort().join() === 'ciphertext,epk,expires_in,iv,state', 'the poll answer has these fields and no other')
assert((await poll(DEV, uuid(2))).ciphertext === CT, 'collecting is repeatable until the screen confirms')
assert((await poll(OTHER_DEV, uuid(2))).error === 'no_request', 'no other screen gets it')
assert((await finish(DEV, uuid(2), 'bogus')).error === 'bad_request', 'an unknown result is bad_request')
assert((await finish(DEV, uuid(777), 'ok')).error === 'no_request', 'finishing an unknown request: no_request')
assert((await finish(OTHER_DEV, uuid(2), 'ok')).error === 'no_request', 'another screen cannot finish it')
const noticesOf = (u) => q("select title from public.notifications where user_id = $1 and kind = 'car_vault_restore'", [u.id])
const notesBefore = (await noticesOf(ALICE)).length
assert((await finish(DEV, uuid(2), 'ok')).ok === true, 'finish ok')
st = await row(uuid(2))
assert(st.state === 'done' && st.result === 'ok' && st.epk === null && st.iv === null && st.ciphertext === null && st.finished_at !== null, 'done: the answer is wiped')
p = await poll(DEV, uuid(2))
assert(p.state === 'done' && !('ciphertext' in p), 'poll after done: nothing to collect again')
assert((await finish(DEV, uuid(2), 'ok')).ok === true, 'finish ok repeated after a lost reply')
const notes = await noticesOf(ALICE)
assert(notes.length === notesBefore + 1, 'exactly one notice for the owner, not two')
assert(notes.at(-1).title.includes('Pantalla de Alicia') && notes.at(-1).title.includes('desconectala'), 'the notice names the screen and says how to disconnect it')
assert((await finish(DEV, uuid(2), 'cannot_open')).error === 'no_request', 'a done request takes no other result')

// ── the other ways a request ends ──
for (const [n, result, state] of [[10, 'cannot_open', 'failed'], [11, 'bad_words', 'failed'], [12, 'save_failed', 'failed']]) {
  await request(DEV, uuid(n), SPKI(n), TAG(n))
  assert((await finish(DEV, uuid(n), result)).error === 'no_request', `${result} on a pending request: no_request`)
  await answer(ALICE, uuid(n))
  assert((await finish(DEV, uuid(n), result)).ok === true, `${result} on an answered request`)
  st = await row(uuid(n))
  assert(st.state === state && st.result === result && st.ciphertext === null && st.epk === null && st.iv === null, `${result} → ${state}, answer wiped`)
}
await request(DEV, uuid(13), SPKI(13), TAG(13))
assert((await finish(DEV, uuid(13), 'cancelled')).ok === true && (await row(uuid(13))).state === 'cancelled', 'the screen cancels a pending request')
await request(DEV, uuid(14), SPKI(14), TAG(14))
await answer(ALICE, uuid(14))
assert((await finish(DEV, uuid(14), 'cancelled')).ok === true, 'the screen cancels an answered request')
st = await row(uuid(14))
assert(st.state === 'cancelled' && st.ciphertext === null, '… and the answer is wiped')
await request(DEV, uuid(15), SPKI(15), TAG(15))
await answer(ALICE, uuid(15))
await request(DEV, uuid(16), SPKI(16), TAG(16))
st = await row(uuid(15))
assert(st.state === 'cancelled' && st.ciphertext === null && st.epk === null, 'a new request cancels an answered one and wipes the answer')

// ── «No fui yo» ──
await reject(BOB, uuid(16))
assert((await row(uuid(16))).state === 'pending', 'another account cannot reject it')
const logR = (await q1('select count(*)::int n from public.vault_write_log where user_id = $1', [ALICE.id])).n
assert(done(await reject(ALICE, uuid(16))), 'the owner rejects')
assert((await row(uuid(16))).state === 'rejected', '… rejected')
assert((await q1('select count(*)::int n from public.vault_write_log where user_id = $1', [ALICE.id])).n === logR, 'rejecting needs no passkey and is not a vault write')
assert((await poll(DEV, uuid(16))).state === 'rejected', 'the screen sees it')
await request(DEV, uuid(17), SPKI(17), TAG(17))
await answer(ALICE, uuid(17))
await reject(ALICE, uuid(17))
st = await row(uuid(17))
assert(st.state === 'rejected' && st.ciphertext === null, 'rejecting an answered request wipes the answer')
assert((await reject(null, uuid(17))).raised?.includes('No autorizado'), 'no session: reject is refused')

// ── expiry ──
await request(DEV, uuid(20), SPKI(20), TAG(20))
await q("update public.vault_restore_requests set expires_at = now() - interval '1 second' where id = $1", [uuid(20)])
assert((await poll(DEV, uuid(20))).state === 'expired', 'a request not answered in time is expired')
assert((await finish(DEV, uuid(20), 'ok')).error === 'no_request', 'finish ok on a request that expired unanswered: no_request')
await request(DEV, uuid(21), SPKI(21), TAG(21))
assert(done(await answer(ALICE, uuid(21))), 'answered in time')
await q("update public.vault_restore_requests set expires_at = now() - interval '1 second' where id = $1", [uuid(21)])
p = await poll(DEV, uuid(21))
assert(p.state === 'expired' && !('ciphertext' in p), 'an answer not collected in time expires and is not handed over')
st = await row(uuid(21))
assert(st.ciphertext === null && st.epk === null && st.iv === null, '… the sweep wiped it')
assert((await finish(DEV, uuid(21), 'ok')).ok === true && (await row(uuid(21))).state === 'done', 'a late «ok» of an answer the screen did collect is accepted')
await request(DEV, uuid(22), SPKI(22), TAG(22))
await q("update public.vault_restore_requests set expires_at = now() - interval '1 second' where id = $1", [uuid(22)])
assert((await answer(ALICE, uuid(22))).raised?.includes('ya no está disponible'), 'an expired request cannot be answered')

// ── only the account that connected the screen ──
await q('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [ALICE.vehicle, BOB.id])
await request(DEV, uuid(30), SPKI(30), TAG(30))
assert((await answer(BOB, uuid(30))).raised?.includes('ya no está disponible'), 'a family member who did not connect the screen cannot answer')
assert((await web(BOB, () => q('select id from public.vault_restore_requests'))).length === 0, '… and does not see the request')
await q('update public.car_devices set created_by = $1 where id = $2', [BOB.id, DEV])
assert((await answer(ALICE, uuid(30))).raised?.includes('ya no está conectada'), 'a screen now connected by someone else cannot be answered by the earlier account')
assert((await poll(DEV, uuid(30))).error === 'no_owner', 'the screen is told no_owner when it polls')
assert((await request(DEV, uuid(31), SPKI(31), TAG(31))).error === 'no_secret', 'asked for the new owner, who holds nothing: no_secret')
await q('update public.car_devices set created_by = $1 where id = $2', [ALICE.id, DEV])
await q('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [BOB.vehicle, BOB.id])
const GONE = await newDevice(ALICE, 'Pantalla sin familia')
await q('delete from public.vehicle_members where user_id = $1', [ALICE.id])
assert((await request(GONE, uuid(32), SPKI(32), TAG(32))).error !== undefined, 'a screen whose vehicle lost its members is refused')
await q('insert into public.vehicle_members(vehicle_id, user_id) values ($1,$2)', [ALICE.vehicle, ALICE.id])

// ── a disconnected screen ──
const REV = await newDevice(ALICE, 'Pantalla vieja')
r = await request(REV, uuid(40), SPKI(40), TAG(40))
assert(r.owner === 'Alicia', 'a second screen of the account can ask')
await q('update public.car_devices set revoked_at = now() where id = $1', [REV])
assert((await answer(ALICE, uuid(40))).raised?.includes('ya no está conectada'), 'a disconnected screen cannot be answered')
assert((await request(REV, uuid(41), SPKI(41), TAG(41))).error === 'revoked', 'and it cannot ask again')

// ── the daily limits ──
const LIM = await newUser('limite')
await addKey(LIM, 1)
const LD = await newDevice(LIM, 'Pantalla limite')
for (let i = 0; i < 6; i++)
  assert((await request(LD, uuid(100 + i), SPKI(100 + i), TAG(100 + i))).owner !== undefined, `request ${i + 1} of 6 for a screen in a day`)
assert((await request(LD, uuid(106), SPKI(106), TAG(106))).error === 'restore_limit', 'the 7th request of a screen in a day: restore_limit')
assert((await row(uuid(106))) === undefined, '… nothing was stored')
assert((await row(uuid(105))).state === 'pending', '… and the open one stays open')
const LD2 = await newDevice(LIM, 'Pantalla limite 2')
for (let i = 0; i < 4; i++)
  assert((await request(LD2, uuid(200 + i), SPKI(200 + i), TAG(200 + i))).owner !== undefined, `owner request ${7 + i} (from another screen)`)
assert((await request(LD2, uuid(204), SPKI(204), TAG(204))).error === 'restore_limit', 'the 11th request of an owner in a day: restore_limit')
await q("update public.vault_restore_requests set created_at = now() - interval '2 days' where user_id = $1", [LIM.id])
assert((await request(LD2, uuid(205), SPKI(205), TAG(205))).owner !== undefined, 'a day later the limits open again')

// ── the vault write limit counts answers ──
const WL = await newUser('escritura')
await addKey(WL, 1)
const WD = await newDevice(WL, 'Pantalla escritura')
await request(WD, uuid(300), SPKI(300), TAG(300))
await q('insert into public.vault_write_log(user_id) select $1 from generate_series(1, 20)', [WL.id])
assert((await answer(WL, uuid(300))).raised?.includes('Límite diario'), 'with 20 vault writes in the day, an answer is refused (Límite diario)')
assert((await row(uuid(300))).state === 'pending', '… and the request stays pending')

// ── the table, whoever writes it ──
const sneaky = await fails(
  "insert into public.vault_restore_requests(id,user_id,device_id,car_epk,tag,state,expires_at) values ($1,$2,$3,$4,$5,'answered', now() + interval '1 minute')",
  [uuid(400), ALICE.id, OTHER_DEV, SPKI(1), TAG(1)]
)
assert(sneaky && /vault_restore_answer_only_while_answered/.test(sneaky), 'an answered row without an answer is refused by the table')
const sneaky2 = await fails(
  "insert into public.vault_restore_requests(id,user_id,device_id,car_epk,tag,state,epk,iv,ciphertext,expires_at) values ($1,$2,$3,$4,$5,'pending',$6,$7,$8, now() + interval '1 minute')",
  [uuid(401), ALICE.id, OTHER_DEV, SPKI(1), TAG(1), SPKI(2), IV, CT]
)
assert(sneaky2 && /vault_restore_answer_only_while_answered/.test(sneaky2), 'a pending row that carries an answer is refused by the table')
await request(WD, uuid(402), SPKI(402), TAG(402))
await q("update public.vault_restore_requests set state = 'failed', epk = $2, iv = $3, ciphertext = $4 where id = $1", [uuid(402), SPKI(2), IV, CT])
st = await row(uuid(402))
assert(st.state === 'failed' && st.ciphertext === null && st.epk === null && st.iv === null, 'whatever updates a request out of «answered» also wipes the answer (trigger)')

// ── cleaning ──
await q("update public.vault_restore_requests set created_at = now() - interval '31 days' where id = $1", [uuid(402)])
await request(WD, uuid(403), SPKI(403), TAG(403))
assert((await row(uuid(402))) === undefined, 'a request older than 30 days is deleted by the next request')
const DEL = await newUser('borrada')
await addKey(DEL, 1)
const DD = await newDevice(DEL, 'Pantalla borrada')
await request(DD, uuid(500), SPKI(500), TAG(500))
await q('delete from public.car_devices where id = $1', [DD])
assert((await row(uuid(500))) === undefined, 'deleting the screen deletes its requests')

// ── the notification kind ──
const note = (kind) => fails('insert into public.notifications(user_id, kind, title) values ($1, $2, $3)', [ALICE.id, kind, 'x'])
assert((await note('car_vault_restore')) === null, 'the notification kind is allowed')
assert((await note('car_guest_mode')) === null, '… and the earlier kinds still are')
assert((await note('made_up')) !== null, '… and others are not')

console.log(failures === 0 ? '\nall checks passed' : `\n${failures} check(s) FAILED`)
process.exit(failures === 0 ? 0 : 1)
