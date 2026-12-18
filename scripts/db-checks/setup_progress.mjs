// Runs migration 0140 (my_setup_progress) on the tables of 0096 (installer allow list and car set) and 0103 (the consents) in an in-memory
// Postgres (PGlite) and checks its rules (specs/setup-checklist.md R6, issue #217): signed out null; the caller's own allow-list status,
// car count and newest consent only; a consent for a vehicle the caller left is not reported; a revoked allow-list entry is «not allowed»;
// no id or car hash in the answer; anon cannot call it.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/setup_progress.mjs)
// The users, vehicles and members tables are STUBS, only as far as the functions read them. Exit code 1 when any check fails.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, MIGRATIONS), 'utf8')
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.vehicles (id uuid primary key default gen_random_uuid(), created_by uuid);
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid unique, car_role text default 'view', primary key (vehicle_id, user_id));
create table public.car_devices (id uuid primary key default gen_random_uuid());
`)
// 0096: the allow list and the car set (their tag function first)
const m96 = read('0096_installer_activation.sql')
await db.exec(/create or replace function public\.installer_activation_new_tag\(\)[\s\S]*?\$\$;/.exec(m96)[0])
await db.exec(/create table if not exists public\.installer_activation_accounts \([\s\S]*?\n\);/.exec(m96)[0])
await db.exec(/create table if not exists public\.installer_activation_cars \([\s\S]*?\n\);/.exec(m96)[0])
// 0103: the consents table
const m103 = read('0103_car_link_consent.sql')
await db.exec(/create table if not exists public\.car_link_consents \([\s\S]*?\n\);/.exec(m103)[0])
await db.exec(read('0140_my_setup_progress.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const mine = async () => (await q('select public.my_setup_progress() as r')).r

const user = async () => (await q('insert into auth.users default values returning id')).id
const A = await user(), B = await user(), C = await user()
const V1 = (await q('insert into public.vehicles (created_by) values ($1) returning id', [A])).id
const V2 = (await q('insert into public.vehicles (created_by) values ($1) returning id', [B])).id
await db.query(`insert into public.vehicle_members (vehicle_id, user_id, car_role) values ($1, $2, 'control'), ($3, $4, 'control'), ($1, $5, 'view')`, [V1, A, V2, B, C])
const hash = (n) => Buffer.from(String(n).padStart(20, '0'), 'hex')

// 1. signed out
await as(null); assert((await mine()) === null, 'signed out: null')

// 2. nothing yet
await as(A)
let r = await mine()
assert(JSON.stringify(r) === JSON.stringify({ consent: null, installer: { cars: 0, allowed: false } }), 'a new account: not allowed, 0 cars, no consent: ' + JSON.stringify(r))

// 3. on the list with two cars; B is on the list with one car and a consent of its own
await db.query(`insert into public.installer_activation_accounts (user_id, account_tag) values ($1, 1), ($2, 2)`, [A, B])
await db.query(`insert into public.installer_activation_cars (user_id, car_hash) values ($1, $2), ($1, $3), ($4, $5)`, [A, hash(1), hash(2), B, hash(3)])
await db.query(`insert into public.car_link_consents (user_id, car_hash, vehicle_id, created_at, expires_at) values ($1, $2, $3, now(), now() + interval '48 hours')`, [B, hash(3), V2])
r = await mine()
assert(r.installer.allowed === true && r.installer.cars === 2 && r.consent === null, 'A: allowed, 2 cars, and never B\'s consent: ' + JSON.stringify(r))

// 4. A's own consents: the newest one for A's vehicle
await db.query(`insert into public.car_link_consents (user_id, car_hash, vehicle_id, created_at, expires_at, used_at) values ($1, $2, $3, now() - interval '3 days', now() - interval '1 day', now() - interval '2 days')`, [A, hash(1), V1])
await db.query(`insert into public.car_link_consents (user_id, car_hash, vehicle_id, created_at, expires_at) values ($1, $2, $3, now() - interval '1 hour', now() + interval '47 hours')`, [A, hash(2), V1])
r = await mine()
assert(r.consent && r.consent.used === false && Date.parse(r.consent.expires_at) > Date.now(), 'A: the newest consent, open: ' + JSON.stringify(r.consent))
assert(!/car_hash|vehicle|device|user/.test(JSON.stringify(r)) && Object.keys(r.consent).sort().join() === 'expires_at,used', 'no id, no car hash in the answer')
await db.query(`update public.car_link_consents set used_at = now() where user_id = $1 and car_hash = $2`, [A, hash(2)])
r = await mine(); assert(r.consent.used === true, 'A: a used consent says used')

// 5. a consent for a family the caller left is not reported
await db.query(`update public.vehicle_members set vehicle_id = $1 where user_id = $2`, [V2, A])
r = await mine(); assert(r.consent === null, 'A moved to another family: the old family\'s consent is not reported')
await db.query(`update public.vehicle_members set vehicle_id = $1 where user_id = $2`, [V1, A])

// 6. a revoked allow-list entry is not allowed; the cars stay counted
await db.query(`update public.installer_activation_accounts set revoked_at = now() where user_id = $1`, [A])
r = await mine(); assert(r.installer.allowed === false && r.installer.cars === 2, 'revoked: not allowed, the cars still count')

// 7. C (a view-only member of A's family) sees nothing of A
await as(C)
r = await mine(); assert(r.consent === null && r.installer.cars === 0 && r.installer.allowed === false, 'a family member sees none of another member\'s rows')

// 8. privileges
await as(null)
assert(!(await q(`select has_function_privilege('anon', 'public.my_setup_progress()', 'execute') p`)).p, 'anon may not call it')
assert((await q(`select has_function_privilege('authenticated', 'public.my_setup_progress()', 'execute') p`)).p, 'authenticated may call it')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
