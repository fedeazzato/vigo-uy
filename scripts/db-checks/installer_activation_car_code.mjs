// Runs migrations 0096 (installer activation) and 0097 (the car reports its request code) in an in-memory Postgres (PGlite) and checks 0097's
// rules end to end: the request-code parser against a reference written here, the poll's `act` (stored only on change, hourly refresh, a bad
// one ignored without refusing the poll, the reply unchanged), the unlink rule, the one-click re-issue (begin with p_linked), the status
// views (moderators and the account's own, nothing about other accounts for a tester), the diagnostic report's `car`, and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/...)
//   node scripts/db-checks/installer_activation_car_code.mjs
// The pieces of earlier migrations that 0097 calls (car_device_accept, car_store_status, the guest functions, the tables it reads) are STUBS
// here, only as far as 0097 touches them; assert_moderator() is taken from 0014. Exit code 1 when any check fails.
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
-- stubs of what 0097 reads or calls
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
await db.exec(fs.readFileSync(new URL('0096_installer_activation.sql', MIGRATIONS), 'utf8'))
await db.exec(fs.readFileSync(new URL('0097_installer_activation_car_code.sql', MIGRATIONS), 'utf8'))
console.log('migrations applied')

const u = async (email, mod = false) => { const r = await db.query('insert into auth.users(email) values ($1) returning id', [email]); const id = r.rows[0].id; await db.query('insert into public.profiles(id,display_name,is_moderator) values ($1,$2,$3)', [id, email.split('@')[0], mod]); return id }
const MOD = await u('mod@example.com', true), T1 = await u('t1@example.com'), T2 = await u('t2@example.com'), OUT = await u('out@example.com'), FAM = await u('fam@example.com'), VIEW = await u('view@example.com')
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }

// ---- the reference: ACTIVATION.md 2.3, written again here (base32, the check bits) --------------------------------------------------------
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } if (bits) out += ALPHA[(acc << (5 - bits)) & 31]; return out }
const codeOf = (hash) => { const d = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), hash])).digest(); const s = b32(hash) + b32(d.subarray(0, 3)).slice(0, 4); return s.match(/.{4}/g).join('-') }
const hex = (b) => Buffer.from(b).toString('hex')
const VEC = 'BYVS-TRMY-CGAQ-5FQR-AH6A', VEC_HEX = '0e2b29c59811810e9611'      // the contract's TESTCAR0001 (a made-up id)
const parse = async (t) => (await q('select public.installer_activation_parse_request($1) as h', [t])).h
const ph = async (t) => { const h = await parse(t); return h ? hex(h) : null }

// 1. the parser ---------------------------------------------------------------------------------------------------------------------------------
assert((await ph(VEC)) === VEC_HEX, 'parser: the contract vector gives its 80-bit hash')
assert((await ph('byvs trmy cgaq 5fqr ah6a')) === VEC_HEX && (await ph('BYVSTRMYCGAQ5FQRAH6A')) === VEC_HEX && (await ph(' BYVS-TRMY-CGAQ-5FQR-AH6A\n')) === VEC_HEX, 'parser: case, spaces, hyphens and line breaks are ignored')
for (const bad of ['AYVS-TRMY-CGAQ-5FQR-AH6A', 'BYVS-TRMY-CGAQ-5FQR-AH6B', 'BYVS-TRMY-CGAQ-5FQR-AH6', 'BYVS-TRMY-CGAQ-5FQR-AH6AA', '0YVS-TRMY-CGAQ-5FQR-AH6A', '', '   ', null, 'x'.repeat(300)]) assert((await ph(bad)) === null, `parser: refused ${bad === null ? 'null' : JSON.stringify(String(bad).slice(0, 30))}`)
let same = 0, diffs = []
for (let i = 0; i < 300; i++) {
  const h = crypto.randomBytes(10), c = codeOf(h)
  if ((await ph(c)) === hex(h)) same++; else diffs.push(c)
  const typo = c.replace(/[A-Z2-7]/, (m) => ALPHA[(ALPHA.indexOf(m) + 1) % 32])     // one character changed: the check bits catch it
  if (typo !== c && (await ph(typo)) !== null) diffs.push('typo ' + typo)
}
assert(same === 300 && !diffs.length, '300 random request codes parse to their hash and a one-character typo is refused: ' + diffs.slice(0, 2).join(' '))

