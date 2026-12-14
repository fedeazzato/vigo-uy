// Runs migration 0045 (car link), the pieces of 0070 (car roles) and 0097 (the reported request code) that the claim touches, and 0102 (the
// same car replaces its old screens) in an in-memory Postgres (PGlite), and checks 0102's rules end to end (specs/car-link-phase0.md, "Same
// car replaces its old screens", issue #196): a request without a code behaves as 0045's; a malformed code is ignored; the same car's old
// screens of the claimer's vehicle are unlinked before the cap; another car still hits the cap; another vehicle's screens are untouched; a
// member who may only view replaces nothing; a refused claim unlinks nothing; the reply and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite            (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/car_pairing_same_car.mjs)
// The users, profiles, vehicles and members tables are STUBS, only as far as the claim reads them. Exit code 1 when any check fails.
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
// 0097: the two columns, the unlink trigger and the parser
const m97 = read('0097_installer_activation_car_code.sql')
await db.exec(/alter table public\.car_devices\s+add column if not exists act_car_hash[\s\S]*?;/.exec(m97)[0])
await db.exec(/create or replace function public\.car_devices_forget_act\(\)[\s\S]*?\$\$;/.exec(m97)[0])
await db.exec(/drop trigger if exists car_devices_forget_act[\s\S]*?execute function public\.car_devices_forget_act\(\);/.exec(m97)[0])
await db.exec(/create or replace function public\.installer_activation_parse_request\(p_text text\)[\s\S]*?\$\$;/.exec(m97)[0])
await db.exec(read('0102_car_pairing_same_car.sql'))
console.log('migrations applied')

const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1 } else console.log('ok  ', m) }
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const all = async (sql, params) => (await db.query(sql, params)).rows
const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const rpc = async (fn, params = []) => { try { const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params); return r.rows[0].r } catch (e) { return { raised: e.message } } }

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } if (bits) out += ALPHA[(acc << (5 - bits)) & 31]; return out }
const codeOf = (hash) => { const d = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), hash])).digest(); const s = b32(hash) + b32(d.subarray(0, 3)).slice(0, 4); return s.match(/.{4}/g).join('-') }
const hex = (b) => Buffer.from(b).toString('hex')
// a valid P-256 SPKI in the shape is_p256_spki accepts (the point is not validated in SQL)
const key = () => 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='

const user = async (email) => { const id = (await q('insert into auth.users(email) values ($1) returning id', [email])).id; await db.query('insert into public.profiles(id, display_name) values ($1, $2)', [id, email.split('@')[0]]); return id }
const OWNER = await user('owner@example.com'), VIEWER = await user('viewer@example.com'), CTRL = await user('ctrl@example.com'), OTHER = await user('other@example.com')
const V1 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [OWNER])).id
const V2 = (await q('insert into public.vehicles(created_by) values ($1) returning id', [OTHER])).id
await db.query(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1,$2,'control'), ($1,$3,'view'), ($1,$4,'control'), ($5,$6,'control')`, [V1, OWNER, VIEWER, CTRL, V2, OTHER])

const HA = crypto.randomBytes(10), HB = crypto.randomBytes(10)
const CA = codeOf(HA), CB = codeOf(HB)
// a linked screen as the car leaves it after polling: active, reporting a request code
const screen = async (v, h) => { await as(null); return (await q(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, act_seen_at) values ($1, $2, 'Vigo', $3, now()) returning id`, [v, key(), h])).id }
const request = async (act, k = key()) => { await as(null); const r = act === undefined ? await rpc('request_car_pairing', [k, 'Vigo']) : await rpc('request_car_pairing', [k, 'Vigo', act]); return r }
const claim = async (who, code) => { await as(who); return rpc('claim_car_pairing', [code]) }
const active = async (v) => all('select id, encode(act_car_hash, \'hex\') h from public.car_devices where vehicle_id = $1 and revoked_at is null order by created_at', [v])
const reset = async () => { await db.query('delete from public.car_devices'); await db.query('delete from public.car_pairing_requests'); await db.query('delete from public.car_pairing_attempts') }

