// Runs migrations 0096, 0097 and 0111 (a released car frees the installer slot after 30 days, specs/selling-a-car.md R2, issue #211) in an
// in-memory Postgres (PGlite), with car_handovers taken from 0110, and checks: a release marks the car in the set of every member of the
// releasing family (and nobody else's); the car still counts for 30 days (begin and record refuse a second car), then stops counting with
// nobody acting (clock moved by back-dating released_at); asking again for a freed car needs a slot; asking again inside the period clears it;
// a second release keeps the first date; my_installer_activation lists frees_at and drops a freed car; the moderators' list shows released_at,
// frees_at and freed; a moderator's removal is audited; the audit cannot be changed or deleted; privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/installer_slot_release.mjs)
// What 0097 calls from earlier migrations is STUBBED as in installer_activation_car_code.mjs. Exit code 1 when any check fails.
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

await db.exec(/create table if not exists public\.car_handovers \([\s\S]*?\n\);/.exec(fs.readFileSync(new URL('0110_release_my_car.sql', MIGRATIONS), 'utf8'))[0])
await db.exec(fs.readFileSync(new URL('0111_installer_slot_release.sql', MIGRATIONS), 'utf8'))
console.log('migrations applied')

const u = async (email, mod = false) => { const r = await db.query('insert into auth.users(email) values ($1) returning id', [email]); const id = r.rows[0].id; await db.query('insert into public.profiles(id,display_name,is_moderator) values ($1,$2,$3)', [id, email.split('@')[0], mod]); return id }
const MOD = await u('mod@example.com', true), T1 = await u('t1@example.com'), T2 = await u('t2@example.com'), T3 = await u('t3@example.com')
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }
const hex = (b) => Buffer.from(b).toString('hex')
const day = Math.floor(Date.now() / 86400000)

await as(MOD)
for (const e of ['t1@example.com', 't2@example.com', 't3@example.com']) await rpc('admin_installer_activation_add', [e])
await as(null)
// T1 administers V1, T2 is a member of V1 with control; T3 has their own family V3
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T1])).id
const V3 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [T3])).id
await db.query(`insert into public.vehicle_members values ($1,$2,'control'), ($1,$3,'control'), ($4,$5,'control')`, [V1, T1, T2, V3, T3])

const HA = crypto.randomBytes(10), HB = crypto.randomBytes(10)
const begin = (user, h) => rpc('installer_activation_begin', [user, hex(h), null])
const record = (user, h) => rpc('installer_activation_record', [user, hex(h), 1, day, day + 14, crypto.randomBytes(4).toString('hex')])
const mine = async (user) => { await as(user); const r = await rpc('my_installer_activation'); await as(null); return r }
const carRow = (user, h) => q('select released_at from public.installer_activation_cars where user_id = $1 and car_hash = $2', [user, h])
const handover = (v, hashes, by) => db.query('insert into public.car_handovers(vehicle_id, released_by, screens, car_hashes) values ($1, $2, 1, $3)', [v, by, hashes])
const backdate = (user, h, days) => db.query(`update public.installer_activation_cars set released_at = now() - ($3 || ' days')::interval where user_id = $1 and car_hash = $2`, [user, h, String(days)])

// 1. before any release --------------------------------------------------------------------------------------------------------------------------
for (const t of [T1, T2, T3]) assert((await record(t, HA)).ok === true, 'each account gets a code for car A')
assert((await begin(T1, HB)).error === 'car_limit', 'T1: a second car is refused (max 1)')

// 2. the release marks the family's sets ----------------------------------------------------------------------------------------------------------
await handover(V1, [HA], T1)
assert((await carRow(T1, HA)).released_at && (await carRow(T2, HA)).released_at, 'a release marks car A for the administrator and the other member')
assert((await carRow(T3, HA)).released_at === null, 'another family\'s set is not marked')
let ev = (await db.query(`select user_id, event, by_user from public.installer_activation_car_events order by id`)).rows
assert(ev.length === 2 && ev.every((e) => e.event === 'released' && e.by_user === T1), 'two audit rows, «released», by the releaser')
const first = (await carRow(T1, HA)).released_at
await handover(V1, [HA], T2)
assert((await carRow(T1, HA)).released_at.getTime() === first.getTime(), 'a second release keeps the first date')
assert((await db.query('select 1 from public.installer_activation_car_events')).rows.length === 2, 'and adds no audit row')

