// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0148 (linking and unlinking a
// car, issue #270, specs/licenses.md) through the paths a person and a car use: the pairing code, the automatic link after an installation, the
// screen that reports its car late, «Desconectar» on the site and on the car, «Liberar el auto», leaving a family, the installation code, and the
// real car-device and installer-activation handlers with throwaway keys. First with the switches off: the same story, byte for byte, with and
// without 0148. Then on: every move of the license, who is told and once, the question of another account answered in each way or not at all, a
// license left afterwards, a suspended one, a member without control, a license that fails without stopping a link. Two calls at the same moment
// need a real server: licenses_concurrent.mjs. Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/license_link.mjs)
//   node scripts/db-checks/license_link.mjs           (Node 24 or later: it imports the functions' .ts files)
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
//   OLD=<a carDevice.ts of before> also runs the story of the switches off through that handler.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { handleCarDevice, SIGNATURE_HEADER, SIGNING_PREFIX } from '../../supabase/functions/_shared/carDevice.ts'
import { handleInstallerActivation, requestCodeOf } from '../../supabase/functions/_shared/installerActivation.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))
const OURS = files.findIndex((f) => path.basename(f) === '0148_license_link.sql')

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
const TODAY = Math.floor(Date.now() / 86400000)
const hash = () => crypto.randomBytes(10)

async function open(migrations) {
  const db = new PGlite({ extensions: { unaccent, pgcrypto } })
  await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant usage on schema auth to authenticated;`)
  for (const f of migrations) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  let last = Date.now() - 250000
  const x = {
    db, q, one,
    rpc: async (fn, args = {}) => {
      try { return { data: (await one(`select public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).r, error: null } } catch (e) { return { data: null, error: e.message } }
    },
    /** A function called by somebody who is signed in, with the client's own role. */
    as: async (p, fn, args) => {
      await db.exec(`select set_config('request.uid', '${p.u}', false); set role authenticated`)
      const r = await x.rpc(fn, args)
      await db.exec(`reset role; select set_config('request.uid', '', false)`)
      return r.error ? { raised: r.error } : r.data
    },
    person: async () => ({ u: (await one('insert into auth.users(email) values ($1) returning id', [`${crypto.randomUUID()}@example.invalid`])).id }),
    family: async (p) => (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [p.u]))?.v,
    /** b joins the family of a, the way the site's functions do it. */
    join: async (b, a, role = 'view') => {
      const [old, to] = [await x.family(b), await x.family(a)]
      await db.transaction(async (t) => {
        await t.query('delete from public.vehicle_members where user_id = $1', [b.u])
        await t.query('insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1, $2, $3)', [to, b.u, role])
        await t.query('select public.cleanup_orphan_vehicle($1)', [old])
      })
    },
    grant: async (p) => (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [p.u])).id,
    consent: async (p, h) => q(`insert into public.car_link_consents(user_id, car_hash, vehicle_id, expires_at) values ($1, $2, $3, now() + interval '1 hour')`, [p.u, h, await x.family(p)]),
    /** A screen that asks for a pairing code; act: whether it says which car it is on. */
    ask: async (h, act = true) => {
      const k = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']), spki = b64(await crypto.subtle.exportKey('spki', k.publicKey)), car = await requestCodeOf(h)
      const r = await x.rpc('request_car_pairing', { p_public_key: spki, p_device_name: 'Vigo', p_act: act ? car : null })
      return { key: k.privateKey, spki, car, h, code: r.data.code, answer: r.data }
    },
    /** Asked for and typed in on the site: a linked screen. */
    link: async (p, h, act = true) => {
      const s = await x.ask(h, act)
      s.claim = await x.as(p, 'claim_car_pairing', { p_code: s.code })
      s.id = s.claim?.device_id
      return s
    },
    raw: async (s, action, extra = {}, { handler = handleCarDevice } = {}) => {
      last += 100
      const body = JSON.stringify({ v: 1, action, device_id: s.id, ts: last, ...extra })
      const signature = b64(await crypto.subtle.sign(SIG, s.key, Buffer.from(SIGNING_PREFIX + body)))
      const req = new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: signature }, body })
      const res = await handler(req, { rpc: x.rpc, now: () => Date.now(), log: () => undefined, license: KEY })
      return { status: res.status, text: await res.text() }
    },
    /** The `license` call, in a few words. A notice's nonce stays in s.nonce. */
    call: async (s, extra = {}) => {
      const nonce = b64(crypto.randomBytes(16)), a = JSON.parse((await x.raw(s, 'license', { nonce, car: s.car, have: null, state: 'active', ack: null, choice: null, ...extra })).text)
      if (a.notice) s.nonce = nonce
      if (!a.ok) return a.error
      return a.license === 'none' ? `none ${a.reason}${a.day === undefined ? '' : ' ' + (a.day - TODAY)}` : a.license
    },
    /** The installation code, for an account and a car (null: the linked one). */
    code: async (p, h) => {
      const body = h ? { v: 1, action: 'issue', request_code: await requestCodeOf(h) } : { v: 1, action: 'issue_linked' }
      const req = new Request('https://example.test/a', { method: 'POST', headers: { Authorization: 'Bearer t' }, body: JSON.stringify(body) })
      const a = await (await handleInstallerActivation(req, { rpc: x.rpc, userId: async () => p.u, now: () => Date.now(), log: () => undefined, config: KEY })).json()
      return a.ok ? 'ok' : a.error
    },
    row: (id) => one('select *, public.license_state(l) as now from public.licenses l where l.id = $1', [id]),
    st: async (id) => { const r = await x.row(id); return r ? [r.now, r.holder] : null },
    flag: async (s) => (await one('select license_link f from public.car_devices where id = $1', [s.id])).f,
    events: async (id) => (await q('select kind, actor_kind from public.license_events where license = $1 order by id', [id])).map((r) => `${r.kind} ${r.actor_kind}`),
    kinds: async (id) => (await x.events(id)).map((e) => e.split(' ')[0]),
    /** What a person was told, by name, and it is emptied. */
    told: async (p) => {
      const r = await q('delete from public.notifications where user_id = $1 returning kind', [p.u])
      return r.map((n) => n.kind).sort()
    },
    pass: (days) => q(`update public.licenses set issue_day = issue_day - $1::int, expiry_day = expiry_day - $1::int, claim_at = claim_at - make_interval(days => $1::int)`, [days]),
    /** A person whose license is in use on a car, linked and renewed once. */
    car: async () => {
      const p = await x.person(), h = hash(), id = await x.grant(p), s = await x.link(p, h), r = await x.call(s)
      if (r !== 'active') throw new Error('set up: ' + r)
      await x.told(p)
      return { p, h, id, s }
    },
  }
  return x
}

