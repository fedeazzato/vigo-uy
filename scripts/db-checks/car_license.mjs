// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0146 (the renewal call, issue
// #268, specs/licenses.md) with the real car-device handler in front of it: signed requests with throwaway keys, the answers verified with the
// public half. The switch off (nothing is written, the conversion still runs) and on; replay, clock, limit; the car's code against what the
// screen reported; the end day before the signature; renewal against unlinking; every notice and its confirmation (lost, repeated, of another
// license, after a change); a screen after its confirmation; when the car was last seen; what a call leaves behind; and that the other actions
// answer the same text with and without 0146. Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/car_license.mjs)
//   node scripts/db-checks/car_license.mjs            (Node 24 or later: it imports the function's .ts files)
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
//   OLD=<a carDevice.ts of before> also runs the other actions through that handler and compares.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { handleCarDevice, SIGNATURE_HEADER, SIGNING_PREFIX } from '../../supabase/functions/_shared/carDevice.ts'
import { base32Decode, codeRef, requestCodeOf, toHex } from '../../supabase/functions/_shared/installerActivation.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
const OURS = files.find((f) => path.basename(f) === '0146_license_call.sql')

let count = 0
const same = (a, b, m) => {
  count++
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)]
  if (x === y) return console.log('ok  ', m)
  console.error(`FAIL ${m}\n       got  ${x}\n       want ${y}`)
  process.exitCode = 1
}
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' }
const b64 = (b) => Buffer.from(b).toString('base64')
const server = await crypto.subtle.generateKey(EC, false, ['sign', 'verify'])
const KEY = { keyId: 5, privateKey: server.privateKey }
const TODAY = Math.floor(Date.now() / 86400000), MIDNIGHT = TODAY * 86400000

/** The payload of a signed text, or an exception. */
async function read(text, domain, head) {
  const b = Buffer.from(base32Decode(text.replace(/-/g, ''))), p = b.subarray(0, head)
  const good = await crypto.subtle.verify(SIG, server.publicKey, b.subarray(head), Buffer.concat([Buffer.from(domain), Buffer.from([0]), p]))
  if (p[0] !== 1 || p[1] !== 5 || !good) throw new Error('the signature does not verify')
  return p
}