// 1. the request: the reply is 0045's, with or without a code ---------------------------------------------------------------------------------------------
let r = await request(undefined)
assert(Object.keys(r).sort().join() === 'code,expires_at,ttl_seconds' && r.ttl_seconds === 600, 'request without p_act: the 0045 reply')
assert((await q('select act_car_hash from public.car_pairing_requests where code = $1', [r.code])).act_car_hash === null, 'request without p_act: no hash stored')
r = await request(CA)
assert(Object.keys(r).sort().join() === 'code,expires_at,ttl_seconds', 'request with p_act: the same reply (it says nothing about the code)')
assert(hex((await q('select act_car_hash from public.car_pairing_requests where code = $1', [r.code])).act_car_hash) === hex(HA), 'request with p_act: the hash behind the code is stored')
assert(!JSON.stringify(await all('select * from public.car_pairing_requests')).includes(CA.replace(/-/g, '')), 'request: the code text itself is never stored')
for (const [name, act] of [['bad check bits', CA.slice(0, -1) + (CA.endsWith('A') ? 'B' : 'A')], ['wrong alphabet', '0' + CA.slice(1)], ['empty', ''], ['too long', CA + '-AAAA'], ['json', '{"req":"' + CA + '"}']]) {
  r = await request(act)
  assert(typeof r.code === 'string' && (await q('select act_car_hash from public.car_pairing_requests where code = $1', [r.code])).act_car_hash === null, `request with a malformed p_act (${name}): accepted, the code ignored`)
}
r = await request(CA, 'not a key')
assert(r.raised === 'Clave del dispositivo no válida.', 'request: an invalid key is still refused with a code')
await reset()

// 2. the same car: three old screens are replaced -------------------------------------------------------------------------------------------------------
const OLD = [await screen(V1, HA), await screen(V1, HA), await screen(V1, HA)]
const OTHERV = await screen(V2, HA)                       // the same car linked to another account's vehicle (e.g. sold): never touched
r = await request(CA)
let c = await claim(OWNER, r.code)
assert(typeof c.device_id === 'string' && c.replaced === 3 && c.name === 'Vigo', 'same car: the claim succeeds and replaces 3: ' + JSON.stringify(c))
let act1 = await active(V1)
assert(act1.length === 1 && act1[0].id === c.device_id && act1[0].h === hex(HA), 'same car: only the new screen is active, and it keeps the code')
const old = await all('select revoked_at, revoked_by, act_car_hash from public.car_devices where id = any($1)', [OLD])
assert(old.every((d) => d.revoked_at && d.revoked_by === OWNER && d.act_car_hash === null), 'same car: the old screens are unlinked by the claimer and forget their code (0097 trigger)')
assert((await q('select act_seen_at from public.car_devices where id = $1', [c.device_id])).act_seen_at === null, 'same car: the new screen has no act_seen_at (its first poll stores and checks the code)')
assert((await q('select revoked_at from public.car_devices where id = $1', [OTHERV])).revoked_at === null, 'same car on ANOTHER vehicle: untouched')
await reset()

// 3. under the cap: the old screen of the same car is replaced too (one screen per car) ----------------------------------------------------------------
const S1 = await screen(V1, HA), S2 = await screen(V1, HB)
r = await request(CA); c = await claim(OWNER, r.code)
assert(c.replaced === 1 && (await active(V1)).length === 2, 'under the cap: the same car\'s old screen is replaced, the other car\'s stays: ' + JSON.stringify(c))
assert((await q('select revoked_at from public.car_devices where id = $1', [S1])).revoked_at && !(await q('select revoked_at from public.car_devices where id = $1', [S2])).revoked_at, 'under the cap: the right one')
await reset()

// 4. another car still hits the cap, and nothing is unlinked -----------------------------------------------------------------------------------------------
await screen(V1, HA); await screen(V1, HA); await screen(V1, HA)
r = await request(CB); c = await claim(OWNER, r.code)
assert(c.raised === 'Tu Vigo ya tiene 3 pantallas conectadas. Desconectá una antes de conectar otra.', 'another car: the cap, with the new wording: ' + JSON.stringify(c))
assert((await active(V1)).length === 3, 'another car: nothing unlinked')
assert((await q('select claimed_at from public.car_pairing_requests where code = $1', [r.code])).claimed_at === null, 'another car: the code is not used up')
await reset()