// ---- 1. the switches off: byte for byte the same with and without 0148 ----------------------------------------------------------------------------
{
  const story = async (migrations, handler) => {
    const x = await open(migrations), log = []
    const say = (name, r) => log.push(`${name} ${JSON.stringify(r)}`)
    const [p, b] = [await x.person(), await x.person()], h = hash()
    await x.q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, 7, 2)', [p.u])
    say('code', [await x.code(p, h), await x.code(b, h)])
    await x.rpc('licenses_convert')
    let s = await x.link(p, h)
    say('request', Object.keys(s.answer)); say('claim', s.claim)
    say('orders', await x.raw(s, 'orders', { act: { req: s.car } }, { handler }))
    s = await x.link(p, h); say('the same car again', s.claim)                 // takes the place of the first
    const late = await x.link(b, h, false); say('another account, no code', late.claim)
    say('reports late', await x.raw(late, 'orders', { act: { req: late.car } }, { handler }))
    say('call', await x.raw(s, 'license', { nonce: b64(Buffer.alloc(16)), car: s.car, have: null, state: 'active', ack: null, choice: 'take' }, { handler }))
    say('unpair', await x.raw(s, 'unpair', {}, { handler })); say('again', await x.raw(s, 'unpair', {}, { handler }))
    await x.consent(p, h)
    const auto = await x.ask(h); say('consent', Object.keys(auto.answer)); auto.id = (await x.one('select id from public.car_devices where public_key = $1', [auto.spki])).id
    say('revoke', await x.as(p, 'revoke_car_device', { p_device_id: auto.id }))
    await x.link(p, h); say('release', await x.as(p, 'release_my_car', { p_delete_data: true })); say('release again', await x.as(p, 'release_my_car', { p_delete_data: false }))
    say('told', await x.q('select kind, title, read_at from public.notifications order by kind, title'))
    await x.link(p, h); await x.join(p, b); say('left', await x.q('select count(*)::int n from public.car_devices'))
    for (const w of [p, b]) say('installer', await x.as(w, 'my_installer_activation'))
    say('screens', await x.q('select revoked_at is null linked, revoked_by is null by_car, act_car_hash is null no_code, left_car_hash is null no_left from public.car_devices order by 1, 2, 3, 4'))
    say('used', [(await x.rpc('licenses_used')).data, (await x.one('select count(*)::int n from public.license_events')).n, (await x.rpc('licenses_convert')).error])
    const texts = migrations.length > OURS ? [await x.as(p, 'my_car_license'), await x.as(p, 'my_license_notice', { p_license: crypto.randomUUID() }), (await x.as(p, 'answer_license_claim', { p_license: crypto.randomUUID(), p_answer: 'take' })).error,
      (await x.as(p, 'leave_license_on_car', { p_license: crypto.randomUUID() })).error, (await x.q('select 1 from public.car_devices where license_link is not null')).length] : null
    await x.db.close()
    return { texts, log: log.join('\n').replace(/server_time\\":\d+/g, 'server_time').replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '<id>').replace(/\d{4}-\d\d-\d\dT[^"\\]+/g, '<t>').replace(/Miembro \w+/g, 'Miembro') }
  }
  const [without, off] = [await story(files.slice(0, OURS)), await story(files)]
  same([/"not_allowed"/, /"replaced":1/, /not_ready/, /unpair .*200/, /410/, /car_disconnected/, /"screens":1/].filter((r) => !r.test(without.log)).map(String), [], 'the story reaches a code, a replaced screen, a call, both ways to disconnect and a release')
  same(off.log, without.log, 'switched off: every answer, notice and screen is the same with 0148')
  same(off.texts, [{ licenses: false }, { licenses: false }, 'no_claim', 'none', 0], 'and the site is told that there are no licenses')
  if (process.env.OLD) same((await story(files, (await import(pathToFileURL(process.env.OLD).href)).handleCarDevice)).log, without.log, 'and with the handler of before')
}

