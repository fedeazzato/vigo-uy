// Runs EVERY migration (the seed 0034 aside: it names a real account) in an in-memory Postgres (PGlite) and checks 0150 (a new PIN is confirmed on
// the phone, issue #272, specs/car-pin-confirm.md) with the real car-device handler in front of it: signed requests with throwaway keys, the
// answers verified with the public half. Who may answer and what each account is told; one answer; a request that ended, was replaced, or whose
// screen was unlinked; an answer for another screen or request; replay, clock and limits; what is kept and for how long; when the car was last
// seen; privileges; and all of it again on a database without the licenses (0145 to 0149), and with both switches on.
// Nothing is applied to any real project. A manual check, not part of "npm test":
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist> node scripts/db-checks/car_pin_confirm.mjs)
//   node scripts/db-checks/car_pin_confirm.mjs        (Node 24 or later: it imports the function's .ts files)
//   EXTRA=<a .sql file> also applies a migration that is not in the folder yet, in the order of its number.
// Exit code 1 when any check fails.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { handleCarDevice, SIGNATURE_HEADER, SIGNING_PREFIX } from '../../supabase/functions/_shared/carDevice.ts'
import { pinScreen } from '../../supabase/functions/_shared/carPin.ts'
import { base32Decode } from '../../supabase/functions/_shared/installerActivation.ts'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const DIR = fileURLToPath(new URL('../../supabase/migrations/', import.meta.url))
const files = [...fs.readdirSync(DIR).map((f) => path.join(DIR, f)), ...(process.env.EXTRA ? [process.env.EXTRA] : [])]
  .filter((f) => /^\d{4}_.*\.sql$/.test(path.basename(f)) && !path.basename(f).startsWith('0034_')).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))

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
const TODAY = Math.floor(Date.now() / 86400000)

/** What the screen makes of an answer to its request, by the rules of the spec. */
async function read(text, device, nonce) {
  const b = Buffer.from(base32Decode(text.replace(/-/g, ''))), p = b.subarray(0, 31)
  if (!(await crypto.subtle.verify(SIG, server.publicKey, b.subarray(31), Buffer.concat([Buffer.from('vigo-activation-v1/pin'), Buffer.from([0]), p])))) return 'tampered'
  if (!p.subarray(3, 13).equals(Buffer.from(await pinScreen(device)))) return 'other_screen'
  if (p.subarray(15).toString('base64') !== nonce) return 'nonce'
  if (p.readUInt16BE(13) !== TODAY) return 'day'
  return { 1: 'accepted', 2: 'refused' }[p[2]]
}