async function open({ ours = true } = {}) {
  const db = new PGlite({ extensions: { unaccent, pgcrypto } })
  await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
  for (const f of ours ? files : files.slice(0, files.indexOf(OURS))) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const perCar = (await one(`select count(*)::int n from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).n > 0   // 0144
  let last = Date.now() - 60000
  const x = {
    db, q, one,
    rpc: async (fn, args = {}) => {
      try { return { data: (await one(`select public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).r, error: null } } catch (e) { return { data: null, error: e.message } }
    },
    sql: async (fn, ...args) => (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r,
    on: (v = true) => q('update public.license_settings set calls_on = $1', [v]),
    person: async (name = 'p') => {
      const u = (await one('insert into auth.users(email) values ($1) returning id', [`${name}-${crypto.randomUUID().slice(0, 8)}@example.invalid`])).id
      return { u, v: (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v }
    },
    grant: async (u) => (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [u])).id,
    /** A linked screen of the family, with a real key; `reported` is what it told the server of its car (null: nothing). */
    screen: async (p, h, reported = h) => {
      const k = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']), spki = b64(await crypto.subtle.exportKey('spki', k.publicKey))
      let cols = 'vehicle_id, public_key, name, act_car_hash, created_by', vals = [p.v, spki, 'Vigo', reported, p.u]
      if (perCar) {
        const c = (await one('select id from public.cars where vehicle_id = $1 and car_hash = $2', [p.v, h])) ?? (await one('insert into public.cars(vehicle_id, car_hash) values ($1,$2) returning id', [p.v, h]))
        cols += ', car_id'
        vals = [...vals, c.id]
      }
      const id = (await one(`insert into public.car_devices(${cols}) values (${vals.map((_, i) => '$' + (i + 1))}) returning id`, vals)).id
      return { id, key: k.privateKey, car: await requestCodeOf(h), h }
    },
    revoke: (s) => q('update public.car_devices set revoked_at = now() where id = $1', [s.id]),
    /** A signed call through the handler, as text. `wrap` stands between the handler and the database. */
    raw: async (s, action, extra = {}, { license = KEY, ts, handler = handleCarDevice, wrap = (r) => r } = {}) => {
      last = Math.max(last + 1, Date.now() - 60000)
      const body = JSON.stringify({ v: 1, action, device_id: s.id, ts: ts ?? last, ...extra })
      const signature = b64(await crypto.subtle.sign(SIG, s.key, Buffer.from(SIGNING_PREFIX + body)))
      const req = new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: signature }, body })
      const res = await handler(req, { rpc: wrap(x.rpc), now: () => Date.now(), log: () => undefined, license })
      return { status: res.status, text: await res.text(), ts: ts ?? last }
    },
    /** The `license` call: `short` is the answer in a few words; the rest is what the signed text says. */
    call: async (s, extra = {}, o = {}) => {
      const nonce = b64(crypto.randomBytes(16))
      const r = await x.raw(s, 'license', { nonce, car: s.car, have: null, state: 'active', ack: null, choice: null, ...extra }, o)
      const a = JSON.parse(r.text)
      if (!a.ok) return { short: a.error, ts: r.ts }
      if (a.code) {
        const p = await read(a.code, 'vigo-activation-v1/install', 21)
        return { short: 'active', car: toHex(p.subarray(3, 13)), tag: p.readUInt32BE(13), issue: p.readUInt16BE(17), end: p.readUInt16BE(19), ref: await codeRef(base32Decode(a.code.replace(/-/g, ''))), ts: r.ts }
      }
      if (a.notice) {
        const p = await read(a.notice, 'vigo-activation-v1/deactivated', 31)
        if (p.subarray(15).toString('base64') !== nonce) throw new Error('not the nonce of the request')
        return { short: `deactivated ${p[2]}`, car: toHex(p.subarray(3, 13)), day: p.readUInt16BE(13), nonce, ts: r.ts }
      }
      return { short: a.license === 'none' ? `none ${a.reason}${a.day === undefined ? '' : ' ' + (a.day - TODAY)}` : a.license, ts: r.ts }
    },
    row: async (id) => one('select *, public.license_state(l) as now from public.licenses l where id = $1', [id]),
    st: async (id) => { const r = await x.row(id); return r ? [r.now, r.holder, r.expiry_day === null ? null : r.expiry_day - TODAY] : null },
    kinds: async (id) => (await q('select kind from public.license_events where license = $1 order by id', [id])).map((r) => r.kind),
    dump: async () => JSON.stringify(await Promise.all(['licenses order by id', 'license_events order by id', 'car_devices order by id', 'license_notices order by device_id'].map((t) => q(`select * from public.${t}`)))),
    dev: async (s) => one('select * from public.car_devices where id = $1', [s.id]),
    /** So many days pass for the codes of a license. */
    age: (id, days) => q('update public.licenses set issue_day = issue_day - $2::int, expiry_day = expiry_day - $2::int where id = $1', [id, days]),
    /** A person with a license in use on a car, its screen linked and renewed once. */
    car: async () => {
      const p = await x.person(), h = crypto.randomBytes(10), id = await x.grant(p.u)
      await x.sql('license_link', p.u, p.v, h)
      const s = await x.screen(p, h), r = await x.call(s)
      if (r.short !== 'active') throw new Error('set up: ' + r.short)
      return { ...p, h, id, s }
    },
    unlink: async (c, choice = 'take') => { await x.revoke(c.s); return x.sql('license_unlink', c.v, c.h, choice, null) },
  }
  return x
}

