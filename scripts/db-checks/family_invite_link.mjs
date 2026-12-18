// Runs the family pieces of migrations 0012/0014/0015/0070/0082, migration 0120 (the handover) and migration 0121 (invites by a link, the
// permission chosen first, issue #214) in an in-memory Postgres (PGlite) and checks 0121's rules end to end (specs/family-invite-link.md): who may
// invite with which permission, the permission applied on joining, «control» only while the inviter still administers the family, one use, 24
// hours, the latest voiding the earlier, the preview (what it says, that it consumes nothing, that a wrong code counts toward the hourly limit),
// 0120's refusal kept, and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/family_invite_link.mjs)
// The users, profiles, vehicles, members and notifications tables are STUBS, only as far as the functions read them. Exit code 1 when any
// check fails.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, MIGRATIONS), 'utf8')
const fn = (sql, name) => new RegExp(`create (or replace )?function public\\.${name}\\([\\s\\S]*?\\$\\$;`).exec(sql)[0]
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, banned_at timestamptz,
  is_moderator boolean not null default false, model text, color text);
create table public.vehicles (id uuid primary key default gen_random_uuid(), model text, color text, join_code text,
  created_by uuid references auth.users(id) on delete set null, created_at timestamptz not null default now());
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid unique,
  car_role text not null default 'view', primary key (vehicle_id, user_id));
create table public.join_code_attempts (user_id uuid, attempted_at timestamptz not null default now());
create table public.notifications (id uuid primary key default gen_random_uuid(), user_id uuid not null, kind text not null
  constraint notifications_kind_check check (kind in ('comment')), actor_id uuid, title text not null, read_at timestamptz,
  created_at timestamptz not null default now());
create function public.is_user_banned(uid uuid) returns boolean language sql stable as $$ select exists (select 1 from public.profiles p where p.id = uid and p.banned_at is not null) $$;
create function public.current_user_vehicle_id() returns uuid language sql stable security definer as $$ select m.vehicle_id from public.vehicle_members m where m.user_id = auth.uid() $$;
create function public.cleanup_orphan_vehicle(v_id uuid) returns void language sql as $$
  delete from public.vehicles v where v.id = v_id and not exists (select 1 from public.vehicle_members m where m.vehicle_id = v_id) $$;
`)
await db.exec(fn(read('0014_admin_rpcs.sql'), 'assert_moderator'))
await db.exec(fn(read('0015_vehicle_identity.sql'), 'remove_vehicle_member'))
const m70 = read('0070_family_car_roles.sql')
for (const name of ['prevent_join_code_update', 'can_control_car', 'set_vehicle_member_role']) await db.exec(fn(m70, name))
await db.exec('create trigger prevent_join_code_update before update on public.vehicles for each row execute function public.prevent_join_code_update();')
const m82 = read('0082_family_invite_codes.sql')
await db.exec(/create table if not exists public\.vehicle_invites \([\s\S]*?\n\);/.exec(m82)[0])
for (const name of ['family_invite_hash', 'generate_family_invite_code', 'create_family_invite', 'generate_join_code']) await db.exec(fn(m82, name))
await db.exec(read('0120_family_admin_handover.sql'))
await db.exec(read('0121_family_invite_link.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const all = async (sql, params) => (await db.query(sql, params)).rows
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const rpc = async (name, params = []) => { try { const r = await db.query(`select public.${name}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }
const raised = (r, text) => typeof r === 'object' && r !== null && typeof r.raised === 'string' && r.raised.startsWith(text)

const user = async (name, extra = '') => {
  const id = (await q('insert into auth.users(email) values ($1) returning id', [name + '@example.com'])).id
  await db.query(`insert into public.profiles(id, display_name${extra ? ', is_moderator' : ''}) values ($1, $2${extra ? ', true' : ''})`, [id, name])
  return id
}
const family = async (admin, ...others) => {
  const v = (await q('insert into public.vehicles(created_by) values ($1) returning id', [admin])).id
  await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1, $2, 'view')`, [v, admin])
  for (const o of others) await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1, $2, 'view')`, [v, o])
  return v
}
const adminOf = async (v) => (await q('select created_by from public.vehicles where id = $1', [v]))?.created_by
const roleOf = async (u) => (await q('select car_role from public.vehicle_members where user_id = $1', [u]))?.car_role
const vehicleOf = async (u) => (await q('select vehicle_id from public.vehicle_members where user_id = $1', [u]))?.vehicle_id
const notes = async (u, kind) => all('select title from public.notifications where user_id = $1 and kind = $2 order by created_at', [u, kind])

