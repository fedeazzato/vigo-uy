// Runs the family pieces of migrations 0012/0014/0015/0070/0082 and migration 0120 (the administrator hands the family over, issue #213) in an
// in-memory Postgres (PGlite) and checks 0120's rules end to end (specs/family-admin-handover.md): an offer, the chosen member's answer, the
// role moving only on acceptance, the old administrator staying a member with control, a moderator's offer with a reason, the refusals of
// leaving (joining another family, reset_my_vehicle) while other members remain, a family of one leaving freely, stale offers, the pin of
// created_by for every other client update, and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/family_admin_handover.mjs)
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

const ANA = await user('Ana'), BETO = await user('Beto'), CARLA = await user('Carla'), DANI = await user('Dani'), EVA = await user('Eva')
const MOD = await user('Moderadora', 'mod'), SOLO = await user('Solo'), OTRO = await user('Otro')
const V1 = await family(ANA, BETO, CARLA)
const V2 = await family(DANI, EVA)
const VS = await family(SOLO)
const VO = await family(OTRO)

// 1. leaving is refused for an administrator with other members --------------------------------------------------------------------------
await as(OTRO); const inv = (await all('select * from public.create_family_invite()'))[0]
await as(ANA)
let r = await rpc('join_vehicle_by_code', [inv.code])
assert(raised(r, 'Antes de irte, pasale la administración'), 'join: an administrator with members is refused: ' + JSON.stringify(r))
assert((await vehicleOf(ANA)) === V1, 'join: the refused administrator is still in the family')
assert((await q('select used_at from public.vehicle_invites where code_hash = public.family_invite_hash($1)', [inv.code])).used_at === null, 'join: the refused join spent nothing')
assert((await q('select count(*)::int n from public.join_code_attempts where user_id = $1', [ANA])).n === 0, 'join: the refusal is no failed attempt')
r = await rpc('reset_my_vehicle'); assert(raised(r, 'Antes de irte, pasale la administración'), 'reset: an administrator with members is refused')
assert((await vehicleOf(ANA)) === V1, 'reset: still in the family')

// a member who is not the administrator leaves freely; a family of one too
await as(SOLO); r = await rpc('reset_my_vehicle'); assert(typeof r === 'string' && (await vehicleOf(SOLO)) === r, 'reset: an administrator alone leaves freely')
await as(EVA); r = await rpc('join_vehicle_by_code', [inv.code]); assert(r === VO && (await vehicleOf(EVA)) === VO, 'join: a member who does not administer joins freely')

// 2. the pin of created_by stays for every client update ----------------------------------------------------------------------------------
await as(BETO); await db.query('update public.vehicles set created_by = $1 where id = $2', [BETO, V1])
assert((await adminOf(V1)) === ANA, 'pin: a member cannot make themself administrator by updating the row')
await db.query(`select set_config('vigo.family_handover', 'on', false)`); await db.query(`select set_config('vigo.family_handover', '', false)`)

// 3. offers ---------------------------------------------------------------------------------------------------------------------------------
await as(BETO); r = await rpc('offer_family_admin', [CARLA, null]); assert(raised(r, 'No autorizado'), 'offer: a member who does not administer cannot offer')
await as(ANA); r = await rpc('offer_family_admin', [ANA, null]); assert(raised(r, 'Elegí a otra persona'), 'offer: not to oneself')
r = await rpc('offer_family_admin', [DANI, null]); assert(raised(r, 'No autorizado'), 'offer: not to a member of another family')
const O1 = await rpc('offer_family_admin', [BETO, null])
assert(typeof O1 === 'string' && (await adminOf(V1)) === ANA, 'offer: made, and nothing moves yet')
assert((await notes(BETO, 'family_admin_offer')).some((n) => n.title === 'Ana te propone que administres la familia'), 'offer: Beto is told')
const O2 = await rpc('offer_family_admin', [CARLA, null])
assert((await q('select canceled_at from public.family_admin_handovers where id = $1', [O1])).canceled_at !== null, 'offer: a new offer cancels the open one')
await as(BETO); r = await rpc('answer_family_admin_offer', [O1, true]); assert(raised(r, 'Ese pedido ya no está vigente'), 'answer: a canceled offer cannot be accepted')
r = await rpc('answer_family_admin_offer', [O2, true]); assert(raised(r, 'Ese pedido ya no está vigente'), 'answer: only the chosen member answers')

// the administrator cancels; the member declines
await as(BETO); r = await rpc('cancel_family_admin_offer'); assert(raised(r, 'Solo quien administra'), 'cancel: only the administrator')
await as(ANA); await rpc('cancel_family_admin_offer')
await as(CARLA); r = await rpc('answer_family_admin_offer', [O2, true]); assert(raised(r, 'Ese pedido ya no está vigente'), 'cancel: the canceled offer is dead')
await as(ANA); const O3 = await rpc('offer_family_admin', [CARLA, null])
await as(CARLA); r = await rpc('answer_family_admin_offer', [O3, false])
assert(r === '' || r === null, 'answer: Carla declines'); assert((await adminOf(V1)) === ANA, 'answer: declined, nothing moves')
assert((await notes(ANA, 'family_admin_answer')).some((n) => n.title === 'Carla prefirió no administrar la familia'), 'answer: Ana is told of the no')
r = await rpc('answer_family_admin_offer', [O3, true]); assert(raised(r, 'Ese pedido ya no está vigente'), 'answer: an answered offer cannot be answered again')

// expired; and a member removed while the offer is open
await as(ANA); const O4 = await rpc('offer_family_admin', [BETO, null])
await as(null); await db.query(`update public.family_admin_handovers set expires_at = now() - interval '1 second' where id = $1`, [O4])
await as(BETO); r = await rpc('answer_family_admin_offer', [O4, true]); assert(raised(r, 'Ese pedido ya no está vigente') && (await adminOf(V1)) === ANA, 'answer: an expired offer cannot be accepted')

