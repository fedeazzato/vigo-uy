// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0145 (licenses, issue #267,
// specs/licenses.md): the conversion of each kind of account and car, on an empty database and on one with rows; the copy made again after
// changes in the installer's tables; every state against every call (what moves, and that nothing else does); two cars for one license; a
// renewal against unlinking; free by confirmation and by date; another account on the car (no answer, the old screen back within 7 days and
// after them, each answer); suspended licenses on every path; deleting an account; privileges; and that the functions of today answer the
// same with and without 0145. Two calls at the same moment need a real server: licenses_concurrent.mjs.
// Time passes by moving the dates of the licenses back. Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/licenses.mjs)
//   node scripts/db-checks/licenses.mjs
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_'))
  .sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))
const OURS = files.find((f) => path.basename(f) === '0145_licenses.sql')
const LATER = files.slice(files.indexOf(OURS) + 1)

let count = 0
const assert = (c, m) => {
  count++
  if (!c) {
    console.error('FAIL', m)
    process.exitCode = 1
  } else console.log('ok  ', m)
}
const same = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? m : `${m}\n       got  ${JSON.stringify(a)}\n       want ${JSON.stringify(b)}`)
const TODAY = Math.floor(Date.now() / 86400000)
const hash = () => crypto.randomBytes(10)
const hex = (b) => (b ? Buffer.from(b).toString('hex') : null)

/** A database with every migration before 0145, and the helpers bound to it. */
async function open() {
  const db = new PGlite({ extensions: { unaccent, pgcrypto } })
  await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
  for (const f of files.slice(0, files.indexOf(OURS))) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const perCar = async () => (await one(`select count(*)::int n from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).n > 0   // 0151: after x.migrate(), not before
  const x = {
    db, q, one,
    migrate: async () => { for (const f of [OURS, ...LATER]) await db.exec(fs.readFileSync(f, 'utf8')) },
    as: (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`),
    rpc: async (fn, args = []) => {
      try { return (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r } catch (e) { return { raised: e.message } }
    },
    user: async (name) => (await one('insert into auth.users(email) values ($1) returning id', [`${name}-${crypto.randomUUID().slice(0, 8)}@example.invalid`])).id,
    family: async (u) => (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u]))?.v ?? null,
    join: async (u, v) => { const old = await x.family(u); await q('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [v, u]); await q('select public.cleanup_orphan_vehicle($1)', [old]) },
    /** A linked screen of the family that reports the car's code. */
    screen: async (v, h) => {
      const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
      if (!(await perCar())) return (await one('insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, act_seen_at) values ($1,$2,$3,$4,now()) returning id', [v, key, 'Vigo', h])).id
      const car = (await one('select id from public.cars where vehicle_id = $1 and car_hash = $2', [v, h])) ?? (await one('insert into public.cars(vehicle_id, car_hash) values ($1,$2) returning id', [v, h]))
      return (await one('insert into public.car_devices(vehicle_id, car_id, public_key, name, act_car_hash, act_seen_at) values ($1,$2,$3,$4,$5,now()) returning id', [v, car.id, key, 'Vigo', h])).id
    },
    list: async (u, max = 1) => q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), $2)', [u, max]),
    /** The code the installer's page gives today. */
    code: async (u, h) => x.rpc('installer_activation_record', [u, hex(h), 1, TODAY, TODAY + 14, crypto.randomBytes(4).toString('hex')]),
    released: async (u, h, days) => q(`update public.installer_activation_cars set released_at = now() - ($3 || ' days')::interval where user_id = $1 and car_hash = $2`, [u, h, String(days)]),
    /** An account's licenses, short: state now, car, family, end (days from today), suspended. */
    of: async (u) => (await q(`select public.license_state(l) s, l.car_hash h, l.vehicle_id v, l.expiry_day - $2::int e, l.suspended_at is not null z from public.licenses l
                               where l.holder is not distinct from $1::uuid order by l.car_hash nulls first, l.id`, [u, TODAY]))
      .map((r) => [r.s, hex(r.h), r.v, r.e, r.z]),
  }
  return x
}
const sorted = (rows) => rows.map((r) => JSON.stringify(r)).sort()

