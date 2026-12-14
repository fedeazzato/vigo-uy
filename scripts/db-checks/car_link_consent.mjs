// Runs migration 0045 (car link), the pieces of 0070 (car roles), 0096 (the install code record) and 0097 (the reported request code) that the
// link touches, 0102 (the request code in the pairing request) and 0103 (the consent given at activation) in an in-memory Postgres (PGlite),
// and checks 0103's rules end to end (specs/car-link-phase0.md, "Consent at activation", issue #202): the consent is recorded only right after
// an install code, only by a member with control, and not when a screen of that car is already linked; a consented car's first pairing request
// links it silently and the car's poll reads it as claimed; no consent, an expired window, a second use, a member demoted to «view», a member
// who left the vehicle, a suspended account, the cap, a screen of the same car already linked, a malformed or absent p_act: a normal pending
// code and the consent unused; another vehicle is never touched; the reply never changes; the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_link_consent.mjs)
// The users, profiles, vehicles and members tables are STUBS, only as far as the functions read them. Exit code 1 when any check fails.
import fs from 'node:fs'
import crypto from 'node:crypto'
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
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, banned_at timestamptz);
create table public.vehicles (id uuid primary key default gen_random_uuid(), created_by uuid);
create table public.vehicle_members (vehicle_id uuid references public.vehicles(id) on delete cascade, user_id uuid unique, car_role text default 'view', primary key (vehicle_id, user_id));
create function public.is_user_banned(uid uuid) returns boolean language sql stable as $$ select exists (select 1 from public.profiles p where p.id = uid and p.banned_at is not null) $$;
create function public.current_user_vehicle_id() returns uuid language sql stable as $$ select m.vehicle_id from public.vehicle_members m where m.user_id = auth.uid() $$;
`)
await db.exec(read('0045_car_link.sql'))
// 0070: the role check and its trigger on car_devices (the orders trigger needs car_orders, which this check does not create)
const m70 = read('0070_family_car_roles.sql')
await db.exec(/create or replace function public\.can_control_car\(p_vehicle_id uuid\)[\s\S]*?\$\$;/.exec(m70)[0])
await db.exec(/create or replace function public\.car_role_guard\(\)[\s\S]*?\$\$;/.exec(m70)[0])
await db.exec(/drop trigger if exists car_role_guard_devices[\s\S]*?execute function public\.car_role_guard\(\);/.exec(m70)[0])
// 0096: the record of issued install codes (the consent needs one for the caller and the car)
const m96 = read('0096_installer_activation.sql')
await db.exec(/create table if not exists public\.installer_activation_issues \([\s\S]*?\n\);/.exec(m96)[0])
// 0097: the two columns, the unlink trigger and the parser
const m97 = read('0097_installer_activation_car_code.sql')
await db.exec(/alter table public\.car_devices\s+add column if not exists act_car_hash[\s\S]*?;/.exec(m97)[0])
await db.exec(/create or replace function public\.car_devices_forget_act\(\)[\s\S]*?\$\$;/.exec(m97)[0])
await db.exec(/drop trigger if exists car_devices_forget_act[\s\S]*?execute function public\.car_devices_forget_act\(\);/.exec(m97)[0])
await db.exec(/create or replace function public\.installer_activation_parse_request\(p_text text\)[\s\S]*?\$\$;/.exec(m97)[0])
await db.exec(read('0102_car_pairing_same_car.sql'))
await db.exec(read('0103_car_link_consent.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const all = async (sql, params) => (await db.query(sql, params)).rows
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } if (bits) out += ALPHA[(acc << (5 - bits)) & 31]; return out }
const codeOf = (hash) => { const d = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), hash])).digest(); const s = b32(hash) + b32(d.subarray(0, 3)).slice(0, 4); return s.match(/.{4}/g).join('-') }
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='

const user = async (email) => { const id = (await q('insert into auth.users(email) values ($1) returning id', [email])).id; await db.query('insert into public.profiles(id, display_name) values ($1, $2)', [id, email.split('@')[0]]); return id }
const OWNER = await user('owner@example.com'), VIEWER = await user('viewer@example.com'), CTRL = await user('ctrl@example.com'), OTHER = await user('other@example.com'), LONER = await user('loner@example.com')
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [OWNER])).id
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [OTHER])).id
await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1,$2,'view'), ($1,$3,'view'), ($1,$4,'control'), ($5,$6,'control')`, [V1, OWNER, VIEWER, CTRL, V2, OTHER])
// OWNER is the creator (control through vehicles.created_by even with car_role 'view'); VIEWER may only view; CTRL has control

