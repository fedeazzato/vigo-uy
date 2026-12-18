// Runs EVERY migration (0001 onwards; the seed 0034 is skipped: it names a real account) and then 0130 (account deletion, #216) in an
// in-memory Postgres (PGlite), and checks «Borrar mi cuenta» end to end: the cascade audit (every foreign key to auth.users is
// `cascade` or `set null`, and nothing else refers to a person), the counts the page shows, the refusal for an administrator with
// members, the deletion of a person alone in their family (the family, the car's data, its screens and invites go too), the
// deletion of a member (the family and its car data stay; only the person's own rows go), and the privileges of the three functions.
// The deletion of the auth user is done here with `delete from auth.users`, which is what the Auth admin API does in the database.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/account_deletion.mjs)
//   node scripts/db-checks/account_deletion.mjs
// Exit code 1 when any check fails. See specs/account-deletion.md.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
`)
const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort()
for (const f of files) {
  if (f.startsWith('0034_')) continue
  await db.exec(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
}
console.log(`${files.length - 1} migrations applied (last ${files.at(-1)})`)

const assert = (c, m) => {
  if (!c) {
    console.error('FAIL', m)
    process.exitCode = 1
  } else console.log('ok  ', m)
}
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const n = async (sql, params) => Number((await one(sql, params)).c)
const as = (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`)
const rpc = async (fn, args = []) => {
  try {
    return (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r
  } catch (e) {
    return { raised: e.message }
  }
}
const user = async (name) => (await one('insert into auth.users(email) values ($1) returning id', [`${name}@example.invalid`])).id
const vehicleOf = async (id) => (await one('select vehicle_id from public.vehicle_members where user_id = $1', [id]))?.vehicle_id ?? null

// ---- 1. the audit: every reference to a person ------------------------------------------------------------------------------------
const refs = await q(`
  select c.conrelid::regclass::text as tbl, a.attname as col, c.confdeltype as action
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
  where c.contype = 'f' and c.confrelid = 'auth.users'::regclass order by 1, 2`)
console.log(`references to auth.users: ${refs.length}`)
for (const r of refs) console.log(`     ${r.tbl}.${r.col}  ${r.action === 'c' ? 'cascade' : r.action === 'n' ? 'set null' : r.action}`)
assert(refs.length > 40, 'the audit found the references')
assert(refs.every((r) => r.action === 'c' || r.action === 'n'), 'every reference to auth.users is cascade or set null')
const profileRefs = await q(`select conrelid::regclass::text as tbl from pg_constraint where contype = 'f' and confrelid = 'public.profiles'::regclass`)
assert(profileRefs.length === 0, 'no table refers to profiles (a person is always referred to through auth.users)')
const vehicleRefs = await q(`select conrelid::regclass::text as tbl, confdeltype as action from pg_constraint where contype = 'f' and confrelid = 'public.vehicles'::regclass`)
assert(vehicleRefs.every((r) => r.action === 'c' || r.action === 'n'), `every reference to vehicles (${vehicleRefs.length}) is cascade or set null`)

// ---- 2. people and data ------------------------------------------------------------------------------------------------------------
const ALONE = await user('alone')
const ADMIN = await user('admin')
const MEMBER = await user('member')
const OTHER = await user('other')
const V_ALONE = await vehicleOf(ALONE)
const V_ADMIN = await vehicleOf(ADMIN)
assert(V_ALONE && V_ADMIN && V_ALONE !== V_ADMIN, 'signing up gives each person their own family')
// MEMBER joins ADMIN's family (as join_vehicle_by_code does: the membership moves, the empty family goes)
const V_MEMBER_OLD = await vehicleOf(MEMBER)
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V_ADMIN, MEMBER])
await db.query('select public.cleanup_orphan_vehicle($1)', [V_MEMBER_OLD])

const trip = (u, title) =>
  db.query(`insert into public.trip_logs(user_id, title, origin, destination, trip_date, distance_km) values ($1, $2, 'A', 'B', '2026-12-01', 100)`, [u, title])
await trip(ALONE, 'alone 1')
await trip(ALONE, 'alone 2')
await trip(MEMBER, 'member 1')
await trip(ADMIN, 'admin 1')
const drive = (v) =>
  db.query(`insert into public.car_drive_samples(vehicle_id, client_id, started_at, ended_at, distance_km, energy_kwh)
            values ($1, gen_random_uuid(), now() - interval '1 hour', now(), 20, 3)`, [v])
await drive(V_ALONE)
await drive(V_ALONE)
await drive(V_ADMIN)
await db.query(`insert into public.car_battery_samples(vehicle_id, client_id, started_at, ended_at, energy_kwh, start_soc, end_soc)
                values ($1, gen_random_uuid(), now() - interval '2 hour', now(), 20, 30, 80)`, [V_ALONE])
await db.query(`insert into public.vehicle_invites(vehicle_id, code_hash, created_by, expires_at) values ($1, 'h-alone', $2, now() + interval '1 day')`, [V_ALONE, ALONE])
await db.query(`update public.vehicles set plate = 'FICTICIA' where id = $1`, [V_ALONE])

// ---- 3. the counts -----------------------------------------------------------------------------------------------------------------
await as(null)
assert((await rpc('account_deletion_summary')).raised === 'not allowed', 'the counts need a signed-in person')
await as(ALONE)
let s = await rpc('account_deletion_summary')
assert(s.entries.trip_logs === 2 && s.entries.service_entries === 0, 'the counts: two trips, no services')
assert(s.family.others === 0 && s.family.admin === true && s.blocked === null, 'alone and administrator: not blocked')
assert(s.car && s.car.trips === 2 && s.car.charges === 1 && s.car.screens === 0, "alone: the car's data is counted (it goes too)")
await as(ADMIN)
s = await rpc('account_deletion_summary')
assert(s.blocked === 'admin_with_members' && s.family.others === 1 && s.car === null, 'administrator with a member: blocked, the car data stays and is not counted')
await as(MEMBER)
s = await rpc('account_deletion_summary')
assert(s.blocked === null && s.family.admin === false && s.family.others === 1 && s.entries.trip_logs === 1, 'a member: not blocked, own trip counted')
await as(null)