const x = await open(files)
const { q, one, call, st, row, kinds, told, link, as, rpc } = x
await q('update public.license_settings set codes_on = true, calls_on = true')

// ---- 2. linking assigns the license, on every path ------------------------------------------------------------------------------------------------------
{
  let p = await x.person(), h = hash(), id = await x.grant(p), s = await link(p, h)
  same([await st(id), await x.flag(s), (await kinds(id)), await call(s)], [['in_use', p.u], null, ['linked'], 'active'], 'the pairing code: the account’s license goes on the car, and the first call brings the code')
  const again = await link(p, h)
  same([again.claim.replaced, await st(id), await kinds(id), await call(again), await told(p)], [1, ['in_use', p.u], ['linked'], 'active', []], 'the same car again (a new screen in its place): nothing moves, nobody is told')

  p = await x.person(); h = hash(); id = await x.grant(p); await x.consent(p, h)
  await x.ask(h); same([await st(id), (await row(id)).vehicle_id === (await x.family(p))], [['in_use', p.u], true], 'the automatic link after an installation')

  p = await x.person(); h = hash(); id = await x.grant(p); s = await link(p, h, false)
  same([await st(id), await x.flag(s)], [['free', p.u], 'due'], 'a screen that does not say which car it is on: not yet')
  await x.raw(s, 'orders', { act: { req: s.car } }); same([await st(id), await x.flag(s)], [['in_use', p.u], null], 'and when it does')

  p = await x.person(); s = await link(p, hash())
  same([await x.flag(s), await call(s)], ['refused', 'none no_license'], 'an account without a license links all the same')
  id = await x.grant(p); same([await call(s), await st(id)], ['active', ['in_use', p.u]], 'one granted later reaches the car at its next call')

  const c = await x.car(), other = await link(c.p, hash())
  same([await call(other), (await st(c.id))[0]], ['none no_license', 'in_use'], 'one license, two cars: the second waits')
  await as(c.p, 'revoke_car_device', { p_device_id: c.s.id }); same([(await st(c.id))[0], await call(other)], ['leaving', 'none slot_leaving 31'], 'the first is disconnected: the day it frees')
  await call(c.s); await call(c.s, { ack: c.s.nonce }); same([await call(other), Buffer.compare((await row(c.id)).car_hash, other.h)], ['active', 0], 'the first confirms: the second has it')

  // a screen linked before the switch
  await q('update public.license_settings set codes_on = false'); p = await x.person(); s = await link(p, hash()); await q('update public.license_settings set codes_on = true')
  same([await x.flag(s), await call(s)], [null, 'none no_license'], 'linked before the switch, with no license'); await x.grant(p); same(await call(s), 'active', 'and one granted later reaches it too')

  // it never keeps a car from linking
  await q(`create function public.boom() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$`); await q('create trigger boom before update on public.licenses for each row execute function public.boom()')
  p = await x.person(); h = hash(); id = await x.grant(p); s = await link(p, h); const gone = await link(p, hash())
  same([typeof s.id, await x.flag(s), (await st(id))[0]], ['string', 'due', 'free'], 'a license that fails does not keep a car from linking')
  await as(p, 'revoke_car_device', { p_device_id: gone.id }); same((await one('select revoked_at is not null r from public.car_devices where id = $1', [gone.id])).r, true, 'nor from disconnecting')
  await q('drop trigger boom on public.licenses'); same([await call(s), await x.flag(s)], ['active', null], 'and the next call links it')

  const viewer = await x.person(), boss = await x.person(); await x.join(viewer, boss); id = await x.grant(viewer); s = await link(viewer, hash())
  same([/solo ver/.test(s.claim.raised), (await st(id))[0]], [true, 'free'], 'a member who may only look does not link, and no license moves')
}