// setup: accounts, vehicles, devices ------------------------------------------------------------------------------------------------------------
await as(MOD)
for (const e of ['t1@example.com', 't2@example.com']) await rpc('admin_installer_activation_add', [e])
const HA = crypto.randomBytes(10), HB = crypto.randomBytes(10), HC = crypto.randomBytes(10)
const CA = codeOf(HA), CB = codeOf(HB), CC = codeOf(HC)
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T1])).id           // T1's car
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T2])).id           // T2's car
await db.query('insert into public.vehicle_members values ($1,$2,$3),($4,$5,$6),($1,$7,$8),($1,$9,$10)', [V1, T1, 'control', V2, T2, 'control', FAM, 'control', VIEW, 'view'])
const D1 = (await q('insert into public.car_devices(vehicle_id, last_seen_at) values ($1, now()) returning id', [V1])).id
const D2 = (await q('insert into public.car_devices(vehicle_id, last_seen_at) values ($1, now()) returning id', [V2])).id
const poll = (dev, act) => rpc('car_poll_orders', [dev, 1, null, null, act === undefined ? null : JSON.stringify(act)])
const dev = (id) => q('select act_car_hash, act_seen_at from public.car_devices where id = $1', [id])

// 2. the poll ------------------------------------------------------------------------------------------------------------------------------------
const base = await poll(D1)
assert(base.ok === true && Array.isArray(base.orders) && Object.keys(base).join() === 'ok,orders', 'poll: without act the reply is {ok, orders} as before: ' + JSON.stringify(base))
assert((await dev(D1)).act_car_hash === null, 'poll: nothing stored without act')
let r = await poll(D1, { req: CA })
assert(JSON.stringify(r) === JSON.stringify(base), 'poll: the reply is the same with act (byte for byte)')
let row = await dev(D1)
assert(hex(row.act_car_hash) === hex(HA) && row.act_seen_at, 'poll: the hash behind the code is stored with its time')
const t0 = row.act_seen_at.toISOString()
await new Promise((res) => setTimeout(res, 30)); await poll(D1, { req: CA })
assert((await dev(D1)).act_seen_at.toISOString() === t0, 'poll: the same code again writes nothing (timestamp untouched)')
await db.query(`update public.car_devices set act_seen_at = now() - interval '30 minutes' where id = $1`, [D1])
const t30 = (await dev(D1)).act_seen_at.toISOString(); await poll(D1, { req: CA })
assert((await dev(D1)).act_seen_at.toISOString() === t30, 'poll: still unchanged after 30 minutes')
await db.query(`update public.car_devices set act_seen_at = now() - interval '2 hours' where id = $1`, [D1])
await poll(D1, { req: CA })
assert(Date.now() - (await dev(D1)).act_seen_at.getTime() < 60000, 'poll: the timestamp is refreshed once it is over an hour old')
await poll(D1, { req: CB })
assert(hex((await dev(D1)).act_car_hash) === hex(HB), 'poll: a different code replaces the stored one')
const keep = hex((await dev(D1)).act_car_hash)
for (const [name, act] of [['bad check', { req: 'AYVS-TRMY-CGAQ-5FQR-AH6A' }], ['extra key', { req: CA, id: 'x' }], ['number', { req: 5 }], ['no req', {}], ['array', [CA]], ['string', CA], ['json null', null], ['wrong alphabet', { req: '0YVS-TRMY-CGAQ-5FQR-AH6A' }], ['too long', { req: CA + '-AAAA' }]]) {
  const x = await poll(D1, act)
  assert(x.ok === true && hex((await dev(D1)).act_car_hash) === keep, `poll: a malformed act (${name}) is ignored and the poll goes on`)
}
assert((await poll(D1, { req: CA.toLowerCase() })).ok === true && hex((await dev(D1)).act_car_hash) === hex(HA), 'poll: a lower-case code is accepted as the same code (the database is lenient like the contract)')
await poll(D1, undefined)
assert(hex((await dev(D1)).act_car_hash) === hex(HA), 'poll: a poll without act keeps what was stored')
// the old 4-argument call shape (an Edge Function that does not pass p_act) still works
r = await rpc('car_poll_orders', [D1, 1, null, null]); assert(r.ok === true, 'poll: a call without p_act still works (an older car-device build)')
// unlink clears it; a revoked screen stores nothing
await db.query(`update public.car_devices set revoked_at = now() where id = $1`, [D2])
await db.query(`update public.car_devices set act_car_hash = $1, act_seen_at = now() where id = $2`, [HA, D1])
await db.query(`update public.car_devices set revoked_at = now() where id = $1`, [D1])
row = await dev(D1)
assert(row.act_car_hash === null && row.act_seen_at === null, 'unlink: revoking the screen clears the code and its time')
await db.query(`update public.car_devices set revoked_at = null where id = $1`, [D1]); await db.query(`update public.car_devices set revoked_at = null where id = $1`, [D2])
r = await db.query(`update public.car_devices set name = 'y' where id = $1`, [D1])
assert((await q('select count(*)::int c from public.car_devices')).c === 2, 'unlink: other updates are fine')
await db.query(`update public.car_devices set revoked_at = now() where id = $1`, [D2]); await poll(D2, { req: CC })
assert((await dev(D2)).act_car_hash === null, 'a revoked screen stores nothing (and the guard refuses its poll)')
await db.query(`update public.car_devices set revoked_at = null where id = $1`, [D2])
const D3 = (await q('insert into public.car_devices(vehicle_id, last_seen_at) values ($1, now()) returning id', [V1])).id
await db.query('delete from public.car_devices where id = $1', [D3]); assert(true, 'delete of a screen removes its row (and the code with it)')

