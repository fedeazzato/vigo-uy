// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0147 (installation codes use a
// license, issue #269, specs/licenses.md) with the real installer-activation handler in front of it, signing with throwaway keys. Before the
// switch: the same answers as without 0147. The switch: once, in one transaction, the renewal call stays off. After it: 30 days, the same car
// keeps its license, every refusal, the day one frees, a signature that fails, the far end day of a last code (also in the car's renewal), the
// function of before this migration, what the account reads, and an account that is deleted or is not after all. Two calls at the same moment
// need a real server: licenses_concurrent.mjs. Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/license_codes.mjs)
//   node scripts/db-checks/license_codes.mjs          (Node 24 or later: it imports the function's .ts files)
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
//   OLD=<an installerActivation.ts of before> also runs the function of before this migration against it, before and after the switch.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import * as now from '../../supabase/functions/_shared/installerActivation.ts'
const { base32Decode, codeRef, requestCodeOf, toHex } = now
const old = process.env.OLD ? await import(pathToFileURL(process.env.OLD).href) : null
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))
const OURS = files.findIndex((f) => path.basename(f) === '0147_license_codes.sql')

let count = 0
const same = (a, b, m) => {
  count++
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)]
  if (x === y) return console.log('ok  ', m)
  console.error(`FAIL ${m}\n       got  ${x}\n       want ${y}`)
  process.exitCode = 1
}
const SIG = { name: 'ECDSA', hash: 'SHA-256' }
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
const KEY = { keyId: 5, privateKey: pair.privateKey }
const TODAY = Math.floor(Date.now() / 86400000)
const hash = () => crypto.randomBytes(10)
const dayText = (day) => now.dateInWords(now.dateOfDay(day))