// ---- 1. an empty database, and today's functions with and without 0145 ------------------------------------------------------------------
{
  const plain = await open(), ours = await open()
  await ours.migrate()
  same((await ours.one('select count(*)::int n from public.licenses')).n, 0, 'an empty database: the migration runs and makes no license')
  // The same story on both: every answer of the functions of today, dates, ids and tags aside.
  const story = async (x) => {
    const log = [], h = [1, 2, 3].map((n) => Buffer.alloc(10, n))
    // the list goes by the time of creation, and two accounts can share a millisecond
    const say = async (fn, args) => {
      const r = await x.rpc(fn, args)
      log.push([fn, fn === 'admin_installer_activation_list' ? [...r].sort((a, b) => a.user_id.localeCompare(b.user_id)) : r])
    }
    const ids = {}
    for (const n of ['mod', 'a', 'b', 'c']) ids[n] = (await x.one('insert into auth.users(id, email) values ($1, $2) returning id', [`00000000-0000-4000-8000-0000000000${{ mod: '01', a: '02', b: '03', c: '04' }[n]}`, `${n}@example.invalid`])).id
    await x.q('update public.profiles set is_moderator = true where id = $1', [ids.mod])
    await x.as(ids.mod)
    for (const n of ['a', 'b', 'c']) await say('admin_installer_activation_add', [`${n}@example.invalid`])
    const begin = (u, k) => say('installer_activation_begin', [u, hex(h[k]), null]), record = (u, k) => say('installer_activation_record', [u, hex(h[k]), 1, TODAY, TODAY + 14, 'abcdef01'])
    await begin(ids.a, 0); await record(ids.a, 0); await begin(ids.a, 1); await record(ids.a, 1)      // the second car: car_limit
    await say('admin_installer_activation_set_limits', [ids.a, 2, 14, 10]); await record(ids.a, 1); await record(ids.b, 0)
    await x.as(null); await x.screen(await x.family(ids.a), h[0])
    await x.as(ids.a); await say('my_installer_activation'); await say('release_my_car', [false]); await say('my_installer_activation')
    await record(ids.a, 2)                                                                          // the released car still counts
    await x.released(ids.a, h[0], 30); await say('my_installer_activation'); await record(ids.a, 2)   // and stops counting after 30 days
    await say('account_deletion_summary')
    await x.as(ids.mod)
    await say('admin_installer_activation_set_revoked', [ids.b, true]); await begin(ids.b, 0)
    await say('admin_installer_activation_remove_car', [ids.a, hex(h[1])]); await say('admin_installer_activation_list')
    await x.as(null)
    await x.join(ids.c, await x.family(ids.a))
    await say('account_delete_prepare', [ids.a]); await say('account_delete_prepare', [ids.b]); await say('account_delete_prepare', [ids.c]); await say('account_delete_prepare', [null])
    for (const n of ['b', 'c']) await x.q('delete from auth.users where id = $1', [ids[n]])
    await x.as(ids.mod); await say('admin_installer_activation_list')
    log.push((await x.q('select user_id, car_hash, issue_count, released_at is null r from public.installer_activation_cars order by user_id, car_hash')).map((r) => ({ ...r, car_hash: hex(r.car_hash) })))
    log.push((await x.q('select user_id, event from public.installer_activation_car_events order by id')))
    return JSON.stringify(log).replace(/\d{4}-\d\d-\d\dT[^"]+/g, '<t>').replace(/Miembro [0-9]+/g, 'Miembro').replace(/"account_tag":\d+/g, '"account_tag":0')
      .replace(/"vehicles":\[[^\]]*\]/g, (s) => `"vehicles":${s.split(',').length}`)
  }
  const [before, after] = [await story(plain), await story(ours)]
  assert(before.includes('car_limit') && before.includes('admin_with_members') && !before.includes('"raised"'), 'the story of today reaches the car limit, the release and the deletion')
  same(after, before, 'the functions of today answer the same with and without 0145')
  await plain.db.close(); await ours.db.close()
}

// ---- 2. the conversion: each row of the design -------------------------------------------------------------------------------------------
const x = await open()
const { q, one, rpc, of } = x
const MOD = await x.user('mod')
const [A, B, C, D, E, F, G, OWNER, NEVER] = [await x.user('a'), await x.user('b'), await x.user('c'), await x.user('d'), await x.user('e'), await x.user('f'), await x.user('g'), await x.user('owner'), await x.user('never')]
const H = Object.fromEntries(['linked', 'unlinked', 'released', 'freed', 'live', 'latest', 'over1', 'over2', 'helped', 'never', 'revoked', 'resold'].map((k) => [k, hash()]))
await x.list(A, 5); await x.list(B, 1); await x.list(C, 1); await x.list(D, 2); await x.list(E, 1); await x.list(F, 1); await x.list(G, 3)
for (const [u, h] of [[A, H.linked], [A, H.unlinked], [A, H.released], [A, H.freed]]) assert((await x.code(u, h)).ok, 'a code of today')
await x.screen(await x.family(A), H.linked)
await x.released(A, H.released, 10); await x.released(A, H.freed, 30)
// one car in two accounts: the live screen wins over the later code; without one, the latest code wins
await x.code(B, H.live); await x.code(C, H.live); await x.screen(await x.family(B), H.live)
await q(`update public.installer_activation_cars set last_issued_at = now() - interval '5 days' where user_id = $1`, [B])
await x.code(D, H.latest); await x.code(G, H.latest)
await q(`update public.installer_activation_cars set last_issued_at = now() - interval '5 days' where user_id = $1`, [D])
// more counting cars than max_cars (lowered later)
await q('update public.installer_activation_accounts set max_cars = 2 where user_id = $1', [E])
await x.code(E, H.over1); await x.code(E, H.over2)
await q('update public.installer_activation_accounts set max_cars = 1 where user_id = $1', [E])
// asked by a helper, linked by the owner; a linked car nobody asked a code for; a revoked account
await x.code(F, H.helped); await x.screen(await x.family(OWNER), H.helped); await x.screen(await x.family(NEVER), H.never)
await x.code(G, H.revoked); await q('update public.installer_activation_accounts set revoked_at = now() where user_id = $1', [G])
// released by one account and activated by another since
await x.code(D, H.resold); await x.released(D, H.resold, 3)
const oldTables = async () => JSON.stringify([await q('select * from public.installer_activation_accounts order by user_id'), await q('select * from public.installer_activation_cars order by user_id, car_hash')])
const before = await oldTables()
await x.migrate()
same(await oldTables(), before, "the installer's tables are not changed")

const V = { A: await x.family(A), B: await x.family(B), OWNER: await x.family(OWNER) }
const promised = async (u, h) => Math.floor((await one('select public.installer_activation_car_frees_at(released_at) t from public.installer_activation_cars where user_id = $1 and car_hash = $2', [u, h])).t.getTime() / 86400000) - TODAY
const checkConversion = async (when) => {
  same(sorted(await of(A)), sorted([['free', null, null, null, false], ['free', null, null, null, false], ['in_use', hex(H.linked), V.A, 30, false], ['in_use', hex(H.unlinked), null, 30, false],
    ['leaving', hex(H.released), null, (await promised(A, H.released)) - 1, false]]), `${when}: max_cars licenses; linked with its family, not linked with 30 days, released until the promised day, a freed car is none`)
  same(await of(B), [['in_use', hex(H.live), V.B, 30, false]], `${when}: a car in two accounts goes to the one with the live screen`)
  same(await of(C), [['free', null, null, null, false]], `${when}: and the other one gets a free license`)
  same(sorted(await of(E)), sorted([['in_use', hex(H.over1), null, 30, false], ['in_use', hex(H.over2), null, 30, false]]), `${when}: more counting cars than max_cars: as many licenses as cars`)
  same(await of(F), [['in_use', hex(H.helped), V.OWNER, 30, false]], `${when}: linked by another family: with that family, held by the account that asked for the code`)
  same(sorted(await of(G)), sorted([['free', null, null, null, true], ['in_use', hex(H.latest), null, 30, true], ['in_use', hex(H.revoked), null, 30, true]]), `${when}: without a live screen the latest code wins; a revoked account: all suspended`)
  same(sorted(await of(D)), sorted([['free', null, null, null, false], ['leaving', hex(H.resold), null, (await promised(D, H.resold)) - 1, false]]), `${when}: the older code: a free license`)
  same([...(await of(NEVER)), ...(await of(OWNER)), ...(await of(null))], [], `${when}: a linked car that never had a code: nothing`)
  same((await one('select count(*)::int n from public.license_events')).n, 0, `${when}: the conversion writes no event`)
}
await checkConversion('converted')
const issue = await one('select l.code_ref = i.code_ref and l.issue_day = i.issue_day ok from public.licenses l join public.installer_activation_issues i on i.car_hash = l.car_hash where l.car_hash = $1', [H.linked])
assert(issue.ok, 'the license knows the last code of its car')
await rpc('licenses_convert'); await checkConversion('made again')

// ---- 3. between this migration and the switch: changes in the installer's tables, then the copy made again ----------------------------------
await x.code(C, H.resold)                                                  // activated since: C has max 1 and no other car that counts... but H.live does
same((await of(C)).length, 1, 'a change in between does not touch the copy')
await q('delete from public.installer_activation_cars where user_id = $1', [C])   // a moderator removes the car, C activates another
assert((await x.code(C, H.resold)).ok, 'in between: today’s rules accept the new car')
await x.released(A, H.linked, 0); await q('update public.installer_activation_accounts set max_cars = 6 where user_id = $1', [A])
await q('update public.installer_activation_accounts set revoked_at = null where user_id = $1', [G])
await rpc('licenses_convert')
same(await of(C), [['in_use', hex(H.resold), null, 30, false]], 'made again: the car activated since is in use')
same((await of(D)).filter((l) => l[1]), [['leaving', hex(H.resold), null, (await promised(D, H.resold)) - 1, false]], 'next to the license that is leaving the same car')
same(sorted((await of(A)).filter((l) => l[1] === hex(H.linked) || !l[1])), sorted([['leaving', hex(H.linked), null, 29, false], ...Array(3).fill(['free', null, null, null, false])]), 'the car released since is leaving, and the new limit gives a license more')
assert((await of(G)).every((l) => !l[4]), 'the restored account: nothing suspended')
// An account deleted in between, with a car activated after the migration: its license is settled as it is now
const [KID, DAD] = [await x.user('kid'), await x.user('dad')], HK = hash()
await x.join(KID, await x.family(DAD)); await x.list(KID); await x.code(KID, HK); await x.screen(await x.family(DAD), HK)
assert((await rpc('account_delete_prepare', [KID])).ok, 'in between: an account of the list is deleted')
await q('delete from auth.users where id = $1', [KID])
same(await of(DAD), [['in_use', hex(HK), await x.family(DAD), 30, false]], 'its car stays with the family: the license is the administrator’s')
await rpc('licenses_convert')
same(await of(DAD), [['in_use', hex(HK), await x.family(DAD), 30, false]], 'and made again, it stays')
await x.list(OWNER); await x.code(OWNER, HK); await rpc('licenses_convert')
same([(await of(DAD)).length, (await of(OWNER))[0].slice(0, 2)], [0, ['in_use', hex(HK)]], 'until an account of the list activates that car: the list decides')

// ---- 4. the states -------------------------------------------------------------------------------------------------------------------------
await q('truncate public.licenses'); await q('delete from public.installer_activation_accounts')
const act = (u, h, d) => rpc('license_activate', d !== undefined ? [u, h, d] : [u, h]), link = (u, v, h) => rpc('license_link', [u, v, h]), renew = (v, h, d) => rpc('license_renew', d !== undefined ? [v, h, d] : [v, h])
const unlink = (v, h, choice, actor = null) => rpc('license_unlink', [v, h, choice, actor]), confirm = (id, h) => rpc('license_confirm', [id, h]), answer = (id, u, a) => rpc('license_claim_answer', [id, u, a])
const pass = (days) => q(`update public.licenses set issue_day = issue_day - $1::int, expiry_day = expiry_day - $1::int, claim_at = claim_at - make_interval(days => $1::int)`, [days])
const grant = async (u) => (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [u])).id
const row = async (id) => one('select *, public.license_state(l) as now from public.licenses l where id = $1', [id])
const st = async (id) => { const r = await row(id); return r ? [r.now, r.holder, hex(r.car_hash), r.vehicle_id, r.expiry_day === null ? null : r.expiry_day - TODAY] : null }
const person = async (n = 'p') => { const u = await x.user(n); return { u, v: await x.family(u) } }
const kinds = async (id) => (await q('select kind from public.license_events where license = $1 order by id', [id])).map((r) => r.kind)
/** A person whose license is in the state asked for, on car h. */
const make = async (state) => {
  const p = await person(), h = hash(), id = await grant(p.u)
  if (state !== 'free') { await link(p.u, p.v, h); await renew(p.v, h) }
  if (state === 'leaving') await unlink(p.v, h, 'take')
  if (state === 'waiting') await unlink(p.v, h, 'leave')
  return { ...p, h, id }
}
const err = (r) => (r.ok ? 'ok' : r.error)