const invite = async (who, role) => { await as(who); try { const r = await db.query(role === undefined ? 'select * from public.create_family_invite()' : 'select * from public.create_family_invite($1)', role === undefined ? [] : [role]); return r.rows[0] } catch (e) { return { raised: e.message } } }
const preview = async (who, code) => { await as(who); return rpc('family_invite_preview', [code]) }
const join = async (who, code) => { await as(who); return rpc('join_vehicle_by_code', [code]) }
const attempts = async (u) => (await q('select count(*)::int n from public.join_code_attempts where user_id = $1', [u])).n

const ANA = await user('Ana'), BETO = await user('Beto'), CARLA = await user('Carla')
const DANI = await user('Dani'), EVA = await user('Eva'), FEDE = await user('Fede'), GABI = await user('Gabi'), HUGO = await user('Hugo')
const V1 = await family(ANA, BETO, CARLA)
await as(null); await db.query("update public.vehicle_members set car_role = 'control' where user_id = $1", [BETO])
await family(DANI); await family(EVA); await family(FEDE); await family(GABI); await family(HUGO)
// Ana administers V1; Beto has control; Carla may only view. Dani, Eva, Fede, Gabi and Hugo are alone in families of their own.

// 1. who may invite with which permission ------------------------------------------------------------------------------------------
let r = await invite(ANA, 'control'); assert(r.code && r.car_role === 'control', 'invite: the administrator invites with control')
const C_ADMIN = r.code
r = await invite(BETO, 'control'); assert(raised(r, 'Solo quien administra la familia puede invitar con permiso de control'), 'invite: a control member cannot invite with control')
r = await invite(BETO, 'view'); assert(r.code && r.car_role === 'view', 'invite: a control member invites with «Solo ver»')
r = await invite(CARLA, 'view'); assert(raised(r, 'Solo quien administra la familia o tiene permiso de control'), 'invite: a view-only member cannot invite')
r = await invite(ANA, 'owner'); assert(raised(r, 'Permiso no válido'), 'invite: an unknown permission is refused')
r = await invite(BETO); assert(r.car_role === 'view' && r.code.length === 8, 'invite: no argument = «Solo ver» (the site before this change)')
const C_BETO = r.code
assert((await preview(DANI, C_ADMIN)).ok === false, 'invite: a new invite voids the earlier ones (Beto\'s last voided Ana\'s)')

// 2. the preview -------------------------------------------------------------------------------------------------------------------
await as(null); await db.query('delete from public.join_code_attempts')
const C1 = (await invite(ANA, 'control')).code
let p = await preview(DANI, C1)
assert(p.ok === true && p.inviter === 'Ana' && p.car_role === 'control' && p.already_member === false && p.must_hand_over === false && Number(p.others_in_my_family) === 0, 'preview: who invites, the permission, nothing in the way: ' + JSON.stringify(p))
assert((await preview(DANI, C1.toLowerCase().replace(/(.{4})/, '$1-'))).ok === true, 'preview: the code is read like 0082 (case, dashes)')
assert((await q('select used_at from public.vehicle_invites where code_hash = public.family_invite_hash($1)', [C1])).used_at === null, 'preview: consumes nothing')
p = await preview(BETO, C1); assert(p.ok === true && p.already_member === true, 'preview: a member of that family is told so')
p = await preview(ANA, C1); assert(p.already_member === true && p.must_hand_over === true, 'preview: the administrator of a family with members is told to hand over (and is in it)')
assert((await attempts(DANI)) === 0, 'preview: a working code is no failed attempt')
p = await preview(DANI, 'ZZZZZZZZ'); assert(p.ok === false && (await attempts(DANI)) === 1, 'preview: a wrong code counts as a failed attempt')
await as(null); await db.query("insert into public.join_code_attempts (user_id) select $1 from generate_series(1, 9)", [DANI])
r = await preview(DANI, C1); assert(raised(r, 'Demasiados intentos'), 'preview: the hourly limit of joining applies to it too')
r = await join(DANI, C1); assert(raised(r, 'Demasiados intentos'), 'join: the same limit')
await as(null); await db.query('delete from public.join_code_attempts')
await as(null); r = await rpc('family_invite_preview', [C1]); assert(raised(r, 'No autorizado'), 'preview: signed out is refused')

