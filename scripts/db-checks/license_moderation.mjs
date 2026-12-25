// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0149 (the owner's view of the
// licenses and moderation, issue #271, specs/licenses.md), with the real car-device handler and throwaway keys. First with the switches off:
// the moderators' functions of today, the account's status and the deletion summary answer byte for byte the same with and without 0149, and
// the new functions say that there are no licenses or refuse. Then on: what the account reads, the allow list that gives, suspends and restores,
// every action of a moderator on a license in every state, each reason to look at a license, who is told, the events, what deleting the account
// was said to do against what it does, and everybody who is not a moderator refused in each function. Two calls at the same moment need a real
// server: licenses_concurrent.mjs. Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/license_moderation.mjs)
//   node scripts/db-checks/license_moderation.mjs     (Node 24 or later: it imports the functions' .ts files)
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { handleCarDevice, SIGNATURE_HEADER, SIGNING_PREFIX } from '../../supabase/functions/_shared/carDevice.ts'
import { requestCodeOf } from '../../supabase/functions/_shared/installerActivation.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1))
const OURS = files.findIndex((f) => path.basename(f) === '0149_license_moderation.sql')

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
const dayText = (n) => new Date((TODAY + n) * 86400000).toISOString().slice(0, 10)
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
grant usage on schema auth to authenticated, anon;`)
  for (const f of migrations) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  let last = Date.now() - 250000
  const x = {
    db, q, one,
    rpc: async (fn, args = {}) => {
      try { return { data: (await one(`select public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).r, error: null } } catch (e) { return { data: null, error: e.message } }
    },
    /** A function called by somebody who is signed in (null: nobody), with the client's own role. */
    as: async (p, fn, args) => {
      await db.exec(`select set_config('request.uid', '${p?.u ?? ''}', false); set role ${p ? 'authenticated' : 'anon'}`)
      const r = await x.rpc(fn, args)
      await db.exec(`reset role; select set_config('request.uid', '', false)`)
      return r.error ? { raised: r.error } : r.data
    },
    person: async (id = crypto.randomUUID()) => {
      const email = `${id}@example.invalid`
      await one('insert into auth.users(id, email) values ($1, $2) returning id', [id, email])
      return { u: id, email }
    },
    moderator: async (id) => { const m = await x.person(id); await q('update public.profiles set is_moderator = true where id = $1', [m.u]); return m },
    family: async (p) => (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [p.u]))?.v,
    join: async (b, a, role = 'view') => {
      const [old, to] = [await x.family(b), await x.family(a)]
      await db.transaction(async (t) => {
        await t.query('delete from public.vehicle_members where user_id = $1', [b.u])
        await t.query('insert into public.vehicle_members(vehicle_id, user_id, car_role) values ($1, $2, $3)', [to, b.u, role])
        await t.query('select public.cleanup_orphan_vehicle($1)', [old])
      })
    },
    grant: async (p) => (await one('insert into public.licenses(holder, tag) values ($1, public.license_new_tag()) returning id', [p.u])).id,
    /** Asked for and typed in on the site: a linked screen. */
    link: async (p, h, act = true) => {
      const k = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']), spki = b64(await crypto.subtle.exportKey('spki', k.publicKey)), car = await requestCodeOf(h)
      const r = await x.rpc('request_car_pairing', { p_public_key: spki, p_device_name: 'Vigo', p_act: act ? car : null })
      const claim = await x.as(p, 'claim_car_pairing', { p_code: r.data.code })
      return { key: k.privateKey, car, h, id: claim.device_id }
    },
    raw: async (s, action, extra = {}) => {
      last += 100
      const body = JSON.stringify({ v: 1, action, device_id: s.id, ts: last, ...extra })
      const signature = b64(await crypto.subtle.sign(SIG, s.key, Buffer.from(SIGNING_PREFIX + body)))
      const req = new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: signature }, body })
      return JSON.parse(await (await handleCarDevice(req, { rpc: x.rpc, now: () => Date.now(), log: () => undefined, license: KEY })).text())
    },
    /** The `license` call, in a few words; a notice also says its reason (the third byte of the signed text). Its nonce stays in s.nonce. */
    call: async (s, extra = {}) => {
      const nonce = b64(crypto.randomBytes(16)), a = await x.raw(s, 'license', { nonce, car: s.car, have: null, state: 'active', ack: null, choice: null, ...extra })
      if (!a.ok) return a.error
      if (a.license === 'none') return `none ${a.reason}`
      if (!a.notice) return a.license
      s.nonce = nonce
      const bits = [...a.notice.replace(/-/g, '')].slice(0, 8).map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
      return `${a.license} ${parseInt(bits.slice(16, 24), 2)}`
    },
    row: (id) => one('select *, public.license_state(l) as now from public.licenses l where l.id = $1', [id]),
    st: async (id) => { const r = await x.row(id); return r ? [r.now, r.holder] : null },
    events: (id) => q('select kind, actor_kind, actor from public.license_events where license = $1 order by id', [id]),
    lastEvent: async (id) => { const e = (await x.events(id)).at(-1); return e && [e.kind, e.actor_kind, e.actor] },
    told: async (p) => (await q('delete from public.notifications where user_id = $1 returning kind', [p.u])).map((n) => n.kind).sort(),
    /** An account's licenses: the state, and z when suspended, sorted. */
    of: async (p) => (await q('select public.license_state(l) s, l.suspended_at is not null z from public.licenses l where l.holder = $1', [p.u])).map((r) => r.s + (r.z ? ' z' : '')).sort(),
    pass: (days) => q(`update public.licenses set issue_day = issue_day - $1::int, expiry_day = expiry_day - $1::int, claim_at = claim_at - make_interval(days => $1::int), updated_at = updated_at - make_interval(days => $1::int)`, [days]),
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