// ---- 1. the other actions: the same text with and without 0146, switched off and on, and through the handler of before ------------------------
{
  const run = async ({ ours, on, handler }) => {
    const x = await open({ ours })
    if (on) await x.on()
    const p = await x.person(), h = Buffer.alloc(10, 7), s = await x.screen(p, h), log = []
    const say = async (action, extra, o = {}) => { const r = await x.raw(s, action, extra, { handler, ...o }); log.push(`${action} ${r.status} ${r.text}`); return r }
    const id = crypto.randomUUID()
    await say('heartbeat', { app_version: '2.0', model: 'E2+' })
    if (on) { await x.grant(p.u); await x.sql('license_link', p.u, p.v, h); same((await x.call(s)).short, 'active', 'between the other actions, a renewal') }
    await say('status', { status: { event: 'trip_end', observed_at: Date.now(), soc: 50 } })
    await say('orders', { act: { req: s.car } })
    await say('orders', { guest: { state: 'off' } })
    await say('order_result', { id, state: 'done', code: 'ok', text: '' })
    await say('location', { mode: 'off' })
    await say('update_check', { installed: {}, formats: ['data'] })
    await say('update_report', { phase: 'IDLE' })
    await say('inbox_key', {})
    await say('key_status', { refs: [] })
    await say('inbox_confirm_poll', { request_id: id })
    await say('restore_poll', { request_id: id })
    await say('trip_draft', { draft: { client_id: id, started_at: Date.now() - 9e5, ended_at: Date.now(), trip_count: 1, distance_km: 5 } })
    await say('diag_put', { upload_id: id, part: 0, parts: 2, data: 'AAAA', note: '', apps: [] })
    const r = await say('heartbeat', {})
    await say('heartbeat', {}, { ts: r.ts })
    await say('heartbeat', {}, { ts: 5 })
    await say('nothing', {})
    await say('unpair', {})
    for (const a of ['heartbeat', 'orders', 'unpair', 'inbox_key']) await say(a, {})
    await x.db.close()
    return log.join('\n').replace(/"server_time":\d+/g, '"server_time":0').replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '<id>').replace(/Miembro \w+/g, 'Miembro')
  }
  const before = await run({ ours: false })
  same([/heartbeat 200/.test(before), /heartbeat 409/.test(before), (before.match(/ 410 /g) ?? []).length, / 500 /.test(before)], [true, true, 4, false], 'the story reaches the good answers, a replay and an unlinked screen')
  same(await run({ ours: true }), before, 'the other actions answer the same text with 0146, switched off')
  same(await run({ ours: true, on: true }), before, 'and switched on, with a renewal in between')
  if (process.env.OLD) {
    const { handleCarDevice: handler } = await import(pathToFileURL(process.env.OLD).href)
    same([typeof handler, await run({ ours: false, handler })], ['function', before], 'and through the handler of before')
  }
}

const x = await open()
const { q, one, call, row, st, kinds, dev, dump } = x

// ---- 2. the switch is off -----------------------------------------------------------------------------------------------------------------------
{
  const p = await x.person(), h = crypto.randomBytes(10), s = await x.screen(p, h), gone = await x.screen(p, crypto.randomBytes(10))
  await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, 7, 2)', [p.u])
  await x.sql('installer_activation_record', p.u, toHex(h), 1, TODAY, TODAY + 14, 'abcdef01')
  await x.sql('licenses_convert')
  await x.revoke(gone)
  const was = await dump()
  same([(await call(s)).short, (await call(gone)).short, (await call(s, { ack: b64(Buffer.alloc(16)) })).short, (await call(s, { choice: 'take' })).short], Array(4).fill('not_ready'), 'off: every call, also of an unlinked screen, is «not ready»')
  same(await dump() === was, true, 'off: nothing at all is written')
  same([await x.sql('licenses_used'), (await x.sql('licenses_convert')) > 0], [false, true], 'off: the conversion can still run')
  await q('delete from public.license_settings')
  same((await call(s)).short, 'not_ready', 'no setting: off')
  await q('insert into public.license_settings default values')
  same((await one('select calls_on from public.license_settings')).calls_on, false, 'off by default')
  await x.on()
  const r = await call(s)
  same([r.short, r.end - TODAY], ['active', 30], 'on: the converted license is renewed')
  await x.on(false)
  same((await call(s)).short, 'not_ready', 'and off again')
  await x.on()
  await q('truncate public.licenses')
  await q('delete from public.installer_activation_accounts')
}

