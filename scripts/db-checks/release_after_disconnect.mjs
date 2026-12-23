// Runs migrations 0110, 0111 and 0142 (specs/selling-a-car.md R4, issue #262) in an in-memory Postgres (PGlite), on the real car_devices and
// disconnect functions (0045), and checks: a screen disconnected first (from the car or from the site) and then released records the same
// handover, notice and waiting period as releasing first; so does a car another family has connected since (that family untouched), also after it
// disconnected or released it too; a second release records, notifies and moves nothing; the 30-day limit; with an active screen the
// disconnected ones are left alone; the kept code is wiped; privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite     (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/release_after_disconnect.mjs)
// Users, profiles, vehicles, members, notifications and the tables the release only empties are STUBS. Exit code 1 when any check fails.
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
create function public.is_user_banned(uid uuid) returns boolean language sql stable as $$ select false $$;
create function public.current_user_vehicle_id() returns uuid language sql stable as $$ select m.vehicle_id from public.vehicle_members m where m.user_id = auth.uid() $$;
create function public.assert_moderator() returns void language sql as $$ select null::void $$;
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null constraint notifications_kind_check check (kind in ('comment')), actor_id uuid, title text not null, created_at timestamptz not null default now());
create table public.car_battery_samples (vehicle_id uuid); create table public.car_drive_samples (vehicle_id uuid);
create table public.car_fault_events (vehicle_id uuid); create table public.car_odometer_log (vehicle_id uuid);
create table public.car_link_consents (vehicle_id uuid, used_at timestamptz);
create table public.car_orders (vehicle_id uuid, state text, finished_at timestamptz);
create table public.car_guest_requests (vehicle_id uuid, state text, finished_at timestamptz);
create table public.car_location (vehicle_id uuid); create table public.car_parking_spots (vehicle_id uuid);
`)
await db.exec(read('0045_car_link.sql'))
await db.exec(pick(read('0052_car_remote.sql'), /create or replace function public\.car_order_sender\(p_display_name text\)[\s\S]*?\$\$;/, 'car_order_sender'))
const m70 = read('0070_family_car_roles.sql')
await db.exec(pick(m70, /create or replace function public\.can_control_car\(p_vehicle_id uuid\)[\s\S]*?\$\$;/, 'can_control_car'))
await db.exec(pick(m70, /create or replace function public\.car_role_guard\(\)[\s\S]*?\$\$;/, 'car_role_guard'))
await db.exec(pick(m70, /drop trigger if exists car_role_guard_devices[\s\S]*?execute function public\.car_role_guard\(\);/, 'guard on devices'))
await db.exec(pick(read('0096_installer_activation.sql'), /create table if not exists public\.installer_activation_accounts \([\s\S]*?\n\);/, 'accounts'))
await db.exec(pick(read('0096_installer_activation.sql'), /create table if not exists public\.installer_activation_cars \([\s\S]*?\n\);/, 'cars'))
const m97 = read('0097_installer_activation_car_code.sql')
await db.exec(pick(m97, /alter table public\.car_devices\s+add column if not exists act_car_hash[\s\S]*?;/, 'act columns'))
await db.exec(pick(m97, /create or replace function public\.car_devices_forget_act\(\)[\s\S]*?\$\$;/, 'forget_act'))
await db.exec(pick(m97, /drop trigger if exists car_devices_forget_act[\s\S]*?execute function public\.car_devices_forget_act\(\);/, 'forget_act trigger'))
await db.exec(read('0110_release_my_car.sql'))
// 0111 down to its section 3 (the period and its trigger); the Edge Function's steps after it are not under test here
await db.exec(read('0111_installer_slot_release.sql').split(/^-- 3\. Counting/m)[0])
await db.exec(read('0142_release_after_disconnect.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const n = async (sql, params) => Number((await q(sql, params)).n)
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const hex = (b) => Buffer.from(b).toString('hex')
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='

// A family: an administrator and a member, both holding the car in their installer set.
let i = 0
const family = async (hash) => {
  await as(null)
  const users = []
  for (const role of ['Ana', 'Bruno']) {
    const id = (await q('insert into auth.users(email) values ($1) returning id', [`u${++i}@example.com`])).id
    await db.query('insert into public.profiles(id, display_name) values ($1, $2)', [id, role])
    await db.query('insert into public.installer_activation_accounts(user_id, account_tag) values ($1, $2)', [id, i])
    await db.query('insert into public.installer_activation_cars(user_id, car_hash) values ($1, $2)', [id, hash])
    users.push(id)
  }
  const v = (await q('insert into public.vehicles(created_by) values ($1) returning id', [users[0]])).id
  await db.query(`insert into public.vehicle_members values ($1, $2, 'control'), ($1, $3, 'control')`, [v, users[0], users[1]])
  return { v, admin: users[0], member: users[1] }
}
const connect = async (f, hash) => { await as(null); return (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash) values ($1, $2, 'Vigo', $3) returning id`, [f.v, key(), hash])).id }
const fromCar = async (d) => { await as(null); const r = (await q('select public.car_unpair($1, $2) r', [d, Date.now()])).r; if (!r.ok) throw new Error(JSON.stringify(r)) }
const fromSite = async (f, d) => { await as(f.admin); await db.query('select public.revoke_car_device($1)', [d]) }
const release = async (f) => { await as(f.admin); const r = (await q('select public.release_my_car(false) r')).r; await as(null); return r }
const ago = (d, days) => db.query(`update public.car_devices set revoked_at = now() - ($2 || ' days')::interval, created_at = now() - interval '90 days' where id = $1`, [d, String(days)])
const result = async (f) => ({
  handovers: (await db.query('select screens, released_by, car_hashes from public.car_handovers where vehicle_id = $1', [f.v])).rows.map((h) => ({ screens: h.screens, by: h.released_by === f.admin, hashes: h.car_hashes.map(hex).sort() })),
  notices: await n(`select count(*) n from public.notifications where kind = 'car_released' and user_id = $1`, [f.member]),
  own: await n('select count(*) n from public.notifications where user_id = $1', [f.admin]),
  waiting: await n('select count(*) n from public.installer_activation_cars where user_id in ($1, $2) and released_at is not null', [f.admin, f.member]),
})
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const NOTHING = { handovers: [], notices: 0, own: 0, waiting: 0 }