// 4.1 every allowed transition
let p = await make('free')
let r = await act(p.u, p.h)
same([r.ok, r.state, r.issue_day - TODAY, r.expiry_day - TODAY], [true, 'in_use', 0, 30], 'free → in_use: the holder activates a car with the installer (30 days, no family yet)')
assert((await act(p.u, p.h)).license === p.id && (await renew(p.v, p.h)).license === p.id && (await row(p.id)).vehicle_id === p.v, 'the same car again keeps the license; the first renewal ties it to the family')
p = await make('in_use'); same(await st(p.id), ['in_use', p.u, hex(p.h), p.v, 30], 'free → in_use: the holder links a car without a license')
p = await make('leaving'); same(await st(p.id), ['leaving', p.u, hex(p.h), p.v, 30], 'in_use → leaving: taken along')
same(err(await unlink(p.v, p.h, 'take')), 'ok', 'the same choice sent again is harmless'); same(await kinds(p.id), ['linked', 'taken'], 'and writes nothing')
same([(await confirm(p.id, p.h)).state, await st(p.id)], ['free', ['free', p.u, null, null, null]], 'leaving → free: the car confirms')
p = await make('leaving'); await pass(30); same((await row(p.id)).now, 'leaving', 'the last day of the code still counts')
await pass(1); same((await row(p.id)).now, 'free', 'leaving → free: the end day has passed, nobody acting')
let h2 = hash(); same([(await link(p.u, p.v, h2)).license, (await row(p.id)).expiry_day], [p.id, null], 'and it goes to another car, with no end day until a code is signed')
same((await kinds(p.id)).slice(-2), ['freed', 'linked'], 'both cars are in the events')
p = await make('leaving'); same([(await link(p.u, p.v, p.h)).license, (await row(p.id)).state], [p.id, 'in_use'], 'leaving → in_use: the holder links the same car again')
same(err(await confirm(p.id, p.h)), 'not_leaving', 'and a late confirmation does nothing')
p = await make('waiting'); same(await st(p.id), ['waiting', null, hex(p.h), null, 30], 'in_use → waiting: left on the car, no longer the seller’s')
let b = await person('buyer'); same([(await link(b.u, b.v, p.h)).license, await st(p.id)], [p.id, ['in_use', b.u, hex(p.h), b.v, 30]], 'waiting → in_use: any account that links the car, on the list or not')

