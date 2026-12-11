// Runs migrations 0096 (installer activation), 0097 (the car reports its request code) and 0101 (activation flags) in an in-memory Postgres
// (PGlite) and checks 0101's rules end to end (specs/installer-activation.md, "Addendum (#192)"): the three flags (never issued, one code from
// two screens, one screen changing its code), that an issued car is not flagged, that a malformed code is ignored, that the check runs only when
// the code changes (or at the hourly refresh) and is idempotent, that nothing else is touched (flag only: no account, car, issue or request
// changes), that only a pseudonym is stored and returned, the moderators' list and the review mark, and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_activation_flags.mjs)
// The pieces of earlier migrations that 0097 calls (car_device_accept, car_store_status, the guest functions, the tables it reads) are STUBS
// here, only as far as they are touched; assert_moderator() is taken from 0014. Exit code 1 when any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, is_moderator boolean default false, banned_at timestamptz);
create table public.vehicles (id uuid primary key default gen_random_uuid(), created_by uuid);
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid, car_role text, primary key (vehicle_id, user_id));
create table public.car_devices (id uuid primary key default gen_random_uuid(), vehicle_id uuid not null references public.vehicles(id) on delete cascade, name text default 'x', revoked_at timestamptz, last_seen_at timestamptz);
create table public.car_orders (id uuid primary key default gen_random_uuid(), vehicle_id uuid, kind text, args jsonb, state text, created_at timestamptz default now(), expires_at timestamptz, taken_at timestamptz, device_id uuid, created_by uuid);
create table public.car_guest_requests (id uuid primary key default gen_random_uuid(), vehicle_id uuid, want text, state text, sent_at timestamptz, device_id uuid, created_at timestamptz default now(), expires_at timestamptz, created_by uuid);
create table public.car_diagnostics (id uuid primary key, vehicle_id uuid references public.vehicles(id) on delete cascade, device_id uuid, parts integer, received integer default 0, note text, apps jsonb, complete boolean default false, created_at timestamptz default now(), completed_at timestamptz, issue_claimed_at timestamptz, issue_number integer);
create table public.car_diagnostic_parts (diagnostic_id uuid references public.car_diagnostics(id) on delete cascade, part integer, data text, primary key (diagnostic_id, part));
create function public.car_device_accept(p_device uuid, p_ts bigint, p_kind text default null) returns table (accepted_vehicle uuid, reject_reason text)
  language sql stable as $$ select d.vehicle_id, case when d.revoked_at is not null then 'revoked' end from public.car_devices d where d.id = p_device $$;
