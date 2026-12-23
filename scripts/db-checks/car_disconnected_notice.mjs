// Runs migration 0143 (specs/car-disconnected-notice.md, issue #209) in an in-memory Postgres (PGlite) on the real car_devices (0045), location
// (0083) and release (0110), and checks: a disconnect from the car tells each member once and nobody else; a disconnect on the site and a
// release tell nothing of this kind; a failing notice never blocks the disconnect; the last location stays 7 days for the family after a
// disconnect from the car, and goes at once in every other case; the notice to the moderators, once per disconnect; refusals; privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite     (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_disconnected_notice.mjs)
// Users, profiles, vehicles, members and the tables the release only empties are STUBS. Exit code 1 when any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, MIGRATIONS), 'utf8')
const pick = (src, re, what) => { const m = re.exec(src); if (!m) throw new Error('not found: ' + what); return m[0] }
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, is_moderator boolean default false, banned_at timestamptz);
create table public.vehicles (id uuid primary key default gen_random_uuid(), created_by uuid);
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid unique, car_role text default 'view', primary key (vehicle_id, user_id));
create function public.is_user_banned(uid uuid) returns boolean language sql stable as $$ select exists (select 1 from public.profiles p where p.id = uid and p.banned_at is not null) $$;
create function public.current_user_vehicle_id() returns uuid language sql stable as $$ select m.vehicle_id from public.vehicle_members m where m.user_id = auth.uid() $$;
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null constraint notifications_kind_check check (kind in ('comment')), actor_id uuid, title text not null, created_at timestamptz not null default now());
create table public.car_battery_samples (vehicle_id uuid); create table public.car_drive_samples (vehicle_id uuid);
create table public.car_fault_events (vehicle_id uuid); create table public.car_odometer_log (vehicle_id uuid);
create table public.car_link_consents (vehicle_id uuid, used_at timestamptz);
create table public.car_orders (vehicle_id uuid, state text, finished_at timestamptz);
create table public.car_guest_requests (vehicle_id uuid, state text, finished_at timestamptz);
`)
await db.exec(pick(read('0020_verified_content.sql'), /create or replace function public\.is_active_moderator\(uid uuid\)[\s\S]*?\$\$;/, 'is_active_moderator'))
await db.exec(read('0045_car_link.sql'))
await db.exec('alter table public.car_devices add column act_car_hash bytea')
await db.exec(pick(read('0052_car_remote.sql'), /create or replace function public\.car_order_sender\(p_display_name text\)[\s\S]*?\$\$;/, 'car_order_sender'))
const m70 = read('0070_family_car_roles.sql')
await db.exec(pick(m70, /create or replace function public\.can_control_car\(p_vehicle_id uuid\)[\s\S]*?\$\$;/, 'can_control_car'))
await db.exec(pick(m70, /create or replace function public\.car_role_guard\(\)[\s\S]*?\$\$;/, 'car_role_guard'))
await db.exec(pick(m70, /drop trigger if exists car_role_guard_devices[\s\S]*?execute function public\.car_role_guard\(\);/, 'guard on devices'))
await db.exec(read('0083_car_location.sql'))
await db.exec(read('0110_release_my_car.sql'))
await db.exec(read('0143_car_disconnected_notice.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const n = async (sql, params) => Number((await q(sql, params)).n)
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
let i = 0
const person = async (name, mod = false) => {
  await as(null)
  const id = (await q('insert into auth.users(email) values ($1) returning id', [`u${++i}@example.com`])).id
  await db.query('insert into public.profiles(id, display_name, is_moderator) values ($1, $2, $3)', [id, name, mod])
  return id
}
const family = async () => {
  const admin = await person('Ana María'), viewer = await person('Bruno')
  const v = (await q('insert into public.vehicles(created_by) values ($1) returning id', [admin])).id
  await db.query(`insert into public.vehicle_members values ($1, $2, 'control'), ($1, $3, 'view')`, [v, admin, viewer])
  return { v, admin, viewer }
}
const connect = async (f) => { await as(null); return (await q(`insert into public.car_devices(vehicle_id, public_key, name) values ($1, $2, 'Vigo') returning id`, [f.v, key()])).id }
let ts = Date.now()
const unpair = async (d) => { await as(null); return (await q('select public.car_unpair($1, $2) r', [d, ++ts])).r }
const locate = async (f, d) => {
  await as(null)
  const r = (await q('select public.car_submit_location($1, $2, $3, $4) r', [d, ++ts, 'spots', { kind: 'parked', observed_at: Date.now() - 60000, lat: 10, lon: 10 }])).r
  if (!r.stored) throw new Error('location: ' + JSON.stringify(r))
}
const kept = async (f) => [await n('select count(*) n from public.car_location where vehicle_id = $1', [f.v]), await n('select count(*) n from public.car_parking_spots where vehicle_id = $1', [f.v])].join()
const seen = async (id) => { await as(id); const r = (await q('select public.get_car_location() r')).r; await as(null); return r }
const report = async (id, d) => { await as(id); try { return (await q('select public.report_car_disconnect($1) r', [d])).r } catch (e) { return { raised: e.message } } finally { await as(null) } }
const notes = async (kind) => (await db.query('select * from public.notifications where kind = $1 order by title', [kind])).rows

const MOD = await person('Moderadora', true), OLDMOD = await person('Vedado', true)
await db.query('update public.profiles set banned_at = now() where id = $1', [OLDMOD])
const F = await family(), OTHER = await family()

// 1. the notice ------------------------------------------------------------------------------------------------------------------------------
const d1 = await connect(F); const od = await connect(OTHER)
assert((await unpair(d1)).ok === true, 'the car disconnects')
let list = await notes('car_disconnected')
assert(list.length === 2 && [F.admin, F.viewer].every((u) => list.some((x) => x.user_id === u)), 'every member is told, whatever their permission, and nobody else')
assert(list.every((x) => x.title === 'Tu auto se desconectó' && x.car_device_id === d1 && x.actor_id === null), 'with the screen, and no name')
assert((await unpair(d1)).error === 'revoked' && (await notes('car_disconnected')).length === 2, 'a repeated call tells nothing again')
const d2 = await connect(F); await as(F.admin); await db.query('select public.revoke_car_device($1)', [d2])
const d3 = await connect(F); await as(F.admin); await db.query('select public.release_my_car(false)')
assert((await notes('car_disconnected')).length === 2, 'a disconnect on the site or a release raises no such notice')
await db.query('alter table public.notifications rename to notifications_away')
const d4 = await connect(F)
assert((await unpair(d4)).ok === true && (await q('select revoked_at from public.car_devices where id = $1', [d4])).revoked_at, 'without a place for the notice the car still disconnects')
await db.query('alter table public.notifications_away rename to notifications')

// 2. the last location -------------------------------------------------------------------------------------------------------------------------
let d = await connect(F); await locate(F, d)
assert((await kept(F)) === '1,1', 'connected: the location and the parking spot are there'); await unpair(d)
assert((await kept(F)) === '1,0', 'disconnected from the car: the last location stays, the parking spots go')
let r = await seen(F.admin); assert(r.allowed && r.last.lat === 10 && r.spots.length === 0, 'the administrator still sees the last location')
assert(JSON.stringify(await seen(F.viewer)) === '{"allowed":false}', 'a «view» member does not, as before')
assert((await seen(OTHER.admin)).last === null, 'another family sees nothing of it')
const age = (days) => db.query(`update public.car_devices set revoked_at = now() - ($2 || ' days')::interval where vehicle_id = $1`, [F.v, String(days)])
await db.exec('alter table public.car_devices disable trigger car_location_forget_unlinked'); await age(6)
await db.exec('alter table public.car_devices enable trigger car_location_forget_unlinked')
assert((await seen(F.admin)).last !== null, 'after 6 days: still there')
await db.exec('alter table public.car_devices disable trigger car_location_forget_unlinked'); await age(7)
await db.exec('alter table public.car_devices enable trigger car_location_forget_unlinked')
await locate(OTHER, od)
assert((await kept(F)) === '0,0' && (await kept(OTHER)) === '1,1', "after 7 days: deleted by the next location any car sends; that car's own stays")
d = await connect(F); await locate(F, d); await unpair(d)
await db.exec('alter table public.car_devices disable trigger car_location_forget_unlinked'); await age(7)
await db.exec('alter table public.car_devices enable trigger car_location_forget_unlinked')
assert((await seen(F.admin)).last === null && (await kept(F)) === '0,0', 'after 7 days: never read, and the read deletes it')
d = await connect(F); await locate(F, d); await unpair(d); d = await connect(F)
assert((await kept(F)) === '0,0', 'a new screen starts with no location of the one before')
await locate(F, d); const second = await connect(F)
assert((await kept(F)) === '1,1', 'a second screen leaves the location of the first'); await unpair(second)
assert((await kept(F)) === '1,1', 'and so does disconnecting it while the first stays')
await as(F.admin); await db.query('select public.revoke_car_device($1)', [d])
assert((await kept(F)) === '0,0', 'a disconnect on the site deletes everything at once, as before')
d = await connect(F); await locate(F, d); await unpair(d); await as(F.admin); await db.query('select public.release_my_car(false)')
assert((await kept(F)) === '0,0', '«Liberar el auto» after a disconnect from the car deletes it at once')

// 3. «No fui yo» ---------------------------------------------------------------------------------------------------------------------------------
d = await connect(F)
assert((await report(F.admin, d)).reason === 'not_found', 'a connected screen cannot be reported'); await unpair(d)
assert((await report(OTHER.admin, d)).reason === 'not_found', "another family's screen: the same answer as one that does not exist")
assert((await report(null, d)).raised === 'No autorizado.', 'not signed in: refused')
const devices = JSON.stringify((await db.query('select id, vehicle_id, revoked_at, revoked_by from public.car_devices order by id')).rows)
r = await report(F.viewer, d); assert(r.ok && r.already === false, 'any member can tell the team')
list = await notes('car_disconnect_report')
assert(list.length === 1 && list[0].user_id === MOD && list[0].actor_id === F.viewer && list[0].title === 'Bruno no reconoce la desconexión de su auto' && list[0].car_device_id === null, 'the active moderators get one notice with the first name; a banned one does not')
assert(JSON.stringify((await db.query('select id, vehicle_id, revoked_at, revoked_by from public.car_devices order by id')).rows) === devices, 'nothing changes on any screen')
r = await report(F.admin, d); assert(r.ok && r.already === true && (await notes('car_disconnect_report')).length === 1, 'asking again, also another member: no second notice')
assert((await report(F.admin, d2)).reason === 'not_found', 'a screen disconnected on the site cannot be reported')
d = await connect(F); await unpair(d); await age(31)
assert((await report(F.admin, d)).reason === 'not_found', 'nor one of more than 30 days ago')

// 4. privileges ------------------------------------------------------------------------------------------------------------------------------------
const may = async (role, fn) => (await q('select has_function_privilege($1, $2, \'execute\') p', [role, fn])).p
assert(!(await may('anon', 'public.report_car_disconnect(uuid)')) && (await may('authenticated', 'public.report_car_disconnect(uuid)')), 'report_car_disconnect: signed-in people only')
assert(!(await may('authenticated', 'public.car_unpair(uuid, bigint)')) && (await may('service_role', 'public.car_unpair(uuid, bigint)')), 'car_unpair: the Edge Function only, as before')
assert(!(await may('anon', 'public.get_car_location()')) && !(await may('authenticated', 'public.car_location_purge_unlinked()')), 'the location functions: as before, the purge is internal')
assert(!(await q(`select has_column_privilege('authenticated', 'public.car_devices', 'disconnect_reported_at', 'select') p`)).p, 'disconnect_reported_at is not readable by clients')
process.exit(process.exitCode ?? 0)