// ---- 4. privileges -----------------------------------------------------------------------------------------------------------------
const can = async (role, sig) => (await one(`select has_function_privilege('${role}', 'public.${sig}', 'execute') x`)).x
assert((await can('authenticated', 'account_deletion_summary()')) && !(await can('anon', 'account_deletion_summary()')), 'the counts: signed-in people only')
for (const sig of ['account_delete_prepare(uuid)', 'account_delete_finish(uuid[])']) {
  assert(!(await can('anon', sig)) && !(await can('authenticated', sig)) && (await can('service_role', sig)), `${sig}: service role only`)
}

// ---- 5. the refusal ----------------------------------------------------------------------------------------------------------------
let p = await rpc('account_delete_prepare', [ADMIN])
assert(p.error === 'admin_with_members' && p.others === 1, 'an administrator with a member is refused')
assert((await rpc('account_delete_prepare', [null])).error === 'bad_request', 'no person: bad_request')
assert((await rpc('account_delete_prepare', ['00000000-0000-4000-8000-000000000000'])).error === 'bad_request', 'an unknown person: bad_request')

// ---- 6. a person alone in the family -----------------------------------------------------------------------------------------------
p = await rpc('account_delete_prepare', [ALONE])
assert(p.ok === true && p.vehicles.length === 1 && p.vehicles[0] === V_ALONE, "alone: the family is listed to go")
assert((await n('select count(*) c from public.vehicle_invites where vehicle_id = $1', [V_ALONE])) === 0, 'its open invites are withdrawn')
await db.query('delete from auth.users where id = $1', [ALONE]) // what auth.admin.deleteUser does in the database
assert((await rpc('account_delete_finish', [p.vehicles])) === 1, 'finish deletes the empty family')
const leftovers = []
for (const r of refs) {
  const c = await n(`select count(*) c from ${r.tbl} where ${r.col} = $1`, [ALONE])
  if (c) leftovers.push(`${r.tbl}.${r.col}=${c}`)
}
assert(leftovers.length === 0, `nothing refers to the deleted person any more ${leftovers.join(' ')}`)
assert((await n('select count(*) c from public.vehicles where id = $1', [V_ALONE])) === 0, 'the family is gone, with its plate')
assert((await n('select count(*) c from public.car_drive_samples where vehicle_id = $1', [V_ALONE])) === 0, "the car's trips are gone")
assert((await n('select count(*) c from public.car_battery_samples where vehicle_id = $1', [V_ALONE])) === 0, "the car's charges are gone")
assert((await n(`select count(*) c from public.trip_logs where title like 'alone%'`)) === 0, 'the published trips are gone')
assert((await rpc('account_delete_finish', [p.vehicles])) === 0, 'finish again: nothing more (it can be retried)')

// ---- 7. a member of a family -------------------------------------------------------------------------------------------------------
p = await rpc('account_delete_prepare', [MEMBER])
assert(p.ok === true && p.vehicles.length === 0, 'a member: no family goes')
await db.query('delete from auth.users where id = $1', [MEMBER])
await rpc('account_delete_finish', [p.vehicles])
assert((await n('select count(*) c from public.vehicle_members where vehicle_id = $1', [V_ADMIN])) === 1, 'the family keeps its administrator')
assert((await n('select count(*) c from public.car_drive_samples where vehicle_id = $1', [V_ADMIN])) === 1, "the family keeps the car's data")
assert((await n(`select count(*) c from public.trip_logs where title = 'member 1'`)) === 0, "the member's own trip is gone")
assert((await n(`select count(*) c from public.trip_logs where title = 'admin 1'`)) === 1, "the administrator's trip stays")

// ---- 8. the administrator, now alone, and a family left earlier -------------------------------------------------------------------
// OTHER created a family, left it for ADMIN's, and that family was kept because an entry pointed at it.
const V_OTHER_OLD = await vehicleOf(OTHER)
await trip(OTHER, 'other old')
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V_ADMIN, OTHER])
await db.query('select public.cleanup_orphan_vehicle($1)', [V_OTHER_OLD])
assert((await n('select count(*) c from public.vehicles where id = $1', [V_OTHER_OLD])) === 1, 'a left family with an entry is kept (0016)')
p = await rpc('account_delete_prepare', [OTHER])
assert(p.ok === true && p.vehicles.length === 1 && p.vehicles[0] === V_OTHER_OLD, 'that family is listed to go with its creator')
await db.query('delete from auth.users where id = $1', [OTHER])
await rpc('account_delete_finish', [p.vehicles])
assert((await n('select count(*) c from public.vehicles where id = $1', [V_OTHER_OLD])) === 0, 'and goes')
p = await rpc('account_delete_prepare', [ADMIN])
assert(p.ok === true && p.vehicles[0] === V_ADMIN, 'the administrator alone again: allowed, the family goes')
// someone joins between prepare and finish: the family stays
const LATE = await user('late')
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V_ADMIN, LATE])
await db.query('delete from auth.users where id = $1', [ADMIN])
assert((await rpc('account_delete_finish', [p.vehicles])) === 0, 'a family someone is in is never deleted by finish')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
