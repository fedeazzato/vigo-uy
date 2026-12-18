// Runs migration 0110 («Liberar el auto», specs/selling-a-car.md R1, issue #210) in an in-memory Postgres (PGlite) on top of the pieces it touches
// (0045 car link, 0052 orders, 0070 roles, 0083 location, 0085 guest requests, 0097 the reported request code, 0103 consents), and checks:
// a release revokes every active screen of the family, withdraws its open consent, cancels its waiting orders and guest request, deletes its
// locations, keeps the car data unless asked and deletes the four kinds when asked, records the hashes, notifies the other members once; a
// «view» member and an account without a family are refused; a second call changes nothing and notifies nobody; another family is never
// touched; the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/release_my_car.mjs)
// The users, profiles, vehicles, members, notifications and the four car data tables are STUBS, only as far as the function reads them.
// Exit code 1 when any check fails.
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
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, banned_at timestamptz);
create table public.vehicles (id uuid primary key default gen_random_uuid(), created_by uuid);
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid unique, car_role text default 'view', primary key (vehicle_id, user_id));
create function public.is_user_banned(uid uuid) returns boolean language sql stable as $$ select exists (select 1 from public.profiles p where p.id = uid and p.banned_at is not null) $$;
create function public.current_user_vehicle_id() returns uuid language sql stable as $$ select m.vehicle_id from public.vehicle_members m where m.user_id = auth.uid() $$;
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null constraint notifications_kind_check check (kind in ('comment')), actor_id uuid, title text not null, read_at timestamptz, created_at timestamptz not null default now());
create table public.car_battery_samples (vehicle_id uuid not null);
create table public.car_drive_samples (vehicle_id uuid not null);
create table public.car_fault_events (vehicle_id uuid not null);
create table public.car_odometer_log (vehicle_id uuid not null);
`)
await db.exec(read('0045_car_link.sql'))
const m52 = read('0052_car_remote.sql')
await db.exec(pick(m52, /create table if not exists public\.car_orders \([\s\S]*?\n\);/, 'car_orders'))
await db.exec(pick(m52, /create or replace function public\.car_order_sender\(p_display_name text\)[\s\S]*?\$\$;/, 'car_order_sender'))
const m70 = read('0070_family_car_roles.sql')
await db.exec(pick(m70, /create or replace function public\.can_control_car\(p_vehicle_id uuid\)[\s\S]*?\$\$;/, 'can_control_car'))
await db.exec(pick(m70, /create or replace function public\.car_role_guard\(\)[\s\S]*?\$\$;/, 'car_role_guard'))
await db.exec(pick(m70, /drop trigger if exists car_role_guard_orders[\s\S]*?execute function public\.car_role_guard\(\);/, 'guard on orders'))
await db.exec(pick(m70, /drop trigger if exists car_role_guard_devices[\s\S]*?execute function public\.car_role_guard\(\);/, 'guard on devices'))
const m83 = read('0083_car_location.sql')
await db.exec(pick(m83, /create table if not exists public\.car_location \([\s\S]*?\n\);/, 'car_location'))
await db.exec(pick(m83, /create table if not exists public\.car_parking_spots \([\s\S]*?\n\);/, 'car_parking_spots'))
await db.exec(pick(m83, /create or replace function public\.car_location_forget_unlinked\(\)[\s\S]*?\$\$;/, 'forget_unlinked'))
await db.exec(pick(m83, /drop trigger if exists car_location_forget_unlinked[\s\S]*?execute function public\.car_location_forget_unlinked\(\);/, 'forget trigger'))
const m85 = read('0085_car_guest_mode.sql')
await db.exec(pick(m85, /create table if not exists public\.car_guest_requests \([\s\S]*?\n\);/, 'car_guest_requests'))
const m97 = read('0097_installer_activation_car_code.sql')
await db.exec(pick(m97, /alter table public\.car_devices\s+add column if not exists act_car_hash[\s\S]*?;/, 'act columns'))
await db.exec(pick(m97, /create or replace function public\.car_devices_forget_act\(\)[\s\S]*?\$\$;/, 'forget_act'))
await db.exec(pick(m97, /drop trigger if exists car_devices_forget_act[\s\S]*?execute function public\.car_devices_forget_act\(\);/, 'forget_act trigger'))
await db.exec(pick(read('0103_car_link_consent.sql'), /create table if not exists public\.car_link_consents \([\s\S]*?\n\);/, 'consents'))
await db.exec(read('0110_release_my_car.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
const n = async (sql, params) => Number((await q(sql, params)).n)

const user = async (email, name) => { const id = (await q('insert into auth.users(email) values ($1) returning id', [email])).id; await db.query('insert into public.profiles(id, display_name) values ($1, $2)', [id, name]); return id }
const ADMIN = await user('admin@example.com', 'Ana María'), CTRL = await user('ctrl@example.com', 'Bruno'), VIEWER = await user('viewer@example.com', 'Carla')
const OTHER = await user('other@example.com', 'Diego'), LONER = await user('loner@example.com', 'Eva')
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [ADMIN])).id
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [OTHER])).id
await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1,$2,'view'), ($1,$3,'control'), ($1,$4,'view'), ($5,$6,'control')`, [V1, ADMIN, CTRL, VIEWER, V2, OTHER])