// 4.2 every state against every call: nothing else moves
const table = {
  //         activate(own)  activate(other)  link(own)  link(other)   renew      take       leave      confirm
  free:     ['ok',          'no_license',    'ok',      'no_license', 'none',    'none',    'none',    'not_leaving'],
  in_use:   ['ok',          'held',          'ok',      'claim',      'ok',      'ok',      'ok',      'not_leaving'],
  leaving:  ['ok',          'no_license',    'ok',      'no_license', 'leaving', 'ok',      'none',    'ok'],
  waiting:  ['ok',          'ok',            'ok',      'ok',         'waiting', 'none',    'none',    'not_leaving'],
}
const calls = [(p) => act(p.u, p.h), (p, o) => act(o.u, p.h), (p) => link(p.u, p.v, p.h), (p, o) => link(o.u, o.v, p.h), (p) => renew(p.v, p.h), (p) => unlink(p.v, p.h, 'take'), (p) => unlink(p.v, p.h, 'leave'), (p) => confirm(p.id, p.h)]
const names = ['activate', 'activate by another', 'link', 'link by another', 'renew', 'take', 'leave', 'confirm']
const frozen = (r) => { const { updated_at: _u, ...rest } = r; return JSON.stringify(rest) }
for (const state of Object.keys(table)) {
  const got = [], moved = []
  for (const [i, call] of calls.entries()) {
    const p = await make(state), o = await person('other'), was = frozen(await row(p.id)), e = err(await call(p, o))
    got.push(e)
    if (e !== 'ok' && e !== 'claim' && frozen(await row(p.id)) !== was) moved.push(names[i])
  }
  same(got, table[state], `${state}: the answer to each call`)
  same(moved, [], `${state}: a refused call changes nothing`)
}
p = await make('in_use'); b = await person('other')
same([err(await renew(b.v, p.h)), err(await unlink(b.v, p.h, 'take')), err(await unlink(b.v, p.h, 'leave')), err(await confirm(p.id, p.h)), err(await answer(p.id, p.u, 'take'))], ['held', 'none', 'none', 'not_leaving', 'no_claim'], 'another family can neither renew nor unlink it, and there is no claim to answer')
same([err(await act(p.u, Buffer.alloc(3))), err(await act(p.u, p.h, 0)), err(await link(null, p.v, p.h)), err(await renew(p.v, p.h, 70000)), err(await unlink(p.v, p.h, 'other')), err(await answer(p.id, p.u, 'x'))], Array(6).fill('bad_request'), 'malformed calls')