// 1. the same handover, in either order ------------------------------------------------------------------------------------------------------
{
  const H = crypto.randomBytes(10)
  const f0 = await family(H); await connect(f0, H); const r0 = await release(f0); const first = await result(f0)
  assert(same(first, { handovers: [{ screens: 1, by: true, hashes: [hex(H)] }], notices: 1, own: 0, waiting: 2 }), 'releasing first: the handover, the notice, the period')
  const H2 = crypto.randomBytes(10)
  for (const [how, off] of [['in the car', (f, d) => fromCar(d)], ['on the site', fromSite]]) {
    const h = crypto.randomBytes(10), f = await family(h); await off(f, await connect(f, h))
    assert((await n('select count(*) n from public.car_devices where vehicle_id = $1 and act_car_hash is not null', [f.v])) === 0, `disconnected ${how}: the reported code is forgotten as before (0097)`)
    assert(same(await result(f), NOTHING), `disconnected ${how}: nothing is recorded before the release`)
    const r = await release(f), got = await result(f)
    got.handovers.forEach((x) => { x.hashes = x.hashes.map((y) => (y === hex(h) ? hex(H) : y)) })
    assert(same(r, r0) && same(got, first), `disconnected ${how}, then released: the same answer and record`)
  }
  // disconnected, connected again and disconnected again: one screen, one code
  const f = await family(H2); await fromCar(await connect(f, H2)); await fromCar(await connect(f, H2)); await release(f)
  assert(same((await result(f)).handovers, [{ screens: 1, by: true, hashes: [hex(H2)] }]), 'the same car disconnected twice counts once')
}