// ---- 1. the switches off: byte for byte the same with and without 0149 ------------------------------------------------------------------------------
{
  const story = async (migrations) => {
    const x = await open(migrations), log = []
    const say = (name, r) => log.push(`${name} ${JSON.stringify(r)}`)
    const id = (n) => `00000000-0000-4000-8000-00000000000${n}`
    const mod = await x.moderator(id(1)), a = await x.person(id(2)), b = await x.person(id(3))
    for (const [p, email] of [[mod, a.email], [mod, a.email], [mod, 'nobody@example.invalid'], [a, b.email]]) say('add', await x.as(p, 'admin_installer_activation_add', { p_email: email }))
    for (const [p, limits] of [[mod, [3, 14, 10]], [mod, [0, 14, 10]], [mod, [51, 14, 10]], [mod, [3, 61, 10]], [mod, [3, 14, 0]], [mod, [1, 14, 10]], [a, [3, 14, 10]]]) {
      say('limits', await x.as(p, 'admin_installer_activation_set_limits', { p_user: a.u, p_max_cars: limits[0], p_validity_days: limits[1], p_daily_limit: limits[2] }))
    }
    say('limits of one not on the list', await x.as(mod, 'admin_installer_activation_set_limits', { p_user: b.u, p_max_cars: 2, p_validity_days: 14, p_daily_limit: 10 }))
    for (const [p, u, on] of [[mod, a.u, true], [mod, a.u, true], [mod, a.u, false], [mod, b.u, true], [a, a.u, true]]) {
      say('revoked', await x.as(p, 'admin_installer_activation_set_revoked', { p_user: u, p_revoked: on }))
      say('list', await x.as(mod, 'admin_installer_activation_list', {}))
    }
    await x.link(a, Buffer.alloc(10, 7))
    say('mine', await x.as(a, 'my_installer_activation')); say('deletion', await x.as(a, 'account_deletion_summary'))
    say('used', [(await x.rpc('licenses_used')).data, (await x.one('select count(*)::int n from public.license_events')).n, (await x.one('select count(*)::int n from public.licenses')).n])
    let extra = null
    if (migrations.length > OURS) {
      const l = await x.grant(a), act = async (fn, args) => (await x.as(mod, fn, args)).raised
      extra = [await x.as(a, 'my_licenses'), await x.as(a, 'my_licenses_on_delete'), await x.as(mod, 'admin_license_list'),
        [...new Set([await act('admin_license_grant', { p_user: a.u }), await act('admin_license_suspend', { p_license: l, p_on: true }), await act('admin_license_deactivate', { p_license: l }),
          await act('admin_license_return', { p_license: l }), await act('admin_license_give', { p_license: l, p_account: b.u }), await act('admin_license_move_back', { p_license: l })])]]
    }
    await x.db.close()
    return { extra, log: log.join('\n').replace(/\d{4}-\d\d-\d\dT[^"\\]+/g, '<t>').replace(/Miembro \w+/g, 'Miembro').replace(/"account_tag":\d+/g, '<tag>') }
  }
  const [without, off] = [await story(files.slice(0, OURS)), await story(files)]
  same([/<tag>/, /ya está en la lista/, /No autorizado/, /de 1 a 50/, /"revoked_at":"<t>"/, /"revoked_at":null/, /no está en la lista/].filter((r) => !r.test(without.log)).map(String), [], 'the story of today reaches the list, its refusals and a suspended account')
  same(off.log, without.log, 'switched off: every answer is the same with 0149')
  same(off.extra, [{ licenses: false }, { licenses: false }, { licenses: false }, ['las licencias todavía no están en uso']], 'the new ones say that there are no licenses, and every action refuses')
}

const x = await open(files)
const { q, one, call, st, row, told, link, as, lastEvent } = x
const mod = await x.moderator()
const list = () => as(mod, 'admin_license_list')
const item = async (id) => (await list()).items.find((i) => i.id === id)
const review = async (id) => (await item(id)).review
const act = async (fn, args, who = mod) => { const r = await as(who, `admin_license_${fn}`, args); return r?.raised ?? 'ok' }
const suspend = (id, on = true) => act('suspend', { p_license: id, p_on: on })
const NO_CAR = 'esa licencia ya no está en uso en un auto', NOT_LISTED = 'esa cuenta no está en la lista: agregala y recibe su licencia', REVOKED = 'la cuenta está suspendida: restablecela antes de darle licencias'

// ---- 2. the switch, and what a moderator looks at right after it -------------------------------------------------------------------------------------
{
  const [a, b, c] = [await x.person(), await x.person(), await x.person()], h = [hash(), hash(), hash()]
  for (const [p, max] of [[a, 2], [b, 1]]) await q('insert into public.installer_activation_accounts(user_id, account_tag, max_cars) values ($1, public.installer_activation_new_tag(), $2)', [p.u, max])
  await q('insert into public.installer_activation_cars(user_id, car_hash) values ($1, $2)', [a.u, h[0]])
  const sa = await link(a, h[0]), sb = await link(b, h[1]), sc = await link(c, h[2])
  await q('select public.license_codes_start()')
  let r = await list()
  same([r.licenses, r.calls, r.items.length, r.cars_linked, r.cars_licensed, r.screens_unknown], [true, false, 3, 3, 1, 0], 'right after the switch: three cars linked, one with its license')
  same(r.cars_without.map((w) => [w.car_hash, w.account.email, w.account.listed, w.has_free]).sort(), [[h[1].toString('hex'), b.email, true, true], [h[2].toString('hex'), c.email, false, false]].sort(), 'the others are listed with who linked them: one has a free license, one is on no list')
  const without = async () => (await list()).cars_without.length
  same([await act('grant', { p_user: b.u, p_car: h[1].toString('hex') }), await x.of(b), await without()], ['ok', ['in_use'], 1], 'given to that car: the free one the account had, no other, also before the cars renew')
  same([await act('grant', { p_user: b.u, p_car: h[1].toString('hex') }), await act('grant', { p_user: b.u, p_car: 'zz' }), await act('grant', { p_user: b.u, p_car: h[2].toString('hex') })],
    ['ese auto ya tiene una licencia', 'ese auto no es válido', 'ese auto ya no está conectado a la familia de esa cuenta'], 'twice, a car that is none, and the car of another family')
  same([await act('grant', { p_user: c.u, p_car: h[2].toString('hex') }), await act('grant', { p_user: c.u })], [NOT_LISTED, NOT_LISTED], 'only the list gives licenses')
  same([(await as(mod, 'admin_installer_activation_add', { p_email: c.email })).user_id, await x.of(c), await without()], [c.u, ['in_use'], 0], 'added to the list: its license goes on the car it has linked')
  await q('update public.license_settings set calls_on = true')
  same([await call(sa), await call(sb), await call(sc)], ['active', 'active', 'active'], 'and the three cars renew')
  const late = await link(await x.person(), hash(), false); r = await list()
  same([r.screens_unknown, r.cars_linked], [1, 3], 'a screen that has not said which car it is on is counted apart')
  await x.raw(late, 'unpair')
}

// ---- 3. the allow list gives, suspends and restores ----------------------------------------------------------------------------------------------------
{
  const add = (p) => as(mod, 'admin_installer_activation_add', { p_email: p.email })
  const revoke = (p, on) => as(mod, 'admin_installer_activation_set_revoked', { p_user: p.u, p_revoked: on })
  const limits = async (p, max) => (await as(mod, 'admin_installer_activation_set_limits', { p_user: p.u, p_max_cars: max, p_validity_days: 14, p_daily_limit: 10 }))?.raised ?? 'ok'
  const max = async (p) => (await one('select max_cars m from public.installer_activation_accounts where user_id = $1', [p.u])).m
  const p = await x.person(); await add(p)
  const id = (await one('select id from public.licenses where holder = $1', [p.u])).id
  same([await x.of(p), await lastEvent(id)], [['free'], ['granted', 'moderator', mod.u]], 'an account that is added gets its license; the event says who gave it')
  same([await act('grant', { p_user: p.u }), await x.of(p), await max(p)], ['ok', ['free', 'free'], 2], '«Dar una licencia»: one more, and the maximum with it')
  const steps = []; for (const n of [4, 1, 3, 5]) steps.push(await limits(p, n), (await x.of(p)).length)
  same(steps, ['ok', 4, 'ok', 4, 'ok', 4, 'ok', 5], 'raising the maximum gives up to it; lowering takes none, and raising it again gives none twice')

  const buyer = await x.car(); await add(buyer.p); same(await x.of(buyer.p), ['in_use'], 'somebody who already holds one gets no second one by being added')

  const c = await x.car(); await add(c.p); await act('grant', { p_user: c.p.u }); const spare = (await one(`select id from public.licenses where holder = $1 and state = 'free'`, [c.p.u])).id
  await suspend(spare)
  await revoke(c.p, true); same([await x.of(c.p), await lastEvent(c.id), await call(c.s)], [['free z', 'in_use z'], ['suspended', 'moderator', mod.u], 'none suspended'], 'taken off the list: its licenses are suspended; the car is not renewed and gets no notice')
  same([await act('grant', { p_user: c.p.u }), await limits(c.p, 9), await suspend(c.id, false)], [REVOKED, REVOKED, 'la cuenta está suspendida: restablecé la cuenta y vuelven sus licencias'], 'meanwhile it gets none, and none is lifted alone')
  await revoke(c.p, true); await revoke(c.p, false); same([await x.of(c.p), await lastEvent(c.id), await call(c.s)], [['free z', 'in_use'], ['restored', 'moderator', mod.u], 'active'], 'back on the list: they return as they were, not the one that was suspended apart')
  await revoke(c.p, false); same(await x.of(c.p), ['free z', 'in_use'], 'twice: the same')

  const sold = await x.car(); await add(sold.p); await call(sold.s, { choice: 'leave' }); const b = await x.person(), s = await link(b, sold.h)
  await revoke(sold.p, true); same([await st(sold.id), await call(s)], [['in_use', b.u], 'active'], 'the license that a buyer received is not touched')
}

// ---- 4. what the account reads ----------------------------------------------------------------------------------------------------------------------------
{
  const c = await x.car(), mine = (p) => as(p, 'my_licenses')
  await x.grant(c.p)
  same(await mine(c.p), { items: [{ car: 'mine', state: 'in_use', suspended: false }, { state: 'free', suspended: false }], licenses: true }, 'its licenses: in use on its car, and free')
  await call(c.s, { choice: 'take' }); same((await mine(c.p)).items[0], { state: 'leaving', frees_on: dayText(31), suspended: false }, 'leaving: the first day it is free')
  await x.pass(31); same((await mine(c.p)).items.map((i) => i.state), ['free', 'free'], 'and on that day it is')
  await suspend(c.id); same((await mine(c.p)).items.filter((i) => i.suspended).length, 1, 'a suspended one says so')
  const d = await x.car(), mate = await x.person(); await x.join(mate, d.p, 'control'); await x.join(d.p, await x.person())
  same([(await mine(d.p)).items, (await mine(mate)).items], [[{ car: 'other', state: 'in_use', suspended: false }], []], 'on the car of a family it left: that much, and nothing for the others')
  await q('update public.licenses set vehicle_id = null where id = $1', [d.id]); same((await mine(d.p)).items[0].car, 'unlinked', 'installed and not linked yet')
  const text = JSON.stringify([await mine(d.p), await mine(mate)])
  same([mate.u, d.p.u, d.id, d.h.toString('hex'), String((await row(d.id)).tag)].filter((t) => text.includes(t)), [], 'no id, no tag, no car code')
  const e = await x.car(), other = await x.person(); await link(other, e.h)
  same([(await mine(e.p)).items, (await mine(other)).items], [[{ car: 'mine', state: 'in_use', suspended: false }], []], 'another account asks for the car: neither reads anything of the other')
}

// ---- 5. suspend, lift, «Desactivar ahora», in every state ---------------------------------------------------------------------------------------------------
const make = async (state) => {
  const c = await x.car()
  if (state === 'free') { await call(c.s, { choice: 'take' }); await call(c.s, { ack: c.s.nonce }) }
  if (state === 'leaving') await as(c.p, 'revoke_car_device', { p_device_id: c.s.id })
  if (state === 'waiting') await call(c.s, { choice: 'leave' })
  await told(c.p)
  if ((await st(c.id))[0] !== state) throw new Error('make ' + state)
  return c
}
for (const state of ['free', 'in_use', 'leaving', 'waiting']) {
  const c = await make(state), before = await st(c.id), reachable = state === 'in_use' || state === 'leaving'
  same(await act('deactivate', { p_license: c.id }), 'primero hay que suspender la licencia', `${state}: «Desactivar ahora» needs the suspension`)
  same([await suspend(c.id), await st(c.id), (await row(c.id)).suspended_at !== null, (await row(c.id)).deactivate_at, await lastEvent(c.id)], ['ok', before, true, null, ['suspended', 'moderator', mod.u]], `${state}: suspended where it is, and nothing more`)
  const n = (await x.events(c.id)).length; same([await suspend(c.id), (await x.events(c.id)).length], ['ok', n], `${state}: twice, once`)
  same(await act('deactivate', { p_license: c.id }), reachable ? 'ok' : 'no hay ninguna pantalla conectada con esa licencia a la que avisarle', `${state}: «Desactivar ahora»${reachable ? '' : ': no screen to tell'}`)
  if (reachable) same([await call(c.s), await lastEvent(c.id), await st(c.id)], ['deactivated 3', ['deactivated', 'moderator', mod.u], before], `${state}: the car gets the signed notice, withdrawn by a moderator`)
  same([await suspend(c.id, false), await st(c.id), (await row(c.id)).suspended_at, (await row(c.id)).deactivate_at, await lastEvent(c.id)], ['ok', before, null, null, ['restored', 'moderator', mod.u]], `${state}: lifted, as it was`)
  if (state === 'in_use') same(await call(c.s), 'active', 'and the car renews')
  same(await told(c.p), [], `${state}: no notice of the site`)
}

// ---- 6. back to its account ------------------------------------------------------------------------------------------------------------------------------------
const giveBack = (id) => act('return', { p_license: id })
{
  for (const state of ['free', 'leaving', 'waiting']) { const c = await make(state), was = JSON.stringify(await row(c.id)); same([await giveBack(c.id), JSON.stringify(await row(c.id)) === was], [NO_CAR, true], `${state}: nothing to return`) }
  // the holder left the family that has the car
  let c = await x.car(); const mate = await x.person(); await x.join(mate, c.p, 'control'); await x.join(c.p, await x.person()); await told(c.p)
  same([await review(c.id), (await item(c.id)).can_return], [['holder_left'], true], 'its holder left the family: listed')
  same([await giveBack(c.id), await st(c.id), await lastEvent(c.id), await told(c.p)], ['ok', ['leaving', c.p.u], ['taken', 'moderator', mod.u], ['license_returned']], 'returned: it is leaving the car, and its holder is told')
  same([(await as(c.p, 'my_license_notice', { p_license: c.id })).state, await call(c.s), await call(c.s, { ack: c.s.nonce }), await st(c.id)], ['returned', 'deactivated 1', 'none no_license', ['free', c.p.u]], 'the car gets the notice, confirms, and it is free')
  same(await giveBack(c.id), NO_CAR, 'twice: nothing')
  // the family's own license goes on the car afterwards
  c = await x.car(); const two = await x.person(); await x.join(two, c.p, 'control'); const s2 = await link(two, c.h); await x.join(c.p, await x.person()); const own = await x.grant(two)
  await giveBack(c.id); same([await call(s2), await call(s2, { ack: s2.nonce }), await st(own)], ['deactivated 1', 'active', ['in_use', two.u]], 'and the one who has the car linked uses a license of theirs at its next calls')
  // no screen of the family reports the car
  c = await x.car(); await q('alter table public.car_devices disable trigger license_screen_unlinked'); await as(c.p, 'revoke_car_device', { p_device_id: c.s.id }); await q('alter table public.car_devices enable trigger license_screen_unlinked'); await told(c.p)
  same([(await st(c.id))[0], await review(c.id)], ['in_use', ['not_reported']], 'in use on a car that no screen of its family reports: listed')
  same([await giveBack(c.id), await st(c.id), await call(c.s)], ['ok', ['leaving', c.p.u], 'deactivated 1'], 'and returned')
  c = await x.car(); await suspend(c.id); same([await giveBack(c.id), await st(c.id), (await row(c.id)).suspended_at !== null, await told(c.p)], ['ok', ['leaving', c.p.u], true, []], 'a suspended one leaves the car and stays suspended')
}

// ---- 7. another account has the car ------------------------------------------------------------------------------------------------------------------------------
const give = (id, p) => act('give', { p_license: id, p_account: p.u })
const claimed = async (own = false) => { const c = await x.car(), b = await x.person(), mine = own ? await x.grant(b) : null, n = await link(b, c.h); await told(c.p); return { ...c, b, mine, n } }
{
  const GONE = 'esa cuenta ya no tiene el auto conectado'
  let c = await claimed(), i = await item(c.id)
  same([i.review, i.other.email, i.can_give, Math.round((Date.parse(i.claim_until) - Date.now()) / 86400000)], [['claim'], c.b.email, true, 7], 'asked: who asks, and until when')
  same([await give(c.id, await x.person()), await give(c.id, c.p)], [GONE, GONE], 'it goes only to an account that has the car')
  same([await give(c.id, c.b), await st(c.id), await lastEvent(c.id), await told(c.p), await call(c.n), await call(c.s)], ['ok', ['in_use', c.b.u], ['claim_left', 'moderator', mod.u], ['license_left'], 'active', 'none held'], 'settled for the other account: its car renews, and who had it is told')
  same([await review(c.id), await give(c.id, c.b)], [['other_account'], GONE], 'while the old screen is still linked it is listed; twice: nothing')
  same([await give(c.id, c.p), await st(c.id), await call(c.s)], ['ok', ['in_use', c.p.u], 'active'], 'and it can be put right: back to the first one')

  c = await claimed(true); same([await giveBack(c.id), await st(c.id), await lastEvent(c.id), await call(c.n), await st(c.mine)], ['ok', ['leaving', c.p.u], ['claim_taken', 'moderator', mod.u], 'active', ['in_use', c.b.u]], 'settled for the holder: it comes back, and the other account uses its own')

  c = await claimed(); await as(c.p, 'answer_license_claim', { p_license: c.id, p_answer: 'not_me' }); i = await item(c.id)
  same([i.review, i.other.email, i.can_give, i.events[0].kind, i.events[0].email], [['refused'], c.b.email, true, 'claim_refused', c.p.email], '«No fui yo»: listed, with who asked')
  same([await give(c.id, c.b), (await row(c.id)).claim_refused, await call(c.n)], ['ok', null, 'active'], 'and a moderator may give it all the same')
  c = await claimed(); await as(c.p, 'answer_license_claim', { p_license: c.id, p_answer: 'not_me' }); await as(c.b, 'revoke_car_device', { p_device_id: c.n.id }); i = await item(c.id)
  same([i.review, i.can_give, await give(c.id, c.b)], [['refused'], false, GONE], 'it stays listed when that account disconnects, with nothing to give')

  // nobody answers
  c = await claimed(); await x.pass(8); same([await review(c.id), (await item(c.id)).can_give], [['unanswered'], true], 'nobody answered, and the other account has no license: listed')
  same([await give(c.id, c.b), await st(c.id), await call(c.n)], ['ok', ['in_use', c.b.u], 'active'], 'given: the buyer waits no more')
  c = await claimed(); await x.pass(8); same([await giveBack(c.id), await call(c.s)], ['ok', 'deactivated 1'], 'or returned for good: the old screen gets the notice and does not take it back')
  c = await claimed(true); await x.pass(8); same([await call(c.n), await review(c.id)], ['active', []], 'the other account used its own: nothing to settle')
  same([await call(c.s), await review(c.id), (await item(c.id)).can_give, await give(c.id, c.b)], ['none held', ['conflict'], false, 'ese auto ya tiene otra licencia'], 'and then the old screen comes back: listed')
  same([await giveBack(c.id), await review(c.id), await call(c.s)], ['ok', [], 'deactivated 1'], 'returned for good: settled')

  // the holder is suspended: nobody is asked, and the buyer waits
  c = await x.car(); await suspend(c.id); const b = await x.person(), n = await link(b, c.h)
  same([await call(n), await review(c.id), (await item(c.id)).other.email], ['none held', ['other_account'], b.email], 'the holder is suspended and another account has the car: listed')
  same([await give(c.id, b), await st(c.id), (await row(c.id)).suspended_at, (await x.events(c.id)).slice(-2).map((e) => e.kind), await call(n)], ['ok', ['in_use', b.u], null, ['restored', 'claim_left'], 'active'], 'given: the suspension does not go with it')
  for (const state of ['free', 'leaving', 'waiting']) same(await give((await make(state)).id, b), NO_CAR, `${state}: not given`)
}

// ---- 8. waiting on the car again ------------------------------------------------------------------------------------------------------------------------------------
const back = (id) => act('move_back', { p_license: id })
{
  const NEVER = 'esa licencia no estaba esperando en un auto antes de esta cuenta'
  for (const state of ['free', 'in_use', 'leaving', 'waiting']) same(await back((await make(state)).id), NEVER, `${state}, never received: refused`)
  let c = await make('waiting'); const wrong = await x.person(), s = await link(wrong, c.h)
  same([(await st(c.id))[1] === wrong.u, (await item(c.id)).can_move_back], [true, true], 'received by an account that links the car')
  await suspend(c.id)
  same([await back(c.id), await st(c.id), (await row(c.id)).suspended_at, await lastEvent(c.id), await told(wrong)], ['ok', ['waiting', null], null, ['moved_back', 'moderator', mod.u], ['license_left']], 'moved back: it waits on the car again, not suspended')
  same([await call(s), await call(s), (await st(c.id))[0], await back(c.id)], ['waiting', 'waiting', 'waiting', NEVER], 'the calls of that screen do not take it again')
  const b = await x.person(), n = await link(b, c.h); same([await st(c.id), await call(n)], [['in_use', b.u], 'active'], 'the next account that links the car has it')

  /** Received by a new account, which takes it along; confirmed or not. */
  const taken = async (confirmed) => { const k = await make('waiting'), w = await x.person(), z = await link(w, k.h); await call(z); await call(z, { choice: 'take' }); if (confirmed) await call(z, { ack: z.nonce }); return { ...k, w } }
  c = await taken(false); same([(await st(c.id))[0], await back(c.id), await st(c.id), (await row(c.id)).expiry_day], ['leaving', 'ok', ['waiting', null], TODAY + 30], 'taken along from it: also back')
  c = await taken(true); same([(await st(c.id))[0], await back(c.id), Buffer.compare((await row(c.id)).car_hash, c.h)], ['free', 'ok', 0], 'free since: also back')
  c = await taken(true); await link(c.w, hash()); same([await back(c.id), (await item(c.id)).can_move_back], [NEVER, false], 'on another car by now: not moved')
  c = await taken(false); const o = await x.person(); await x.grant(o); await link(o, c.h)
  same([await back(c.id), (await item(c.id)).can_move_back], ['ese auto ya tiene otra licencia', false], 'the car has another one')
}

// ---- 9. not renewed, many moves, and the shape of the list ---------------------------------------------------------------------------------------------------------------
{
  const p = await x.person(); await x.grant(p); const s = await link(p, hash()), id = (await one('select id from public.licenses where holder = $1', [p.u])).id
  const disconnect = async () => as(p, 'revoke_car_device', { p_device_id: (await one('select id from public.car_devices where vehicle_id = $1 and revoked_at is null', [await x.family(p)])).id })
  same(await review(id), [], 'linked today and not renewed yet: not listed'); await q(`update public.licenses set updated_at = now() - interval '4 days' where id = $1`, [id])
  same(await review(id), ['not_renewed'], 'some days later: listed'); await q('update public.license_settings set calls_on = false'); same(await review(id), [], 'not while the cars do not renew'); await q('update public.license_settings set calls_on = true')
  await call(s); same(await review(id), [], 'renewed: not any more'); await x.pass(31); same(await review(id), ['not_renewed'], 'its last code ended: listed again'); await call(s)
  for (let i = 0; i < 4; i++) { await disconnect(); await q('update public.licenses set expiry_day = expiry_day - 40, issue_day = issue_day - 40 where id = $1', [id]); await link(p, hash()) }
  const four = (await review(id)).includes('many_moves'); await disconnect(); same([four, await review(id)], [false, ['many_moves']], 'more than four moves in 30 days: listed')
  const r = await list(), ids = r.items.map((i) => i.id)
  same([ids.length, ids], [(await one('select count(*)::int n from public.licenses')).n, [...ids].sort()], 'every license, in a fixed order')
  same([...new Set(r.items.flatMap((i) => Object.keys(i.holder ?? i.other ?? {})))].sort(), ['email', 'listed', 'name', 'revoked', 'user_id'], 'of a person: what the list of accounts shows today')
  same([Object.keys(r.items[0]).filter((k) => ['tag', 'vehicle_id', 'code_ref'].includes(k)), r.items.every((i) => i.events.length <= 10)], [[], true], 'no family, tag or code')
}

// ---- 10. deleting the account: what was said, and what happens ---------------------------------------------------------------------------------------------------------------
{
  const said = (p) => as(p, 'my_licenses_on_delete')
  const gone = (p) => q('delete from auth.users where id = $1', [p.u])
  let c = await x.car(); same(await said(c.p), { stays: 1, licenses: true }, 'alone: it stays on the car'); await gone(c.p); same(await st(c.id), ['waiting', null], 'and so it is')
  c = await x.car(); const boss = await x.person(); await x.join(c.p, boss, 'control'); const id2 = await x.grant(c.p), s = await link(c.p, hash())
  same([(await st(id2))[0], await said(c.p)], ['in_use', { ends: 1, family: 1, licenses: true }], 'in somebody else’s family: to its administrator; the one of the car it had before is being freed'); await gone(c.p)
  same([await st(id2), await call(s), await st(c.id)], [['in_use', boss.u], 'active', ['leaving', null]], 'and so it is: the car goes on')
  c = await make('free'); await x.grant(c.p); same(await said(c.p), { deleted: 2, licenses: true }, 'free: deleted'); await gone(c.p); same(await st(c.id), null, 'and so it is')
  c = await x.car(); await suspend(c.id); same(await said(c.p), { licenses: true, withdrawn: 1 }, 'suspended on a car: withdrawn'); await gone(c.p); same(await st(c.id), null, 'and so it is')
  c = await claimed(); await x.pass(8); same(await said(c.p), { ends: 1, licenses: true }, 'nobody answered: it is leaving'); await gone(c.p); same(await st(c.id), ['leaving', null], 'and so it is')
  c = await x.car(); await q('update public.licenses set vehicle_id = null where id = $1', [c.id]); same(await said(c.p), { stays: 1, licenses: true }, 'installed, not linked: it stays on the car'); await gone(c.p); same((await st(c.id))[0], 'waiting', 'and so it is')
  same(await said(await x.person()), { licenses: true }, 'none: nothing to say')
}

// ---- 11. who may ----------------------------------------------------------------------------------------------------------------------------------------------------------------------
{
  const c = await x.car(), before = JSON.stringify(await row(c.id)), u = crypto.randomUUID()
  const CALLS = [['list', {}], ['grant', { p_user: c.p.u }], ['grant', { p_user: c.p.u, p_car: c.h.toString('hex') }], ['suspend', { p_license: c.id, p_on: true }], ['deactivate', { p_license: c.id }],
    ['return', { p_license: c.id }], ['give', { p_license: c.id, p_account: c.p.u }], ['move_back', { p_license: c.id }]]
  for (const [fn, args] of CALLS) {
    same([(await as(c.p, `admin_license_${fn}`, args)).raised, /permission denied/.test((await as(null, `admin_license_${fn}`, args)).raised)], ['No autorizado.', true], `admin_license_${fn}: refused to its own holder, and to nobody signed in`)
  }
  for (const [fn, args] of [['add', { p_email: c.p.email }], ['set_revoked', { p_user: c.p.u, p_revoked: true }], ['set_limits', { p_user: c.p.u, p_max_cars: 5, p_validity_days: 14, p_daily_limit: 10 }]]) {
    same((await as(c.p, `admin_installer_activation_${fn}`, args)).raised, 'No autorizado.', `admin_installer_activation_${fn}: refused`)
  }
  same([JSON.stringify(await row(c.id)) === before, await x.of(c.p)], [true, ['in_use']], 'and nothing moved')
  same([...new Set([await suspend(u), await act('deactivate', { p_license: u }), await giveBack(u), await give(u, c.p), await back(u)])], ['esa licencia ya no existe'], 'a license that is gone')
  same(await act('suspend', { p_license: c.id, p_on: null }), 'falta decir si se suspende o se levanta', 'and an answer that is none')
  const INSIDE = ['license_deletion_fate', 'license_give_new', 'license_moderate', 'license_other_vehicle', 'license_person', 'license_place', 'license_received_on', 'license_set_suspended']
  const SITE = ['admin_license_deactivate', 'admin_license_give', 'admin_license_grant', 'admin_license_list', 'admin_license_move_back', 'admin_license_return', 'admin_license_suspend', 'my_licenses', 'my_licenses_on_delete']
  const ours = await q(`select p.proname n, p.proconfig c, p.prosecdef d, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('service_role', p.oid, 'execute') s
    from pg_proc p where p.proname = any($1) order by p.proname collate "C"`, [[...INSIDE, ...SITE]])
  same([ours.length, ours.filter((f) => f.a || !f.d || !f.c?.includes('search_path=public')).map((f) => f.n), ours.filter((f) => f.u).map((f) => f.n), ours.filter((f) => INSIDE.includes(f.n) && f.s)], [17, [], SITE, []], 'privileges: nobody without an account, and the helpers nobody at all')
}

console.log(process.exitCode ? 'SOME CHECKS FAILED' : `all checks passed (${count})`)
await x.db.close()