// ---- 3. a renewal ---------------------------------------------------------------------------------------------------------------------------------
let c = await x.car(), r = await call(c.s), l = await row(c.id)
same([r.short, r.car, r.tag, r.issue - TODAY, r.end - TODAY], ['active', toHex(c.h), Number(l.tag), 0, 30], 'the code: this car, the license’s tag, today, 30 days')
same([l.code_ref, l.expiry_day, l.renewals], [r.ref, r.end, 1], 'the license knows the code; the same day is one renewal')
let d = await dev(c.s)
same([d.last_seen_at, Number(d.last_request_ts), d.window_count, d.poll_window_count], [null, 0, 0, 0], 'the car was not seen, and the guard of the other actions did not move')
await x.raw(c.s, 'heartbeat')
const guard = (d) => [d.last_seen_at.getTime(), Number(d.last_request_ts), d.window_count, d.poll_window_count, d.act_seen_at]
const seen = guard(await dev(c.s))
await call(c.s)
same(guard(await dev(c.s)), seen, 'nor after a heartbeat')
await x.age(c.id, 10)
r = await call(c.s, {}, { wrap: (rpc) => (fn, a) => (fn === 'license_signed' ? Promise.resolve({ data: null, error: 'down' }) : rpc(fn, a)) })
same([r.short, (await row(c.id)).expiry_day - TODAY], ['server', 30], 'the code could not be noted: no code, and the end day is already stored')
await x.age(c.id, 10)
r = await call(c.s, {}, { license: { keyId: 5, privateKey: server.publicKey } })
same([r.short, (await row(c.id)).expiry_day - TODAY], ['server', 30], 'the signature failed: the same')
await x.age(c.id, 10)
r = await call(c.s, {}, { license: null })
same([r.short, (await row(c.id)).expiry_day - TODAY], ['server', 20], 'without the key the end day does not move')
await q('update public.licenses set expiry_day = 65535 where id = $1', [c.id])
same((await call(c.s)).end, 65535, 'a far end day is signed as it is')

// ---- 4. the guard ---------------------------------------------------------------------------------------------------------------------------------
c = await x.car()
r = await call(c.s)
let was = await dump()
same([(await call(c.s, {}, { ts: r.ts })).short, (await call(c.s, {}, { ts: r.ts - 1 })).short], ['replay', 'replay'], 'the same time, or an earlier one: replay')
const direct = async (ts, over = {}) => (await x.rpc('car_license_call', { p_device_id: c.s.id, p_ts: ts, p_car: c.s.car, ...over })).data?.error
same([await direct(Date.now() - 301000), await direct(Date.now() + 302000), await direct(null)], ['clock', 'clock', 'clock'], 'more than 5 minutes away: clock, in the database too')
const typo = c.s.car.slice(0, -1) + (c.s.car.endsWith('A') ? 'B' : 'A')
same([await direct(Date.now(), { p_car: typo }), await direct(Date.now(), { p_ack: 'x' }), await direct(Date.now(), { p_choice: 'x' }), await direct(Date.now(), { p_device_id: crypto.randomUUID() })], ['bad_request', 'bad_request', 'bad_request', 'unknown'], 'a typo in the code, a bad confirmation, a bad choice, an unknown screen')
same([(await call(c.s, { choice: 'take' })).short, (await call(c.s, { choice: 'leave' })).short], ['not_ready', 'not_ready'], 'a choice is valid and goes no further (#270)')
same(await dump() === was, true, 'a refused call changes nothing')
const many = []
for (let i = 0; i < 30; i++) many.push((await call(c.s)).short)
same([many.filter((a) => a === 'active').length, many.at(-1)], [28, 'rate_limited'], '30 calls in an hour (2 were made before)')
was = await dump()
await call(c.s)
same(await dump() === was, true, 'past the limit nothing changes')
same(JSON.parse((await x.raw(c.s, 'heartbeat')).text).ok, true, 'and the other actions go on')
await q(`update public.car_devices set license_window_at = now() - interval '61 minutes' where id = $1`, [c.s.id])
same((await call(c.s)).short, 'active', 'an hour later it may call again')
const c2 = await x.car()
await q('update public.car_devices set license_ts = license_ts - 3700000 where id = $1', [c.s.id])
await call(c2.s)
d = await dev(c.s)
same([d.license_ts, d.license_window_at, d.license_calls], [null, null, 0], 'the time of a call is wiped after an hour, by the next call of another car')

