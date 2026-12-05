// Runs migration 0096 (installer activation) in an in-memory Postgres (PGlite) and checks its rules end to end: the allow list, the car
// limit (the same car again does not count twice, a typo never touches the car set), the daily rate limit, revoke / restore, the
// moderators' functions, the immutable audit trail, the privileges (no table access and no anon execute) and RLS.
// Nothing is applied to any real project. It is a manual check, not part of "npm test" (it needs PGlite, which the project does not
// depend on):
//   npm install --no-save @electric-sql/pglite
//   node scripts/db-checks/installer_activation.mjs
// A stub of the Supabase pieces the migration relies on (auth.users, auth.uid(), profiles, the roles) is created first; assert_moderator()
// is taken from migration 0014. Exit code 1 when any check fails. See specs/installer-activation.md.
import { PGlite } from '@electric-sql/pglite'
import fs from 'node:fs'
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, is_moderator boolean default false, banned_at timestamptz);
`)
const mig14 = fs.readFileSync(new URL('0014_admin_rpcs.sql', MIGRATIONS), 'utf8')
const m = /create function public\.assert_moderator\(\)[\s\S]*?\$\$;/.exec(mig14)[0]
await db.exec(m)
await db.exec(fs.readFileSync(new URL('0096_installer_activation.sql', MIGRATIONS), 'utf8'))
console.log('migration applied')
const u = async (email, mod=false) => { const r = await db.query('insert into auth.users(email) values ($1) returning id',[email]); const id=r.rows[0].id; await db.query('insert into public.profiles(id,display_name,is_moderator) values ($1,$2,$3)',[id,email.split('@')[0],mod]); return id }
const MOD = await u('mod@example.com', true), T1 = await u('t1@example.com'), T2 = await u('t2@example.com'), OUT = await u('out@example.com')
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const rpc = async (fn, params=[]) => { try { const r = await db.query(`select public.${fn}(${params.map((_,i)=>'$'+(i+1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }
const H1='0e2b29c59811810e9611', H2='aaaaaaaaaaaaaaaaaaaa', H3='bbbbbbbbbbbbbbbbbbbb'
const today = Math.floor(Date.now()/86400000)

await as(MOD)
let r = await rpc('admin_installer_activation_add', ['T1@Example.com ', 'tester one'])
assert(r.account_tag >= 0 && r.account_tag <= 4294967295, 'add by e-mail (case/space) gives a tag ' + r.account_tag)
assert((await rpc('admin_installer_activation_add', ['t1@example.com'])).raised?.includes('ya está'), 'adding twice is refused')
assert((await rpc('admin_installer_activation_add', ['nobody@example.com'])).raised?.includes('no existe'), 'unknown e-mail refused')
await rpc('admin_installer_activation_add', ['t2@example.com'])
await as(T1)
assert((await rpc('admin_installer_activation_list')).raised?.includes('No autorizado'), 'a tester cannot list')
assert((await rpc('admin_installer_activation_add', ['out@example.com'])).raised?.includes('No autorizado'), 'a tester cannot add')
r = await rpc('my_installer_activation'); assert(r.allowed && r.max_cars===1 && r.cars_used===0 && !r.revoked, 'my status: ' + JSON.stringify(r))
await as(OUT); assert((await rpc('my_installer_activation')).allowed === false, 'not listed -> allowed false')
await as(null); assert((await rpc('my_installer_activation')).allowed === false, 'signed out -> allowed false')

const begin = (u, h, e=null) => rpc('installer_activation_begin', [u, h, e])
const record = (u, h, k=1, i=today, x=today+14, ref='deadbeef') => rpc('installer_activation_record', [u, h, k, i, x, ref])
assert((await begin(OUT, H1)).error === 'not_allowed', 'begin: not allowed')
assert((await begin(null, H1)).error === 'unauthorized', 'begin: no user')
assert((await q('select count(*)::int c from installer_activation_requests')).c === 0, 'not-allowed leaves no request row')
r = await begin(T1, H1); assert(r.ok && r.cars_used === 0 && r.max_cars === 1 && r.validity_days === 14 && r.known_car === false, 'begin ok: ' + JSON.stringify(r))
r = await record(T1, H1); assert(r.ok && r.cars_used === 1, 'record ok: ' + JSON.stringify(r))
r = await begin(T1, H1); assert(r.ok && r.known_car && r.cars_used === 1, 'same car again: known')
r = await record(T1, H1, 1, today, today+14, 'cafebabe'); assert(r.ok && r.cars_used === 1, 'same car again does not count twice')
assert((await q('select issue_count from installer_activation_cars')).issue_count === 2, 'issue_count 2')
assert((await q('select count(*)::int c from installer_activation_issues')).c === 2, 'two audit rows')
r = await begin(T1, H2); assert(r.error === 'car_limit' && r.max_cars === 1, 'second car -> car_limit: ' + JSON.stringify(r))
r = await record(T1, H2); assert(r.error === 'car_limit', 'record also refuses a new car over the limit (race guard)')
assert((await q('select count(*)::int c from installer_activation_cars')).c === 1, 'refused car not added')
// bad check does not touch the car set, but counts for the rate limit
const before = (await q('select count(*)::int c from installer_activation_requests where user_id=$1',[T1])).c
r = await begin(T1, H3, 'bad_check'); assert(r.error === 'bad_check', 'bad_check returned')
assert((await q('select count(*)::int c from installer_activation_requests where user_id=$1',[T1])).c === before+1, 'bad_check counted for the rate limit')
assert((await q('select count(*)::int c from installer_activation_cars')).c === 1, 'bad check left the car set alone')
assert((await begin(T1, 'zz', null)).error === 'bad_request', 'malformed hash -> bad_request')
assert((await begin(T1, H1, 'whatever')).error === 'bad_request', 'unknown parse error -> bad_request')
// record validation
assert((await record(T1, H1, 1, today-5, today+9)).error === 'bad_request', 'record refuses a stale issue day')
assert((await record(T1, H1, 1, today, today+61)).error === 'bad_request', 'record refuses > 60 days')
assert((await record(T1, H1, 1, today, today-1)).error === 'bad_request', 'record refuses expiry before issue')
// raise limit
await as(MOD)
await rpc('admin_installer_activation_set_limits', [T1, 2, 30, 10])
r = await begin(T1, H2); assert(r.ok && r.validity_days === 30 && r.max_cars === 2, 'raised max_cars, validity 30')
assert((await rpc('admin_installer_activation_set_limits', [T1, 0, 30, 10])).raised, 'max_cars 0 refused')
assert((await rpc('admin_installer_activation_set_limits', [T1, 2, 61, 10])).raised, 'validity 61 refused')
r = await record(T1, H2, 1, today, today+30, '11111111'); assert(r.ok && r.cars_used === 2, 'second car recorded')
// same car under another account is flagged
await rpc('installer_activation_record', [T2, H2, 1, today, today+14, '22222222'])
let list = await rpc('admin_installer_activation_list')
const t1 = list.find(a => a.user_id === T1)
assert(list.length === 2 && t1.cars.length === 2 && t1.cars.find(c => c.car_hash === H2).shared === true && t1.cars.find(c => c.car_hash === H1).shared === false, 'list: cars, shared flag')
assert(t1.email === 't1@example.com' && t1.note === 'tester one', 'list: email and note for moderators')
// issues
let iss = await rpc('admin_installer_activation_issues', [null, null, null, null, 100])
assert(iss.length === 4 && iss[0].id > iss[1].id, 'issues newest first (' + iss.length + ')')
assert((await rpc('admin_installer_activation_issues', [null, '22222222', null, null, 100])).length === 1, 'filter by code_ref')
assert((await rpc('admin_installer_activation_issues', [null, null, 'aaaa', null, 100])).length === 2, 'filter by car-hash prefix')
assert((await rpc('admin_installer_activation_issues', [null, null, null, t1.account_tag, 100])).length === 3, 'filter by tag')
assert((await rpc('admin_installer_activation_issues', [T2, null, null, null, 100])).length === 1, 'filter by account')
assert(iss[0].active === true && /^\d{4}-\d\d-\d\d$/.test(iss[0].expires), 'active flag and expiry date')
assert((await rpc('admin_installer_activation_issues', [null, null, 'xyz', null, 5])).raised, 'bad hex filter refused')
// immutability
for (const s of ['update installer_activation_issues set code_ref = \'00000000\'', 'delete from installer_activation_issues']) {
  try { await db.exec(s); assert(false, 'immutable: ' + s) } catch (e) { assert(/no se (modifica|borra)/.test(e.message), 'immutable: ' + s) }
}
// revoke
await rpc('admin_installer_activation_set_revoked', [T1, true])
assert((await begin(T1, H1)).error === 'revoked', 'revoked: begin refuses')
assert((await record(T1, H1)).error === 'revoked', 'revoked: record refuses')
await as(T1); assert((await rpc('my_installer_activation')).revoked === true, 'my status says revoked')
await as(MOD); await rpc('admin_installer_activation_set_revoked', [T1, false])
assert((await begin(T1, H1)).ok === true, 'un-revoked works again')
// remove car
await rpc('admin_installer_activation_remove_car', [T1, H2])
assert((await q('select count(*)::int c from installer_activation_cars where user_id=$1',[T1])).c === 1, 'car removed from the set')
assert((await rpc('admin_installer_activation_remove_car', [T1, H2])).raised?.includes('no está'), 'removing again is refused')
// rate limit: daily_limit 3
await rpc('admin_installer_activation_set_limits', [T2, 1, 14, 3])
await db.exec('delete from installer_activation_requests where user_id = \'' + T2 + '\'')
for (let i = 0; i < 3; i++) assert((await begin(T2, H2, i === 1 ? 'bad_request' : null)).error !== 'rate_limited', 'request ' + (i+1) + ' of 3 passes the limit')
assert((await begin(T2, H2)).error === 'rate_limited', '4th request is rate limited')
assert((await q('select count(*)::int c from installer_activation_requests where user_id=$1',[T2])).c === 3, 'a rate-limited request is not counted again')
await db.exec('update installer_activation_requests set requested_at = now() - interval \'25 hours\' where user_id = \'' + T2 + '\'')
assert((await begin(T2, H2)).error !== 'rate_limited', 'after 24 h the window is free')
await db.exec('update installer_activation_requests set requested_at = now() - interval \'3 days\'')
await begin(T2, H2)
assert((await q('select count(*)::int c from installer_activation_requests where requested_at < now() - interval \'2 days\'')).c === 0, 'old request rows are pruned')
// privileges
for (const role of ['anon', 'authenticated']) {
  for (const t of ['accounts','cars','issues','requests']) {
    const p = await q(`select has_table_privilege('${role}', 'public.installer_activation_${t}', 'select') s, has_table_privilege('${role}', 'public.installer_activation_${t}', 'insert') i`)
    assert(!p.s && !p.i, `${role} has no table privilege on ${t}`)
  }
}
const fp = async (role, fn) => (await q(`select has_function_privilege('${role}', '${fn}', 'execute') x`)).x
for (const fn of ['installer_activation_begin(uuid,text,text)', 'installer_activation_record(uuid,text,integer,integer,integer,text)']) {
  assert(!(await fp('anon', 'public.'+fn)) && !(await fp('authenticated', 'public.'+fn)) && (await fp('service_role', 'public.'+fn)), 'only service_role runs ' + fn.split('(')[0])
}
assert(!(await fp('anon','public.my_installer_activation()')) && (await fp('authenticated','public.my_installer_activation()')), 'my status: authenticated only')
for (const fn of ['admin_installer_activation_list()','admin_installer_activation_add(text,text)','admin_installer_activation_set_revoked(uuid,boolean)','admin_installer_activation_set_limits(uuid,integer,integer,integer)','admin_installer_activation_remove_car(uuid,text)','admin_installer_activation_issues(uuid,text,text,bigint,integer)'])
  assert(!(await fp('anon','public.'+fn)) && (await fp('authenticated','public.'+fn)), 'admin fn authenticated only, no anon: ' + fn.split('(')[0])
for (const role of ['anon','authenticated','service_role']) for (const fn of ['installer_activation_new_tag()','installer_activation_issues_immutable()'])
  assert(!(await fp(role,'public.'+fn)), `${role} cannot run ${fn}`)
assert((await q(`select count(*)::int c from pg_tables where schemaname='public' and tablename like 'installer_activation_%' and rowsecurity`)).c === 4, 'RLS on all four tables')
// unique tags
const tags = (await db.query('select account_tag from installer_activation_accounts')).rows.map(r => r.account_tag)
assert(new Set(tags).size === tags.length, 'tags unique')
// deleting an account keeps its audit rows (user_id -> null, tag stays) and drops its list row, cars and requests
await db.query('delete from auth.users where id = $1', [T1])
r = await q('select count(*)::int c, count(user_id)::int withuser from installer_activation_issues where account_tag = $1', [t1.account_tag])
assert(r.c === 3 && r.withuser === 0, 'account deleted: audit rows stay with user_id null')
assert((await q('select count(*)::int c from installer_activation_cars where user_id=$1',[T1])).c === 0, 'account deleted: car set gone')
