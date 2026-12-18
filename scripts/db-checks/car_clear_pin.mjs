// Runs migration 0112 («Quitar el PIN», specs/car-clear-pin.md, issue #220) in an in-memory Postgres (PGlite) on top of the pieces it touches
// (0045 car link, 0052 orders, 0055 navigate, 0070 roles), and checks: a member with control and the administrator can queue a clear_pin order
// with {} args (any other args refused), a «view» member is refused by the role trigger, an account without a screen gets no_car; the car is
// handed the order by its poll and may answer ok, pin_current or no_pin, which the order keeps; an unknown code is still refused; the older
// kinds and codes still work (a window order, no_app); cancelling a queued clear_pin works; the table checks refuse a bad kind or code
// written past the functions; the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_clear_pin.mjs)
// The users, profiles, vehicles and members are STUBS, only as far as the functions read them. Exit code 1 when any check fails.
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
`)
await db.exec(read('0045_car_link.sql'))
const m52 = read('0052_car_remote.sql')
// 0052 without its car_status section (3.): the status table (0048) is not needed for orders.
await db.exec(m52.slice(0, m52.indexOf('-- 3. car_status additions')))
// Stub of the status writer 0052 restates privileges for (the orders poll calls it only with a live snapshot; the checks pass none).
await db.exec(`create function public.car_store_status(p_vehicle_id uuid, p_device_id uuid, p_status jsonb, p_live boolean) returns jsonb language sql as $$ select '{}'::jsonb $$;`)
await db.exec(m52.slice(m52.indexOf('create table if not exists public.car_orders')))
await db.exec(read('0055_car_navigate.sql'))
const m70 = read('0070_family_car_roles.sql')
await db.exec(pick(m70, /create or replace function public\.can_control_car\(p_vehicle_id uuid\)[\s\S]*?\$\$;/, 'can_control_car'))
await db.exec(pick(m70, /create or replace function public\.car_role_guard\(\)[\s\S]*?\$\$;/, 'car_role_guard'))
await db.exec(pick(m70, /drop trigger if exists car_role_guard_orders[\s\S]*?execute function public\.car_role_guard\(\);/, 'guard on orders'))
await db.exec(read('0112_car_clear_pin.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }
const raises = async (sql, params) => { try { await db.query(sql, params); return false } catch { return true } }
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='

const user = async (email, name) => { const id = (await q('insert into auth.users(email) values ($1) returning id', [email])).id; await db.query('insert into public.profiles(id, display_name) values ($1, $2)', [id, name]); return id }
const ADMIN = await user('admin@example.com', 'Ana'), CTRL = await user('ctrl@example.com', 'Bruno'), VIEWER = await user('viewer@example.com', 'Carla')
const LONER = await user('loner@example.com', 'Eva')
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [ADMIN])).id
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [LONER])).id
await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1,$2,'view'), ($1,$3,'control'), ($1,$4,'view'), ($5,$6,'control')`, [V1, ADMIN, CTRL, VIEWER, V2, LONER])
await as(null)
const DEV = (await q(`insert into public.car_devices(vehicle_id, public_key, name) values ($1, $2, 'Vigo') returning id`, [V1, key()])).id

