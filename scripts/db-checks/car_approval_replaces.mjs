// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0152 (issue #283,
// specs/car-link-phase0.md R9): one approval connects a reinstalled car. The removed screen is replaced; one heard from after the consent, one
// connected after it and one of another family never are; the license stays in use and nobody is told that the car was disconnected; a second
// account's consent withdraws the first; one use; a disconnection made in the car withdraws the consent; the answer to the car is the same.
// Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/car_approval_replaces.mjs)
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = fs.readdirSync(DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0034_')).sort()

const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema auth to authenticated;`)
for (const f of files) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'))
console.log('migrations applied:', files.length, 'last', files.at(-1))

const same = (a, b, m) => {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)]
  if (x === y) return console.log('ok  ', m)
  console.error(`FAIL ${m}\n       got  ${x}\n       want ${y}`)
  process.exitCode = 1
}
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const call = async (who, fn, params) => {
  await db.exec(`select set_config('request.uid', '${who ?? ''}', false); set role ${who ? 'authenticated' : 'anon'}`)
  try {
    return (await one(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(', ')}) as r`, params)).r
  } catch (e) {
    return { raised: e.message }
  } finally {
    await db.exec(`reset role; select set_config('request.uid', '', false)`)
  }
}
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const b32 = (buf) => { let out = '', bits = 0, acc = 0; for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(acc >> (bits - 5)) & 31]; bits -= 5 } acc &= (1 << bits) - 1 } if (bits) out += ALPHA[(acc << (5 - bits)) & 31]; return out }
const codeOf = (h) => { const d = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('vigo-activation-v1/request-check'), Buffer.from([0]), h])).digest(); return (b32(h) + b32(d.subarray(0, 3)).slice(0, 4)).match(/.{4}/g).join('-') }
const key = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

const person = async () => (await one('insert into auth.users(email) values ($1) returning id', [`${crypto.randomUUID()}@example.invalid`])).id
const family = async (p) => (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [p])).v
/** An install code was issued to p for the car a moment ago, and the page records the consent. */
const issued = (p, h) => q(`insert into public.installer_activation_issues(user_id, account_tag, car_hash, key_id, issue_day, expiry_day, code_ref) values ($1, 1, $2, 1, 1, 31, 'abcdef01')`, [p, h])
const approve = async (p, h) => { await issued(p, h); return call(p, 'installer_link_consent', [codeOf(h), true]) }
const ask = (h) => call(null, 'request_car_pairing', [key(), 'Vigo', h && codeOf(h)])
const scan = async (p, h) => (await call(p, 'claim_car_pairing', [(await ask(h)).code])).device_id
const linkedBy = async (r) => (await one('select device_id d from public.car_pairing_requests where code = $1', [r.code])).d
const active = async (p) => (await q('select id from public.car_devices where vehicle_id = $1 and revoked_at is null order by created_at', [await family(p)])).map((r) => r.id)
const open = async (h) => (await q('select user_id u from public.car_link_consents where car_hash = $1 and used_at is null', [h])).map((r) => r.u)
const told = async (p) => (await q('delete from public.notifications where user_id = $1 returning kind', [p])).map((n) => n.kind).sort()
/** The old screen was linked and last called an hour ago; then the improvements were removed. */
const old = (id) => q(`update public.car_devices set created_at = now() - interval '2 hours', last_seen_at = now() - interval '1 hour' where id = $1`, [id])
const car = async () => { const p = await person(), h = crypto.randomBytes(10), s = await scan(p, h); await old(s); await told(p); return { p, h, s } }

// 1. a reinstall ------------------------------------------------------------------------------------------------------------------------------------
await q('update public.license_settings set codes_on = true, calls_on = true')
{
  const p = await person(), h = crypto.randomBytes(10)
  const license = (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [p])).id
  const s = await scan(p, h); await old(s); await told(p)
  const lic = async () => (await one('select public.license_state(l) s, l.holder h from public.licenses l where l.id = $1', [license]))
  const events = async () => (await q('select kind from public.license_events where license = $1 order by id', [license])).map((r) => r.kind)
  const before = [await lic(), await events()]
  same(before[0].s, 'in_use', 'set up: a linked car with its license')
  const c = await approve(p, h)
  same([c.ok, c.consent, typeof c.expires_at], [true, true, 'string'], 'the consent is recorded with the earlier screen still listed')
  same(await active(p), [s], 'and by itself it disconnects nothing')
  const r = await ask(h), n = await linkedBy(r)
  same([Object.keys(r), r.ttl_seconds], [['code', 'expires_at', 'ttl_seconds'], 600], 'the answer to the car is the same')
  same([!!n && n !== s, await active(p)], [true, [n]], 'the new screen is connected in place of the removed one')
  same(await one('select revoked_by b from public.car_devices where id = $1', [s]), { b: p }, 'which ends by the person who approved')
  same([await lic(), await events()], before, 'the license did not move')
  same((await told(p)).includes('car_disconnected'), false, 'nobody is told that the car was disconnected')
  same(await open(h), [], 'the consent is spent')
  await old(n)
  same([await linkedBy(await ask(h)), await active(p)], [null, [n]], 'one use: another request is a normal code')
}