// 2. another family connected it since ---------------------------------------------------------------------------------------------------------
for (const [what, after] of [['connected', null], ['connected and disconnected', (b, d) => fromCar(d)], ['connected and released', (b) => release(b)]]) {
  const H = crypto.randomBytes(10), seller = await family(H), buyer = await family(H)
  await fromCar(await connect(seller, H))
  const d = await connect(buyer, H)
  if (after) await after(buyer, d)
  const before = await result(buyer)
  const r = await release(seller)
  assert(r.ok && r.screens === 1 && same(await result(seller), { handovers: [{ screens: 1, by: true, hashes: [hex(H)] }], notices: 1, own: 0, waiting: 2 }), `another family has ${what} it since: the seller's release counts all the same`)
  assert(same(await result(buyer), before), `another family has ${what} it since: that family is untouched`)
  if (!after) assert((await n('select count(*) n from public.car_devices where id = $1 and revoked_at is null', [d])) === 1, "the buyer's screen stays connected")
}
{
  const H = crypto.randomBytes(10), old = await family(H), seller = await family(H)
  const d = await connect(old, H); await ago(d, 0); await db.query('update public.car_devices set revoked_at = null, act_car_hash = $2 where id = $1', [d, H])
  await fromCar(await connect(seller, H)); await release(seller)
  assert((await result(seller)).handovers.length === 1 && same(await result(old), NOTHING), 'an earlier owner of the car: the release counts and that family is untouched')
}

// 3. twice -------------------------------------------------------------------------------------------------------------------------------------
{
  const H = crypto.randomBytes(10), f = await family(H); await fromCar(await connect(f, H)); await release(f)
  const once = await result(f), at = (await q('select released_at from public.installer_activation_cars where user_id = $1', [f.admin])).released_at.getTime()
  const r = await release(f)
  assert(r.ok && r.screens === 0 && same(await result(f), once), 'a second release records and notifies nothing')
  assert((await q('select released_at from public.installer_activation_cars where user_id = $1', [f.admin])).released_at.getTime() === at, 'and keeps the date of the first')
  const g = await family(H); await connect(g, H); await release(g); const g1 = await result(g); await release(g)
  assert(same(await result(g), g1), 'the same after releasing with the screen still connected')
}

// 4. the limit ---------------------------------------------------------------------------------------------------------------------------------
{
  const H = crypto.randomBytes(10), f = await family(H); const d = await connect(f, H); await fromCar(d); await ago(d, 29); await release(f)
  assert((await result(f)).waiting === 2, 'disconnected 29 days ago: counted')
  const H2 = crypto.randomBytes(10), g = await family(H2), e = await connect(g, H2); await fromCar(e); await ago(e, 31); await release(g)
  assert(same(await result(g), NOTHING), 'disconnected 31 days ago: not counted')
  await fromCar(await connect(f, H))
  assert((await q('select left_car_hash h from public.car_devices where id = $1', [e])).h === null, 'its kept code is wiped at the next disconnect of any screen')
  assert((await q('select left_car_hash h from public.car_devices where id = $1', [d])).h !== null, 'one of 29 days is kept')
}

// 5. the family has a screen connected: only that one, as before ----------------------------------------------------------------------------------
{
  const A = crypto.randomBytes(10), B = crypto.randomBytes(10), f = await family(A)
  await fromCar(await connect(f, A)); await connect(f, B); await release(f)
  assert(same((await result(f)).handovers.map((h) => h.hashes), [[hex(B)]]), 'a car disconnected earlier is not swept along with the connected one')
}

// 6. a screen that never reported a code; a «view» member; privileges --------------------------------------------------------------------------------
{
  const f = await family(crypto.randomBytes(10)); await fromCar(await connect(f, null)); await release(f)
  assert(same(await result(f), { handovers: [{ screens: 1, by: true, hashes: [] }], notices: 1, own: 0, waiting: 0 }), 'no code reported: recorded and told, no slot (as releasing first)')
  const g = await family(crypto.randomBytes(10)); await fromCar(await connect(g, null))
  await db.query(`update public.vehicle_members set car_role = 'view' where user_id = $1`, [g.member]); await as(g.member)
  assert((await q('select public.release_my_car(false) r')).r.reason === 'view_only', 'a «view» member is still refused')
  await as(null)
  for (const role of ['anon', 'authenticated']) assert(!(await q(`select has_column_privilege($1, 'public.car_devices', 'left_car_hash', 'select') p`, [role])).p, `${role} may not read left_car_hash`)
  assert(!(await q(`select has_function_privilege('anon', 'public.release_my_car(boolean)', 'execute') p`)).p, 'anon may not release')
}
process.exit(process.exitCode ?? 0)