create function public.car_orders_expire(p uuid) returns void language sql as $$ select 1 $$;
create function public.car_store_status(a uuid, b uuid, c jsonb, d boolean) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.car_guest_store(a uuid, b uuid, c jsonb) returns jsonb language sql as $$ select null::jsonb $$;
create function public.car_guest_expire(a uuid) returns void language sql as $$ select 1 $$;
create function public.car_order_sender(a text) returns text language sql as $$ select null::text $$;
grant select (id, vehicle_id, name, last_seen_at, revoked_at) on public.car_devices to authenticated;
`)
const mig14 = fs.readFileSync(new URL('0014_admin_rpcs.sql', MIGRATIONS), 'utf8')
await db.exec(/create function public\.assert_moderator\(\)[\s\S]*?\$\$;/.exec(mig14)[0])
for (const f of ['0096_installer_activation.sql', '0097_installer_activation_car_code.sql', '0101_car_activation_flags.sql']) await db.exec(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
console.log('migrations applied')

const u = async (email, mod = false) => { const r = await db.query('insert into auth.users(email) values ($1) returning id', [email]); const id = r.rows[0].id; await db.query('insert into public.profiles(id,display_name,is_moderator) values ($1,$2,$3)', [id, email.split('@')[0], mod]); return id }
const MOD = await u('mod@example.com', true), T1 = await u('t1@example.com'), T2 = await u('t2@example.com'), T3 = await u('t3@example.com'), OUT = await u('out@example.com')
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const all = async (sql, params) => (await db.query(sql, params)).rows
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } if (bits) out += ALPHA[(acc << (5 - bits)) & 31]; return out }
const codeOf = (hash) => { const d = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), hash])).digest(); const s = b32(hash) + b32(d.subarray(0, 3)).slice(0, 4); return s.match(/.{4}/g).join('-') }
const hex = (b) => Buffer.from(b).toString('hex')

// setup: three listed accounts, each with a vehicle and a screen; one car (HA) issued to T1, one (HB) issued to T2, HC and HD never issued
await as(MOD)
for (const e of ['t1@example.com', 't2@example.com', 't3@example.com']) await rpc('admin_installer_activation_add', [e])
const HA = crypto.randomBytes(10), HB = crypto.randomBytes(10), HC = crypto.randomBytes(10), HD = crypto.randomBytes(10)
const CA = codeOf(HA), CB = codeOf(HB), CC = codeOf(HC), CD = codeOf(HD)
const day = Math.floor(Date.now() / 86400000)
const issue = (user, h) => rpc('installer_activation_record', [user, hex(h), 1, day, day + 14, crypto.randomBytes(4).toString('hex')])
assert((await issue(T1, HA)).ok === true && (await issue(T2, HB)).ok === true, 'setup: HA issued to T1, HB issued to T2')
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T1])).id
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T2])).id
const V3 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T3])).id
const dev = async (v) => (await q('insert into public.car_devices(vehicle_id, last_seen_at) values ($1, now()) returning id', [v])).id
const D1 = await dev(V1), D2 = await dev(V2), D3 = await dev(V3)
const poll = (d, act) => rpc('car_poll_orders', [d, 1, null, null, act === undefined ? null : JSON.stringify(act)])
const flags = (d) => all(`select kind, encode(car_hash,'hex') car_hash, encode(prev_hash,'hex') prev_hash, first_flagged_at, last_flagged_at, reviewed_at from public.car_activation_flags ${d ? `where device_id = '${d}'` : ''} order by id`)
const count = async () => (await q('select count(*)::int c from public.car_activation_flags')).c
const snapshot = async () => JSON.stringify({
  accounts: await all('select user_id, max_cars, revoked_at, daily_limit from public.installer_activation_accounts order by user_id'),
  cars: await all('select user_id, encode(car_hash,\'hex\') h, issue_count from public.installer_activation_cars order by user_id, car_hash'),
  issues: (await q('select count(*)::int c from public.installer_activation_issues')).c,
  requests: (await q('select count(*)::int c from public.installer_activation_requests')).c,
  devices: await all('select id, revoked_at from public.car_devices order by id'),
})

// 1. an issued car is not flagged -------------------------------------------------------------------------------------------------------------------
let r = await poll(D1, { req: CA })
assert(r.ok === true && Object.keys(r).join() === 'ok,orders', 'issued: the poll reply is unchanged')
assert((await count()) === 0, 'issued: a car whose code was issued is not flagged')
await poll(D1, { req: CA }); await poll(D1, { req: CA })
assert((await count()) === 0, 'issued: and stays unflagged on the next polls')

// 2. never issued -------------------------------------------------------------------------------------------------------------------------------------
r = await poll(D3, { req: CC })
assert(r.ok === true && Object.keys(r).join() === 'ok,orders', 'never issued: the poll goes on and its reply is unchanged')
let f = await flags(D3)
assert(f.length === 1 && f[0].kind === 'never_issued' && f[0].car_hash === hex(HC) && f[0].prev_hash === null && f[0].reviewed_at === null, 'never issued: one flag with the hash of the reported code: ' + JSON.stringify(f))
await poll(D3, { req: CC }); await poll(D3, { req: CC })
assert((await flags(D3)).length === 1, 'never issued: the same code polled again adds nothing')

// 3. the cost on the poll: unchanged -> no check; changed or hourly -> check ---------------------------------------------------------------------------
await db.query(`update public.car_activation_flags set last_flagged_at = now() - interval '5 days' where device_id = $1`, [D3])
await poll(D3, { req: CC })
let lf = (await flags(D3))[0].last_flagged_at
assert(Date.now() - lf.getTime() > 4 * 86400000, 'cost: an unchanged code stored less than an hour ago runs no check (the flag is untouched)')
await db.query(`update public.car_devices set act_seen_at = now() - interval '2 hours' where id = $1`, [D3])
await poll(D3, { req: CC })
lf = (await flags(D3))[0].last_flagged_at
assert(Date.now() - lf.getTime() < 60000 && (await flags(D3)).length === 1, 'cost: at the hourly refresh the check runs again, and the flag is the same one (idempotent), seen again')
// a car that was already reporting when the migration was applied (its code stored, no flag yet) is evaluated at the next hourly refresh
await db.query(`delete from public.car_activation_flags where device_id = $1`, [D3])
await poll(D3, { req: CC })
assert((await flags(D3)).length === 0, 'cost: a code that is stored and fresh is not re-evaluated by a poll')
await db.query(`update public.car_devices set act_seen_at = now() - interval '2 hours' where id = $1`, [D3])
await poll(D3, { req: CC })
assert((await flags(D3)).length === 1, 'migration time: an already stored code is evaluated within an hour of the first poll after it')

// 4. the code is issued later (the one-click re-issue): the flag stays as a record and says it no longer applies -----------------------------------------
await as(MOD)
let list = await rpc('admin_car_activation_flags')
let fl = list.find((x) => x.device_id === D3)
assert(fl.kind === 'never_issued' && fl.applies_now === true && fl.linked === true && fl.car_hash === hex(HC) && fl.reviewed_at === null, 'moderators: the never_issued flag applies now: ' + JSON.stringify(fl))
assert(fl.owner_email === 't3@example.com' && fl.owner_name === 't3', 'moderators: they see the account that owns the vehicle')
assert((await issue(T3, HC)).ok === true, 'setup: a code is issued to T3 for HC')
list = await rpc('admin_car_activation_flags'); fl = list.find((x) => x.device_id === D3)
assert(fl && fl.applies_now === false, 'moderators: once an install code exists for it the flag stays on record but no longer applies')
await db.query(`delete from public.car_activation_flags`)
await db.query(`update public.car_devices set act_car_hash = null, act_seen_at = null where id = $1`, [D3])

// 5. the same code from two screens --------------------------------------------------------------------------------------------------------------------
await poll(D2, { req: CA })           // D1 (T1's) already reports CA; D2 is T2's screen and now reports the same code
let f1 = await flags(D1), f2 = await flags(D2)
assert(f1.length === 1 && f1[0].kind === 'shared_code' && f1[0].car_hash === hex(HA), 'two screens: the first screen is flagged shared_code: ' + JSON.stringify(f1))
assert(f2.some((x) => x.kind === 'shared_code' && x.car_hash === hex(HA)) && !f2.some((x) => x.kind === 'never_issued'), 'two screens: and so is the second (HA is an issued car: no never_issued)')
await as(MOD); list = await rpc('admin_car_activation_flags')
let s1 = list.find((x) => x.device_id === D1 && x.kind === 'shared_code')
assert(s1.applies_now === true && s1.peers.length === 1 && s1.peers[0].email === 't2@example.com', 'two screens: a moderator sees who the other screen belongs to: ' + JSON.stringify(s1.peers))
await poll(D2, { req: CA }); await poll(D1, { req: CA })
assert((await flags(D1)).length === 1 && (await flags(D2)).filter((x) => x.kind === 'shared_code').length === 1, 'two screens: polling again adds nothing')
const n = await count()
// a third screen with the same code: flagged, and the others are not duplicated
await poll(D3, { req: CA })
assert((await flags(D3)).filter((x) => x.kind === 'shared_code').length === 1 && (await flags(D1)).length === 1 && (await count()) === n + 1 + (await flags(D3)).filter((x) => x.kind !== 'shared_code').length, 'three screens: the third is flagged once, the others keep their one flag')
await db.query(`update public.car_devices set revoked_at = now() where id in ($1, $2)`, [D2, D3])
list = await rpc('admin_car_activation_flags'); s1 = list.find((x) => x.device_id === D1 && x.kind === 'shared_code')
assert(s1.applies_now === false && s1.peers.length === 0, 'two screens: once the other screens are unlinked the flag stays but no longer applies')
const s2 = list.find((x) => x.device_id === D2 && x.kind === 'shared_code')
assert(s2.linked === false && s2.applies_now === false, 'unlinked screen: its flag stays on record (the evidence is not erased by unlinking) and says unlinked')
await db.query(`update public.car_devices set revoked_at = null where id in ($1, $2)`, [D2, D3])
await db.query(`delete from public.car_activation_flags`)
await db.query(`update public.car_devices set act_car_hash = null, act_seen_at = null where id in ($1, $2)`, [D2, D3])
await db.query(`update public.car_devices set act_car_hash = $1, act_seen_at = now() where id = $2`, [HB, D2])

// 6. one screen changes its code ------------------------------------------------------------------------------------------------------------------------
await poll(D1, { req: CB })            // D1 reported CA; now CB (issued, to T2) and D2 reports CB too
f1 = await flags(D1)
assert(f1.some((x) => x.kind === 'changed_code' && x.car_hash === hex(HB) && x.prev_hash === hex(HA)), 'changed: the screen that reports another code is flagged changed_code with the new and the previous hash: ' + JSON.stringify(f1))
await poll(D1, { req: CB }); await db.query(`update public.car_devices set act_seen_at = now() - interval '2 hours' where id = $1`, [D1]); await poll(D1, { req: CB })
assert((await flags(D1)).filter((x) => x.kind === 'changed_code').length === 1, 'changed: the same change seen again (also at the hourly refresh) is one flag')
await poll(D1, { req: CA })
assert((await flags(D1)).filter((x) => x.kind === 'changed_code').length === 2, 'changed: changing back is a second change, a second flag')
assert(!(await flags(D2)).some((x) => x.kind === 'changed_code'), 'changed: a screen that did not change is not flagged for it')
await db.query(`delete from public.car_activation_flags`)
// the first report is not a change
const D5 = await dev(V3); await poll(D5, { req: CB })
assert(!(await flags(D5)).some((x) => x.kind === 'changed_code'), 'changed: the first code a screen ever reports is not a change')
await db.query('delete from public.car_devices where id = $1', [D5])
await db.query(`delete from public.car_activation_flags`)
await db.query(`update public.car_devices set act_car_hash = null, act_seen_at = null`)

// 7. malformed codes are ignored: no flag, no refusal --------------------------------------------------------------------------------------------------
for (const [name, act] of [['bad check', { req: 'AYVS-TRMY-CGAQ-5FQR-AH6A' }], ['extra key', { req: CD, id: 'x' }], ['number', { req: 5 }], ['no req', {}], ['array', [CD]], ['string', CD], ['json null', null], ['wrong alphabet', { req: '0YVS-TRMY-CGAQ-5FQR-AH6A' }], ['too long', { req: CD + '-AAAA' }]]) {
  const x = await poll(D3, act)
  assert(x.ok === true, `malformed (${name}): the poll goes on`)
}
assert((await count()) === 0 && (await q('select act_car_hash h from public.car_devices where id = $1', [D3])).h === null, 'malformed: nothing stored and nothing flagged')
assert((await poll(D3)).ok === true && (await count()) === 0, 'a poll without act flags nothing')
r = await rpc('car_poll_orders', [D3, 1, null, null]); assert(r.ok === true && (await count()) === 0, 'a call without p_act (an older car-device) still works and flags nothing')
// a revoked screen is not evaluated
await db.query(`update public.car_devices set revoked_at = now() where id = $1`, [D3]); await poll(D3, { req: CD })
assert((await count()) === 0, 'a revoked screen stores and flags nothing')
await db.query(`update public.car_devices set revoked_at = null where id = $1`, [D3])

// 8. flag only: nothing else is touched, nothing about the owner ------------------------------------------------------------------------------------------
await poll(D1, { req: CA })             // an issued car: no flag
const before = await snapshot()
await poll(D3, { req: CD }); await poll(D1, { req: CD })        // never issued, two screens, changed
const kinds = new Set((await all('select kind from public.car_activation_flags')).map((x) => x.kind))
assert(kinds.size === 3 && kinds.has('never_issued') && kinds.has('shared_code') && kinds.has('changed_code'), 'all three kinds were produced: ' + [...kinds].join())
const after = await snapshot()
assert(after === before, 'flag only: no account, car set, issue, request or screen changed (nothing automatic, nothing suspended)')
for (const [t, who] of [[T1, 'T1'], [T3, 'T3']]) {
  await as(t)
  const mine = JSON.stringify(await rpc('my_installer_activation'))
  assert(!/flag|never_issued|shared_code|changed_code/.test(mine), `owner ${who}: their own status says nothing about flags`)
  assert((await rpc('admin_car_activation_flags')).raised?.includes('No autorizado'), `owner ${who}: cannot read the flags`)
  const tp = await q(`select has_table_privilege('authenticated','public.car_activation_flags','select') s`)
  assert(tp.s === false, 'owner: no table privilege')
}

// 9. a pseudonym only -----------------------------------------------------------------------------------------------------------------------------------------
await as(MOD); list = await rpc('admin_car_activation_flags')
const dump = JSON.stringify(list) + JSON.stringify(await all('select * from public.car_activation_flags'))
for (const code of [CA, CB, CC, CD]) assert(!dump.includes(code) && !dump.includes(code.replace(/-/g, '')), 'pseudonym: the request code text is never stored or returned (' + code.slice(0, 4) + ')')
const cols = await all(`select column_name, data_type from information_schema.columns where table_name = 'car_activation_flags' order by ordinal_position`)
assert(cols.filter((c) => c.data_type === 'bytea').map((c) => c.column_name).join() === 'car_hash,prev_hash', 'pseudonym: the only identifiers are the two 10-byte hashes')
assert(list.every((x) => /^[0-9a-f]{20}$/.test(x.car_hash)), 'pseudonym: the list returns 20-hex hashes')
assert(list.length >= 3 && list.every((x) => !('serial' in x) && !('request_code' in x)), 'pseudonym: no serial or code field')

// 10. moderators: ordering, review, the same finding does not reopen it ----------------------------------------------------------------------------------
const top = list[0]
assert(list.every((x) => x.reviewed_at === null), 'moderators: all open at first')
assert(!(await rpc('admin_car_activation_flag_review', [top.id, true, ' parece una pantalla reemplazada '])).raised, 'review: a moderator marks one reviewed')
list = await rpc('admin_car_activation_flags')
const rv = list.find((x) => x.id === top.id)
assert(rv.reviewed_at && rv.review_note === 'parece una pantalla reemplazada' && list[list.length - 1].id === top.id, 'review: it keeps its note and goes to the end of the list')
await db.query(`update public.car_devices set act_seen_at = now() - interval '2 hours' where id = $1`, [top.device_id]); await poll(top.device_id, { req: top.car_hash === hex(HD) ? CD : codeOf(Buffer.from(top.car_hash, 'hex')) })
assert((await q('select reviewed_at from public.car_activation_flags where id = $1', [top.id])).reviewed_at !== null, 'review: the same finding seen again does not reopen it')
await rpc('admin_car_activation_flag_review', [top.id, false]); assert((await q('select reviewed_at, review_note, reviewed_by from public.car_activation_flags where id = $1', [top.id])).reviewed_at === null, 'review: it can be reopened')
assert((await rpc('admin_car_activation_flag_review', [999999])).raised?.includes('no existe'), 'review: an unknown flag says so')
assert((await rpc('admin_car_activation_flag_review', [top.id, true, 'x'.repeat(301)])).raised, 'review: a note over 300 characters is refused')
await as(OUT); assert((await rpc('admin_car_activation_flag_review', [top.id])).raised?.includes('No autorizado'), 'review: a non-moderator cannot')
await as(null); assert((await rpc('admin_car_activation_flags')).raised, 'no session: refused')

// 11. unlinking keeps the record; deleting the screen deletes it ---------------------------------------------------------------------------------------------
await as(MOD)
const dd = (await rpc('admin_car_activation_flags'))[0].device_id
const withDev = (await flags(dd)).length
await db.query('update public.car_devices set revoked_at = now() where id = $1', [dd])
assert((await flags(dd)).length === withDev, 'unlink: the flags of a screen survive its unlinking (the evidence is not erased)')
await db.query('delete from public.car_devices where id = $1', [dd])
assert((await flags(dd)).length === 0, 'delete: the flags go with the screen row')

// 12. privileges ----------------------------------------------------------------------------------------------------------------------------------------------------
const fp = async (role, fn) => (await q(`select has_function_privilege('${role}', '${fn}', 'execute') x`)).x
for (const fn of ['car_activation_check(uuid,bytea,bytea)', 'car_act_store(uuid,jsonb)'])
  for (const role of ['anon', 'authenticated', 'service_role']) assert(!(await fp(role, 'public.' + fn)), `${role} cannot run ${fn.split('(')[0]}`)
for (const fn of ['admin_car_activation_flags()', 'admin_car_activation_flag_review(bigint,boolean,text)'])
  assert(!(await fp('anon', 'public.' + fn)) && (await fp('authenticated', 'public.' + fn)), `${fn.split('(')[0]}: authenticated only, no anon`)
for (const role of ['anon', 'authenticated']) {
  const t = await q(`select has_table_privilege('${role}', 'public.car_activation_flags', 'select') s, has_table_privilege('${role}', 'public.car_activation_flags', 'insert') i, has_table_privilege('${role}', 'public.car_activation_flags', 'update') u, has_table_privilege('${role}', 'public.car_activation_flags', 'delete') d`)
  assert(!t.s && !t.i && !t.u && !t.d, `${role} has no privilege on car_activation_flags`)
}
assert((await q(`select relrowsecurity r from pg_class where oid = 'public.car_activation_flags'::regclass`)).r === true && (await q(`select count(*)::int c from pg_policies where tablename = 'car_activation_flags'`)).c === 0, 'RLS on, no policy')
assert((await q(`select count(*)::int c from pg_proc where proname in ('car_act_store','car_poll_orders')`)).c === 2, 'one overload each of car_act_store and car_poll_orders')
console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'ALL CHECKS PASSED')