// the web side ----------------------------------------------------------------------------------------------------------------------------------
await as(CTRL); let r = await rpc('create_car_order', ['clear_pin', {}])
assert(r.ok === true && typeof r.id === 'string', 'a member with control queues clear_pin: ' + JSON.stringify(r))
const ORDER = r.id
const row = await q('select kind, args, state, created_by from public.car_orders where id = $1', [ORDER])
assert(row.kind === 'clear_pin' && JSON.stringify(row.args) === '{}' && row.state === 'queued' && row.created_by === CTRL, 'stored as queued, args {}')
r = await rpc('create_car_order', ['clear_pin', { pin: '1234' }]); assert(r.error === 'bad_request', 'clear_pin with args: bad_request')
await as(VIEWER); r = await rpc('create_car_order', ['clear_pin', {}])
assert(typeof r.raised === 'string' && r.raised.startsWith('Tu permiso'), 'a «view» member is refused by the role trigger: ' + JSON.stringify(r))
await as(LONER); r = await rpc('create_car_order', ['clear_pin', {}]); assert(r.error === 'no_car', 'a family without a screen: no_car')
await as(ADMIN); r = await rpc('create_car_order', ['clear_pin', {}]); assert(r.ok === true, 'the administrator queues clear_pin (supersedes the older one)')
const SECOND = r.id
assert((await q('select state, result_code from public.car_orders where id = $1', [ORDER])).result_code === 'superseded', 'the older queued order is superseded')
r = await rpc('cancel_car_order', [SECOND]); assert(r.ok === true, 'a queued clear_pin can be cancelled')
await as(CTRL); r = await rpc('create_car_order', ['windows_close_all', {}]); assert(r.ok === true, 'older kinds still work')
r = await rpc('create_car_order', ['clear_pin', {}]); assert(r.ok === true, 'clear_pin again')
const THIRD = r.id

// the car side ----------------------------------------------------------------------------------------------------------------------------------
await as(null)
let ts = Date.now()
const poll = await rpc('car_poll_orders', [DEV, ts++, null])
const handed = (poll.orders ?? []).map((o) => o.kind)
assert(handed.includes('clear_pin'), 'the car is handed the clear_pin order: ' + JSON.stringify(handed))
r = await rpc('car_order_result', [DEV, ts++, THIRD, 'failed', 'pin_current', 'El PIN es de esta familia.'])
assert(r.ok === true, 'the car may answer pin_current')
const done = await q('select state, result_code, result_text from public.car_orders where id = $1', [THIRD])
assert(done.state === 'failed' && done.result_code === 'pin_current', 'the order keeps the refusal')
await as(CTRL); const NEXT = (await rpc('create_car_order', ['clear_pin', {}])).id; await as(null)
await rpc('car_poll_orders', [DEV, ts++, null])
assert((await rpc('car_order_result', [DEV, ts++, NEXT, 'failed', 'no_pin', null])).ok === true, 'the car may answer no_pin')
await as(CTRL); const LAST = (await rpc('create_car_order', ['clear_pin', {}])).id; await as(null)
await rpc('car_poll_orders', [DEV, ts++, null])
r = await rpc('car_order_result', [DEV, ts++, LAST, 'done', 'made_up', null]); assert(r.error === 'bad_request', 'an unknown code is still refused')
assert((await rpc('car_order_result', [DEV, ts++, LAST, 'done', 'ok', 'PIN quitado.'])).ok === true, 'the car answers ok')
assert((await q('select state from public.car_orders where id = $1', [LAST])).state === 'done', 'the order is done')

// the table checks, past the functions -----------------------------------------------------------------------------------------------------------
assert(await raises(`insert into public.car_orders(vehicle_id, kind) values ($1, 'clear_pins')`, [V1]), 'the table refuses an unknown kind')
assert(await raises(`insert into public.car_orders(vehicle_id, kind, args) values ($1, 'clear_pin', '{"x":1}')`, [V1]), 'the table refuses clear_pin with args')
assert(await raises(`update public.car_orders set result_code = 'made_up' where id = $1`, [LAST]), 'the table refuses an unknown code')
assert(!(await raises(`update public.car_orders set result_code = 'no_app' where id = $1`, [LAST])), 'the table keeps the older codes')

// privileges -------------------------------------------------------------------------------------------------------------------------------------
const can = async (role, fn) => (await q(`select has_function_privilege($1, $2, 'execute') ok`, [role, fn])).ok
assert(await can('authenticated', 'public.create_car_order(text, jsonb)') && !(await can('anon', 'public.create_car_order(text, jsonb)')), 'create_car_order: authenticated only')
const res = 'public.car_order_result(uuid, bigint, uuid, text, text, text)'
assert(await can('service_role', res) && !(await can('authenticated', res)) && !(await can('anon', res)), 'car_order_result: service role only')
assert(!(await can('authenticated', 'public.car_role_guard()')), 'car_role_guard: no client execute')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