// ---- 3. unlinking without a choice: taken along ------------------------------------------------------------------------------------------------------------
{
  let c = await x.car()
  same(JSON.parse((await x.raw(c.s, 'unpair')).text).ok, true, 'an installed car that knows nothing of licenses disconnects as always')
  same([await st(c.id), (await x.events(c.id)).at(-1), await told(c.p)], [['leaving', c.p.u], 'taken car', ['car_disconnected']], 'its license goes back to the holder, who has the one notice of always')
  same(await as(c.p, 'my_license_notice', { p_device: c.s.id }), { state: 'returned', license: c.id, licenses: true }, 'and its page says the license is back')
  same([await call(c.s), await call(c.s, { ack: c.s.nonce }), (await st(c.id))[0]], ['deactivated', 'none no_license', 'free'], 'a car that knows them gets the signed notice, and confirms')

  const [holder, partner] = [await x.car(), await x.person()]; await x.join(partner, holder.p, 'control')
  await as(partner, 'revoke_car_device', { p_device_id: holder.s.id })
  same([await st(holder.id), (await x.events(holder.id)).at(-1), await told(holder.p), await told(partner)], [['leaving', holder.p.u], 'taken account', ['license_returned'], []], 'another member disconnects it on the site: it is the holder’s, who is told')
  same((await as(holder.p, 'my_license_notice', { p_license: holder.id })).state, 'returned', 'the page of that notice')
  same([(await as(partner, 'my_license_notice', { p_license: holder.id })).state, (await as(partner, 'leave_license_on_car', { p_license: holder.id })).error], ['none', 'none'], 'which says nothing to the other member, who cannot leave it')
  const back = await link(partner, holder.h); same([await st(holder.id), await call(back)], [['leaving', holder.p.u], 'deactivated'], 'and whose own link does not bring it back')
  await link(holder.p, holder.h); same(await st(holder.id), ['in_use', holder.p.u], 'the holder’s does'); await told(holder.p)

  c = await x.car(); await as(c.p, 'revoke_car_device', { p_device_id: c.s.id }); same([(await st(c.id))[0], await told(c.p)], ['leaving', []], 'the holder disconnects it: nobody is told what they did')
  c = await x.car(); await as(c.p, 'release_my_car', { p_delete_data: false }); same([(await st(c.id))[0], await told(c.p)], ['leaving', []], '«Liberar el auto» of a page from before: taken along')

  // leaving a family
  const [boss, kid] = [await x.car(), await x.person()]; await x.join(kid, boss.p, 'control')
  await x.join(kid, await x.person()); same((await st(boss.id))[0], 'in_use', 'a member leaves: the license stays with the car')
  c = await x.car(); await x.join(c.p, boss.p); same([await st(c.id), (await kinds(c.id)).at(-1)], [['leaving', c.p.u], 'taken'], 'the last one leaves and the family goes: the license comes along')
  const both = await x.car(), mate = await x.person(); await x.join(mate, both.p, 'control'); await x.join(both.p, await x.person())
  same([await st(both.id), await call(both.s)], [['in_use', both.p.u], 'active'], 'the holder leaves and the car stays with the family: it goes on, still the holder’s')
}