// 5. no code: exactly as before (the cap) ------------------------------------------------------------------------------------------------------------------
await screen(V1, HA); await screen(V1, HA); await screen(V1, HA)
r = await request(undefined); c = await claim(OWNER, r.code)
assert(c.raised?.startsWith('Tu Vigo ya tiene 3 pantallas') && (await active(V1)).length === 3, 'no code: the cap, nothing unlinked')
await db.query('delete from public.car_devices')
r = await request(undefined); c = await claim(OWNER, r.code)
assert(c.replaced === 0 && typeof c.device_id === 'string', 'no code, under the cap: linked, replaced 0')
assert((await active(V1))[0].h === null, 'no code: the new screen has no code (its poll fills it, as before)')
// screens whose code is unknown yet (never polled since 0097) are not replaced by a request that has one
await db.query('delete from public.car_devices'); await screen(V1, null); await screen(V1, null)
r = await request(CA); c = await claim(OWNER, r.code)
assert(c.replaced === 0 && (await active(V1)).length === 3, 'screens that never reported a code are not replaced')
await reset()

// 6. only the claimer's own vehicle ------------------------------------------------------------------------------------------------------------------------
const W = [await screen(V2, HA), await screen(V2, HA)]
r = await request(CA); c = await claim(OWNER, r.code)
assert(c.replaced === 0 && (await all('select 1 from public.car_devices where id = any($1) and revoked_at is null', [W])).length === 2, 'another vehicle\'s screens of the same car are never unlinked')
await reset()

// 7. roles (0070): a member who may only view replaces nothing; a member with control may ---------------------------------------------------------------
await screen(V1, HA); await screen(V1, HA)
r = await request(CA); c = await claim(VIEWER, r.code)
assert(typeof c.raised === 'string' && c.raised.startsWith('Tu permiso en este vehículo es solo ver'), 'view role: refused by car_role_guard: ' + JSON.stringify(c))
assert((await active(V1)).length === 2, 'view role: nothing unlinked (one transaction)')
c = await claim(CTRL, r.code)
assert(c.replaced === 2 && (await active(V1)).length === 1, 'control role: replaces and links')
await reset()

// 8. the 0045 rules still hold ------------------------------------------------------------------------------------------------------------------------------
r = await request(CA); c = await claim(OWNER, r.code)
assert(typeof c.device_id === 'string', 'single use: the first claim links')
assert((await claim(OWNER, r.code)) === null, 'single use: the second claim of the same code returns null')
assert((await claim(OWNER, 'ZZZZZZ')) === null, 'an unknown code returns null')
await db.query(`update public.car_pairing_requests set expires_at = now() - interval '1 second'`)
const r2 = await request(CA); await db.query(`update public.car_pairing_requests set expires_at = now() - interval '1 second' where code = $1`, [r2.code])
assert((await claim(OWNER, r2.code)) === null, 'an expired code returns null')
await as(null); assert((await rpc('claim_car_pairing', ['ABCDEF'])).raised === 'No autorizado.', 'not signed in: refused')

// 9. privileges ----------------------------------------------------------------------------------------------------------------------------------------------
const priv = async (role, sig) => (await q(`select has_function_privilege($1, $2, 'execute') p`, [role, sig])).p
assert(await priv('anon', 'public.request_car_pairing(text, text, text)'), 'anon may request a code (by design)')
assert(await priv('authenticated', 'public.claim_car_pairing(text, text)') && !(await priv('anon', 'public.claim_car_pairing(text, text)')), 'only authenticated may claim')
const overloads = await all(`select p.oid::regprocedure::text s from pg_proc p where p.proname in ('request_car_pairing', 'claim_car_pairing') order by 1`)
assert(overloads.map((o) => o.s).join(' | ') === 'claim_car_pairing(text,text) | request_car_pairing(text,text,text)', 'one overload each: ' + overloads.map((o) => o.s).join(' | '))
assert(!(await q(`select has_table_privilege('anon', 'public.car_pairing_requests', 'select') s`)).s && !(await q(`select has_table_privilege('authenticated', 'public.car_pairing_requests', 'select') s`)).s, 'car_pairing_requests stays unreachable from clients')
// a call with two named arguments (a car that sends no code) resolves to the new function
await as(null)
r = (await q(`select public.request_car_pairing(p_public_key => $1, p_device_name => 'Vigo') r`, [key()])).r
assert(typeof r.code === 'string', 'a call with the two 0045 named arguments still resolves')

console.log(process.exitCode ? 'FAILED' : 'all checks passed')