// 2. never a working screen --------------------------------------------------------------------------------------------------------------------------
{
  const a = await car(); await approve(a.p, a.h)
  await q(`update public.car_devices set last_seen_at = now() + interval '1 second' where id = $1`, [a.s])
  same([await linkedBy(await ask(a.h)), await active(a.p), await open(a.h)], [null, [a.s], [a.p]], 'one heard from after the consent stays, and the consent stays open')

  const b = await car(); await approve(b.p, b.h)
  await q(`update public.car_devices set created_at = now() + interval '1 second', last_seen_at = null where id = $1`, [b.s])
  same([await linkedBy(await ask(b.h)), await active(b.p)], [null, [b.s]], 'nor one connected after the consent')

  const c = await car(); await q('update public.car_devices set last_seen_at = null where id = $1', [c.s]); await approve(c.p, c.h)
  same([(await active(c.p))[0] !== (await linkedBy(await ask(c.h))), (await active(c.p)).length], [true, 1], 'one that never called and is older than the consent gives way')

  const d = await car(), other = await person(); await approve(other, d.h); const n = await linkedBy(await ask(d.h))
  same([await active(d.p), await active(other)], [[d.s], [n]], "another family's screen of the same car is never touched")

  const e = await car(), second = crypto.randomBytes(10), s2 = await scan(e.p, second); await old(s2); await approve(e.p, e.h); const m = await linkedBy(await ask(e.h))
  same((await active(e.p)).sort(), [s2, m].sort(), "nor the screen of the family's other car")
}

// 3. one open consent per car --------------------------------------------------------------------------------------------------------------------------
{
  const h = crypto.randomBytes(10), [p, o] = [await person(), await person()]
  await approve(p, h); await approve(o, h)
  same(await open(h), [o], "a second account's consent withdraws the first")
  const nobody = await call(p, 'installer_link_consent', [codeOf(crypto.randomBytes(10)), true])
  same([nobody, await open(h)], [{ ok: false, reason: 'no_activation' }, [o]], 'a refused one withdraws nobody else’s')
  same([!!(await linkedBy(await ask(h))), (await active(p)).length, (await active(o)).length], [true, 0, 1], 'and the car goes to the last who approved')

  const c = await car(); await approve(c.p, c.h); await q('update public.car_devices set revoked_at = now(), revoked_by = null where id = $1', [c.s])
  same([await open(c.h), await linkedBy(await ask(c.h))], [[], null], 'disconnected from the car: the consent goes, and nothing links by itself')
  const d = await car(); await approve(d.p, d.h); await call(d.p, 'revoke_car_device', [d.s])
  same([await open(d.h), !!(await linkedBy(await ask(d.h)))], [[d.p], true], 'disconnected on the site by the family: the consent stays')
}

// 4. control, checked again ------------------------------------------------------------------------------------------------------------------------------
{
  const a = await car(), v = await person(), was = await family(v)
  await q('delete from public.vehicle_members where user_id = $1', [v])
  await q(`insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1, $2, 'control')`, [await family(a.p), v])
  await q('select public.cleanup_orphan_vehicle($1)', [was])
  await approve(v, a.h); await q(`update public.vehicle_members set car_role = 'view' where user_id = $1`, [v])
  same([await linkedBy(await ask(a.h)), await active(a.p)], [null, [a.s]], 'a member who may only look by then replaces nothing')
  same(await approve(v, a.h), { ok: false, reason: 'view_only' }, 'and gives no new consent')
}

await db.close()
console.log(process.exitCode ? 'FAILED' : 'all checks passed')