async function open(skip = () => false) {
  const db = new PGlite({ extensions: { unaccent, pgcrypto } })
  await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;`)
  for (const f of files) if (!skip(path.basename(f))) await db.exec(fs.readFileSync(f, 'utf8'))
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const perCar = (await one(`select count(*)::int n from information_schema.columns where table_name = 'car_devices' and column_name = 'car_id'`)).n > 0   // 0144
  let last = Date.now() - 200000
  const x = {
    db, q, one,
    rpc: async (fn, args = {}) => {
      try { return { data: (await one(`select public.${fn}(${Object.keys(args).map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, Object.values(args))).r, error: null } } catch (e) { return { data: null, error: e.message } }
    },
    as: (p) => db.exec(`select set_config('request.uid', '${p?.u ?? ''}', false)`),
    person: async (name) => {
      const u = (await one('insert into auth.users(email) values ($1) returning id', [`${name}-${crypto.randomUUID().slice(0, 8)}@example.invalid`])).id
      return { u, v: (await one('select vehicle_id v from public.vehicle_members where user_id = $1', [u])).v }
    },
    join: async (p, v, role) => { await q('update public.vehicle_members set vehicle_id = $1, car_role = $2 where user_id = $3', [v, role, p.u]); p.v = v },
    screen: async (p, name = 'Vigo') => {
      const k = await crypto.subtle.generateKey(EC, false, ['sign', 'verify']), h = crypto.randomBytes(10)
      const cols = { vehicle_id: p.v, public_key: b64(await crypto.subtle.exportKey('spki', k.publicKey)), name, act_car_hash: h, created_by: p.u, reported_model: 'E2+', reported_color: 'Blanco' }
      if (perCar) cols.car_id = (await one('insert into public.cars(vehicle_id, car_hash) values ($1,$2) returning id', [p.v, h])).id
      const names = Object.keys(cols)
      return { id: (await one(`insert into public.car_devices(${names}) values (${names.map((_, i) => '$' + (i + 1))}) returning id`, Object.values(cols))).id, key: k.privateKey }
    },
    /** A signed call through the handler. */
    call: async (s, action, extra = {}, { ts, key = { keyId: 5, privateKey: server.privateKey } } = {}) => {
      last = Math.max(last + 1, Date.now() - 200000)
      const body = JSON.stringify({ v: 1, action, device_id: s.id, ts: ts ?? last, ...extra })
      const signature = b64(await crypto.subtle.sign(SIG, s.key, Buffer.from(SIGNING_PREFIX + body)))
      const res = await handleCarDevice(new Request('https://example.test/car-device', { method: 'POST', headers: { [SIGNATURE_HEADER]: signature }, body }), { rpc: x.rpc, now: () => Date.now(), log: () => undefined, license: key })
      return { ...(await res.json()), ts: ts ?? last }
    },
    /** A new request: its code and its nonce. */
    ask: async (s, nonce = b64(crypto.randomBytes(16))) => { const r = await x.call(s, 'pin_request', { nonce }); return { code: r.code, nonce, expires_in: r.expires_in, error: r.error } },
    /** What the screen learns, in a word. */
    poll: async (s, nonce) => { const r = await x.call(s, 'pin_poll', { nonce }); return r.error ?? (r.answer ? await read(r.answer, s.id, nonce) : r.state) },
    page: async (p, code) => { await x.as(p); const r = await x.rpc('my_pin_request', { p_code: code }); await x.as(null); return r.error ?? r.data },
    answer: async (p, code, yes) => { await x.as(p); const r = await x.rpc('answer_pin_request', { p_code: code, p_accept: yes }); await x.as(null); return r.error ?? (r.data.ok ? 'ok' : r.data.error) },
    /** So many seconds pass for the request of a screen. */
    pass: (s, seconds) => q(`update public.car_pin_requests set expires_at = expires_at - make_interval(secs => $2), window_at = window_at - make_interval(secs => $2), last_ts = last_ts - $2 * 1000 where device_id = $1`, [s.id, seconds]),
    row: (s) => one('select * from public.car_pin_requests where device_id = $1', [s.id]),
  }
  return x
}

async function family(x) {
  const [admin, control, view, stranger] = [await x.person('admin'), await x.person('control'), await x.person('view'), await x.person('stranger')]
  await x.join(control, admin.v, 'control')
  await x.join(view, admin.v, 'view')
  return { admin, control, view, stranger }
}