const HA = crypto.randomBytes(10), HB = crypto.randomBytes(10), HC = crypto.randomBytes(10)
const CA = codeOf(HA), CB = codeOf(HB), CC = codeOf(HC)
const issued = async (who, h, ago = '1 minute') => { await as(null); await db.query(`insert into public.installer_activation_issues(user_id, account_tag, car_hash, key_id, issue_day, expiry_day, code_ref, created_at) values ($1, 1, $2, 1, 1, 15, 'abcdef01', now() - $3::interval)`, [who, h, ago]) }
const consent = async (who, code, yes = true) => { await as(who); return rpc('installer_link_consent', [code, yes]) }
const screen = async (v, h) => { await as(null); return (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, act_seen_at) values ($1, $2, 'Vigo', $3, now()) returning id`, [v, key(), h])).id }
const request = async (act, k = key()) => { await as(null); return act === undefined ? rpc('request_car_pairing', [k, 'Vigo']) : rpc('request_car_pairing', [k, 'Vigo', act]) }
const reqRow = async (code) => q('select claimed_at, claimed_by, vehicle_id, device_id from public.car_pairing_requests where code = $1', [code])
const poll = async (code) => { await as(null); return rpc('poll_car_pairing', [code]) }
const consentRow = async (who, h) => q('select used_at, device_id, vehicle_id, extract(epoch from expires_at - created_at)::integer as win from public.car_link_consents where user_id = $1 and car_hash = $2', [who, h])
const active = async (v) => all('select id, created_by from public.car_devices where vehicle_id = $1 and revoked_at is null order by created_at', [v])
const reset = async () => { for (const t of ['car_devices', 'car_pairing_requests', 'car_pairing_attempts', 'car_link_consents', 'installer_activation_issues']) await db.query(`delete from public.${t}`) }
const pendingNoDevice = async (r, what) => {
  const row = await reqRow(r.code)
  assert(row.claimed_at === null && row.device_id === null && (await poll(r.code)).status === 'pending', what + ': a normal pending code')
}

// 1. recording the consent ------------------------------------------------------------------------------------------------------------------------
await as(null); assert((await rpc('installer_link_consent', [CA, true])).raised === 'No autorizado.', 'consent: not signed in is refused')
let c = await consent(OWNER, 'not a code'); assert(c.ok === false && c.reason === 'bad_code', 'consent: a malformed request code: bad_code')
c = await consent(OWNER, CA); assert(c.ok === false && c.reason === 'no_activation', 'consent: no install code issued for that car: no_activation')
await issued(OWNER, HA, '2 hours'); c = await consent(OWNER, CA); assert(c.reason === 'no_activation', 'consent: an install code older than an hour does not count')
await issued(OTHER, HA); c = await consent(OWNER, CA); assert(c.reason === 'no_activation', 'consent: an install code of ANOTHER account does not count')
await issued(OWNER, HA); c = await consent(OWNER, CA)
assert(c.ok === true && c.consent === true && typeof c.expires_at === 'string', 'consent: recorded right after the install code: ' + JSON.stringify(c))
let row = await consentRow(OWNER, HA)
assert(row && row.used_at === null && row.vehicle_id === V1 && row.win === 48 * 3600,'consent: bound to the vehicle, a 48-hour window: ' + JSON.stringify(row?.win))
assert(!JSON.stringify(await all('select * from public.car_link_consents')).includes(CA.replace(/-/g, '')), 'consent: the code text itself is never stored')
c = await consent(OWNER, CA, false); assert(c.ok === true && c.consent === false && !(await consentRow(OWNER, HA)), 'consent: withdrawn with p_consent = false')
await issued(VIEWER, HA); c = await consent(VIEWER, CA); assert(c.reason === 'view_only' && !(await consentRow(VIEWER, HA)), 'consent: a member who may only view: view_only, nothing stored')
await issued(LONER, HA); c = await consent(LONER, CA); assert(c.reason === 'no_vehicle', 'consent: an account without a vehicle: no_vehicle')
await issued(CTRL, HA); c = await consent(CTRL, CA); assert(c.ok === true, 'consent: a member with control may consent')
await screen(V1, HA); c = await consent(OWNER, CA)
assert(c.reason === 'linked' && !(await consentRow(OWNER, HA)), 'consent: the vehicle already has a screen reporting that car: linked, nothing stored')
await as(null); assert(!(await q(`select has_function_privilege('anon', 'public.installer_link_consent(text, boolean)', 'execute') p`)).p, 'consent: anon may not call it')
await reset()

// 2. a consented car pairs silently ------------------------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
let r = await request(CA)
assert(Object.keys(r).sort().join() === 'code,expires_at,ttl_seconds' && r.ttl_seconds === 600, 'silent link: the reply is still 0045\'s')
row = await reqRow(r.code)
const devId = row.device_id
assert(row.claimed_at && row.claimed_by === OWNER && row.vehicle_id === V1 && row.device_id, 'silent link: the request is claimed for the consenting account\'s vehicle')
const dev = await q('select vehicle_id, created_by, name, encode(act_car_hash, \'hex\') h, act_seen_at from public.car_devices where id = $1', [row.device_id])
assert(dev.vehicle_id === V1 && dev.created_by === OWNER && dev.name === 'Vigo' && dev.h === HA.toString('hex') && dev.act_seen_at === null, 'silent link: the screen is in the vehicle, made by the consenting account, keeps the code')
let p = await poll(r.code)
assert(p.status === 'claimed' && p.device_id === row.device_id, 'silent link: the car\'s signed poll reads it as claimed (0045 poll unchanged)')
row = await consentRow(OWNER, HA); assert(row.used_at && row.device_id === devId,'silent link: the consent is spent and names the screen')

// 3. single use: the screen is disconnected, a new request of the same car is a normal code ----------------------------------------------------
await db.query('update public.car_devices set revoked_at = now()')
r = await request(CA); await pendingNoDevice(r, 'second use (after the screen was disconnected)')
await reset()

// 4. no consent: a normal pending code, and the manual claim still works ---------------------------------------------------------------------------
r = await request(CA); await pendingNoDevice(r, 'no consent')
await as(OWNER); c = await rpc('claim_car_pairing', [r.code]); assert(typeof c.device_id === 'string', 'no consent: the code is claimed on WikiVigo as before')
await reset()

// 5. the window ----------------------------------------------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
await db.query(`update public.car_link_consents set created_at = now() - interval '49 hours', expires_at = now() - interval '1 hour'`)
r = await request(CA); await pendingNoDevice(r, 'expired window')
assert((await consentRow(OWNER, HA)).used_at === null, 'expired window: the consent is not spent')
await reset()

// 6. roles: a member demoted to «view» after consenting links nothing; a member who left the vehicle links nothing -------------------------------------
await issued(CTRL, HA); await consent(CTRL, CA)
await db.query(`update public.vehicle_members set car_role = 'view' where user_id = $1`, [CTRL])
r = await request(CA); await pendingNoDevice(r, 'consent of a member now with «view»')
assert((await consentRow(CTRL, HA)).used_at === null && (await active(V1)).length === 0, 'view: nothing linked, consent unused')
await db.query(`update public.vehicle_members set car_role = 'control' where user_id = $1`, [CTRL])
r = await request(CA); row = await reqRow(r.code)
assert(row.claimed_by === CTRL && row.vehicle_id === V1, 'control again inside the window: the next request links')
await reset()
await issued(CTRL, HA); await consent(CTRL, CA)
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V2, CTRL])     // moved to another vehicle
const v2Before = (await active(V2)).length
r = await request(CA); await pendingNoDevice(r, 'consent of a member who moved to another vehicle')
assert((await active(V2)).length === v2Before && (await active(V1)).length === 0, 'never another vehicle: neither the old nor the new one gets the screen')
await db.query('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [V1, CTRL])
await reset()

// 7. a suspended account links nothing ------------------------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
await db.query('update public.profiles set banned_at = now() where id = $1', [OWNER])
r = await request(CA); await pendingNoDevice(r, 'consent of a suspended account')
await db.query('update public.profiles set banned_at = null where id = $1', [OWNER])
await reset()

// 8. the cap of 3 -------------------------------------------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
const S = [await screen(V1, HB), await screen(V1, HC), await screen(V1, null)]
r = await request(CA); await pendingNoDevice(r, 'cap of 3 reached')
assert((await active(V1)).length === 3 && (await consentRow(OWNER, HA)).used_at === null, 'cap: nothing unlinked, consent unused')
await db.query('update public.car_devices set revoked_at = now() where id = $1', [S[2]])
r = await request(CA); assert((await reqRow(r.code)).claimed_by === OWNER && (await active(V1)).length === 3, 'cap: after one is disconnected, the next request inside the window links')
await reset()

// 9. a screen of the same car is linked already: no silent replacement; the manual claim still replaces (0102) ----------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
const OLD = await screen(V1, HA)
r = await request(CA); await pendingNoDevice(r, 'a screen of the same car already linked')
assert((await q('select revoked_at from public.car_devices where id = $1', [OLD])).revoked_at === null && (await consentRow(OWNER, HA)).used_at === null, 'same car linked: the old screen is not touched, consent unused')
await as(OWNER); c = await rpc('claim_car_pairing', [r.code])
assert(c.replaced === 1 && (await active(V1)).length === 1, 'same car linked: the code on the screen, claimed on WikiVigo, replaces it as 0102 does')
await reset()

// 10. another vehicle is never touched; the newest consent wins -----------------------------------------------------------------------------------
const W = [await screen(V2, HA), await screen(V2, HB)]
await issued(OWNER, HA); await consent(OWNER, CA)
r = await request(CA); row = await reqRow(r.code)
assert(row.vehicle_id === V1 && (await all('select 1 from public.car_devices where id = any($1) and revoked_at is null', [W])).length === 2, 'another vehicle\'s screens (even of the same car) are untouched')
await reset()
await issued(CTRL, HA); await consent(CTRL, CA); await db.query(`update public.car_link_consents set created_at = now() - interval '1 hour'`)
await issued(OTHER, HA); await consent(OTHER, CA)
r = await request(CA); row = await reqRow(r.code)
assert(row.claimed_by === OTHER && row.vehicle_id === V2 && (await consentRow(CTRL, HA)).used_at === null, 'two accounts consented for one car: the newest consent links, the other stays unused')
await reset()

// 11. a malformed or absent p_act never uses a consent ----------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
for (const [name, act] of [['absent', undefined], ['null', null], ['bad check bits', CA.slice(0, -1) + (CA.endsWith('A') ? 'B' : 'A')], ['another car', CB], ['json', '{"req":"' + CA + '"}']]) {
  r = await request(act); await pendingNoDevice(r, `p_act ${name}`)
}
assert((await consentRow(OWNER, HA)).used_at === null && (await active(V1)).length === 0, 'malformed/absent p_act: nothing linked, consent unused')
r = await request(CA.toLowerCase().replace(/-/g, ' ')); assert((await reqRow(r.code)).claimed_by === OWNER, 'the same code in another spelling (case, spaces) still links')
await reset()

// 12. refusals before the link are unchanged ----------------------------------------------------------------------------------------------------------
await issued(OWNER, HA); await consent(OWNER, CA)
r = await request(CA, 'not a key'); assert(r.raised === 'Clave del dispositivo no válida.' && (await active(V1)).length === 0, 'an invalid key is refused and nothing is linked')
const K = key(); r = await request(CA, K); assert((await reqRow(r.code)).claimed_by === OWNER, 'linked with key K')
r = await request(CA, K); assert(r.raised === 'Este auto ya está vinculado.', 'the linked key asking again: 0045\'s refusal')
await reset()

// 13. privileges and shape -----------------------------------------------------------------------------------------------------------------------
const priv = async (role, sig) => (await q(`select has_function_privilege($1, $2, 'execute') p`, [role, sig])).p
assert(await priv('anon', 'public.request_car_pairing(text, text, text)'), 'anon may request a code (by design)')
assert(await priv('authenticated', 'public.installer_link_consent(text, boolean)'), 'authenticated may give the consent')
const tablePriv = async (role) => (await q(`select has_table_privilege($1, 'public.car_link_consents', 'select') or has_table_privilege($1, 'public.car_link_consents', 'insert') s`, [role])).s
assert(!(await tablePriv('anon')) && !(await tablePriv('authenticated')), 'car_link_consents is unreachable from clients')
const overloads = await all(`select p.oid::regprocedure::text s from pg_proc p where p.proname in ('request_car_pairing', 'installer_link_consent') order by 1`)
assert(overloads.map((o) => o.s).join(' | ') === 'installer_link_consent(text,boolean) | request_car_pairing(text,text,text)', 'one overload each: ' + overloads.map((o) => o.s).join(' | '))

console.log(process.exitCode ? 'FAILED' : 'all checks passed')