// 4.3 one license, two cars
p = await make('free'); const [c1, c2] = [hash(), hash()]
same([err(await link(p.u, p.v, c1)), err(await link(p.u, p.v, c2)), err(await act(p.u, c2))], ['ok', 'no_license', 'no_license'], 'two cars, one license: the first one has it')
await renew(p.v, c1); await unlink(p.v, c1, 'take')
r = await act(p.u, c2); same([r.error, r.day - TODAY], ['slot_leaving', 31], 'taken along: the other car waits, with the day it frees')
await pass(31); assert((await act(p.u, c2)).ok && err(await link(p.u, p.v, c1)) === 'no_license', 'from that day the other car has it, and the first one not')
let raised = ''; try { await q(`insert into public.licenses(holder, tag, state, car_hash) values ($1, 5, 'in_use', $2)`, [p.u, c2]) } catch (e) { raised = e.message }
assert(raised.includes('licenses_one_per_car_idx'), 'the database refuses two licenses in use on one car')

// 4.4 a renewal against unlinking; the end day
p = await make('in_use'); await pass(10); r = await renew(p.v, p.h)
same([r.expiry_day - TODAY, (await row(p.id)).renewals], [30, 2], 'a renewal writes the new end before anything is signed')
await unlink(p.v, p.h, 'take'); same([(await row(p.id)).expiry_day - TODAY, err(await renew(p.v, p.h))], [30, 'leaving'], 'unlinked before the signature: held until the new end; and it is not renewed any more')
same([await rpc('license_signed', [p.id, r.expiry_day, 'abcdef01']), (await row(p.id)).code_ref], [true, 'abcdef01'], 'the code that was signed is noted')
same(await rpc('license_signed', [p.id, r.expiry_day + 1, 'abcdef02']), false, 'one with another end is not')
p = await make('in_use'); const again = await renew(p.v, p.h); same([again.expiry_day - TODAY, (await row(p.id)).renewals], [30, 1], 'the same day again: the same end, one renewal')
await renew(p.v, p.h, 3000); same((await renew(p.v, p.h)).expiry_day - TODAY, 3000, 'a last code with a far end is never shortened')
const quiet = await row(p.id); await q(`update public.licenses set updated_at = now() - interval '3 days' where id = $1`, [p.id]); await renew(p.v, p.h)
assert((await row(p.id)).updated_at < quiet.updated_at && (await kinds(p.id)).length === 1, 'a renewal leaves no hour and no event')

