// Runs EVERY migration (the seed 0034 is skipped: it names a real account) up to 0156 in an in-memory Postgres (PGlite) and checks
// what `route-reach` keeps and the limits it obeys (specs/route-reach.md): the limit per client, the turns with each map service, the
// pause after a refusal, the remembered towns and who may call what. Nothing is applied to any real project. A manual check:
//   npm install --no-save @electric-sql/pglite        (or: PGLITE=<path to pglite/dist>)
//   node scripts/db-checks/route_reach.mjs
// Exit code 1 when any check fails.
import fs from 'node:fs'
import { pathToFileURL } from 'node:url'
const lib = (p) => (process.env.PGLITE ? pathToFileURL(`${process.env.PGLITE}/${p}.js`).href : `@electric-sql/pglite${p === 'index' ? '' : '/' + p}`)
const { PGlite } = await import(lib('index'))
const { unaccent } = await import(lib('contrib/unaccent'))
const { pgcrypto } = await import(lib('contrib/pgcrypto'))
const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url)
const db = new PGlite({ extensions: { unaccent, pgcrypto } })
await db.exec(`
create role anon; create role authenticated; create role service_role; create role supabase_auth_admin;
create schema auth; create schema extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb,
  created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated'::text $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
-- As on Supabase: new tables and functions are open to the client roles until a migration takes that back.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`)
const files = fs.readdirSync(MIGRATIONS).filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < '0157').sort()
for (const f of files) {
  if (f.startsWith('0034_')) continue
  await db.exec(fs.readFileSync(new URL(f, MIGRATIONS), 'utf8'))
}
console.log(`${files.length - 1} migrations applied (last ${files.at(-1)})`)

const assert = (c, m) => {
  if (!c) {
    console.error('FAIL', m)
    process.exitCode = 1
  } else console.log('ok  ', m)
}
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const rpc = async (fn, ...args) => {
  try {
    return (await one(`select public.${fn}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as r`, args)).r
  } catch (e) {
    return { raised: e.message }
  }
}
const A = 'a'.repeat(32)
const B = 'b'.repeat(32)
const P = '1'.repeat(32)
const Q = '2'.repeat(32)

// The limit per client.
const first = await rpc('route_reach_begin', A, null)
assert(first.places === null && !first.error, 'a request is let in')
for (let i = 0; i < 19; i++) await rpc('route_reach_begin', A, null)
const over = await rpc('route_reach_begin', A, null)
assert(over.error === 'rate_limited' && over.retry_after >= 1 && over.retry_after <= 600, 'the 21st in 10 minutes is refused, with the wait')
assert(!(await rpc('route_reach_begin', B, null)).error, 'another client is not affected')
assert((await rpc('route_reach_begin', '10.0.0.1', null)).raised, 'an address in the clear is refused')
await db.exec(`update public.route_reach_counters set window_start = now() - interval '2 days'`)
await rpc('route_reach_begin', B, null)
assert(Number((await one('select count(*) c from public.route_reach_counters')).c) === 1, 'counters older than a day are deleted')

// Turns.
assert((await rpc('route_reach_turn', 'nominatim')) === 0, 'the first turn is now')
const second = await rpc('route_reach_turn', 'nominatim')
assert(second > 700 && second <= 1100, `the next one waits about a second (${second} ms)`)
const third = await rpc('route_reach_turn', 'nominatim')
assert(third > 1700 && third <= 2200, `and the third two (${third} ms)`)
assert((await rpc('route_reach_turn', 'nominatim')) === null || (await rpc('route_reach_turn', 'nominatim')) === null, 'a longer queue is refused')
assert((await rpc('route_reach_turn', 'osrm')) === 0, 'each service has its own queue')
assert((await rpc('route_reach_turn', 'other')).raised, 'an unknown service is refused')

// 10 a minute for FOSSGIS. At the edge of a minute the count starts again: try once more then.
const tenThenNone = async () => {
  await db.exec(`delete from public.route_reach_counters where bucket = 'min:fossgis'`)
  const turns = []
  for (let i = 0; i < 11; i++) {
    await db.exec(`update public.route_reach_services set next_at = '-infinity' where service = 'fossgis'`)
    turns.push(await rpc('route_reach_turn', 'fossgis'))
  }
  return turns.slice(0, 10).every((t) => t === 0) && turns[10] === null
}
assert((await tenThenNone()) || (await tenThenNone()), 'FOSSGIS: ten in a minute, not eleven')

await db.exec(`insert into public.route_reach_counters values ('day:osrm', date_trunc('day', clock_timestamp()), 1000)
  on conflict (bucket, window_start) do update set hits = 1000; update public.route_reach_services set next_at = '-infinity'`)
assert((await rpc('route_reach_turn', 'osrm')) === null, 'a day has an end: 1000 requests to one service')

await rpc('route_reach_block', 'nominatim')
assert((await rpc('route_reach_turn', 'nominatim')) === null, 'a service that refused us is left alone')
await db.exec(`update public.route_reach_services set blocked_until = now() - interval '1 second', next_at = '-infinity'`)
assert((await rpc('route_reach_turn', 'nominatim')) === 0, 'and asked again afterwards')

// Towns.
const towns = JSON.stringify([{ name: 'X', region: 'Y', country: 'Uruguay', lat: -31, lng: -56 }])
await rpc('route_reach_remember', P, towns)
await rpc('route_reach_remember', Q, '[]')
assert((await rpc('route_reach_begin', B, P)).places?.[0]?.name === 'X', 'a town is remembered')
assert((await rpc('route_reach_begin', B, Q)).places?.length === 0, '«there is none» is remembered too')
const days = async (k) => Number((await one(`select extract(epoch from expires_at - now()) / 86400 d from public.route_reach_places where place_key = $1`, [k])).d)
assert(Math.round(await days(P)) === 90 && Math.round(await days(Q)) === 7, '90 days, and 7 for «there is none»')
await db.exec(`update public.route_reach_places set expires_at = now() - interval '1 second'`)
assert((await rpc('route_reach_begin', B, P)).places === null, 'and forgotten')
assert((await rpc('route_reach_remember', 'punta del este', towns)).raised, 'a text in the clear is refused as a key')

// Who may.
for (const role of ['anon', 'authenticated']) {
  const fns = await one(
    `select bool_or(has_function_privilege($1, p.oid, 'execute')) x, count(*) n from pg_proc p where p.proname like 'route\\_reach\\_%'`,
    [role]
  )
  assert(fns.x === false && Number(fns.n) === 4, `${role} may call none of the 4 functions`)
  const tables = await one(
    `select bool_or(has_table_privilege($1, c.oid, 'select, insert, update, delete')) x, bool_and(c.relrowsecurity) rls, count(*) n
     from pg_class c where c.relkind = 'r' and c.relname like 'route\\_reach\\_%'`,
    [role]
  )
  assert(tables.x === false && tables.rls && Number(tables.n) === 3, `${role} reads and writes none of the 3 tables`)
}
const service = await one(
  `select bool_and(has_function_privilege('service_role', p.oid, 'execute')) x from pg_proc p where p.proname like 'route\\_reach\\_%'`
)
assert(service.x, 'the service role may call them')