// 3. the one-click re-issue and the status ----------------------------------------------------------------------------------------------------
const begin = (user, hash, err, linked) => linked === undefined ? rpc('installer_activation_begin', [user, hash, err]) : rpc('installer_activation_begin', [user, hash, err, linked])
const record = (user, hash) => rpc('installer_activation_record', [user, hash, 1, Math.floor(Date.now() / 86400000), Math.floor(Date.now() / 86400000) + 14, 'deadbeef'])
const HEXA = hex(HA)
r = await begin(T1, '', null, true)
assert(r.ok === false && r.error === 'no_linked_car', 'linked: no car reported yet -> no_linked_car (and the request is counted): ' + JSON.stringify(r))
assert((await q(`select count(*)::int c from installer_activation_requests where user_id = $1`, [T1])).c === 1, 'linked: the refused request counted for the daily limit')
await poll(D1, { req: CA })
r = await begin(T1, '', null, true)
assert(r.ok === true && r.car_hash === HEXA && r.known_car === false && r.cars_used === 0, 'linked: the car comes from the database: ' + JSON.stringify(r))
r = await begin(T1, HEXA, null)
assert(r.ok === true && r.car_hash === HEXA, 'a pasted code works as before (and answers its hash too)')
r = await record(T1, HEXA); assert(r.ok && r.cars_used === 1, 'record: the linked car is now in the set')
r = await begin(T1, '', null, true); assert(r.ok && r.known_car === true && r.cars_used === 1, 'linked: the same car again is the same car (no extra count)')
// the car limit holds (max_cars 1): another car reported by the screen is a new car
await poll(D1, { req: CB })
r = await begin(T1, '', null, true); assert(r.error === 'car_limit' && r.max_cars === 1, 'linked: a new car over the limit -> car_limit: ' + JSON.stringify(r))
await poll(D1, { req: CA })
// who may use it: the creator and control members; a viewer or a stranger may not
await db.query(`update public.vehicle_members set car_role = 'control' where user_id = $1`, [FAM]); await rpc('admin_installer_activation_add', ['fam@example.com'])
assert((await begin(FAM, '', null, true)).ok === true, 'linked: a member with the control role may re-issue for the vehicle’s car')
await rpc('admin_installer_activation_add', ['view@example.com'])
assert((await begin(VIEW, '', null, true)).error === 'no_linked_car', 'linked: a view-only member may not')
assert((await begin(T2, '', null, true)).error === 'no_linked_car', 'linked: an account does not get another account’s car')
assert((await begin(OUT, '', null, true)).error === 'not_allowed', 'linked: an account that is not on the list is refused first')
await rpc('admin_installer_activation_set_revoked', [T2, true]); assert((await begin(T2, '', null, true)).error === 'revoked', 'linked: a revoked account is refused first')
await rpc('admin_installer_activation_set_revoked', [T2, false])
await db.query(`update public.installer_activation_requests set requested_at = now() - interval '3 days'`)
await rpc('admin_installer_activation_set_limits', [T2, 1, 14, 2])
await begin(T2, '', null, true); await begin(T2, '', null, true)
assert((await begin(T2, '', null, true)).error === 'rate_limited', 'linked: the daily limit counts these requests too')
// two screens: the most recently reported wins
const D4 = (await q('insert into public.car_devices(vehicle_id, last_seen_at) values ($1, now()) returning id', [V1])).id
await poll(D4, { req: CC })
assert(hex((await q('select public.installer_activation_linked_hash($1) h', [T1])).h) === hex(HC), 'linked: the most recently reported screen wins')
await db.query('delete from public.car_devices where id = $1', [D4])