// 4.5 activated and never linked
p = await make('free'); await act(p.u, p.h); await pass(31)
same((await row(p.id)).now, 'free', 'activated and linked by nobody: free after the end day')
b = await person('spouse'); same([(await link(b.u, b.v, p.h)).license, (await row(p.id)).holder, (await row(p.id)).now], [p.id, p.u, 'in_use'], 'linking the car brings it back, still the holder’s')
p = await make('free'); await act(p.u, p.h); await pass(31); b = await make('free')
same([(await act(b.u, p.h)).license, (await st(p.id))[0]], [b.id, 'free'], 'or another account activates the car with its own')

// ---- 5. another account on the car (L9) ------------------------------------------------------------------------------------------------------
const claimed = async () => { const p = await make('in_use'), b = await person('claimer'); return { p, b, r: await link(b.u, b.v, p.h) } }
let c = await claimed()
same([c.r.error, c.r.day - TODAY, (await st(c.p.id)).slice(0, 2)], ['claim', 7, ['in_use', c.p.u]], 'the holder is asked: nothing moves')
await pass(6); same([err(await link(c.b.u, c.b.v, c.p.h)), (await link(c.b.u, c.b.v, c.p.h)).day - TODAY, (await row(c.p.id)).now], ['claim', 1, 'in_use'], 'asking again does not start the 7 days again')
const third = await person('third'); same(err(await link(third.u, third.v, c.p.h)), 'held', 'a third account waits')
await pass(1); same([(await row(c.p.id)).state, (await row(c.p.id)).now], ['in_use', 'leaving'], 'no answer in 7 days: leaving, computed when read')
h2 = hash(); r = await link(c.p.u, c.p.v, h2); same([r.error, r.day - TODAY], ['slot_leaving', 24], 'for another car it frees only when the last code ends: a claim never frees it early')
same(err(await link(c.b.u, c.b.v, c.p.h)), 'no_license', 'the new account needs a license of its own')
const own = await grant(c.b.u); same((await link(c.b.u, c.b.v, c.p.h)).license, own, 'and may use it on this car now')
same([err(await renew(c.p.v, c.p.h)), err(await renew(c.p.v, c.p.h)), (await kinds(c.p.id)).filter((k) => k === 'claim_conflict').length], ['held', 'held', 1], 'the old screen back after them: nothing moves, one event for a moderator')
await pass(24); same([(await row(c.p.id)).now, (await link(c.p.u, c.p.v, h2)).license], ['free', c.p.id], 'after the last code the holder uses it on another car')
c = await claimed(); await pass(5); same([err(await renew(c.p.v, c.p.h)), (await row(c.p.id)).claim_at], ['ok', null], 'the old screen back within the 7 days: the claim ends')
await pass(5); same((await row(c.p.id)).now, 'in_use', 'and nothing changes')
c = await claimed(); await pass(9); await link(c.b.u, c.b.v, c.p.h); same([(await renew(c.p.v, c.p.h)).license, await st(c.p.id)], [c.p.id, ['in_use', c.p.u, hex(c.p.h), c.p.v, 30]], 'back after them, no other license on the car: it takes the license back')
c = await claimed(); same([err(await answer(c.p.id, c.b.u, 'leave')), err(await answer(c.p.id, c.p.u, 'leave')), await st(c.p.id)], ['no_claim', 'ok', ['in_use', c.b.u, hex(c.p.h), c.b.v, 30]], '«Sí, dejar la licencia» (the holder only): it is the new account’s')
c = await claimed(); await answer(c.p.id, c.p.u, 'take'); same([(await row(c.p.id)).now, err(await renew(c.p.v, c.p.h))], ['leaving', 'leaving'], '«Sí, llevármela»: leaving, and the old screen does not take it back')
await grant(c.b.u); same(err(await link(c.b.u, c.b.v, c.p.h)), 'ok', 'the new account uses its own')
c = await claimed(); await answer(c.p.id, c.p.u, 'not_me'); same([err(await link(c.b.u, c.b.v, c.p.h)), (await st(c.p.id)).slice(0, 2), (await kinds(c.p.id)).at(-1)], ['held', ['in_use', c.p.u], 'claim_refused'], '«No fui yo»: nothing moves, that account cannot ask again')
await pass(8); same([(await row(c.p.id)).now, err(await answer(c.p.id, c.p.u, 'take'))], ['in_use', 'no_claim'], 'and no time runs')
c = await claimed(); await pass(8); same(err(await answer(c.p.id, c.p.u, 'leave')), 'no_claim', 'an answer after the 7 days is late')
c = await claimed(); await unlink(c.b.v, c.p.h, 'take'); await pass(8); same((await st(c.p.id)).slice(0, 2), ['in_use', c.p.u], 'the new account unlinks: the claim ends, the license is not its to move')
c = await claimed(); same([(await link(c.p.u, c.p.v, c.p.h)).license, (await row(c.p.id)).claim_at], [c.p.id, null], 'the holder links the car again: the claim ends')
const member = await person('member'); p = await make('in_use'); await x.join(member.u, p.v)
same([(await link(member.u, p.v, p.h)).license, (await row(p.id)).holder], [p.id, p.u], 'the same family links it again: nobody is asked, the holder stays')