// ---- 4. the choice from the car ----------------------------------------------------------------------------------------------------------------------------------
{
  let c = await x.car(); const mate = await x.person(); await x.join(mate, c.p)
  same([await call(c.s, { choice: 'take' }), await st(c.id), await told(c.p), await told(mate)], ['deactivated', ['leaving', c.p.u], ['car_disconnected'], ['car_disconnected']], '«Me llevo la licencia»: the screen is unlinked, the notice comes in the answer, the family is told once')
  same((await x.raw(c.s, 'heartbeat')).status, 410, 'no other action answers it any more')
  same([await call(c.s, { choice: 'take' }), await kinds(c.id), await told(c.p)], ['deactivated', ['linked', 'taken'], []], 'sent twice: the same answer, nothing moves, nobody is told again')
  same([await call(c.s, { choice: 'leave' }), (await st(c.id))[0]], ['deactivated', 'leaving'], 'and another choice afterwards changes nothing')
  same([await call(c.s, { ack: c.s.nonce }), (await st(c.id))[0]], ['none no_license', 'free'], 'confirmed: free')

  c = await x.car()
  same([await call(c.s, { choice: 'leave' }), await st(c.id), await told(c.p)], ['waiting', ['waiting', null], ['car_disconnected', 'license_left']], '«La dejo en el auto»: it waits there, and who had it is told')
  same([(await x.events(c.id)).at(-1), await call(c.s, { choice: 'leave' }), await call(c.s, { choice: 'take' }), (await st(c.id))[0], await told(c.p)], ['left car', 'waiting', 'waiting', 'waiting', []], 'sent twice, or changed: the same')
  const b = await x.person(), s = await link(b, c.h); same([await st(c.id), await call(s), await kinds(c.id)], [['in_use', b.u], 'active', ['linked', 'left', 'received']], 'the next account links the car, with no license and on no list: it is theirs')
  same(await call(c.s), 'none no_license', 'and the screen of before hears nothing of it')

  c = await x.car(); await call(c.s, { choice: 'leave' })
  same([(await as(c.p, 'my_license_notice', { p_license: c.id })).state, (await as(c.p, 'my_license_notice', { p_device: c.s.id })).state, (await as(await x.person(), 'my_license_notice', { p_license: c.id })).state], ['left', 'none', 'none'], 'the page of that notice, for who got it only')

  c = await x.car(); await rpc('license_suspend_account', { p_account: c.p.u, p_on: true })
  same([await call(c.s, { choice: 'leave' }), (await st(c.id)), (await row(c.id)).suspended_at !== null, await told(c.p)], ['deactivated', ['leaving', c.p.u], true, ['car_disconnected']], 'a suspended license is never left: it goes back to its holder, suspended')
  const q1 = await x.person(); const own = await x.grant(q1), s1 = await link(q1, c.h); same([await call(s1), (await st(own))[0]], ['active', 'in_use'], 'and the car takes another account’s')

  const p = await x.person(), bare = await link(p, hash()); same([await call(bare, { choice: 'take' }), await told(p)], ['none no_license', ['car_disconnected']], 'a car without a license disconnects too')
  c = await x.car(); await q('update public.license_settings set calls_on = false'); same([await call(c.s, { choice: 'take' }), (await st(c.id))[0]], ['not_ready', 'in_use'], 'with calls_on off a choice is refused whole: the car keeps it'); await q('update public.license_settings set calls_on = true')
}

