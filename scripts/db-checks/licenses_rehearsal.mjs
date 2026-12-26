// A rehearsal of the switch to licenses (specs/licenses.md, «Going live»), on an in-memory Postgres (PGlite) with invented data. It builds a
// database as production is before 0145, with one car or account for every case of the conversion, and then does the steps in their order:
//   0. the counts of licenses_before_switch.sql, in a read-only transaction
//   1. the migrations, 0145 to the last one: both switches stay off and the counts do not change
//   3. select public.license_codes_start(): a table with each case, the license it ends with, and what the moderators' list shows
//      then what the moderator does about each car without a license, until «Autos conectados sin licencia» is empty
//   4. calls_on: every linked screen makes its call
// (Step 2 is the Edge Functions: there is nothing of the database in it.) Every number of step 0 is compared with what the switch really did.
//
// A car in use today that ends without a license is ALWAYS printed in a section of its own, also when the design decided it. The exit code is 1
// when a case ends in any other way than written here, when such a car is missing from the moderators' list, or when a count is wrong.
// Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/licenses_rehearsal.mjs)
//   node scripts/db-checks/licenses_rehearsal.mjs
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { requestCodeOf } from '../../supabase/functions/_shared/installerActivation.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_'))
  .sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))
const FIRST = files.findIndex((f) => path.basename(f) === '0145_licenses.sql')
const COUNTS = fs.readFileSync(new URL('licenses_before_switch.sql', import.meta.url), 'utf8')
const TODAY = Math.floor(Date.now() / 86400000)

let checks = 0
const failures = []
const same = (got, want, what) => { checks++; if (JSON.stringify(got) !== JSON.stringify(want)) failures.push(`${what}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`) }
const title = (s) => console.log(`\n== ${s}`)
const table = (head, rows) => {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)))
  const line = (r) => '| ' + r.map((c, i) => String(c).padEnd(w[i])).join(' | ') + ' |'
  console.log(line(head)); console.log('|' + w.map((n) => '-'.repeat(n + 2)).join('|') + '|'); for (const r of rows) console.log(line(r))
}