// 4. the handover ----------------------------------------------------------------------------------------------------------------------
await as(ANA); const O5 = await rpc('offer_family_admin', [BETO, null])
await as(BETO); r = await rpc('answer_family_admin_offer', [O5, true])
assert((await adminOf(V1)) === BETO, 'handover: Beto administers the family after accepting')
assert((await roleOf(ANA)) === 'control' && (await roleOf(BETO)) === 'control', 'handover: Ana stays a member with control; Beto\'s row says control')
assert((await notes(ANA, 'family_admin_answer')).some((n) => n.title === 'Beto aceptó administrar la familia'), 'handover: Ana is told')
await as(BETO); r = await rpc('set_vehicle_member_role', [ANA, 'view']); assert(!raised(r, '') && (await roleOf(ANA)) === 'view', 'handover: the new administrator changes roles')
await as(ANA); r = await rpc('set_vehicle_member_role', [CARLA, 'control']); assert(raised(r, 'Solo quien creó'), 'handover: the old administrator no longer changes roles')
await as(ANA); r = await rpc('reset_my_vehicle'); assert(typeof r === 'string' && (await vehicleOf(ANA)) !== V1, 'handover: the old administrator may now leave')
await as(BETO); r = await rpc('remove_vehicle_member', [CARLA]); assert(!raised(r, '') && (await vehicleOf(CARLA)) !== V1, 'handover: the new administrator removes members')

// 5. a moderator, when the administrator is gone ------------------------------------------------------------------------------------------
// The administrator of V2 (Dani) vanished from the family: a headless family, as F2 left them.
const FAY = await user('Fay'), GUS = await user('Gus')
await as(null); await db.query('delete from public.vehicle_members where user_id = $1', [DANI])
const V3 = await family(DANI, FAY, GUS)
await as(null); await db.query('delete from public.vehicle_members where user_id = $1', [DANI])
await as(FAY); r = await rpc('set_vehicle_member_role', [GUS, 'control']); assert(raised(r, 'Solo quien creó'), 'headless: nobody can change roles')
await as(FAY); r = await rpc('offer_family_admin', [GUS, 'me lo pidió']); assert(raised(r, 'No autorizado'), 'moderator path: a plain member is not a moderator')
await as(MOD); r = await rpc('offer_family_admin', [FAY, null]); assert(raised(r, 'Escribí por qué'), 'moderator path: a reason is required')
r = await rpc('offer_family_admin', [MOD, 'x']); assert(raised(r, 'Elegí a otra persona'), 'moderator path: never to the moderator themself')
const O6 = await rpc('offer_family_admin', [FAY, 'Lo pidió Fay por correo: Dani ya no usa la cuenta'])
const log = await q('select from_user, offered_by, by_moderator, reason from public.family_admin_handovers where id = $1', [O6])
assert(log.by_moderator === true && log.offered_by === MOD && log.from_user === DANI && /Dani/.test(log.reason), 'moderator path: logged with the moderator and the reason')
assert((await notes(FAY, 'family_admin_offer')).some((n) => n.title === 'WikiVigo te propone que administres la familia'), 'moderator path: Fay is told, in WikiVigo\'s name')
assert((await adminOf(V3)) === DANI, 'moderator path: nothing moves before Fay accepts')
await as(FAY); await rpc('answer_family_admin_offer', [O6, true])
assert((await adminOf(V3)) === FAY && (await roleOf(FAY)) === 'control', 'moderator path: Fay administers after accepting')
await as(FAY); r = await rpc('set_vehicle_member_role', [GUS, 'control']); assert(!raised(r, '') && (await roleOf(GUS)) === 'control', 'moderator path: the family can be managed again')
assert((await notes(DANI, 'family_admin_answer')).length === 0, 'moderator path: the absent administrator gets no answer notice')

// a banned moderator, a banned target
await as(null); await db.query('update public.profiles set banned_at = now() where id = $1', [GUS])
await as(FAY); r = await rpc('offer_family_admin', [GUS, null]); assert(raised(r, 'Esa cuenta está suspendida'), 'offer: not to a suspended account')

// 6. privileges and reads ---------------------------------------------------------------------------------------------------------------
await as(null)
const can = async (role, f) => (await q(`select has_function_privilege('${role}', '${f}', 'execute') p`)).p
for (const f of ['public.offer_family_admin(uuid, text)', 'public.answer_family_admin_offer(uuid, boolean)', 'public.cancel_family_admin_offer()']) {
  assert(!(await can('anon', f)) && (await can('authenticated', f)), `privileges: ${f} for signed-in accounts only`)
}
assert(!(await can('authenticated', 'public.family_admin_must_hand_over(uuid)')) && !(await can('anon', 'public.family_admin_must_hand_over(uuid)')), 'privileges: the leave test is internal')
const cols = await all(`select column_name from information_schema.column_privileges where table_name = 'family_admin_handovers' and grantee = 'authenticated' and privilege_type = 'SELECT'`)
const names = cols.map((c) => c.column_name)
assert(names.includes('to_user') && !names.includes('reason') && !names.includes('offered_by'), 'privileges: members read the offer, not the moderator\'s reason or name')
assert(!(await q(`select has_table_privilege('authenticated', 'public.family_admin_handovers', 'insert') p`)).p, 'privileges: no client writes the offers')
assert(!(await q(`select has_table_privilege('anon', 'public.family_admin_handovers', 'select') p`)).p, 'privileges: anon reads nothing')

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'all checks passed')