const all = [['every migration', () => false], ['without the licenses', (f) => /^014[5-9]_/.test(f)]]
for (const [name, skip] of all) {
  console.log(`-- ${name}`)
  const x = await open(skip), f = await family(x), s = await x.screen(f.admin, 'Auto de prueba')
  const seen = () => x.one('select last_seen_at, last_request_ts, window_count, poll_window_count from public.car_devices where id = $1', [s.id])
  const before = await seen()

  // the whole way, for each person who may
  for (const [who, p] of [['the administrator', f.admin], ['a member with control', f.control]]) {
    const r = await x.ask(s)
    same([r.expires_in, /^[0-9a-f]{32}$/.test(r.code), await x.poll(s, r.nonce)], [600, true, 'pending'], `${who}: a request, and nobody answered`)
    const page = await x.page(p, r.code)
    same([page.state, page.name, page.model, page.color, page.expires_in > 590 && page.expires_in <= 600, Object.keys(page).length], ['open', 'Auto de prueba', 'E2+', 'Blanco', true, 5], `${who}: the page names the car`)
    same(await x.poll(s, r.nonce), 'pending', `${who}: reading the page answers nothing`)
    same([await x.answer(p, r.code, true), await x.poll(s, r.nonce), await x.poll(s, r.nonce)], ['ok', 'accepted', 'accepted'], `${who}: accepts, and the screen may collect it again`)
    same([await x.answer(p, r.code, false), await x.answer(p, r.code, true), await x.poll(s, r.nonce), await x.page(p, r.code)], ['gone', 'gone', 'accepted', { state: 'gone' }], `${who}: one answer`)
  }
  let r = await x.ask(s)
  same([await x.answer(f.admin, r.code, false), await x.poll(s, r.nonce), await x.answer(f.admin, r.code, true), await x.poll(s, r.nonce)], ['ok', 'refused', 'gone', 'refused'], '«No fui yo» ends the request')

  // who may not
  r = await x.ask(s)
  for (const [who, p] of [['a member who only sees', f.view], ['another family', f.stranger]])
    same([await x.page(p, r.code), await x.answer(p, r.code, true), await x.answer(p, r.code, false)], [{ state: 'not_yours' }, 'not_yours', 'not_yours'], `${who}: told so, and nothing about the car`)
  same([await x.page(null, r.code), await x.answer(null, r.code, true)], ['No autorizado.', 'No autorizado.'], 'nobody signed in')
  same([await x.answer(f.admin, r.code, null), await x.poll(s, r.nonce)], ['Falta la respuesta.', 'pending'], 'none of them answered')
  await x.q("update public.vehicle_members set car_role = 'view' where user_id = $1", [f.control.u])
  same(await x.answer(f.control, r.code, true), 'not_yours', 'control taken away while the page is open')
  // who created the family and is not in it any more
  const left = await x.person('left'), heir = await x.person('heir'); const old = left.v
  await x.join(heir, old, 'control'); const s4 = await x.screen(heir); await x.join(left, f.stranger.v, 'view'); const o = await x.ask(s4)
  same([await x.answer(left, o.code, true), await x.answer(heir, o.code, true)], ['not_yours', 'ok'], 'who created the family and left it: no; who is in it with control: yes')
  same([await x.page(f.admin, 'x'), await x.page(f.admin, null), await x.answer(f.admin, '0'.repeat(32), true)], [{ state: 'gone' }, { state: 'gone' }, 'gone'], 'a code that does not exist')

  // it ends
  await x.pass(s, 599); same([(await x.page(f.admin, r.code)).state, await x.poll(s, r.nonce)], ['open', 'pending'], 'still open in its last second')
  await x.pass(s, 2); same([await x.poll(s, r.nonce), await x.page(f.admin, r.code), await x.answer(f.admin, r.code, true), await x.poll(s, r.nonce)], ['expired', { state: 'gone' }, 'gone', 'expired'], 'ended: nobody can answer it')
  r = await x.ask(s); await x.pass(s, 595); await x.answer(f.admin, r.code, true); await x.pass(s, 170)
  same(await x.poll(s, r.nonce), 'accepted', 'accepted at the last moment: 3 minutes to collect it')
  await x.pass(s, 15); same(await x.poll(s, r.nonce), 'expired', 'an answer ends too')

  // one at a time, and each for its own screen
  const first = await x.ask(s), second = await x.ask(s)
  same([await x.poll(s, first.nonce), await x.page(f.admin, first.code), await x.answer(f.admin, first.code, true), await x.poll(s, second.nonce)], ['no_request', { state: 'gone' }, 'gone', 'pending'], 'a new request takes the place of the earlier one')
  await x.answer(f.admin, second.code, true)
  const third = await x.ask(s)
  same([await x.poll(s, second.nonce), await x.poll(s, third.nonce)], ['no_request', 'pending'], 'an acceptance is not carried over to the next request')
  same((await x.ask(s, third.nonce)).error, 'bad_request', 'a nonce is not used twice in a row')
  const s2 = await x.screen(f.admin, 'Otra pantalla'), other = await x.ask(s2)
  await x.answer(f.admin, other.code, true)
  same([await x.poll(s2, other.nonce), await x.poll(s, other.nonce), await x.poll(s, third.nonce)], ['accepted', 'no_request', 'pending'], 'two screens of one family: each its own request')
  const signed = (await x.call(s2, 'pin_poll', { nonce: other.nonce })).answer
  same([await read(signed, s.id, other.nonce), await read(signed, s2.id, third.nonce)], ['other_screen', 'nonce'], 'an answer is good for no other screen and no other request')

  // the guard
  const late = await x.call(s, 'pin_request', { nonce: b64(crypto.randomBytes(16)) })
  same((await x.call(s, 'pin_poll', { nonce: third.nonce }, { ts: late.ts })).error, 'replay', 'the same time twice')
  same((await x.call(s, 'pin_request', { nonce: third.nonce }, { ts: Date.now() - 301000 })).error, 'clock', 'a clock that is off')
  same((await x.call({ ...s, key: s2.key }, 'pin_request', { nonce: third.nonce })).error, 'bad_signature', 'the key of another screen')
  await x.q('update public.car_pin_requests set requests = 30, polls = 1200 where device_id = $1', [s.id])
  const kept = await x.row(s)
  same([(await x.ask(s)).error, await x.poll(s, third.nonce), JSON.stringify(await x.row(s)) === JSON.stringify(kept)], ['rate_limited', 'rate_limited', true], 'too many calls in an hour: nothing changes')
  await x.pass(s, 3601); r = await x.ask(s)
  same([r.expires_in, (await x.row(s)).requests], [600, 1], 'an hour later they are counted again')

  // the screen is unlinked meanwhile
  await x.as(f.admin); await x.q('select public.revoke_car_device($1)', [s.id]); await x.as(null)
  same([await x.page(f.admin, r.code), await x.answer(f.admin, r.code, true), await x.poll(s, r.nonce), (await x.ask(s)).error], [{ state: 'gone' }, 'gone', 'revoked', 'revoked'], 'unlinked with the code on the screen')
  const s3 = await x.screen(f.admin); r = await x.ask(s3); await x.answer(f.admin, r.code, true)
  await x.as(f.admin); await x.q('select public.revoke_car_device($1)', [s3.id]); await x.as(null)
  same(await x.poll(s3, r.nonce), 'revoked', 'accepted, then unlinked: the screen gets no answer')

  // what is kept
  same(await seen(), before, 'when the car was last seen, and the guard of the other actions, did not move')
  const text = JSON.stringify(await x.q('select * from public.car_pin_requests')) + JSON.stringify(await x.q('select * from public.notifications'))
  same([text.includes(r.code), text.includes(f.admin.u)], [false, false], 'neither a code nor who answered is kept, and nobody is notified')
  await x.pass(s, 3700); await x.pass(s3, 3700); await x.ask(s2)
  same((await x.q('select device_id from public.car_pin_requests')).map((d) => d.device_id).sort(), [s2.id, s4.id].sort(), 'a request is deleted after an hour, by the call of another screen')
  await x.q('delete from public.car_devices where id = $1', [s2.id])
  same(await x.row(s2), undefined, 'and with its screen')

  // privileges
  const priv = await x.q(`select r.rolname, p.proname from pg_proc p cross join (values ('anon'), ('authenticated'), ('service_role')) r(rolname)
                           where p.proname in ('car_pin_guard', 'car_pin_request', 'car_pin_poll', 'car_pin_may_answer', 'my_pin_request', 'answer_pin_request')
                             and r.rolname <> 'service_role' and has_function_privilege(r.rolname, p.oid, 'execute') order by 1, 2`)
  same(priv.map((p) => `${p.rolname} ${p.proname}`), ['authenticated answer_pin_request', 'authenticated my_pin_request'], 'a signed-in person has the two functions of the page, anon none')
  same((await x.one(`select has_table_privilege('authenticated', 'public.car_pin_requests', 'select, insert, update, delete') or has_table_privilege('anon', 'public.car_pin_requests', 'select, insert, update, delete') p`)).p, false, 'no client reads or writes the table')

  if (name === 'every migration') {
    same(await x.one('select codes_on, calls_on from public.license_settings'), { codes_on: false, calls_on: false }, 'all of this ran with both switches off')
    await x.q('update public.license_settings set codes_on = true, calls_on = true')
    const p = await x.person('on'), n = await x.screen(p); r = await x.ask(n); await x.answer(p, r.code, true)
    same(await x.poll(n, r.nonce), 'accepted', 'the same with both switches on')
  }
  // the signing key is not there: no code is shown
  const k = await x.person('k'), n = await x.screen(k)
  same([(await x.call(n, 'pin_request', { nonce: b64(crypto.randomBytes(16)) }, { key: null })).error, await x.row(n)], ['server', undefined], 'without the signing key: an error, and nothing is written')
  await x.db.close()
}

// the function deployed before the migration
const x = await open((f) => f.startsWith('0150_')), p = await x.person('p'), s = await x.screen(p)
same([(await x.ask(s)).error, await x.poll(s, b64(crypto.randomBytes(16))), await x.page(p, 'x')], ['server', 'server', 'function public.my_pin_request(p_code => unknown) does not exist'], 'before the migration: an error for the car and for the page')
console.log(process.exitCode ? 'FAILED' : `all ${count} checks passed`)