// ---- 6. suspended (L12) -------------------------------------------------------------------------------------------------------------------------
const suspend = (u, on) => rpc('license_suspend_account', [u, on, MOD])
for (const state of ['free', 'in_use', 'leaving']) {
  const p = await make(state), o = await make('free'), was = JSON.stringify(await st(p.id))
  await suspend(p.u, true); const mid = frozen(await row(p.id))
  const got = [err(await act(p.u, p.h)), err(await link(p.u, p.v, p.h)), err(await link(p.u, p.v, hash())), err(await renew(p.v, p.h)), ...(state === 'in_use' ? [] : [err(await unlink(p.v, p.h, 'leave')), err(await unlink(p.v, p.h, 'take'))])]
  const want = { free: ['suspended', 'suspended', 'suspended', 'none', 'none', 'none'], in_use: Array(4).fill('suspended'), leaving: ['suspended', 'suspended', 'suspended', 'suspended', 'none', 'ok'] }[state]
  same(got, want, `suspended ${state}: not used, linked, renewed, left or taken`)
  if (state === 'in_use') same([err(await link(o.u, o.v, p.h)), err(await act(o.u, p.h))], ['suspended', 'held'], 'suspended in_use: not claimed by another account')
  same(frozen(await row(p.id)), mid, `suspended ${state}: nothing moved`)
  await suspend(p.u, false); same(JSON.stringify(await st(p.id)), was, `suspended ${state}: returns as it was`)
}
for (const choice of ['take', 'leave']) {
  p = await make('in_use'); await suspend(p.u, true)
  same([err(await unlink(p.v, p.h, choice)), (await st(p.id)).slice(0, 2), (await row(p.id)).suspended_at !== null, (await kinds(p.id)).at(-1)], ['ok', ['leaving', p.u], true, 'taken'], `suspended in_use, unlinked with «${choice}»: it leaves the car, still its holder’s and still suspended (0148)`)
  b = await make('free'); same([(await link(b.u, b.v, p.h)).license, err(await link(p.u, p.v, hash()))], [b.id, 'suspended'], 'the car takes another account’s license; the suspended one goes nowhere')
}
p = await make('in_use'); await suspend(p.u, true); await pass(10); await suspend(p.u, false); same((await renew(p.v, p.h)).expiry_day - TODAY, 30, 'lifted: the next renewal goes on')
c = await claimed(); await suspend(c.p.u, true); await pass(8); same([(await row(c.p.id)).now, err(await link(c.b.u, c.b.v, c.p.h)), err(await answer(c.p.id, c.p.u, 'leave'))], ['in_use', 'suspended', 'no_claim'], 'a claim ends with the suspension: no time runs and it is not given away')
c = await claimed(); await pass(8); await suspend(c.p.u, true); same([(await row(c.p.id)).state, err(await renew(c.p.v, c.p.h))], ['leaving', 'suspended'], 'one whose 7 days were over had left; the old screen does not take it back')
p = await make('waiting'); b = await person('second'); await link(b.u, b.v, p.h); same([await suspend(p.u, true), err(await renew(b.v, p.h))], [0, 'ok'], 'a license that is somebody else’s now is not touched')
p = await make('leaving'); await suspend(p.u, true); await confirm(p.id, p.h); same([(await row(p.id)).now, err(await link(p.u, p.v, hash()))], ['free', 'suspended'], 'a confirmation while suspended: free, still suspended')
p = await make('in_use'); same(err(await rpc('license_deactivate', [p.id, MOD])), 'not_suspended', '«Desactivar ahora» needs the suspension')
await suspend(p.u, true); await rpc('license_deactivate', [p.id, MOD]); await rpc('license_deactivate', [p.id, MOD])
same([(await row(p.id)).now, (await row(p.id)).deactivate_at !== null, (await kinds(p.id)).slice(-2)], ['in_use', true, ['suspended', 'deactivated']], 'it marks the license once and moves nothing')
await suspend(p.u, false); same((await row(p.id)).deactivate_at, null, 'lifted: the mark goes')
p = await make('free'); await suspend(p.u, true); same(err(await rpc('license_deactivate', [p.id, MOD])), 'no_car', 'on no car: nothing to deactivate')