// ---- 5. the car's code ------------------------------------------------------------------------------------------------------------------------------
c = await x.car()
const other = await x.car()
was = await dump()
same([(await call(c.s, { car: other.s.car })).short, (await dump()) === was], ['other_car', true], 'not the car this screen reported: refused, nothing changes')
await x.unlink(c)
same((await call(c.s, { car: other.s.car })).short, 'other_car', 'the same once it is unlinked')
let p = await x.person(), h = crypto.randomBytes(10), id = await x.grant(p.u)
await x.sql('license_link', p.u, p.v, h)
let s = await x.screen(p, h, null)
same([(await call(s)).short, (await dev(s)).act_car_hash], ['active', null], 'a screen that never reported one: the code of the call counts, and is not stored')
same([(await call(s, { car: other.s.car })).short, (await st(other.id))[0]], ['none no_license', 'in_use'], 'and brings nothing of another family’s car')

// ---- 6. taken along: the notice, and its confirmation -------------------------------------------------------------------------------------------------
c = await x.car()
await x.unlink(c)
const refused = []
for (const a of ['heartbeat', 'orders', 'unpair']) refused.push((await x.raw(c.s, a)).status)
same(refused, [410, 410, 410], 'an unlinked screen: the other actions refuse it')
r = await call(c.s)
same([r.short, r.car, r.day - TODAY, (await st(c.id))[0]], ['deactivated 1', toHex(c.h), 0, 'leaving'], 'its license was taken along: the signed notice; nothing is free yet')
const lost = r
r = await call(c.s)
same(r.short, 'deactivated 1', 'the notice was lost: a new one')
same([(await call(c.s, { ack: lost.nonce })).short, (await st(c.id))[0]], ['deactivated 1', 'leaving'], 'the confirmation of an older notice frees nothing; another notice comes')
same([(await call(c.s, { ack: b64(crypto.randomBytes(16)) })).short, (await st(c.id))[0]], ['deactivated 1', 'leaving'], 'nor a nonce this server never answered')
r = await call(c.s)
same([(await call(c.s, { ack: r.nonce })).short, (await st(c.id))[0], (await kinds(c.id)).at(-1)], ['none no_license', 'free', 'confirmed'], 'the confirmation: the license is free')
same([(await dev(c.s)).license_ack_day, (await row(c.id)).updated_at.getTime()], [TODAY, MIDNIGHT], 'only the day is kept')
was = await dump()
same([(await call(c.s, { ack: r.nonce })).short, (await call(c.s)).short, (await dump()) === was], ['revoked', 'revoked', true], 'repeated because its answer was lost, or any later call: refused as in the other actions')
c = await x.car()
await x.unlink(c)
r = await call(c.s, {}, { wrap: (rpc) => (fn, a) => (fn === 'car_license_notice' ? Promise.resolve({ data: null, error: 'down' }) : rpc(fn, a)) })
same([r.short, (await one('select count(*)::int n from public.license_notices where device_id = $1', [c.s.id])).n], ['server', 0], 'a notice that was not noted is not given')
const [a, b] = [await x.car(), await x.car()]
await x.unlink(a)
await x.unlink(b)
const na = await call(a.s), nb = await call(b.s)
same([(await call(b.s, { ack: na.nonce })).short, (await st(a.id))[0], (await st(b.id))[0]], ['deactivated 1', 'leaving', 'leaving'], 'the notice of another license confirms nothing')
same([(await call(a.s, { ack: nb.nonce })).short, (await st(b.id))[0]], ['deactivated 1', 'leaving'], 'neither way')