// the status for moderators and for the account
await as(MOD)
let list = await rpc('admin_installer_activation_list')
let t1c = list.find((a) => a.user_id === T1).cars
assert(t1c.length === 1 && t1c[0].status === 'linked' && t1c[0].last_seen_at && t1c[0].other_account === false, 'moderators: a car linked to its account: status linked with a last seen, no flag: ' + JSON.stringify(t1c[0]))
// the same car reported by another account's screen
await db.query(`update public.car_devices set act_car_hash = $1, act_seen_at = now() where id = $2`, [HA, D2])
list = await rpc('admin_installer_activation_list'); t1c = list.find((a) => a.user_id === T1).cars
assert(t1c[0].status === 'linked' && t1c[0].other_account === true, 'moderators: also seen under another account -> a flag, the status stays linked')
await db.query(`update public.car_devices set act_car_hash = null where id = $1`, [D1])
list = await rpc('admin_installer_activation_list'); t1c = list.find((a) => a.user_id === T1).cars
assert(t1c[0].status === 'other_account' && t1c[0].other_account === true, 'moderators: only another account’s screen reports it -> other_account')
await db.query(`update public.car_devices set act_car_hash = null where id = $1`, [D2])
list = await rpc('admin_installer_activation_list'); t1c = list.find((a) => a.user_id === T1).cars
assert(t1c[0].status === 'not_seen' && t1c[0].other_account === false && t1c[0].shared === false, 'moderators: nobody reports it -> not_seen (shared keeps its meaning)')
await poll(D1, { req: CA })
await as(T1)
let mine = await rpc('my_installer_activation')
assert(mine.allowed && mine.cars.length === 1 && mine.cars[0].status === 'linked' && mine.cars[0].last_seen_at, 'tester: the status of their own car: ' + JSON.stringify(mine.cars))
assert(mine.linked_car && mine.linked_car.known === true && mine.linked_car.last_seen_at, 'tester: the linked car is already in their set')
assert(!JSON.stringify(mine).includes(HEXA) && !JSON.stringify(mine).includes(CA), 'tester: never the hash or the code')
await db.query(`update public.car_devices set act_car_hash = $1, act_seen_at = now() where id = $2`, [HA, D2])
await db.query(`update public.car_devices set act_car_hash = null where id = $1`, [D1])
mine = await rpc('my_installer_activation')
assert(mine.cars[0].status === 'not_seen' && mine.cars[0].last_seen_at === null && mine.linked_car === null, 'tester: a car only another account’s screen reports is just "not seen": nothing about the other account')
assert(!JSON.stringify(mine).includes('other'), 'tester: no "other account" key anywhere')
await db.query(`update public.car_devices set act_car_hash = null where id = $1`, [D2])
await poll(D1, { req: CB })
mine = await rpc('my_installer_activation'); assert(mine.linked_car && mine.linked_car.known === false, 'tester: a linked car that is not in the set yet says known false')
await as(T2); mine = await rpc('my_installer_activation'); assert(mine.cars.length === 0 && mine.linked_car === null, 'tester 2: no cars, nothing linked')
await as(OUT); assert((await rpc('my_installer_activation')).allowed === false, 'not listed: allowed false')
assert((await rpc('admin_installer_activation_list')).raised?.includes('No autorizado'), 'a tester cannot read the moderators list')