// 3. inside the 30 days: it still counts -----------------------------------------------------------------------------------------------------------
assert((await begin(T1, HB)).error === 'car_limit', 'inside the period: a second car is still refused (begin)')
assert((await record(T1, HB)).error === 'car_limit', 'inside the period: a second car is still refused (record)')
let m = await mine(T1)
assert(m.cars_used === 1 && m.cars.length === 1 && typeof m.cars[0].frees_at === 'string', 'the account sees car A with its frees_at')
const freesIn = (new Date(m.cars[0].frees_at).getTime() - Date.now()) / 86400000
assert(freesIn > 29.9 && freesIn <= 30, 'frees_at is 30 days after the release: ' + freesIn.toFixed(3))
assert(!JSON.stringify(m).includes(hex(HA)), 'the account never sees the hash')
await backdate(T1, HA, 29)
assert((await begin(T1, HB)).error === 'car_limit', 'after 29 days it still counts')

// 4. after 30 days: freed with nobody acting ---------------------------------------------------------------------------------------------------------
await backdate(T1, HA, 30)
assert((await begin(T1, HB)).ok === true, 'after 30 days: a new car is accepted (begin)')
m = await mine(T1)
assert(m.cars_used === 0 && m.cars.length === 0, 'the freed car is neither counted nor listed for the account')
assert((await record(T1, HB)).ok === true, 'the new car B is recorded')
assert((await begin(T1, HA)).error === 'car_limit', 'the freed car A asked for again needs a slot like a new car')
await as(MOD); let list = await rpc('admin_installer_activation_list'); await as(null)
const t1cars = list.find((a) => a.user_id === T1).cars
const a = t1cars.find((c) => c.car_hash === hex(HA)), b = t1cars.find((c) => c.car_hash === hex(HB))
assert(a.freed === true && a.released_at && a.frees_at && b.freed === false && b.released_at === null, 'moderators see released_at, frees_at and freed')

// 5. asking again inside the period clears the release ------------------------------------------------------------------------------------------------
assert((await carRow(T2, HA)).released_at, 'T2: car A waiting')
assert((await record(T2, HA)).ok === true && (await carRow(T2, HA)).released_at === null, 'a new code for the same car inside the period: back in the set')

// 6. the moderator's removal, the audit -----------------------------------------------------------------------------------------------------------------
await as(MOD)
assert(!(await rpc('admin_installer_activation_remove_car', [T1, hex(HA)]))?.raised, 'a moderator removes the freed car')
await as(null)
ev = (await db.query(`select event, by_user from public.installer_activation_car_events where user_id = $1 order by id`, [T1])).rows
assert(ev.map((e) => e.event).join() === 'released,removed' && ev[1].by_user === MOD, 'the audit records the release and the removal')
let raised = ''
try { await db.query(`update public.installer_activation_car_events set event = 'removed'`) } catch (e) { raised = e.message }
assert(raised.includes('no se modifica'), 'the audit cannot be changed')
raised = ''; try { await db.query('delete from public.installer_activation_car_events') } catch (e) { raised = e.message }
assert(raised.includes('no se borra'), 'the audit cannot be deleted')
await db.query('delete from auth.users where id = $1', [T3])
assert(true, 'deleting an account with audit rows is allowed (user_id set to null)')

// 7. privileges ---------------------------------------------------------------------------------------------------------------------------------------
for (const [role, fn] of [['authenticated', 'installer_activation_mark_released(uuid, bytea[], uuid, timestamptz)'], ['service_role', 'installer_activation_mark_released(uuid, bytea[], uuid, timestamptz)'], ['anon', 'installer_activation_car_counts(timestamptz)'], ['authenticated', 'installer_activation_begin(uuid, text, text, boolean)']])
  assert(!(await q(`select has_function_privilege($1, 'public.${fn}', 'execute') p`, [role])).p, `${role} may not run ${fn.split('(')[0]}`)
assert(!(await q(`select has_table_privilege('authenticated', 'public.installer_activation_car_events', 'select') p`)).p, 'the audit is not readable by clients')
process.exit(process.exitCode ?? 0)
