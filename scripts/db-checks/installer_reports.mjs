// Runs migration 0099 (installer problem reports) in an in-memory Postgres (PGlite) and checks its rules end to end: the sign-in (a code
// from the right alphabet, 200 codes an hour, a code confirmed once, 10 failed claims an hour, banned users refused, revoke, the poll's
// answers), the upload (sign-in required / expired / revoked, a new report only with part 0 and a valid summary, 3 new reports per user
// per day (and «Borrar» does not free a place: 9 attempts with deletes in between give 3), the part counters, 120 calls an hour, a repeated part, a report of another user, the 90-day and 20-report clean-up, the global housekeeping that runs without any user sending), the private
// issue (claimed once, released, set, queued for closing on delete), who reads (the owner, moderators, nobody else) and the privileges.
// Nothing is applied to any real project. A manual check, not part of "npm test" (it needs PGlite, which the project does not depend on):
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist/index.js> node scripts/db-checks/installer_reports.mjs)
//   node scripts/db-checks/installer_reports.mjs
// A stub of the Supabase pieces the migration relies on (auth.users, auth.uid(), profiles, the roles, 0090's closure queue) is created
// first. Exit code 1 when any check fails. See specs/installer-reports.md.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(process.env.PGLITE ? pathToFileURL(process.env.PGLITE).href : '@electric-sql/pglite')
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite()
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, display_name text, is_moderator boolean default false, banned_at timestamptz);
create table public.car_diagnostic_issue_closures (issue_number integer primary key, queued_at timestamptz not null default now());
`)
await db.exec(fs.readFileSync(new URL('0099_installer_reports.sql', MIGRATIONS), 'utf8'))
await db.exec(fs.readFileSync(new URL('0100_installer_pair_source_limit.sql', MIGRATIONS), 'utf8'))
console.log('migrations 0099 and 0100 applied')

const user = async (name, mod = false) => {
  const r = await db.query('insert into auth.users(email) values ($1) returning id', [`${name}@example.com`])
  await db.query('insert into public.profiles(id, display_name, is_moderator) values ($1, $2, $3)', [r.rows[0].id, name, mod])
  return r.rows[0].id
}
const MOD = await user('mod', true)
const U1 = await user('one')
const U2 = await user('two')
const BAN = await user('banned')
await db.query('update public.profiles set banned_at = now() where id = $1', [BAN])

const as = async (id) => db.exec(`select set_config('request.uid','${id ?? ''}', false)`)
const q = async (sql, params) => (await db.query(sql, params)).rows[0]
const n = async (sql, params) => Number((await q(sql, params)).c)
const assert = (c, m) => {
  if (!c) {
    console.error('FAIL', m)
    process.exitCode = 1
  } else console.log('ok  ', m)
}
const rpc = async (fn, params = []) => {
  try {
    const r = await db.query(`select public.${fn}(${params.map((_, i) => '$' + (i + 1)).join(',')}) as r`, params)
    return r.rows[0].r
  } catch (e) {
    return { raised: e.message }
  }
}
// «Borrar» as the owner does it, and the reset of a test user's day (the ledger is the day's count; nothing else touches it)
const tp = async (role, t, p) => (await q(`select has_table_privilege('${role}', 'public.${t}', '${p}') x`)).x
const wipe = (id) => db.query('delete from public.installer_reports where user_id = $1', [id])
const resetDay = async (id) => { await wipe(id); await db.query('delete from public.installer_report_starts where user_id = $1', [id]) }
const sha = (s) => createHash('sha256').update(s).digest('hex')
const uuid = () => crypto.randomUUID()
const DATA = 'H4sIAAAAAAAA/wMAAAAAAAAAAAA='
const summary = (extra = {}) => ({ bundle: '20261208-abcdef01', step: 'instalar', ok: false, windows: '10.0.26300.0', note: 'se trabó', ...extra })

// ---- the sign-in ----------------------------------------------------------------------------------------------------------------
const H1 = sha('secret-one')
const H2 = sha('secret-two')
const H3 = sha('secret-three')
let r = await rpc('request_installer_sign_in', [H1])
assert(typeof r.code === 'string' && /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(r.code) && r.expires_in === 600, 'a code from the 31-character alphabet: ' + r.code)
const CODE1 = r.code
assert((await rpc('request_installer_sign_in', [H1])).error === 'bad_request', 'the same hash twice is refused')
assert((await rpc('request_installer_sign_in', ['xyz'])).error === 'bad_request', 'a malformed hash is refused')
assert((await rpc('installer_sign_in_status', [CODE1, H1])).status === 'pending', 'status: pending')
assert((await rpc('installer_sign_in_status', [CODE1, H2])).status === 'expired', 'status: a wrong hash answers expired (no probing)')
assert((await rpc('installer_sign_in_status', ['AAAAAA', H1])).status === 'expired', 'status: a wrong code answers expired')
assert((await rpc('installer_sign_in_status', [CODE1.toLowerCase(), H1])).status === 'pending', 'status: the code is case-insensitive')

await as(null)
assert((await rpc('claim_installer_sign_in', [CODE1])) === false, 'claim: signed out is refused')
await as(BAN)
assert((await rpc('claim_installer_sign_in', [CODE1])) === false, 'claim: a banned user is refused')
assert((await rpc('installer_sign_in_status', [CODE1, H1])).status === 'pending', '... and the code stays pending')
await as(U1)
// ten failed claims in an hour, then even the right code is refused
for (let i = 0; i < 10; i++) await rpc('claim_installer_sign_in', ['AAAAA' + 'ABCDEFGHJK'[i]])
assert(await n('select count(*) c from public.installer_claim_attempts where user_id = $1', [U1]) === 10, 'ten failed claims are kept (a false return, not a raise)')
assert((await rpc('claim_installer_sign_in', [CODE1])) === false, 'claim: the 11th attempt in an hour is refused, even the right code')
await db.query("update public.installer_claim_attempts set attempted_at = now() - interval '2 hours' where user_id = $1", [U1])
assert((await rpc('claim_installer_sign_in', [' ' + CODE1.toLowerCase() + ' '])) === true, 'claim: the right code (any case, spaces) works once the hour passed')
assert((await rpc('claim_installer_sign_in', [CODE1])) === false, 'claim: a code is used once')
r = await rpc('installer_sign_in_status', [CODE1, H1])
assert(r.status === 'claimed' && typeof r.token_expires_at === 'string', 'status: claimed with the expiry')
const days = (await q("select extract(epoch from (token_expires_at - claimed_at)) / 86400 d from public.installer_sign_ins where secret_hash = $1", [H1])).d
assert(Math.round(days) === 30, 'the sign-in is valid 30 days')
// an expired, unconfirmed code
r = await rpc('request_installer_sign_in', [H2])
await db.query("update public.installer_sign_ins set expires_at = now() - interval '1 minute' where secret_hash = $1", [H2])
assert((await rpc('claim_installer_sign_in', [r.code])) === false, 'claim: a code past its 10 minutes is refused')
assert((await rpc('installer_sign_in_status', [r.code, H2])).status === 'expired', 'status: expired code')

// my sign-ins and revoking
let mine = (await db.query('select * from public.my_installer_sign_ins()')).rows
assert(mine.length === 1 && mine[0].code === CODE1 && !('secret_hash' in mine[0]), 'my_installer_sign_ins: the own connected installer, no hash')
await as(U2)
assert((await db.query('select * from public.my_installer_sign_ins()')).rows.length === 0, 'my_installer_sign_ins: nobody else sees it')
assert((await rpc('revoke_installer_sign_in', [CODE1])) === false, 'revoke: not their sign-in')
await as(U1)

// ---- the upload -----------------------------------------------------------------------------------------------------------------
const put = (hash, id, part, parts, sum, data = DATA) => rpc('installer_submit_report_part', [hash, id, part, parts, sum == null ? null : JSON.stringify(sum), data])
const UP1 = uuid()
assert((await put(H3, UP1, 0, 1, summary())).error === 'unauthorized', 'submit: an unknown secret -> unauthorized')
assert((await put(H2, UP1, 0, 1, summary())).error === 'unauthorized', 'submit: an unconfirmed secret -> unauthorized')
assert((await put('nothex', UP1, 0, 1, summary())).error === 'unauthorized', 'submit: a malformed hash -> unauthorized')
assert((await put(H1, UP1, 0, 2, null)).error === 'bad_request', 'submit: part 0 needs its summary')
assert((await put(H1, UP1, 1, 2, null)).error === 'bad_request', 'submit: a new report starts with part 0')
assert((await put(H1, UP1, 0, 2, summary({ note: 'x'.repeat(501) }))).error === 'bad_request', 'submit: a 501-character note')
assert((await put(H1, UP1, 0, 2, summary({ ok: 'no' }))).error === 'bad_request', 'submit: ok must be a boolean')
assert((await put(H1, UP1, 0, 2, summary({ step: undefined }))).error === 'bad_request', 'submit: the step is required')
assert((await put(H1, UP1, 0, 41, summary())).error === 'bad_request', 'submit: 41 parts')
assert((await put(H1, UP1, 0, 2, summary(), 'not base64!')).error === 'bad_request', 'submit: data must be base64')
assert((await put(H1, UP1, 0, 2, summary(), 'A'.repeat(24001))).error === 'bad_request', 'submit: data over 24000 characters')
assert(await n('select count(*) c from public.installer_reports') === 0, 'nothing was stored by the refusals')
r = await put(H1, UP1, 0, 2, summary())
assert(r.ok === true && r.received === 1 && r.parts === 2 && r.complete === false, 'submit: part 0 of 2: ' + JSON.stringify(r))
assert((await put(H1, UP1, 1, 2, summary())).error === 'bad_request', 'submit: a summary with a later part is refused')
assert((await put(H1, UP1, 1, 3, null)).error === 'bad_request', 'submit: a different `parts` is refused')
r = await put(H1, UP1, 0, 2, summary())
assert(r.ok === true && r.received === 1, 'submit: a repeated part replaces itself')
r = await put(H1, UP1, 1, 2, null)
assert(r.ok === true && r.received === 2 && r.complete === true, 'submit: the last part completes it')
assert((await q('select complete, completed_at is not null c, ok, step, bundle from public.installer_reports where id = $1', [UP1])).c === true, 'the report is complete')
// 3 new reports a day
const UP2 = uuid(), UP3 = uuid(), UP4 = uuid()
assert((await put(H1, UP2, 0, 1, summary())).complete === true, 'second report')
assert((await put(H1, UP3, 0, 1, summary())).complete === true, 'third report')
r = await put(H1, UP4, 0, 1, summary())
assert(r.error === 'rate_limited' && r.limit === 'day', 'a fourth new report within 24 hours is rate_limited, and says it is the daily limit')
assert(await n('select count(*) c from public.installer_reports where id = $1', [UP4]) === 0, '... and stores nothing')
assert((await put(H1, UP3, 0, 1, summary())).complete === true, 'a retry of a known report is not a new report')
// another user's sign-in cannot add parts to this report
await as(U2)
r = await rpc('request_installer_sign_in', [H2 + ''.padEnd(0)])
const H4 = sha('secret-four')
r = await rpc('request_installer_sign_in', [H4])
assert((await rpc('claim_installer_sign_in', [r.code])) === true, 'a second user confirms their own installer')
assert((await put(H4, UP1, 1, 2, null)).error === 'bad_request', 'submit: a report of another user cannot be written to')
assert((await put(H4, uuid(), 0, 1, summary())).complete === true, 'the other user has their own daily budget')
// hourly calls
await db.query("update public.installer_sign_ins set window_count = 120, window_started_at = now() where secret_hash = $1", [H4])
r = await put(H4, uuid(), 0, 1, summary())
assert(r.error === 'rate_limited' && r.limit === 'hour', 'submit: 120 calls an hour, and it says it is the hourly limit')
await db.query("update public.installer_sign_ins set window_started_at = now() - interval '2 hours' where secret_hash = $1", [H4])
assert((await put(H4, uuid(), 0, 1, summary())).complete === true, 'submit: the counter restarts after the hour')

// ---- revoke, expiry, ban --------------------------------------------------------------------------------------------------------
await as(U1)
assert((await rpc('revoke_installer_sign_in', [CODE1])) === true, 'revoke: own sign-in')
assert((await put(H1, uuid(), 0, 1, summary())).error === 'expired', 'submit: a revoked sign-in -> expired')
assert((await rpc('installer_sign_in_status', [CODE1, H1])).status === 'expired', 'status: revoked -> expired')
assert((await db.query('select * from public.my_installer_sign_ins()')).rows.length === 0, 'revoked sign-ins are not listed')
const H5 = sha('secret-five')
r = await rpc('request_installer_sign_in', [H5])
await rpc('claim_installer_sign_in', [r.code])
await db.query("update public.installer_sign_ins set token_expires_at = now() - interval '1 minute' where secret_hash = $1", [H5])
assert((await put(H5, uuid(), 0, 1, summary())).error === 'expired', 'submit: past its 30 days -> expired')
const H6 = sha('secret-six')
r = await rpc('request_installer_sign_in', [H6])
await rpc('claim_installer_sign_in', [r.code])
await db.query('update public.profiles set banned_at = now() where id = $1', [U1])
assert((await put(H6, uuid(), 0, 1, summary())).error === 'unauthorized', 'submit: a banned owner -> unauthorized')
await db.query('update public.profiles set banned_at = null where id = $1', [U1])

// ---- who reads ------------------------------------------------------------------------------------------------------------------
// The tables are reached here as the table owner (PGlite has no separate login), so RLS is read from the policies' definitions.
const pol = (await db.query("select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename like 'installer_report%'")).rows
assert(pol.length === 3 && pol.every((p) => String(p.roles).includes('authenticated') && !String(p.roles).includes('anon')), 'three policies, all for authenticated only')
assert(pol.filter((p) => p.cmd === 'DELETE').length === 1 && pol.filter((p) => p.cmd === 'SELECT').length === 2, 'select on both tables, delete on reports only')
assert(await n("select count(*) c from pg_class c where relnamespace = 'public'::regnamespace and relname like 'installer_%' and relkind = 'r' and not relrowsecurity") === 0, 'row level security on every table')
await as(U1); assert((await rpc('can_read_installer_report', [U1])) === true, 'reader: the owner')
assert((await rpc('can_read_installer_report', [U2])) === false, 'reader: not another user')
await as(MOD); assert((await rpc('can_read_installer_report', [U2])) === true, 'reader: a moderator')
await db.query('update public.profiles set banned_at = now() where id = $1', [MOD])
assert((await rpc('can_read_installer_report', [U2])) === false, 'reader: a banned moderator is nobody')
await db.query('update public.profiles set banned_at = null where id = $1', [MOD])

// ---- the private issue ----------------------------------------------------------------------------------------------------------
assert((await rpc('installer_claim_report_issue', [UP4])).claimed === false, 'issue: nothing to claim for an unknown report')
const ISSUE_UP = uuid()
await as(U1)
const H7 = sha('secret-seven')
r = await rpc('request_installer_sign_in', [H7]); await rpc('claim_installer_sign_in', [r.code])
await resetDay(U1)
assert((await put(H7, ISSUE_UP, 0, 2, summary({ note: 'hola' }))).received === 1, 'a report of two parts, one received')
assert((await rpc('installer_claim_report_issue', [ISSUE_UP])).claimed === false, 'issue: an incomplete report is not claimed')
await put(H7, ISSUE_UP, 1, 2, null)
r = await rpc('installer_claim_report_issue', [ISSUE_UP])
assert(r.claimed === true && r.note === 'hola' && r.step === 'instalar' && r.ok === false && r.windows === '10.0.26300.0' && Object.keys(r).sort().join() === 'bundle,claimed,note,ok,step,windows', 'issue: claimed once, with only the summary: ' + Object.keys(r).join())
assert((await rpc('installer_claim_report_issue', [ISSUE_UP])).claimed === false, 'issue: not claimed twice')
await rpc('installer_release_report_issue', [ISSUE_UP])
assert((await rpc('installer_claim_report_issue', [ISSUE_UP])).claimed === true, 'issue: claimable again after a release')
await rpc('installer_set_report_issue', [ISSUE_UP, 4242])
await rpc('installer_release_report_issue', [ISSUE_UP])
assert((await rpc('installer_claim_report_issue', [ISSUE_UP])).claimed === false, 'issue: a release keeps the claim once the issue number is set')
await db.query('delete from public.installer_reports where id = $1', [ISSUE_UP])
assert(await n('select count(*) c from public.car_diagnostic_issue_closures where issue_number = 4242') === 1, 'issue: a removed report queues its issue for closing')
await rpc('installer_set_report_issue', [uuid(), 4343])
assert(await n('select count(*) c from public.car_diagnostic_issue_closures where issue_number = 4343') === 1, 'issue: set for a report removed meanwhile queues the number')

// ---- retention ------------------------------------------------------------------------------------------------------------------
await resetDay(U1)
const OLD = uuid(), STALE = uuid()
await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at) values ($1, $2, 1, true, now() - interval '91 days')", [OLD, U1])
await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at) values ($1, $2, 3, false, now() - interval '25 hours')", [STALE, U1])
assert((await put(H7, uuid(), 0, 1, summary())).complete === true, 'a new report starts the housekeeping')
assert(await n('select count(*) c from public.installer_reports where id in ($1, $2)', [OLD, STALE]) === 0, 'a report older than 90 days and a stale incomplete upload are removed')
await resetDay(U1)
for (let i = 0; i < 22; i++) await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at) values ($1, $2, 1, true, now() - ($3 || ' hours')::interval)", [uuid(), U1, String(30 + i)])
assert((await put(H7, uuid(), 0, 1, summary())).complete === true, 'a new report with 22 older ones')
assert(await n('select count(*) c from public.installer_reports where user_id = $1', [U1]) === 20, 'at most 20 reports are kept')
// a deleted sign-in cleanup: unconfirmed codes older than a day go
await db.query("insert into public.installer_sign_ins (secret_hash, code, created_at) values ($1, 'ZZZZZZ', now() - interval '2 days')", [sha('old')])
await rpc('request_installer_sign_in', [sha('trigger-clean')])
assert(await n("select count(*) c from public.installer_sign_ins where code = 'ZZZZZZ'") === 0, 'unconfirmed codes older than a day are removed')
// 200 codes an hour
await db.query("delete from public.installer_sign_ins where claimed_at is null")
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
for (let i = 0; i < 200; i++) {
  const code = 'B' + ALPHA[Math.floor(i / 31)] + ALPHA[i % 31] + 'AAA'
  await db.query('insert into public.installer_sign_ins (secret_hash, code) values ($1, $2)', [sha('bulk' + i), code])
}
r = await rpc('request_installer_sign_in', [sha('one-too-many')])
assert(r.error === 'rate_limited' && r.limit === 'hour', 'at most 200 codes an hour (the hourly limit)')

// ---- the per-source limit of `pair` (0100, issue #189) ------------------------------------------------------------------------------------
{
  await db.query('delete from public.installer_sign_ins where claimed_at is null')
  const SRC_A = 'a'.repeat(32), SRC_B = 'b'.repeat(32)
  let first
  for (let i = 0; i < 20; i++) {
    const res = await rpc('request_installer_sign_in', [sha('src-a' + i), SRC_A])
    if (i === 0) first = res
    if (typeof res.code !== 'string') assert(false, `pair ${i + 1} of source A passes (${JSON.stringify(res)})`)
  }
  assert(typeof first.code === 'string', '20 codes an hour for one source: the first 20 pass')
  r = await rpc('request_installer_sign_in', [sha('src-a-21'), SRC_A])
  assert(r.error === 'rate_limited' && r.limit === 'hour', 'the 21st code of one source in an hour is refused (hourly limit)')
  assert(Number.isInteger(r.retry_after) && r.retry_after >= 3590 && r.retry_after <= 3600, 'the refusal says when to retry (about an hour: ' + r.retry_after + ')')
  assert(await n("select count(*) c from public.installer_sign_ins where secret_hash = $1", [sha('src-a-21')]) === 0, '... and issued nothing')
  assert(await n('select count(*) c from public.installer_pair_sources where source = $1', [SRC_A]) === 20, '... and a refused call is not recorded (the table cannot be flooded)')
  r = await rpc('request_installer_sign_in', [sha('src-b-1'), SRC_B])
  assert(typeof r.code === 'string', 'another source is not affected')
  r = await rpc('request_installer_sign_in', [sha('no-source')])
  assert(typeof r.code === 'string', 'a call without a source (the old function, or no usable address) is not limited per source')
  r = await rpc('request_installer_sign_in', [sha('null-source'), null])
  assert(typeof r.code === 'string', '... also with an explicit null')
  assert(await n('select count(*) c from public.installer_pair_sources') === 21, '... and records nothing for it')
  // the boundary moves with time: when the oldest code of the source is 59 minutes old the retry is about a minute; after an hour it passes
  await db.query("update public.installer_pair_sources set created_at = now() - interval '59 minutes' where source = $1", [SRC_A])
  r = await rpc('request_installer_sign_in', [sha('src-a-late'), SRC_A])
  assert(r.error === 'rate_limited' && r.retry_after >= 1 && r.retry_after <= 61, 'at 59 minutes the source is still refused and told to retry in about a minute (' + r.retry_after + ')')
  await db.query("update public.installer_pair_sources set created_at = now() - interval '61 minutes' where source = $1", [SRC_A])
  r = await rpc('request_installer_sign_in', [sha('src-a-after'), SRC_A])
  assert(typeof r.code === 'string', 'after an hour the source passes again')
  assert(await n('select count(*) c from public.installer_pair_sources where source = $1', [SRC_A]) === 21, '... (the 20 rows of 61 minutes stay until the 2-hour housekeeping, plus the new one)')
  await db.query("update public.installer_pair_sources set created_at = now() - interval '3 hours' where source = $1 and created_at < now() - interval '1 hour'", [SRC_A])
  await rpc('request_installer_sign_in', [sha('housekeeping-trigger')])
  assert(await n("select count(*) c from public.installer_pair_sources where created_at < now() - interval '2 hours'") === 0, 'source rows older than two hours are removed by the next pair')
  // malformed source
  assert((await rpc('request_installer_sign_in', [sha('bad-src'), 'not-a-hash'])).error === 'bad_request', 'a malformed source is refused')
  assert((await rpc('request_installer_sign_in', [sha('bad-src2'), 'A'.repeat(32)])).error === 'bad_request', '... upper case too (the function sends lower-case hex)')
  // the global limit still holds, and now says when to retry
  await db.query('delete from public.installer_sign_ins where claimed_at is null')
  await db.query('delete from public.installer_pair_sources')
  const ALPHA2 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
  for (let i = 0; i < 200; i++) {
    await db.query("insert into public.installer_sign_ins (secret_hash, code, created_at) values ($1, $2, now() - interval '30 minutes')", [sha('g' + i), 'C' + ALPHA2[Math.floor(i / 31)] + ALPHA2[i % 31] + 'AAA'])
  }
  r = await rpc('request_installer_sign_in', [sha('global-over'), 'c'.repeat(32)])
  assert(r.error === 'rate_limited' && r.limit === 'hour' && r.retry_after >= 1790 && r.retry_after <= 1800, 'the global 200 an hour still applies to a source under its own limit, with retry_after (' + r.retry_after + ')')
  assert(await n('select count(*) c from public.installer_pair_sources') === 0, '... and records nothing')
  await db.query('delete from public.installer_sign_ins where claimed_at is null')
  // privileges of the new table and of the function
  assert(!(await tp('anon', 'installer_pair_sources', 'select')) && !(await tp('authenticated', 'installer_pair_sources', 'select')) && !(await tp('authenticated', 'installer_pair_sources', 'insert')) && !(await tp('anon', 'installer_pair_sources', 'delete')), 'installer_pair_sources: no grants to anon or authenticated')
  assert(await n("select count(*) c from pg_proc where proname = 'request_installer_sign_in'") === 1, 'only one request_installer_sign_in exists (the one-argument form was dropped, so a call is never ambiguous)')
}

// ---- the daily limit survives «Borrar» and two sign-ins ------------------------------------------------------------------------------
{
  await db.query('delete from public.installer_sign_ins where claimed_at is null') // the 200 bulk codes of the section above
  const U3 = await user('three')
  await as(U3)
  const HA = sha('three-a'), HB = sha('three-b')
  for (const h of [HA, HB]) {
    const s = await rpc('request_installer_sign_in', [h])
    assert((await rpc('claim_installer_sign_in', [s.code])) === true, 'U3 confirms a sign-in')
  }
  let accepted = 0, refused = 0
  for (let i = 0; i < 9; i++) {
    const res = await put(i % 2 ? HA : HB, uuid(), 0, 1, summary()) // two sign-ins of one user, alternating
    if (res.complete === true) accepted++
    else if (res.error === 'rate_limited' && res.limit === 'day') refused++
    await wipe(U3) // «Borrar» between the attempts: the reports are gone, the count is not
  }
  assert(accepted === 3 && refused === 6, '9 attempts with a delete after each: 3 accepted, 6 refused (' + accepted + '/' + refused + ')')
  assert(await n('select count(*) c from public.installer_reports where user_id = $1', [U3]) === 0, '... and every report is really gone')
  assert(await n('select count(*) c from public.installer_report_starts where user_id = $1', [U3]) === 3, '... but the day still counts 3')
  // the bypass the other way: all reports deleted at the end, then a tenth attempt
  assert((await put(HA, uuid(), 0, 1, summary())).limit === 'day', 'deleting everything does not free the day')
  // a retry of a report that exists is not a new one, and does not count again
  await db.query("update public.installer_report_starts set started_at = now() - interval '25 hours' where user_id = $1", [U3])
  const RETRY = uuid()
  assert((await put(HA, RETRY, 0, 3, summary(), DATA)).received === 1, 'a new report of 3 parts after the day passed')
  assert((await put(HB, RETRY, 0, 3, summary(), DATA)).received === 1, 'the same upload id again (a retry, even from the other sign-in): replaced, not new')
  assert((await put(HA, RETRY, 1, 3, null)).received === 2, 'part 1')
  assert((await put(HA, RETRY, 2, 3, null)).complete === true, 'part 2 completes it')
  assert(await n("select count(*) c from public.installer_report_starts where user_id = $1 and started_at > now() - interval '1 hour'", [U3]) === 1, 'a report of several parts and its retries count once')
  // An incomplete upload also takes its place in the day: a flaky upload is retried under its own id, not started anew
  const FLAKY = uuid()
  await put(HA, FLAKY, 0, 2, summary())
  assert((await put(HA, FLAKY, 0, 2, summary())).received === 1 && (await put(HA, FLAKY, 1, 2, null)).complete === true, 'a flaky upload retried under the same id completes')
  assert(await n("select count(*) c from public.installer_report_starts where user_id = $1 and started_at > now() - interval '1 hour'", [U3]) === 2, '... and took one place, not three')
  // the lock that serializes one user's new reports (PGlite has one connection: it cannot race two, so the function text is checked)
  const def = (await q("select pg_get_functiondef('public.installer_submit_report_part(text,uuid,integer,integer,jsonb,text)'::regprocedure) d")).d
  assert(def.includes('pg_advisory_xact_lock(hashtext(s.claimed_by::text))'), 'a new report takes the per-user advisory lock before it reads the count')
  assert(def.indexOf('pg_advisory_xact_lock(hashtext(s.claimed_by') < def.indexOf('from public.installer_report_starts'), '... and the lock comes before the count')
  assert(!(await tp('authenticated', 'installer_report_starts', 'select')) && !(await tp('authenticated', 'installer_report_starts', 'delete')) && !(await tp('authenticated', 'installer_report_starts', 'insert')) && !(await tp('anon', 'installer_report_starts', 'select')), 'the ledger has no grants: the owner cannot read or change it')
}

// ---- housekeeping that needs no user to send a report -------------------------------------------------------------------------------
{
  const UH = await user('housekeeping')
  const OLDR = uuid(), STALER = uuid(), FRESH = uuid()
  await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at, issue_number) values ($1, $2, 1, true, now() - interval '91 days', 5151)", [OLDR, UH])
  await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at) values ($1, $2, 3, false, now() - interval '25 hours')", [STALER, UH])
  await db.query("insert into public.installer_reports (id, user_id, parts, complete, created_at) values ($1, $2, 1, true, now() - interval '89 days')", [FRESH, UH])
  await db.query("insert into public.installer_report_starts (user_id, started_at) values ($1, now() - interval '3 days')", [UH])
  await db.query("insert into public.installer_report_starts (user_id, started_at) values ($1, now() - interval '1 hour')", [UH])
  await db.query("insert into public.installer_claim_attempts (user_id, attempted_at) values ($1, now() - interval '2 days')", [UH])
  // nobody of UH signs in or sends anything: only somebody else asks for a code
  r = await rpc('request_installer_sign_in', [sha('someone-else')])
  assert(typeof r.code === 'string', 'somebody else asks for a code')
  assert(await n('select count(*) c from public.installer_reports where id = $1', [OLDR]) === 0, 'a report older than 90 days is deleted without its user doing anything')
  assert(await n('select count(*) c from public.car_diagnostic_issue_closures where issue_number = 5151') === 1, '... and its issue is queued for closing')
  assert(await n('select count(*) c from public.installer_reports where id = $1', [STALER]) === 0, 'a stale incomplete upload is deleted the same way')
  assert(await n('select count(*) c from public.installer_reports where id = $1', [FRESH]) === 1, 'an 89-day-old report stays')
  assert(await n('select count(*) c from public.installer_report_starts where user_id = $1', [UH]) === 1, 'the day ledger keeps only the last two days')
  assert(await n("select count(*) c from public.installer_claim_attempts where user_id = $1", [UH]) === 0, 'old failed claims are removed too')
}

// ---- the prerequisite -----------------------------------------------------------------------------------------------------------------
{
  const bare = new PGlite()
  await bare.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles (id uuid primary key references auth.users(id), is_moderator boolean, banned_at timestamptz);`)
  let message = ''
  try {
    await bare.exec(fs.readFileSync(new URL('0099_installer_reports.sql', MIGRATIONS), 'utf8'))
  } catch (e) {
    message = String(e.message)
  }
  assert(/needs 0090 first/.test(message), 'without 0090 the migration stops with a clear message: ' + message.slice(0, 80))
  const left = (await bare.query("select count(*) c from pg_class where relnamespace = 'public'::regnamespace and relname like 'installer_%'")).rows[0].c
  assert(Number(left) === 0, '... and creates nothing')
}