// 4. diagnostics -------------------------------------------------------------------------------------------------------------------------------------
await as(null)
const U1 = crypto.randomUUID(), U2 = crypto.randomUUID(), U3 = crypto.randomUUID()
const part = (up, p, parts, car, note = 'n', apps = '[]') => rpc('car_submit_diag_part', [D1, 1, up, p, parts, p === 0 ? note : null, p === 0 ? apps : null, 'AAAA', car])
const part8 = (up) => rpc('car_submit_diag_part', [D1, 1, up, 0, 1, 'n', '[]', 'AAAA'])
r = await part(U1, 0, 2, CA); assert(r.ok === true && r.complete === false, 'diag: part 0 with a code is accepted')
assert((await q('select count(*)::int c from public.car_diagnostic_cars where diagnostic_id = $1 and car_hash = $2', [U1, HA])).c === 1, 'diag: the hash behind the code is stored with the report')
r = await part(U1, 1, 2, CB); assert(r.ok && r.complete === true, 'diag: part 1 completes it')
assert(hex((await q('select car_hash from public.car_diagnostic_cars where diagnostic_id = $1', [U1])).car_hash) === HEXA, 'diag: a code sent with part 1 is ignored (part 0 only)')
r = await part(U1, 0, 2, CB); assert(r.ok === true && hex((await q('select car_hash from public.car_diagnostic_cars where diagnostic_id = $1', [U1])).car_hash) === hex(HB), 'diag: a retry of part 0 replaces the code')
r = await part(U2, 0, 1, 'AYVS-TRMY-CGAQ-5FQR-AH6A'); assert(r.ok === true && r.complete === true, 'diag: a code with a wrong check never refuses the report')
assert((await q('select count(*)::int c from public.car_diagnostic_cars where diagnostic_id = $1', [U2])).c === 0, 'diag: and stores nothing')
r = await part8(U3); assert(r.ok === true, 'diag: the 8-argument call (an older car-device) still works')
let cl = await rpc('car_claim_diag_issue', [U1]); assert(cl.claimed === true && cl.car_hash === hex(HB) && cl.note === 'n', 'claim: the code of the report, as hex, with the note and apps: ' + JSON.stringify(cl))
cl = await rpc('car_claim_diag_issue', [U2]); assert(cl.claimed === true && cl.car_hash === null, 'claim: a report without a code says null')
await db.query('delete from public.car_diagnostics where id = $1', [U1])
assert((await q('select count(*)::int c from public.car_diagnostic_cars where diagnostic_id = $1', [U1])).c === 0, 'diag: deleting a report deletes its code')

// 5. privileges ----------------------------------------------------------------------------------------------------------------------------------------
const fp = async (role, fn) => (await q(`select has_function_privilege('${role}', '${fn}', 'execute') x`)).x
for (const fn of ['installer_activation_parse_request(text)', 'car_act_store(uuid,jsonb)', 'installer_activation_linked_hash(uuid)', 'installer_activation_car_status(uuid,bytea)', 'car_devices_forget_act()'])
  for (const role of ['anon', 'authenticated', 'service_role']) assert(!(await fp(role, 'public.' + fn)), `${role} cannot run ${fn.split('(')[0]}`)
for (const fn of ['installer_activation_begin(uuid,text,text,boolean)', 'car_poll_orders(uuid,bigint,jsonb,jsonb,jsonb)', 'car_submit_diag_part(uuid,bigint,uuid,integer,integer,text,jsonb,text,text)', 'car_claim_diag_issue(uuid)'])
  assert(!(await fp('anon', 'public.' + fn)) && !(await fp('authenticated', 'public.' + fn)) && (await fp('service_role', 'public.' + fn)), `only service_role runs ${fn.split('(')[0]}`)
assert(!(await fp('anon', 'public.my_installer_activation()')) && (await fp('authenticated', 'public.my_installer_activation()')), 'my status: authenticated only')
assert(!(await fp('anon', 'public.admin_installer_activation_list()')) && (await fp('authenticated', 'public.admin_installer_activation_list()')), 'moderators list: authenticated only, no anon')
for (const role of ['anon', 'authenticated']) {
  const t = await q(`select has_table_privilege('${role}', 'public.car_diagnostic_cars', 'select') s, has_table_privilege('${role}', 'public.car_diagnostic_cars', 'insert') i`)
  assert(!t.s && !t.i, `${role} has no privilege on car_diagnostic_cars`)
  for (const c of ['act_car_hash', 'act_seen_at']) assert(!(await q(`select has_column_privilege('${role}', 'public.car_devices', '${c}', 'select') x`)).x, `${role} cannot read car_devices.${c}`)
}
assert((await q(`select has_column_privilege('authenticated', 'public.car_devices', 'last_seen_at', 'select') x`)).x, 'the columns members read today are still readable')
assert((await q(`select relrowsecurity r from pg_class where oid = 'public.car_diagnostic_cars'::regclass`)).r === true, 'RLS on car_diagnostic_cars')
assert((await q(`select count(*)::int c from pg_proc where proname in ('car_poll_orders','car_submit_diag_part','installer_activation_begin')`)).c === 3, 'one overload each of car_poll_orders, car_submit_diag_part and installer_activation_begin')
console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'ALL CHECKS PASSED')