const H1 = crypto.randomBytes(10)
const setup = async (v) => {
  await as(null)
  const d1 = (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash) values ($1, $2, 'Vigo', $3) returning id`, [v, key(), v === V1 ? H1 : crypto.randomBytes(10)])).id
  await q(`insert into public.car_devices(vehicle_id, public_key, name) values ($1, $2, 'Vigo 2') returning id`, [v, key()])
  await db.query(`insert into public.car_orders(vehicle_id, kind, state) values ($1, 'ventilate', 'queued'), ($1, 'charge_stop', 'taken'), ($1, 'ventilate', 'done')`, [v])
  await db.query(`insert into public.car_guest_requests(vehicle_id, want) values ($1, 'off')`, [v])
  await db.query(`insert into public.car_location(vehicle_id, device_id, mode, kind, lat, lon, observed_at, received_at) values ($1, $2, 'spots', 'parked', -34.9, -56.2, now(), now())`, [v, d1])
  await db.query(`insert into public.car_parking_spots(vehicle_id, lat, lon, observed_at) values ($1, -34.9, -56.2, now())`, [v])
  await db.query(`insert into public.car_link_consents(user_id, car_hash, vehicle_id, expires_at) values ($1, $2, $3, now() + interval '1 day')`, [v === V1 ? ADMIN : OTHER, crypto.randomBytes(10), v])
  for (const t of ['car_battery_samples', 'car_drive_samples', 'car_fault_events', 'car_odometer_log']) await db.query(`insert into public.${t}(vehicle_id) values ($1)`, [v])
}
const state = async (v) => ({
  screens: await n('select count(*) n from public.car_devices where vehicle_id = $1 and revoked_at is null', [v]),
  waiting: await n(`select count(*) n from public.car_orders where vehicle_id = $1 and state in ('queued','taken')`, [v]),
  guest: await n(`select count(*) n from public.car_guest_requests where vehicle_id = $1 and state = 'pending'`, [v]),
  loc: await n('select (select count(*) from public.car_location where vehicle_id = $1) + (select count(*) from public.car_parking_spots where vehicle_id = $1) n', [v]),
  consents: await n('select count(*) n from public.car_link_consents where vehicle_id = $1 and used_at is null', [v]),
  data: await n('select (select count(*) from public.car_battery_samples where vehicle_id = $1) + (select count(*) from public.car_drive_samples where vehicle_id = $1) + (select count(*) from public.car_fault_events where vehicle_id = $1) + (select count(*) from public.car_odometer_log where vehicle_id = $1) n', [v]),
})
await setup(V1); await setup(V2)

// refusals ----------------------------------------------------------------------------------------------------------------------------------
await as(null); assert((await rpc('release_my_car', [false])).raised === 'No autorizado.', 'not signed in: refused')
await as(LONER); let r = await rpc('release_my_car', [false]); assert(r.ok === false && r.reason === 'no_vehicle', 'no family: no_vehicle')
await as(VIEWER); r = await rpc('release_my_car', [true]); assert(r.ok === false && r.reason === 'view_only', 'a «view» member: view_only')
let s = await state(V1); assert(s.screens === 2 && s.data === 4 && s.loc === 2, 'a refusal changes nothing')

// the release by a member with control, data kept -------------------------------------------------------------------------------------------
await as(CTRL); r = await rpc('release_my_car', [false])
assert(r.ok === true && r.screens === 2 && r.orders === 2 && r.data_deleted === false, 'control member releases: ' + JSON.stringify(r))
s = await state(V1)
assert(s.screens === 0, 'no active screen of the family remains')
assert(s.waiting === 0 && s.guest === 0, 'no waiting order or guest request remains')
assert(s.loc === 0, 'no location point remains')
assert(s.consents === 0, 'no open consent remains')
assert(s.data === 4, 'the car data is kept without the option')
assert((await n(`select count(*) n from public.car_orders where vehicle_id = $1 and state = 'done'`, [V1])) === 1, 'a finished order keeps its state')
const rev = await q('select bool_and(revoked_by = $2) ok, bool_and(act_car_hash is null) gone from public.car_devices where vehicle_id = $1', [V1, CTRL])
assert(rev.ok && rev.gone, 'screens revoked by the member, their reported code forgotten (0097)')
const h = await q('select released_by, screens, data_deleted, array_length(car_hashes, 1) k, encode(car_hashes[1], \'hex\') h from public.car_handovers where vehicle_id = $1', [V1])
assert(h && h.released_by === CTRL && h.screens === 2 && h.k === 1 && h.h === H1.toString('hex') && h.data_deleted === false, 'the release is recorded with the reported hash')
const notes = (await db.query('select user_id, kind, title, actor_id from public.notifications order by user_id')).rows
assert(notes.length === 2 && notes.every((x) => x.kind === 'car_released' && x.title === 'Bruno liberó el auto' && x.actor_id === CTRL), 'the other two members get «Bruno liberó el auto»: ' + JSON.stringify(notes.map((x) => x.title)))
assert(!notes.some((x) => x.user_id === CTRL || x.user_id === OTHER), 'not the releaser, never another family')
s = await state(V2); assert(s.screens === 2 && s.waiting === 2 && s.loc === 2 && s.consents === 1 && s.data === 4, 'another family is untouched')

// a second call: nothing new, data deleted when asked ----------------------------------------------------------------------------------------
await as(ADMIN); r = await rpc('release_my_car', [true])
assert(r.ok === true && r.screens === 0 && r.data_deleted === true, 'second call by the administrator: ok, no screen')
assert((await state(V1)).data === 0, 'with the option, the four kinds are deleted')
assert((await n('select count(*) n from public.car_handovers where vehicle_id = $1', [V1])) === 1, 'second call records nothing')
assert((await n('select count(*) n from public.notifications')) === 2, 'second call notifies nobody')

// the release with the option in one go -----------------------------------------------------------------------------------------------------
await as(OTHER); r = await rpc('release_my_car', [true])
s = await state(V2); assert(r.ok && s.screens === 0 && s.data === 0 && s.loc === 0, 'administrator of another family releases with the data option')
assert((await q('select data_deleted from public.car_handovers where vehicle_id = $1', [V2])).data_deleted === true, 'the record says the data went')
assert((await n('select count(*) n from public.notifications')) === 2, 'a family of one notifies nobody')

// the role trigger (#224): signed-in writes to car_orders work again, a «view» member is still refused ------------------------------------------
{
  await as(null); const dev = (await q(`insert into public.car_devices(vehicle_id, public_key, name) values ($1, $2, 'Vigo') returning id`, [V1, key()])).id
  await as(CTRL); let ok = true
  try {
    await db.query(`insert into public.car_orders(vehicle_id, kind) values ($1, 'ventilate')`, [V1])
    await db.query(`update public.car_orders set state = 'cancelled' where vehicle_id = $1 and state = 'queued'`, [V1])
  } catch (e) { ok = false; console.error(e.message) }
  assert(ok, 'a member with control inserts and updates car_orders (0070 trigger fixed)')
  await as(VIEWER); let msg = ''
  try { await db.query(`insert into public.car_orders(vehicle_id, kind) values ($1, 'ventilate')`, [V1]) } catch (e) { msg = e.message }
  assert(msg.startsWith('Tu permiso en este vehículo es solo ver'), 'a «view» member is still refused on car_orders')
  msg = ''; try { await db.query('update public.car_devices set revoked_at = now() where id = $1', [dev]) } catch (e) { msg = e.message }
  assert(msg.startsWith('Tu permiso'), 'a «view» member still cannot revoke a screen')
  await db.query('update public.car_devices set name = $2 where id = $1', [dev, 'Otro'])
  assert((await q('select name from public.car_devices where id = $1', [dev])).name === 'Otro', 'a non-revoke update of car_devices still passes the guard')
  await as(null); await db.query('delete from public.car_devices where id = $1', [dev])
}

// privileges ---------------------------------------------------------------------------------------------------------------------------------
await as(null)
assert(!(await q(`select has_function_privilege('anon', 'public.release_my_car(boolean)', 'execute') p`)).p, 'anon may not call it')
assert((await q(`select has_function_privilege('authenticated', 'public.release_my_car(boolean)', 'execute') p`)).p, 'authenticated may')
assert(!(await q(`select has_table_privilege('authenticated', 'public.car_handovers', 'select') p`)).p, 'car_handovers is not readable by clients')
process.exit(process.exitCode ?? 0)