// ---- 7. the license changes between the notice and its confirmation --------------------------------------------------------------------------------------
c = await x.car()
await x.unlink(c)
r = await call(c.s)
await x.sql('license_link', c.u, c.v, c.h)
const again = await x.screen(c, c.h)
same([(await call(c.s, { ack: r.nonce })).short, (await st(c.id))[0], (await call(again)).short], ['none no_license', 'in_use', 'active'], 'linked again meanwhile: the late confirmation frees nothing')
c = await x.car()
await x.unlink(c)
r = await call(c.s)
await x.sql('license_link', c.u, c.v, c.h)
const s2 = await x.screen(c, c.h)
await call(s2)
await x.unlink({ ...c, s: s2 })
same([(await call(c.s)).short, (await st(c.id))[0]], ['none no_license', 'leaving'], 'taken again by a later screen: the older one hears nothing of it')
same([(await call(c.s, { ack: r.nonce })).short, (await st(c.id))[0]], ['none no_license', 'leaving'], 'and its old confirmation frees nothing')
r = await call(s2)
same([r.short, (await call(s2, { ack: r.nonce })).short, (await st(c.id))[0]], ['deactivated 1', 'none no_license', 'free'], 'the later one confirms')
c = await x.car()
await x.unlink(c)
r = await call(c.s)
await x.sql('license_suspend_account', c.u, true, null)
const r2 = await call(c.s, { ack: r.nonce })
same([r2.short, (await st(c.id))[0]], ['deactivated 1', 'leaving'], 'suspended meanwhile: a new notice')
same([(await call(c.s, { ack: r2.nonce })).short, (await st(c.id))[0], (await row(c.id)).suspended_at !== null], ['none no_license', 'free', true], 'and its confirmation: in its account, still suspended')
c = await x.car()
await x.unlink(c)
r = await call(c.s, {}, { wrap: (rpc) => async (fn, args) => { if (fn === 'car_license_notice') await x.sql('license_link', c.u, c.v, c.h); return rpc(fn, args) } })
same(r.short, 'server', 'linked again before the notice was noted: no notice')
c = await x.car()
await x.age(c.id, 10)
r = await call(c.s, {}, { wrap: (rpc) => async (fn, args) => { if (fn === 'license_signed') await x.unlink(c); return rpc(fn, args) } })
same([r.short, r.end, await st(c.id)], ['active', TODAY + 30, ['leaving', c.u, 30]], 'taken along before the signature: the code ends the day the license is held until')
r = await call(c.s)
same(r.short, 'deactivated 1', 'and the next call brings the notice')
await x.age(c.id, 31)
same([(await call(c.s)).short, (await st(c.id))[0]], ['none no_license', 'free'], 'its last code ended: free by date, nothing to confirm')
same([(await call(c.s, { ack: r.nonce })).short, (await call(c.s)).short], ['none no_license', 'revoked'], 'a confirmation that comes after that is taken, and is the last call')

// ---- 8. left on the car; suspended; withdrawn ------------------------------------------------------------------------------------------------------------
c = await x.car()
await x.unlink(c, 'leave')
same([(await call(c.s)).short, await st(c.id)], ['waiting', ['waiting', null, 30]], 'left on the car: waiting')
c = await x.car()
await x.sql('license_suspend_account', c.u, true, null)
same([(await call(c.s)).short, (await st(c.id))[0]], ['none suspended', 'in_use'], 'suspended: not renewed, and no notice')
await x.sql('license_deactivate', c.id, null)
r = await call(c.s)
same(r.short, 'deactivated 3', '«Desactivar ahora»: the notice, reason 3')
was = JSON.stringify(await row(c.id))
same([(await call(c.s, { ack: r.nonce })).short, JSON.stringify(await row(c.id)) === was], ['none suspended', true], 'its confirmation does not move the license')
same([(await call(c.s)).short, (await call(c.s, { ack: r.nonce })).short, (await dev(c.s)).license_ack_day], ['none suspended', 'none suspended', null], 'no second notice; the screen is still linked')
await x.sql('license_suspend_account', c.u, false, null)
same((await call(c.s)).short, 'active', 'lifted: it goes on')
await x.sql('license_suspend_account', c.u, true, null)
await x.sql('license_deactivate', c.id, null)
same((await call(c.s)).short, 'deactivated 3', 'withdrawn a second time: a notice again')
await x.revoke(c.s)
r = await call(c.s)
same([(await call(c.s, { ack: r.nonce })).short, (await call(c.s)).short, (await st(c.id))[0]], ['none suspended', 'revoked', 'in_use'], 'unlinked and withdrawn: confirmed, then refused; the license stays with its holder, suspended')
c = await x.car()
await x.sql('license_suspend_account', c.u, true, null)
await x.unlink(c)
same((await call(c.s)).short, 'none suspended', 'unlinked and only suspended: no notice')