async function open(migrations) {
  const db = new PGlite({ extensions: { unaccent, pgcrypto } })
  await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
  for (const f of migrations) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const perCar = (await one(`select count(*)::int n from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).n > 0   // 0144
  const x = {
    db, q, one,
    rpc: async (fn, args = {}) => {
      try { return { data: (await one(`select public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).r, error: null } } catch (e) { return { data: null, error: e.message } }
    },
    person: async (max = 0) => {
      const u = (await one('insert into auth.users(email) values ($1) returning id', [`${crypto.randomUUID()}@example.invalid`])).id
      if (max) await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars, daily_limit) values ($1, public.installer_activation_new_tag(), $2, 100)', [u, max])
      return { u, v: (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v }
    },
    screen: async (p, h) => {
      const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
      const car = perCar ? (await one('insert into public.cars(vehicle_id, car_hash) values ($1,$2) returning id', [p.v, h])).id : null
      return (await one(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, act_seen_at, created_by${perCar ? ', car_id' : ''}) values ($1,$2,'Vigo',$3,now(),$4${perCar ? ',$5' : ''}) returning id`,
        [p.v, key, h, p.u, ...(perCar ? [car] : [])])).id
    },
    mine: async (u) => {
      await db.exec(`select set_config('request.uid', '${u}', false)`)
      const r = (await x.rpc('my_installer_activation')).data
      await db.exec(`select set_config('request.uid', '', false)`)
      return r
    },
    /** A request through the handler. h: the car, or null for the linked one. `days` is what the signed code says, verified. */
    ask: async (u, h, { fn = now, config = KEY, at = Date.now() } = {}) => {
      const body = h ? { v: 1, action: 'issue', request_code: await requestCodeOf(h) } : { v: 1, action: 'issue_linked' }
      const req = new Request('https://example.test/a', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) })
      const res = await fn.handleInstallerActivation(req, { rpc: x.rpc, userId: async () => u, now: () => at, log: () => undefined, config })
      const a = await res.json()
      if (!a.ok) return { status: res.status, short: a.error, message: a.message }
      const b = Buffer.from(base32Decode(a.install_code.replace(/-/g, ''))), p = b.subarray(0, 21)
      const good = await crypto.subtle.verify(SIG, pair.publicKey, b.subarray(21), Buffer.concat([Buffer.from('vigo-activation-v1/install\0'), p]))
      if (!good || p[0] !== 1 || p[1] !== 5 || p[2] !== 0) throw new Error('not an ordinary code')
      const [issue, end] = [p.readUInt16BE(17), p.readUInt16BE(19)]
      if (a.issued !== now.dateOfDay(issue) || a.expires !== now.dateOfDay(end) || a.days !== end - issue) throw new Error('the answer and the code differ')
      return { status: res.status, short: 'ok', car: toHex(p.subarray(3, 13)), tag: p.readUInt32BE(13), issue, end, ref: await codeRef(b), used: a.cars_used, max: a.max_cars, license: a.license === true }
    },
    of: (u) => q('select l.*, public.license_state(l) now from public.licenses l where l.holder is not distinct from $1::uuid order by l.id', [u]),
    on: async (h) => (await q(`select l.*, public.license_state(l) now from public.licenses l where l.car_hash = $1 and l.state in ('in_use', 'waiting')`, [h]))[0],
    pass: (days) => q('update public.licenses set issue_day = issue_day - $1::int, expiry_day = expiry_day - $1::int', [days]),
    set: (sql) => q(`update public.license_settings set ${sql}`),
  }
  return x
}

// ---- 1. before the switch: the answers of today ---------------------------------------------------------------------------------------------
{
  const story = async (x, fn) => {
    const log = [], h = [hash(), hash(), hash()], say = (r) => log.push([r.short, r.status, r.end - r.issue, r.used, r.max, r.license, r.message])
    const [a, b, no] = [await x.person(1), await x.person(2), await x.person()]
    say(await x.ask(no.u, h[0], { fn })); say(await x.ask(a.u, h[0], { fn })); say(await x.ask(a.u, h[0], { fn })); say(await x.ask(a.u, h[1], { fn })); say(await x.ask(a.u, null, { fn }))
    await x.screen(a, h[0]); say(await x.ask(a.u, null, { fn }))
    await x.q('update public.installer_activation_accounts set validity_days = 60 where user_id = $1', [b.u])
    say(await x.ask(b.u, h[0], { fn })); say(await x.ask(b.u, h[1], { fn })); say(await x.ask(b.u, h[2], { fn }))
    for (const p of [a, b, no]) log.push(await x.mine(p.u))
    await x.q('update public.installer_activation_accounts set revoked_at = now() where user_id = $1', [b.u]); say(await x.ask(b.u, h[1], { fn })); log.push(await x.mine(b.u))
    log.push((await x.rpc('installer_activation_record', { p_user: a.u, p_car_hash: toHex(h[0]), p_key_id: 5, p_issue_day: TODAY, p_expiry_day: TODAY + 61, p_code_ref: 'abcdef01' })).data)
    return JSON.stringify(log).replace(/\d{4}-\d\d-\d\dT[^"]+/g, '<t>')
  }
  const [without, off] = [await open(files.slice(0, OURS)), await open(files)]
  const today = await story(without, old ?? now)
  same([/car_limit/, /no_linked_car/, /not_allowed/, /revoked/, /bad_request/, /"ok",200,14,1,1,false/, /"ok",200,60/].filter((r) => !r.test(today)).length, 0, 'the story of today reaches its limits')
  same(today.includes('licens'), false, 'and says nothing of licenses')
  same(await story(without, now), today, 'the new function without the migration: the answers of today')
  same(await story(off, now), today, 'the new function with the migration, switched off: the answers of today')
  if (old) same(await story(off, old), today, 'the function of before with the migration, switched off: the answers of today')
  same((await off.one('select codes_on, calls_on, codes_day, last_code_day from public.license_settings')), { codes_on: false, calls_on: false, codes_day: null, last_code_day: null }, 'applying the migration switches nothing')
  same((await off.one('select count(*)::int n from public.license_events')).n, 0, 'and no license is used')
  await without.db.close(); await off.db.close()
}

// ---- 2. the switch ----------------------------------------------------------------------------------------------------------------------------
const x = await open(files)
const { q, one, ask, rpc } = x
const A = await x.person(2), HA = hash(), [KEPT, GONE] = [await x.person(1), await x.person(1)], HK = hash(), HG = hash()
same((await ask(A.u, HA)).short, 'ok', 'a car activated after the migration, before the switch')
await ask(KEPT.u, HK); await ask(GONE.u, HG)
same((await x.of(A.u)).length, 0, 'the copy does not know it yet')
await q('select public.account_delete_prepare($1)', [KEPT.u]); same((await x.of(KEPT.u)).length + (await x.of(null)).length, 0, 'before the switch: an account whose deletion failed moved nothing')
await q('delete from auth.users where id = $1', [GONE.u]); same((await x.on(HG)).state, 'waiting', 'before the switch: one really deleted leaves the license of its present car on it')
for (const role of ['anon', 'authenticated', 'service_role']) same((await one(`select has_function_privilege($1, 'public.license_codes_start()', 'execute') p`, [role])).p, false, `${role} cannot switch`)
await q('create function public.fail() returns trigger language plpgsql as $$ begin raise exception $e$no$e$; end $$'); await q('create trigger fail before update on public.license_settings for each row execute function public.fail()')
const ids = async () => (await x.of(A.u)).map((l) => l.id), copy = await ids()
same([(await rpc('license_codes_start')).error, await ids()], ['no', copy], 'a switch that fails converts nothing: one transaction')
await q('drop trigger fail on public.license_settings')
const step = async (u, h, fn, more) => (await rpc(`installer_activation_${fn}`, { p_user: u, p_car_hash: toHex(h), ...more })).data, early = { p_key_id: 5, p_issue_day: TODAY, p_expiry_day: TODAY + 14, p_code_ref: 'abcdef01' }
const T = await x.person(1), HT = hash()
same([(await step(T.u, HT, 'begin', { p_parse_error: null })).license, (await step(A.u, HA, 'begin', { p_parse_error: null })).license], [undefined, undefined], 'two codes asked for a moment before the switch')
same((await rpc('license_codes_start')).data >= 3, true, 'the switch makes the licenses again')
same([(await step(T.u, HT, 'record', early)).error, (await step(A.u, HA, 'record', early)).ok, await x.on(HT)], ['server', true, undefined], 'and signed after it: refused for a new car (asking again uses a license), given for the one it had')
same(await one('select codes_on, calls_on, codes_day from public.license_settings'), { codes_on: true, calls_on: false, codes_day: TODAY }, 'codes use licenses; the renewal call stays off')
same((await x.of(A.u)).map((l) => l.now).sort(), ['free', 'in_use'], 'the car activated in between is in use')
same((await rpc('license_codes_start')).data, null, 'asked again: nothing')
same((await rpc('licenses_convert')).error?.includes('ya se usan'), true, 'the licenses are never made again, also before the first event')

// ---- 3. codes from a license ----------------------------------------------------------------------------------------------------------------------
const was = await x.on(HA)
let r = await ask(A.u, HA)
same([r.short, r.end - TODAY, r.license, r.tag === Number(was.tag), r.car, r.used, r.max], ['ok', 30, true, true, toHex(HA), 1, 2], 'a converted car: a code of 30 days with the tag of its license')
let l = await x.on(HA)
same([l.id, l.expiry_day - TODAY, l.code_ref], [was.id, 30, r.ref], 'the same license; it knows its end and its code')
const H2 = hash(); r = await ask(A.u, H2)
same([r.short, r.end - TODAY, r.used, r.max], ['ok', 30, 2, 2], 'another car takes the free one')
l = await x.on(H2); const again = await ask(A.u, H2)
same([again.short, again.used, (await x.on(H2)).id, again.tag], ['ok', 2, l.id, r.tag], 'the same car again: the same license, not one more')
same((await one('select account_tag, issue_day, expiry_day, code_ref from public.installer_activation_issues order by id desc limit 1')), { account_tag: again.tag, issue_day: TODAY, expiry_day: TODAY + 30, code_ref: again.ref }, 'the issued codes keep what was signed')
same([(await ask(A.u, H2, { at: Date.now() + 86400000 })).issue, (await ask(A.u, H2, { at: Date.now() - 86400000 })).issue], [TODAY, TODAY], 'the days are those of the database')

const refusal = async (u, h, o) => { const a = await ask(u, h, o); return [a.short, a.status, a.message] }
same(await refusal(A.u, hash()), ['no_license', 409, now.ERROR_MESSAGE.no_license], 'none free and none leaving: no_license')
const grant = async (u) => (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [u])).id
/** An account of the list with n licenses. */
const holder = async (n) => { const p = await x.person(n); for (let i = 0; i < n; i++) await grant(p.u); return p }
const V = await holder(1), HV = hash(); await ask(V.u, HV); await x.screen(V, HV)
await rpc('license_renew', { p_vehicle: V.v, p_car_hash: HV }); await rpc('license_unlink', { p_vehicle: V.v, p_car_hash: HV, p_choice: 'take' })
same(await refusal(V.u, hash()), ['slot_leaving', 409, `Tu cuenta no tiene una licencia libre para este auto. Se libera el ${dayText(TODAY + 31)}.`], 'taken along: the day it frees; no promise of sooner while no car calls')
await x.set('calls_on = true'); same((await refusal(V.u, hash()))[2].endsWith(', o antes si el otro auto se conecta a internet.'), true, 'and that it may be sooner once the cars call'); await x.set('calls_on = false')
let mine = await x.mine(V.u)
same([mine.licenses, mine.max_cars, mine.cars_used, mine.cars.length, mine.cars[0].frees_at.slice(0, 10)], [true, 1, 1, 1, now.dateOfDay(TODAY + 31)], 'the account reads the same day')
same((await ask(V.u, HV)).short, 'ok', 'the same car, taken along, comes back with it')
await rpc('license_unlink', { p_vehicle: V.v, p_car_hash: HV, p_choice: 'take' }); await x.pass(31)
const HV2 = hash(); same((await ask(V.u, HV2)).short, 'ok', 'from the day it frees, another car')
await x.pass(-31)

const W = await holder(1), HW = hash(); await ask(W.u, HW); await rpc('license_renew', { p_vehicle: W.v, p_car_hash: HW })
same(await refusal(V.u, HW), ['held', 409, now.ERROR_MESSAGE.held], 'a car with the license of another account: held, and no name')
await rpc('license_unlink', { p_vehicle: W.v, p_car_hash: HW, p_choice: 'leave' })
r = await ask(A.u, HW); l = await x.on(HW)
same([r.short, r.end - TODAY, l.holder === A.u, l.vehicle_id, Number(l.tag) === r.tag], ['ok', 30, true, null, true], 'a license waiting on the car: the code is given and the license is this account’s (0148)')
await rpc('license_link', { p_account: A.u, p_vehicle: A.v, p_car_hash: HW }); await rpc('license_unlink', { p_vehicle: A.v, p_car_hash: HW, p_choice: 'leave' })
const S = await holder(2), HS = hash(); await ask(S.u, HS); await rpc('license_suspend_account', { p_account: S.u, p_on: true })
same([(await refusal(S.u, HS)).slice(0, 2), (await refusal(S.u, hash())).slice(0, 2)], [['revoked', 403], ['revoked', 403]], 'suspended licenses: the text of a suspended access')
await rpc('license_suspend_account', { p_account: S.u, p_on: false }); await q('update public.installer_activation_accounts set revoked_at = now() where user_id = $1', [S.u])
same((await refusal(S.u, HS)).slice(0, 2), ['revoked', 403], 'and so is an account taken off the list')
const NO = await x.person(); same((await refusal(NO.u, HA)).slice(0, 2), ['not_allowed', 403], 'an account that is not on the list'); same(await x.mine(NO.u), { allowed: false, licenses: true }, 'which reads only that')
await q('update public.installer_activation_accounts set daily_limit = 1 where user_id = $1', [V.u]); same((await refusal(V.u, HV2)).slice(0, 2), ['rate_limited', 429], 'the daily limit comes before the license')
same((await rpc('installer_activation_begin', { p_user: A.u, p_car_hash: '', p_parse_error: 'bad_check' })).data, { ok: false, error: 'bad_check' }, 'and so does a request code with a typo')
const [N, HN] = [await x.person(1), hash()]
same([(await ask(N.u, null)).short, (await x.of(N.u)).length], ['no_linked_car', 0], 'no linked car')
same((await refusal(N.u, HN))[0], 'no_license', 'an account put on the list after the switch has no license until a moderator grants one (#271)')
same(await x.mine(N.u).then((m) => [m.licenses, m.max_cars, m.cars_used]), [true, 0, 0], 'and reads that')
await x.screen(N, HN)
same((await x.mine(N.u)).linked_car.known, false, 'its linked car has no license yet')
await grant(N.u)
r = await ask(N.u, null); same([r.short, r.car], ['ok', toHex(HN)], 'the linked car, with nothing pasted'); same((await x.mine(N.u)).linked_car.known, true, 'and now it has')

// ---- 4. between the two steps -----------------------------------------------------------------------------------------------------------------------
const F = await x.person(), HF = hash(); await q('insert into public.installer_activation_accounts(user_id, account_tag) values ($1, public.installer_activation_new_tag())', [F.u]); const lf = await grant(F.u)
same((await ask(F.u, HF, { config: { keyId: 5, privateKey: pair.publicKey } })).short, 'server', 'the signature fails')
l = await x.on(HF); same([l.id, l.expiry_day - TODAY, l.code_ref], [lf, 30, null], 'after the license was taken: it stays on that car until its end, never free too early')
same((await one('select count(*)::int n from public.installer_activation_issues where user_id = $1', [F.u])).n, 0, 'no code was written down')
same([(await ask(F.u, HF)).short, (await x.on(HF)).id], ['ok', lf], 'asking again for that car gives the same license')
const record = (u, h, end) => rpc('installer_activation_record', { p_user: u, p_car_hash: toHex(h), p_key_id: 5, p_issue_day: TODAY, p_expiry_day: end, p_code_ref: 'abcdef01' }).then((a) => a.data.error ?? 'ok')
same([await record(F.u, HF, TODAY + 31), await record(F.u, HF, TODAY + 30), await record(F.u, hash(), TODAY + 30), await record(A.u, HF, TODAY + 30)], ['bad_request', 'ok', 'server', 'server'], 'the second step accepts no later end than the license, and no car without it')
await rpc('license_suspend_account', { p_account: F.u, p_on: true }); same(await record(F.u, HF, TODAY + 30), 'revoked', 'suspended between the steps'); await rpc('license_suspend_account', { p_account: F.u, p_on: false })

// ---- 5. the far end day (L8) -----------------------------------------------------------------------------------------------------------------------------
const FAR = TODAY + 5000
await x.set(`last_code_day = ${FAR}`)
r = await ask(F.u, HF); same([r.short, r.end, r.license, (await x.on(HF)).expiry_day], ['ok', FAR, true, FAR], 'a code with the far end day, past the 60 days')
await x.set('last_code_day = null'); same((await ask(F.u, HF)).end, FAR, 'taken back: an end already given is never shortened')
same((await ask(A.u, HA)).end - TODAY, 30, 'and the others get 30 days again')
await x.set(`last_code_day = ${TODAY + 3}`); same((await ask(A.u, HA)).end - TODAY, 30, 'a day that is near never shortens the 30')
await x.set('last_code_day = 65535'); same((await ask(A.u, H2)).end, 65535, 'the last day a code can hold'); await x.set('last_code_day = null')
await x.set('calls_on = true'); const s = await x.screen(A, HA)
const call = async (ts) => (await rpc('car_license_call', { p_device_id: s, p_ts: ts, p_car: await requestCodeOf(HA) })).data
r = await call(Date.now() - 2000); same([r.license, r.expiry_day - TODAY], ['active', 30], 'the car’s renewal: 30 days')
await x.set(`last_code_day = ${FAR}`); same((await call(Date.now() - 1000)).expiry_day, FAR, 'and the far end day when it is set'); await x.set('last_code_day = null, calls_on = false')

// ---- 6. the function of before this migration ---------------------------------------------------------------------------------------------------------------
if (old) {
  const O = await holder(1), HO = hash()
  r = await ask(O.u, HO, { fn: old }); same([r.short, r.end - TODAY, (await x.on(HO)).code_ref], ['ok', 30, r.ref], 'the function of before, after the switch: a code of 30 days with its license')
  await x.set(`last_code_day = ${FAR}`); r = await ask(O.u, HO, { fn: old }); same([r.short, r.end - TODAY], ['ok', 30], 'with the far end day set it still gives 30 days'); await x.set('last_code_day = null')
  same((await ask(O.u, hash(), { fn: old })).short, 'server', 'and a refusal is its general error, never a code')
}

// ---- 7. deleting an account ---------------------------------------------------------------------------------------------------------------------------------------
const frozen = async (id) => JSON.stringify([await one('select * from public.licenses where id = $1', [id]), await q('select id, kind from public.license_events where license = $1 order by id', [id])])
const D = await holder(1), HD = hash(); await ask(D.u, HD); const ld = (await x.on(HD)).id, before = await frozen(ld)
same((await rpc('account_delete_prepare', { p_user: D.u })).data.ok, true, 'the first step of a deletion'); same(await frozen(ld), before, 'and the deletion fails: the license did not move')
same((await ask(D.u, HD)).short, 'ok', 'the account goes on using it')
await q('begin'); await q('delete from auth.users where id = $1', [D.u]); same((await x.on(HD)).state, 'waiting', 'inside the deletion it is settled'); await q('rollback')
same([(await x.on(HD)).state, (await x.on(HD)).holder === D.u], ['in_use', true], 'a deletion undone undoes it')
await q('delete from auth.users where id = $1', [D.u]); l = await x.on(HD); same([l.id, l.state, l.holder], [ld, 'waiting', null], 'really deleted: the license waits on the car')
const [BOSS, KID] = [await x.person(), await x.person()], HB = hash(); await q('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [BOSS.v, KID.u]); await grant(KID.u)
await rpc('license_link', { p_account: KID.u, p_vehicle: BOSS.v, p_car_hash: HB }); await rpc('account_delete_prepare', { p_user: KID.u }); await q('delete from auth.users where id = $1', [KID.u])
l = await x.on(HB); same([l.state, l.holder === BOSS.u, l.vehicle_id === BOSS.v], ['in_use', true, true], 'the car stays with the family: its administrator has the license')

// ---- 8. switched back ------------------------------------------------------------------------------------------------------------------------------------------------------
await x.set('codes_on = false')
r = await ask(A.u, HA); same([r.short, r.end - TODAY, r.license], ['ok', 14, false], 'switched back: the codes of before'); same((await x.mine(A.u)).licenses, undefined, 'and the page is told nothing of licenses')
same((await rpc('license_codes_start')).error?.includes('ya se usan'), true, 'it is not switched on again over licenses that were used')

const fns = await q(`select p.proname n, p.proconfig c from pg_proc p join pg_namespace k on k.oid = p.pronamespace where k.nspname = 'public' and p.proname = any($1)`, [['license_code_days', 'license_codes_start', 'license_counts', 'license_frees_sooner', 'license_holder_deleted', 'licenses_used']])
same([fns.length, fns.every((f) => f.c?.includes('search_path=public'))], [6, true], 'every new function has a fixed search_path')
for (const role of ['anon', 'authenticated']) same((await one(`select has_table_privilege($1, 'public.license_settings', 'select, insert, update, delete') p`, [role])).p, false, `${role}: nothing on the settings`)

console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all checks passed (${count})`)
await x.db.close()