// ---- 5. «Liberar el auto» --------------------------------------------------------------------------------------------------------------------------------------------
const release = (p, choice, del = false) => as(p, 'release_my_car_with_license', { p_delete_data: del, p_license: choice })
{
  let c = await x.car()
  same(await as(c.p, 'my_car_license'), { mine: true, state: 'on_car', licenses: true }, 'the page knows the license is on the car')
  same([await release(c.p, 'take'), await st(c.id), await told(c.p)], [{ ok: true, orders: 0, license: 'taken', screens: 1, data_deleted: false }, ['leaving', c.p.u], []], 'taken along')
  same([(await as(c.p, 'my_car_license')).state, (await release(c.p, 'leave')).license, await st(c.id), (await as(c.p, 'my_license_notice', { p_license: c.id })).state], ['taken', 'left', ['waiting', null], 'left'], 'released again, choosing to leave it: the license goes back on the car')
  c = await x.car(); same([await release(c.p, 'leave', true), await st(c.id)], [{ ok: true, orders: 0, license: 'left', screens: 1, data_deleted: true }, ['waiting', null]], 'left on the car')
  c = await x.car(); same([(await release(c.p, 'both')).reason, (await st(c.id))[0]], ['bad_request', 'in_use'], 'a choice it does not know')

  const [boss, admin, viewer] = [await x.car(), await x.person(), await x.person()]; await x.join(admin, boss.p, 'control'); await x.join(viewer, boss.p)
  same([await as(viewer, 'my_car_license'), (await release(viewer, 'leave')).reason, (await st(boss.id))[0]], [{ state: 'none', licenses: true }, 'view_only', 'in_use'], 'a member who may only look cannot, and reads nothing')
  same([(await as(admin, 'my_car_license')).mine, (await release(admin, 'leave')).license, await st(boss.id), await told(boss.p)], [false, 'left', ['waiting', null], ['car_released', 'license_left']], 'one with control may leave it: the holder is told')
  const nobody = await x.person(); same([(await release(nobody, 'take')).license, (await as(nobody, 'my_car_license')).state], ['none', 'none'], 'no car, no license')

  c = await x.car(); await rpc('license_suspend_account', { p_account: c.p.u, p_on: true })
  same([(await as(c.p, 'my_car_license')).state, (await release(c.p, 'leave')).license, (await st(c.id))[0]], ['suspended', 'taken', 'leaving'], 'a suspended one is not left')

  // a car that disconnected before
  c = await x.car(); await x.raw(c.s, 'unpair'); await call(c.s); await call(c.s, { ack: c.s.nonce })
  same([(await st(c.id))[0], (await as(c.p, 'my_car_license')).state], ['free', 'taken'], 'disconnected from the car and confirmed: free, and the page offers to leave it')
  await rpc('license_link', { p_account: c.p.u, p_vehicle: await x.family(c.p), p_car_hash: hash() })
  await q('update public.licenses set vehicle_id = null where id = $1', [c.id])   // on a car activated by the installer that nobody linked yet
  same([(await as(c.p, 'my_car_license')).state, (await as(c.p, 'my_license_notice', { p_device: c.s.id })).state, (await release(c.p, 'leave')).license], ['elsewhere', 'elsewhere', 'in_use'], 'used on another car meanwhile: it is there, and stays there')
}

// ---- 6. «Dejarla en el auto», after it was taken ------------------------------------------------------------------------------------------------------------------------
const leave = (p, id) => as(p, 'leave_license_on_car', { p_license: id })
{
  let c = await x.car(); await x.raw(c.s, 'unpair')
  const notice = await call(c.s)
  same([notice, await leave(c.p, c.id), await st(c.id), (await kinds(c.id)).at(-1)], ['deactivated', { ok: true }, ['waiting', null], 'left'], 'while it is leaving')
  same([await call(c.s, { ack: c.s.nonce }), await st(c.id)], ['none no_license', ['waiting', null]], 'the car’s late confirmation frees nothing')
  same((await leave(c.p, c.id)).error, 'none', 'twice: it is no longer theirs')
  let b = await x.person(), s = await link(b, c.h); same([await call(s), await st(c.id)], ['active', ['in_use', b.u]], 'and the next account has it')

  c = await x.car(); await x.raw(c.s, 'unpair'); await call(c.s); await call(c.s, { ack: c.s.nonce })
  same([(await st(c.id))[0], await leave(c.p, c.id), Buffer.compare((await row(c.id)).car_hash, c.h)], ['free', { ok: true }, 0], 'free already: it goes back to the car it came from')
  c = await x.car(); await x.raw(c.s, 'unpair'); await x.pass(31); same([(await st(c.id))[0], await leave(c.p, c.id)], ['free', { ok: true }], 'and when its last code ended with nobody confirming')

  c = await x.car(); await x.raw(c.s, 'unpair'); await call(c.s); await call(c.s, { ack: c.s.nonce }); await link(c.p, hash())
  same([(await leave(c.p, c.id)).error, (await as(c.p, 'my_license_notice', { p_license: c.id })).state], ['in_use', 'elsewhere'], 'on another car by now: «Esta licencia ya está en otro auto.»')
  c = await x.car(); await x.raw(c.s, 'unpair'); b = await x.person(); await x.grant(b); await link(b, c.h)
  same([(await leave(c.p, c.id)).error, (await st(c.id))[0]], ['car_taken', 'leaving'], 'the car has another license')
  c = await x.car(); await x.raw(c.s, 'unpair'); await rpc('license_suspend_account', { p_account: c.p.u, p_on: true }); same((await leave(c.p, c.id)).error, 'suspended', 'suspended')
  const p = await x.person(); same([(await leave(p, await x.grant(p))).error, (await leave(p, crypto.randomUUID())).error], ['none', 'none'], 'one that was never on a car, and one that does not exist')
}