// ---- the database of today ---------------------------------------------------------------------------------------------------------------------
const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
for (const f of files.slice(0, FIRST)) await db.exec(fs.readFileSync(f, 'utf8'))
const q = async (sql, params) => (await db.query(sql, params)).rows
const one = async (sql, params) => (await q(sql, params))[0]
const rpc = async (fn, args = []) => (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r
const as = (id) => db.exec(`select set_config('request.uid', '${id ?? ''}', false)`)
const hex = (b) => Buffer.from(b).toString('hex')
const perCar = (await one(`select count(*)::int n from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).n > 0   // 0144

const person = async () => { const u = (await one('insert into auth.users(email) values ($1) returning id', [`${crypto.randomUUID()}@example.invalid`])).id; return { u, v: (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v } }
/** An account of the allow list. */
const listed = async (max = 1) => { const p = await person(); await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), $2)', [p.u, max]); return p }
const join = async (p, v) => { const old = p.v; await q('update public.vehicle_members set vehicle_id = $1 where user_id = $2', [v, p.u]); await q('select public.cleanup_orphan_vehicle($1)', [old]); p.v = v }
const newCar = () => crypto.randomBytes(10)
const code = async (p, h) => same((await rpc('installer_activation_record', [p.u, hex(h), 1, TODAY, TODAY + 14, crypto.randomBytes(4).toString('hex')])).ok, true, 'a code of today')
const screen = async (p, h) => {
  const key = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE' + crypto.randomBytes(64).toString('base64').slice(0, 85) + 'A=='
  let car = null
  if (perCar) car = ((await one('select id from public.cars where vehicle_id = $1 and car_hash = $2', [p.v, h])) ?? (await one('insert into public.cars(vehicle_id, car_hash) values ($1, $2) returning id', [p.v, h]))).id
  return (await one(`insert into public.car_devices(vehicle_id, public_key, name, act_car_hash, act_seen_at, created_by${perCar ? ', car_id' : ''}) values ($1, $2, 'Vigo', $3, case when $3::bytea is null then null else now() end, $4${perCar ? ', $5' : ''}) returning id`,
    [p.v, key, h, p.u, ...(perCar ? [car] : [])])).id
}
const released = (p, h, days) => q('update public.installer_activation_cars set released_at = now() - make_interval(days => $3::int) where user_id = $1 and car_hash = $2', [p.u, h, days])
const older = (p, h) => q(`update public.installer_activation_cars set last_issued_at = now() - interval '5 days' where user_id = $1 and car_hash = $2`, [p.u, h])
const suspend = (p) => q('update public.installer_activation_accounts set revoked_at = now() where user_id = $1', [p.u])

// ---- the cases -----------------------------------------------------------------------------------------------------------------------------------
// One entry for each car. `use`: a screen of a family is linked to it today, or it was activated and may be in use without being linked.
// `end`: the license on the car after the switch. `list`: it is under «Autos conectados sin licencia». `review`: why it is under «Licencias para revisar».
// `call`: what its screens hear once the renewals are on, after the moderator's part.
const cars = []
const car = (name, h, o) => cars.push({ name, h, use: 'linked', list: false, review: [], call: ['active'], screens: [], ...o })
const free = []   // accounts, and how many free licenses they end with
const LINKED = 'in use, with a family', ALONE = 'in use for 30 days, no family', LEAVING = 'leaving', NONE = 'NONE'
let p, b, h, s

p = await listed(); h = newCar(); await code(p, h); s = await screen(p, h)
car('One account, its car linked', h, { end: LINKED, screens: [s] })

p = await listed(4); const [h1, h2, h3] = [newCar(), newCar(), newCar()]
for (const c of [h1, h2, h3]) await code(p, c)
car('Account with several cars: the first one, linked', h1, { end: LINKED, screens: [await screen(p, h1)] })
car('Account with several cars: the second one, linked', h2, { end: LINKED, screens: [await screen(p, h2)] })
car('Account with several cars: the third one, not linked', h3, { use: 'activated', end: ALONE })
free.push(['Account with several cars and room for one more', p, 1])

p = await person(); b = await listed(); await join(b, p.v); h = newCar(); await code(b, h)
car('Linked by another member of the family', h, { end: LINKED, screens: [await screen(p, h)] })

p = await person(); b = await listed(); h = newCar(); await code(b, h)
car('Code asked by an account outside the family that linked it', h, { end: LINKED, review: ['holder_left'], screens: [await screen(p, h)] })

p = await listed(); h = newCar()
car('Linked, never activated; its account has a free license', h, { end: NONE, list: true, screens: [await screen(p, h)] })

p = await listed(); const taken = newCar(); await code(p, taken); h = newCar()
car('Linked and activated, next to the car below', taken, { end: LINKED, screens: [await screen(p, taken)] })
car('Linked, never activated; its account has no free one', h, { end: NONE, list: true, screens: [await screen(p, h)] })

p = await person(); h = newCar()
car('Linked, never activated; its account is not on the list', h, { end: NONE, list: true, screens: [await screen(p, h)] })

p = await listed(); h = newCar(); await code(p, h)
car('Activated, never linked', h, { use: 'activated', end: ALONE })

p = await listed(); h = newCar(); await code(p, h); s = await screen(p, h); await q('update public.car_devices set revoked_at = now() where id = $1', [s])
car('Activated, its screen disconnected since', h, { use: 'activated', end: ALONE })

p = await listed(); h = newCar(); await code(p, h); await released(p, h, 10)
car('Released 10 days ago, linked by nobody', h, { use: 'no', end: LEAVING })

p = await listed(); h = newCar(); await code(p, h); await released(p, h, 10); b = await person()
car('Released 10 days ago, linked by the buyer (no code)', h, { end: `${NONE} (the seller's is leaving)`, list: true, screens: [await screen(b, h)] })

p = await listed(); h = newCar(); await code(p, h); await released(p, h, 10)
car('Released 10 days ago, linked again by the same account', h, { end: `${NONE} (its own is leaving)`, list: true, screens: [await screen(p, h)] })

p = await listed(); h = newCar(); await code(p, h); await released(p, h, 10); b = await listed(); await code(b, h)
car('Released 10 days ago, activated and linked by the buyer', h, { end: LINKED, screens: [await screen(b, h)], also: LEAVING })

p = await listed(); h = newCar(); await code(p, h); await released(p, h, 40)
car('Released 40 days ago, linked by nobody', h, { use: 'no', end: 'none' })
free.push(['Account that released its car 40 days ago', p, 1])
p = await listed(); h = newCar(); await code(p, h); await released(p, h, 40); b = await person()
car('Released 40 days ago, linked by the buyer (no code)', h, { end: NONE, list: true, screens: [await screen(b, h)] })

p = await listed(2); h = newCar(); await code(p, h); s = await screen(p, h); await suspend(p)
car('Suspended account, its car linked', h, { end: `${LINKED}, SUSPENDED`, screens: [s], call: ['none / suspended'] })
p = await listed(); h = newCar(); s = await screen(p, h); await suspend(p)
car('Suspended account, a linked car never activated', h, { end: NONE, list: true, screens: [s], stays: true, call: ['none / suspended'] })

p = await listed(); h = newCar(); await code(p, h)
car('Activated; its screen has not reported the car', h, { end: ALONE, screens: [await screen(p, null)], silent: true })
p = await person(); h = newCar()
car('Never activated; its screen has not reported the car', h, { end: NONE, list: false, screens: [await screen(p, null)], silent: true, stays: true, call: ['none / no_license'] })

p = await listed(); h = newCar(); await code(p, h)
car('Two screens of one car, one family', h, { end: LINKED, screens: [await screen(p, h), await screen(p, h)], call: ['active', 'active'] })

p = await listed(); b = await listed(); h = newCar(); await code(p, h); await older(p, h); await code(b, h)
car('One car in two accounts: only the older one is linked', h, { end: LINKED, holder: p, screens: [await screen(p, h)] })
free.push(['One car in two accounts: the other account', b, 1])
p = await listed(); b = await listed(); h = newCar(); await code(p, h); await older(p, h); await code(b, h)
car('One car in two accounts: linked by nobody', h, { use: 'activated', end: ALONE, holder: b })
free.push(['One car in two accounts, the older code', p, 1])
p = await listed(); b = await listed(); h = newCar(); await code(p, h); await older(p, h); await code(b, h)
car('One car in two accounts: linked by both families', h, { end: LINKED, holder: b, review: ['other_account'], screens: [await screen(p, h), await screen(b, h)], call: ['none / held', 'active'] })

p = await listed(3); for (const k of [0, 1]) {
  h = newCar(); await code(p, h)
  car(`Account over its maximum: car ${k + 1}`, h, { end: LINKED, screens: [await screen(p, h)] })
}
await q('update public.installer_activation_accounts set max_cars = 1 where user_id = $1', [p.u])
free.push(['Account over its maximum', p, 0])

p = await listed(); h = newCar(); await code(p, h); s = await screen(p, h); await q('update public.vehicles set created_by = null where id = $1', [p.v])
car('Family without an administrator, activated', h, { end: LINKED, screens: [s] })
p = await listed(); h = newCar(); s = await screen(p, h); await q('update public.vehicles set created_by = null where id = $1', [p.v])
car('Family without an administrator, never activated', h, { end: NONE, list: true, screens: [s] })

p = await listed(); free.push(['Account without any car', p, 1])
p = await listed(2); await suspend(p); free.push(['Suspended account without any car (its licenses are suspended)', p, 2])

// ---- 0. the counts --------------------------------------------------------------------------------------------------------------------------------
const counts = () => db.transaction(async (tx) => { await tx.exec('set transaction read only'); return (await tx.query(COUNTS)).rows })
title(`0. licenses_before_switch.sql, on the database before 0145${perCar ? ' (with 0144)' : ''}`)
const before = await counts(), n = Object.fromEntries(before.map((r) => [r.case, Number(r.how_many)]))
table(['case', 'what', 'how many', 'look'], before.map((r) => [r.case, r.what, r.how_many, r.look]))
same(before.flatMap((r) => Object.values(r)).filter((x) => /@|[0-9a-f]{8}/i.test(String(x))), [], 'the counts carry no e-mail, code or hash')

// ---- 1. the migrations -----------------------------------------------------------------------------------------------------------------------------
title('1. The migrations')
for (const f of files.slice(FIRST)) await db.exec(fs.readFileSync(f, 'utf8'))
console.log(files.slice(FIRST).map((f) => path.basename(f)).join(', '))
same(await one('select codes_on, calls_on from public.license_settings'), { codes_on: false, calls_on: false }, 'both switches are off')
same(await counts(), before, 'the counts are the same after the migrations')
const MOD = (await person()).u
await q('update public.profiles set is_moderator = true where id = $1', [MOD])
await as(MOD)
same(await rpc('admin_license_list'), { licenses: false }, 'before the switch the moderators see nothing new')

// ---- 3. the switch ---------------------------------------------------------------------------------------------------------------------------------
title('3. select public.license_codes_start();')
await as(null)
const made = await rpc('license_codes_start')
console.log(`${made} licenses made`)
await as(MOD)
const list = await rpc('admin_license_list')
const without = new Map(list.cars_without.map((c) => [c.car_hash, c]))
const endOf = async (c) => {
  const rows = await q('select public.license_state(l) s, l.vehicle_id v, l.expiry_day e, l.suspended_at is not null z, l.holder from public.licenses l where l.car_hash = $1 order by l.state', [c.h])
  const on = rows.find((r) => ['in_use', 'waiting'].includes(r.s)), leaving = rows.filter((r) => r.s === 'leaving')
  if (on && c.also) same(leaving.length, 1, `${c.name}: and the seller's is leaving`)
  if (on) { if (c.holder) same(on.holder, c.holder.u, `${c.name}: the account that holds it`); same(on.e - TODAY, 30, `${c.name}: 30 days`) }
  if (on) return (on.v ? LINKED : ALONE) + (on.z ? ', SUSPENDED' : '')
  if (c.use === 'no') return leaving.length ? LEAVING : 'none'
  return NONE + (leaving.length ? (leaving[0].holder === (await one('select created_by from public.car_devices where id = $1', [c.screens[0]]))?.created_by ? ' (its own is leaving)' : " (the seller's is leaving)") : '')
}
const lost = [], rows = []
for (const c of cars) {
  const end = await endOf(c), listedHere = without.has(hex(c.h)), review = list.items.filter((i) => i.car_hash === hex(c.h)).flatMap((i) => i.review)
  same([end, listedHere, review], [c.end, c.list, c.review], c.name)
  const none = end.startsWith(NONE)
  if (none) lost.push({ ...c, listedHere })
  const shown = [listedHere && '«Autos conectados sin licencia»', review.length && `«Licencias para revisar»: ${review}`, c.silent && 'counted as a screen that has not reported'].filter(Boolean).join('; ') || '-'
  const ok = end === c.end && listedHere === c.list && JSON.stringify(review) === JSON.stringify(c.review)
  rows.push([c.name, c.use, end, shown, ok ? 'yes' : 'NO'])
}
table(['case', 'in use today', 'license after the switch', "the moderators' list", 'as expected'], rows)
console.log('')
table(['accounts', 'free licenses', 'as expected'], await Promise.all(free.map(async ([name, a, want]) => {
  const got = (await one(`select count(*)::int n from public.licenses l where l.holder = $1 and public.license_state(l) = 'free'`, [a.u])).n
  same(got, want, name)
  return [name, got, got === want ? 'yes' : 'NO']
})))

// the counts of step 0 against what happened
const items = list.items, inUse = items.filter((i) => i.state === 'in_use')
same(n[11], made, 'counts: the licenses that were made')
same([n[20] + n[21], n[22], n[23], n[24]], [inUse.filter((i) => i.linked && !i.suspended).length, inUse.filter((i) => i.linked && i.suspended).length, inUse.filter((i) => !i.linked).length, items.filter((i) => i.state === 'leaving').length], 'counts: the activated and the released cars')
same(n[21], items.filter((i) => i.review.includes('holder_left')).length, 'counts: the accounts that are not in the family')
same([n[30], n[31], n[32], n[40]], [list.cars_linked, list.cars_licensed, list.cars_without.length, list.screens_unknown], 'counts: the linked cars, with and without a license, and the screens that said nothing')
same(n[33] + n[34] + n[35] + n[36] + n[37] + n[38], n[32], 'counts: the kinds of cars without a license add up')
same([n[33], n[34], n[35], n[36], n[37], n[38]], [2, 1, 1, 2, 1, 1], 'counts: each kind of car without a license')
same(n[42], items.filter((i) => i.review.includes('other_account')).length, 'counts: the cars of two families')
same([n[12], n[13], n[14], n[25], n[41], n[43], n[44]], [3, 1, 7, 3, 2, 2, 0], 'counts: accounts, cars in two accounts, screens of one car, families')

title('CARS IN USE TODAY THAT END WITHOUT A LICENSE')
for (const c of lost) console.log(`  ! ${c.name}: ${c.listedHere ? 'the moderator sees it' : 'NOT in the list of cars: only in the count of the screens that have not reported theirs'}`)
same(lost.filter((c) => !c.listedHere && !c.silent).map((c) => c.name), [], 'every one of them is in the list')

// ---- 3, continued: what the moderator does ---------------------------------------------------------------------------------------------------------------
title('3. What the moderator does about each one')
const email = async (u) => (await one('select email from auth.users where id = $1', [u])).email
for (const c of lost.filter((x) => x.listedHere)) {
  const owner = (await one('select created_by u from public.car_devices where id = $1', [c.screens[0]])).u
  const onList = await one('select revoked_at from public.installer_activation_accounts where user_id = $1', [owner])
  let did
  if (onList?.revoked_at) did = 'nothing: the account is suspended'
  else {
    if (!onList) await rpc('admin_installer_activation_add', [await email(owner)])
    did = onList ? '' : '«Cuentas»: added'
    if ((await rpc('admin_license_list')).cars_without.some((x) => x.car_hash === hex(c.h))) { await rpc('admin_license_grant', [owner, hex(c.h)]); did += `${did ? '; ' : ''}«Darle una licencia»` }
  }
  console.log(`  ${c.name}: ${did}`)
}
let now = await rpc('admin_license_list')
same(now.cars_without.map((c) => c.car_hash).sort(), cars.filter((c) => c.list && c.stays).map((c) => hex(c.h)).sort(), 'only the car of the suspended account is left')
console.log(`  «Autos conectados sin licencia» now: ${now.cars_without.length} (the suspended account's)`)
// the screens that had said nothing come online and say which car they are in, as the orders poll does
for (const c of cars.filter((x) => x.silent)) await rpc('car_act_store', [c.screens[0], { req: await requestCodeOf(c.h) }])
now = await rpc('admin_license_list')
same([now.screens_unknown, now.cars_without.length], [0, 2], 'they report their car: one had its license waiting for it, the other one is in the list now')
console.log(`  The screens that had not reported do: ${now.cars_without.length} (the one that never had a code is in the list now)`)

// ---- 4. the renewals ------------------------------------------------------------------------------------------------------------------------------------------
title('4. calls_on, and every linked screen calls')
await q('update public.license_settings set calls_on = true')
await as(null)
const called = []
for (const c of cars) {
  const got = []
  for (const id of c.screens) {
    if ((await one('select revoked_at from public.car_devices where id = $1', [id])).revoked_at) continue
    const r = await rpc('car_license_call', [id, Date.now(), await requestCodeOf(c.h)])
    got.push(r.error ?? (r.license === 'active' ? 'active' : `${r.license} / ${r.reason}`))
  }
  if (!c.screens.length || !got.length) continue
  same(got, c.call, `${c.name}: its call`)
  called.push([c.name, got.join(', '), JSON.stringify(got) === JSON.stringify(c.call) ? 'yes' : 'NO'])
}
table(['case', 'the answer', 'as expected'], called)

console.log('')
for (const f of failures) console.error('FAIL', f)
console.log(failures.length ? `${failures.length} OF ${checks} CHECKS FAILED` : `all checks passed (${checks})`)
process.exitCode = failures.length ? 1 : 0
await db.close()