// ---- the user goes ---------------------------------------------------------------------------------------------------------------
await db.query('delete from auth.users where id = $1', [U2])
assert(await n('select count(*) c from public.installer_sign_ins where claimed_by = $1', [U2]) === 0, 'deleting the account removes its sign-ins')

// ---- privileges -----------------------------------------------------------------------------------------------------------------
const fp = async (role, fn) => (await q(`select has_function_privilege('${role}', '${fn}', 'execute') x`)).x
const svc = ['request_installer_sign_in(text,text)', 'installer_sign_in_status(text,text)', 'installer_submit_report_part(text,uuid,integer,integer,jsonb,text)', 'installer_claim_report_issue(uuid)', 'installer_release_report_issue(uuid)', 'installer_set_report_issue(uuid,integer)']
for (const f of svc) {
  assert((await fp('service_role', f)) && !(await fp('anon', f)) && !(await fp('authenticated', f)), `${f}: the service role only`)
}
for (const f of ['claim_installer_sign_in(text)', 'revoke_installer_sign_in(text)', 'my_installer_sign_ins()']) {
  assert((await fp('authenticated', f)) && !(await fp('anon', f)), `${f}: authenticated, not anon`)
}
assert(!(await fp('anon', 'can_read_installer_report(uuid)')) && (await fp('authenticated', 'can_read_installer_report(uuid)')), 'can_read_installer_report: authenticated only')
assert(!(await fp('authenticated', 'installer_report_queue_issue_close()')), 'the trigger function is nobody\'s to call')
for (const t of ['installer_sign_ins', 'installer_claim_attempts']) {
  assert(!(await tp('anon', t, 'select')) && !(await tp('authenticated', t, 'select')) && !(await tp('authenticated', t, 'insert')), `${t}: no grants to anon or authenticated`)
}
assert((await tp('authenticated', 'installer_reports', 'select')) && (await tp('authenticated', 'installer_reports', 'delete')) && !(await tp('authenticated', 'installer_reports', 'insert')) && !(await tp('authenticated', 'installer_reports', 'update')) && !(await tp('anon', 'installer_reports', 'select')), 'installer_reports: authenticated select and delete only')
assert((await tp('authenticated', 'installer_report_parts', 'select')) && !(await tp('authenticated', 'installer_report_parts', 'delete')) && !(await tp('anon', 'installer_report_parts', 'select')), 'installer_report_parts: authenticated select only')

if (process.exitCode) console.error('\nSome checks FAILED')
else console.log('\nAll checks passed')