// ---- 7. another account links a car that was never unlinked (L9) --------------------------------------------------------------------------------------------------------------
const answer = (p, id, a) => as(p, 'answer_license_claim', { p_license: id, p_answer: a })
const claimed = async (own = false) => { const c = await x.car(), b = await x.person(), mine = own ? await x.grant(b) : null; return { ...c, b, mine, n: await link(b, c.h) } }
{
  let c = await claimed()
  same([await st(c.id), await x.flag(c.n), await call(c.n), await told(c.p), await told(c.b)], [['in_use', c.p.u], 'refused', 'none held', ['license_claim'], []], 'the link succeeds, the license does not move, and its holder is asked')
  const page = await as(c.p, 'my_license_notice', { p_license: c.id })
  same([page.state, Math.round((Date.parse(page.until) - Date.now()) / 86400000)], ['claim', 7], 'the page: the question, and the day it ends')
  same([(await as(c.b, 'my_license_notice', { p_license: c.id })).state, (await answer(c.b, c.id, 'leave')).error, (await answer(c.p, c.id, 'yes')).error], ['none', 'no_claim', 'bad_request'], 'only the holder answers')
  const again = await link(c.b, c.h); same([await told(c.p), Boolean((await row(c.id)).claim_at), await call(again)], [[], true, 'none held'], 'the other account links again: asked once')
  same([await answer(c.p, c.id, 'leave'), await st(c.id), await call(again), await x.flag(again)], [{ ok: true }, ['in_use', c.b.u], 'active', null], '«Sí, dejar la licencia»: it is the other account’s, and its car has the code at the next call')
  same([(await answer(c.p, c.id, 'take')).error, (await as(c.p, 'my_license_notice', { p_license: c.id })).state], ['no_claim', 'left'], 'answered twice: nothing')

  c = await claimed(true); same([await answer(c.p, c.id, 'take'), (await st(c.id))[0], (await st(c.mine))[0]], [{ ok: true }, 'leaving', 'free'], '«Sí, llevármela»')
  same([await call(c.n), (await st(c.mine))[0], (await as(c.p, 'my_license_notice', { p_license: c.id })).state], ['active', 'in_use', 'returned'], 'the other account’s own license goes on the car at its next call')
  same((await rpc('license_link', { p_account: c.p.u, p_vehicle: await x.family(c.p), p_car_hash: hash() })).data, { ok: false, day: TODAY + 31, error: 'slot_leaving' }, 'and the taken one frees for another car only when its last code ends')

  c = await claimed(); await answer(c.p, c.id, 'take'); same([await call(c.s), await call(c.s, { ack: c.s.nonce }), await call(c.s), (await st(c.id))[0]], ['deactivated', 'none no_license', 'none no_license', 'free'], 'the old screen, if it still answers, gets the notice and does not pull the license back')
  c = await claimed(); await answer(c.p, c.id, 'take'); same([await leave(c.p, c.id), await call(c.n), await st(c.id)], [{ ok: true }, 'active', ['in_use', c.b.u]], 'a change of mind: left after all, and the car that is linked receives it')

  c = await claimed(); same([await answer(c.p, c.id, 'not_me'), await st(c.id), (await kinds(c.id)).at(-1), await call(c.n)], [{ ok: true }, ['in_use', c.p.u], 'claim_refused', 'none held'], '«No fui yo»: nothing moves; it is written down for a moderator')
  await link(c.b, c.h); same([await told(c.p), (await as(c.p, 'my_license_notice', { p_license: c.id })).state], [['license_claim'], 'in_use'], 'that account is not asked about again')
  c = await claimed(); same([await call(c.s), (await row(c.id)).claim_at, (await answer(c.p, c.id, 'take')).error], ['active', null, 'no_claim'], 'the old screen calls within the 7 days: the question ends')

  c = await claimed(true); await x.pass(6); same((await st(c.id))[0], 'in_use', 'the sixth day: still asked'); await x.pass(1)
  same([(await st(c.id))[0], (await answer(c.p, c.id, 'leave')).error, (await as(c.p, 'my_license_notice', { p_license: c.id })).state], ['leaving', 'no_claim', 'returned'], 'no answer in 7 days: it leaves the car')
  same([await call(c.n), (await st(c.mine))[0], (await st(c.id))[0]], ['active', 'in_use', 'leaving'], 'the other account uses its own; nothing was freed early')
  c = await claimed(); await x.pass(8); same([await call(c.s), await st(c.id)], ['active', ['in_use', c.p.u]], 'the old screen back after them, with no other license on the car: it goes on')

  c = await claimed(); await as(c.b, 'revoke_car_device', { p_device_id: c.n.id }); same([(await row(c.id)).claim_at, await st(c.id), await told(c.p)], [null, ['in_use', c.p.u], ['license_claim']], 'the other account disconnects: nothing to ask any more')
  c = await claimed(); await release(c.p, 'leave'); same([(await st(c.id))[0], await call(c.n), await st(c.id)], ['waiting', 'active', ['in_use', c.b.u]], 'the holder releases the car instead of answering: left, and the other account has it')
  c = await claimed(); await rpc('license_suspend_account', { p_account: c.p.u, p_on: true }); same([(await answer(c.p, c.id, 'leave')).error, await call(c.n)], ['no_claim', 'none held'], 'suspended while asked: the question ends, nothing is given away')
}