// 3. joining applies the permission -------------------------------------------------------------------------------------------------
r = await join(DANI, C1); assert(r === V1 && (await roleOf(DANI)) === 'control', 'join: a control invite from the administrator gives control')
r = await join(EVA, C1); assert(r === null && (await vehicleOf(EVA)) !== V1, 'join: one use')
const C2 = (await invite(BETO, 'view')).code
r = await join(EVA, C2); assert(r === V1 && (await roleOf(EVA)) === 'view', 'join: a «Solo ver» invite gives view')

// expired
const C3 = (await invite(ANA, 'view')).code
await as(null); await db.query("update public.vehicle_invites set expires_at = now() - interval '1 second' where code_hash = public.family_invite_hash($1)", [C3])
r = await join(FEDE, C3); assert(r === null, 'join: an expired invite does not work')
p = await preview(FEDE, C3); assert(p.ok === false, 'preview: an expired invite says so')

// the administrator hands over between the invite and the join: control becomes view
const C4 = (await invite(ANA, 'control')).code
assert((await preview(FEDE, C4)).car_role === 'control', 'handover: before it, the preview says control')
await as(ANA); const O = await rpc('offer_family_admin', [BETO, null]); await as(BETO); await rpc('answer_family_admin_offer', [O, true])
assert((await adminOf(V1)) === BETO, 'handover: Beto administers')
assert((await preview(FEDE, C4)).car_role === 'view', 'handover: the preview now says view')
r = await join(FEDE, C4); assert(r === V1 && (await roleOf(FEDE)) === 'view', 'handover: Ana\'s control invite gives view now that she no longer administers')

// 0120's refusal kept: Gabi administers a family with a member, then opens an invite
await as(null); await db.query('delete from public.vehicle_members where user_id = $1', [HUGO])
const VG = await vehicleOf(GABI); await db.query("insert into public.vehicle_members (vehicle_id, user_id) values ($1, $2)", [VG, HUGO])
const C5 = (await invite(BETO, 'view')).code
assert((await preview(GABI, C5)).must_hand_over === true && Number((await preview(GABI, C5)).others_in_my_family) === 1, 'refusal: the preview says Gabi must hand over first')
r = await join(GABI, C5); assert(raised(r, 'Antes de irte, pasale la administración') && (await vehicleOf(GABI)) === VG, 'refusal: 0120\'s refusal is kept')
assert((await preview(HUGO, C5)).ok === true, 'refusal: the refused join spent nothing')

// 4. privileges -------------------------------------------------------------------------------------------------------------------
await as(null)
const can = async (role, f) => (await q(`select has_function_privilege('${role}', '${f}', 'execute') p`)).p
assert(!(await can('anon', 'public.create_family_invite(text)')) && (await can('authenticated', 'public.create_family_invite(text)')), 'privileges: invites for signed-in accounts only')
assert(!(await can('anon', 'public.family_invite_preview(text)')) && (await can('authenticated', 'public.family_invite_preview(text)')), 'privileges: the preview for signed-in accounts only')
assert(!(await can('authenticated', 'public.family_invite_open(text)')) && !(await can('anon', 'public.family_invite_open(text)')), 'privileges: the invite lookup is internal')
assert((await q("select count(*)::int n from pg_proc where proname = 'create_family_invite'")).n === 1, 'privileges: the old no-argument create_family_invite is gone')
assert(!(await q("select has_table_privilege('authenticated', 'public.vehicle_invites', 'select') p")).p, 'privileges: no client reads the invites')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