// ---- 9. another account on the car ---------------------------------------------------------------------------------------------------------------------------
const claimed = async () => {
  const c = await x.car(), n = await x.person('new'), s = await x.screen(n, c.h)
  await x.sql('license_link', n.u, n.v, c.h)
  return { c, n, s }
}
let k = await claimed()
same([(await call(k.s)).short, (await row(k.c.id)).claim_at !== null], ['none no_license', true], 'the account that asks gets no code, and its call does not end the question')
same([(await call(k.c.s)).short, (await row(k.c.id)).claim_at], ['active', null], 'the old screen calls: renewed, and the question ends')
k = await claimed()
await x.sql('license_claim_answer', k.c.id, k.c.u, 'take')
r = await call(k.c.s)
same([r.short, (await call(k.c.s, { ack: r.nonce })).short, (await st(k.c.id))[0], (await call(k.c.s)).short, (await dev(k.c.s)).license_ack_day], ['deactivated 1', 'none no_license', 'free', 'none no_license', null], '«Sí, llevármela»: the old screen, still linked, gets the notice and confirms, and is not shut out')
k = await claimed()
await q(`update public.licenses set claim_at = claim_at - interval '8 days' where id = $1`, [k.c.id])
r = await call(k.c.s)
same([r.short, (await row(k.c.id)).state, (await row(k.c.id)).updated_at.getTime()], ['active', 'in_use', MIDNIGHT], 'the old screen back after the 7 days takes the license back, and only the day is kept')
k = await claimed()
await q(`update public.licenses set claim_at = claim_at - interval '8 days' where id = $1`, [k.c.id])
const own = await x.grant(k.n.u)
await x.sql('license_link', k.n.u, k.n.v, k.c.h)
same([(await call(k.s)).short, (await call(k.c.s)).short, (await st(own))[0]], ['active', 'none slot_leaving 31', 'in_use'], 'unless the new account has its own on the car by then: no notice; the day the license frees')

// ---- 10. none, with the reason ----------------------------------------------------------------------------------------------------------------------------------
c = await x.car()
await x.unlink(c)
s = await x.screen(c, crypto.randomBytes(10))
same((await call(s)).short, 'none slot_leaving 31', 'the account’s license is leaving another car: the day it frees')
await x.sql('license_suspend_account', c.u, true, null)
same((await call(s)).short, 'none suspended', 'suspended')
p = await x.person()
s = await x.screen(p, crypto.randomBytes(10))
same((await call(s)).short, 'none no_license', 'no license')
p = await x.person()
h = crypto.randomBytes(10)
id = await x.grant(p.u)
await x.sql('license_activate', p.u, h)
s = await x.screen(p, h)
same([(await call(s)).short, (await row(id)).vehicle_id === p.v], ['active', true], 'activated by the installer: the first call ties the license to the family')

// ---- 11. privileges ----------------------------------------------------------------------------------------------------------------------------------------------
const NAMES = ['car_license_call', 'car_license_notice', 'license_last_event', 'license_to_notify', 'license_none']
for (const role of ['anon', 'authenticated']) {
  const run = await q(`select p.proname from pg_proc p where p.proname = any($2) and has_function_privilege($1, p.oid, 'execute')`, [role, NAMES])
  const read = await q(`select t from unnest(array['license_settings', 'license_notices']) t where has_table_privilege($1, 'public.' || t, 'select, insert, update, delete')`, [role])
  const cols = await q(`select c from unnest(array['license_ts', 'license_window_at', 'license_calls', 'license_ack_day']) c where has_column_privilege($1, 'public.car_devices', c, 'select')`, [role])
  same([run, read, cols], [[], [], []], `${role}: no function, no table, no column`)
}
same((await q(`select p.proname from pg_proc p where p.proname = any($1) and has_function_privilege('service_role', p.oid, 'execute') order by 1`, [NAMES])).map((r) => r.proname), ['car_license_call', 'car_license_notice'], 'the service role: the two calls')
console.log(`${count} checks${process.exitCode ? ', some FAILED' : ' passed'}`)
await x.db.close()