// ---- 8. the installation code --------------------------------------------------------------------------------------------------------------------------------------------------------
{
  let c = await x.car(); await release(c.p, 'leave'); const b = await x.person()
  same([await x.code(b, c.h), await st(c.id), (await row(c.id)).vehicle_id], ['ok', ['in_use', b.u], null], 'a car whose license waits: an account on no list gets the code, and the license')
  same([await x.code(b, c.h), await x.code(b, hash()), await x.code(await x.person(), c.h)], ['ok', 'not_allowed', 'not_allowed'], 'that car again, but no other car, and no other account')
  const s = await link(b, c.h); same([await call(s), await x.code(b, null), (await row(c.id)).vehicle_id === (await x.family(b))], ['active', 'ok', true], 'linked: the code of the linked car too')
  await x.grant(b); same(await x.code(b, hash()), 'not_allowed', 'a free license of its own does not put it on the list')
  const got = []; for (let i = 0; i < 9; i++) got.push(await x.code(b, c.h)); same([got.filter((r) => r === 'ok').length, got.at(-1)], [7, 'rate_limited'], 'the daily limit of the list')
  const off = await x.person(); c = await x.car(); await release(c.p, 'leave'); await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars, revoked_at) values ($1, public.installer_activation_new_tag(), 1, now())', [off.u])
  same([await x.code(off, c.h), (await st(c.id))[0]], ['revoked', 'waiting'], 'an account taken off the list stays refused')
  const own = await x.car(); await rpc('license_suspend_account', { p_account: own.p.u, p_on: true }); same(await x.code(own.p, own.h), 'not_allowed', 'nor for a suspended license')
  same((await rpc('installer_activation_begin', { p_user: b.u, p_car_hash: 'zz', p_parse_error: null })).data.error, 'not_allowed', 'a code that is not one')
  await q('delete from auth.users where id = $1', [b.u]); same((await one('select count(*)::int n from public.installer_activation_cars where user_id = $1', [b.u])).n, 0, 'the account is deleted: its record goes, as for the others')
}

// ---- 9. privileges -----------------------------------------------------------------------------------------------------------------------------------------------------------------------
const SITE = ['answer_license_claim', 'leave_license_on_car', 'my_car_license', 'my_license_notice', 'release_my_car_with_license']
const INSIDE = ['car_disconnected_notice', 'license_family_left', 'license_leave_taken', 'license_link_screen', 'license_notify', 'license_on_car_usable', 'license_origin', 'license_screen_linked', 'license_screen_unlinked', 'license_take_unlinked', 'license_taken_from', 'license_unlink_car', 'licenses_on']
const may = async (role) => (await q(`select p.proname n from pg_proc p where p.proname = any($2) and has_function_privilege($1, p.oid, 'execute') order by 1`, [role, [...SITE, ...INSIDE]])).map((r) => r.n)
same([await may('anon'), await may('authenticated')], [[], SITE], 'without an account: nothing; with one: the five functions of the site')
same((await may('service_role')).filter((n) => INSIDE.includes(n)), [], 'the service role: none of the internal ones')
for (const role of ['anon', 'authenticated']) same((await one(`select has_column_privilege($1, 'public.car_devices', 'license_link', 'select') p`, [role])).p, false, `${role}: not the screen's license_link`)

console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all checks passed (${count})`)
await x.db.close()