// ---- 7. the holder deletes the account (L13) ----------------------------------------------------------------------------------------------------
const remove = async (u) => { const a = await rpc('account_delete_prepare', [u]); if (!a.ok) return a; await q('delete from auth.users where id = $1', [u]); await rpc('account_delete_finish', [a.vehicles]); return a }
const admin = await person('admin'); p = await make('free'); await x.join(p.u, admin.v)
await link(p.u, admin.v, p.h); await renew(admin.v, p.h)
const more = { free: await grant(p.u), leaving: await grant(p.u), left: hash() }
await link(p.u, admin.v, more.left)
same(err(await unlink(admin.v, more.left, 'take')), 'ok', 'a second car, taken along'); more.leaving = (await one('select id from public.licenses where car_hash = $1', [more.left])).id
await q('update public.licenses set expiry_day = $2, issue_day = $2 where id = $1', [more.leaving, TODAY + 12]); more.free = (await one(`select id from public.licenses where holder = $1 and state = 'free'`, [p.u])).id
assert((await remove(p.u)).ok, 'a member deletes the account')
same(await st(p.id), ['in_use', admin.u, hex(p.h), admin.v, 30], 'in use, the car stays with the family: the administrator’s')
same(err(await renew(admin.v, p.h)), 'ok', 'and the car notices nothing')
same(await st(more.free), null, 'free: deleted'); same(await st(more.leaving), ['leaving', null, hex(more.left), admin.v, 12], 'leaving: kept without a holder')
b = await make('free'); r = await link(b.u, b.v, more.left); same([r.error, r.day - TODAY], ['slot_leaving', 13], 'until its last code ends: the car gets no other license')
same(err(await unlink(admin.v, more.left, 'take')), 'none', 'and nobody moves it')
await pass(13); same([err(await link(b.u, b.v, more.left)), await st(more.leaving)], ['ok', null], 'then it is deleted and the car gets one')
p = await make('leaving'); await remove(p.u); same([(await confirm(p.id, p.h)).ok, await st(p.id)], [true, null], 'or when the car confirms')
p = await make('in_use'); await remove(p.u); same(await st(p.id), ['waiting', null, hex(p.h), null, 30], 'the holder was alone: waiting on the car')
b = await person('next'); same((await link(b.u, b.v, p.h)).license, p.id, 'for the next account that links it')
p = await make('free'); await act(p.u, p.h); await remove(p.u); same((await st(p.id)).slice(0, 2), ['waiting', null], 'activated and not linked yet: waiting on the car')
for (const state of ['free', 'in_use', 'leaving']) { p = await make(state); await suspend(p.u, true); await remove(p.u); same(await st(p.id), null, `suspended ${state}: deleted`) }
c = await claimed(); await remove(c.b.u); await pass(8); same((await st(c.p.id)).slice(0, 2), ['in_use', c.p.u], 'the account that asked is deleted: the claim is over')
p = await make('in_use'); b = await person('m2'); await x.join(b.u, p.v); same([(await remove(p.u)).error, (await st(p.id))[1]], ['admin_with_members', p.u], 'an administrator with members is refused, and nothing moves')
p = await make('in_use'); await q('delete from auth.users where id = $1', [p.u]); same((await st(p.id)).slice(0, 2), ['waiting', null], 'an account deleted without the page: the same (0147: the deletion itself settles them)')

// ---- 8. privileges, the events, the guard ---------------------------------------------------------------------------------------------------------
for (const t of ['licenses', 'license_events']) {
  for (const role of ['anon', 'authenticated']) assert(!(await one(`select has_table_privilege($1, 'public.${t}', 'select, insert, update, delete, truncate, references, trigger') p`, [role])).p, `${role}: nothing on ${t}`)
  assert((await one('select relrowsecurity s from pg_class where relname = $1', [t])).s && !(await one('select 1 from pg_policies where tablename = $1', [t])), `${t}: row level security, no policy`)
}
const fns = await q(`select p.oid::regprocedure::text sig, p.proname n, p.proconfig c, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u,
  has_function_privilege('service_role', p.oid, 'execute') s from pg_proc p join pg_namespace k on k.oid = p.pronamespace where k.nspname = 'public' and p.proname ~ '^licenses?_' order by 1`)
assert(fns.length > 20 && fns.every((f) => !f.a && !f.u), `no client role may run any of the ${fns.length} functions`)
same(fns.filter((f) => f.s).map((f) => f.n), ['license_activate', 'license_claim_answer', 'license_confirm', 'license_deactivate', 'license_link', 'license_renew', 'license_signed', 'license_suspend_account', 'license_unlink'], 'the service role runs the state functions only')
assert(fns.every((f) => f.c?.includes('search_path=public')), 'every function has a fixed search_path')
for (const sql of [`update public.license_events set kind = 'left'`, 'delete from public.license_events']) { raised = ''; try { await q(sql) } catch (e) { raised = e.message } assert(raised.includes('el registro de licencias'), 'the events cannot be changed or deleted') }
assert((await rpc('licenses_convert')).raised?.includes('ya se usan'), 'once a license was used, the conversion refuses to run again')
p = await make('in_use'); await x.list(p.u); const kept = JSON.stringify(await row(p.id)); assert((await rpc('account_delete_prepare', [p.u])).ok, 'the step before the deletion')
same(JSON.stringify(await row(p.id)), kept, 'moves nothing (0147): the account may not be deleted after all'); await q('delete from auth.users where id = $1', [p.u]); same((await st(p.id))[0], 'waiting', 'and deleting an account of the list goes on without the conversion')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all checks passed (${count})`)
await x.db.close()
