// specs/installer-activation.md test plan, addendum #192: what migration 0101 (activation flags) must never become. The rules are run against
// a real Postgres by scripts/db-checks/car_activation_flags.mjs; this test reads the migration (like installerActivationCarCodeMigration.test.ts)
// and holds its shape: flag only (nothing is refused or changed on an account or car), a pseudonym only, nothing reachable by a client except
// the moderators' two functions, the check runs only when the code changes or at the hourly refresh, and nothing is logged.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0101_car_activation_flags.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

/** The body of `create or replace function public.<name>(` up to its closing `$$;`. */
function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0101 (activation flags)', () => {
  it('is found', () => {
    expect(SQL.length).toBeGreaterThan(1000)
  })

  it('keeps the flags in a table with row level security, no policy and no grant to any client role', () => {
    expect(LINES).toContain('create table if not exists public.car_activation_flags')
    expect(LINES).toContain('alter table public.car_activation_flags enable row level security;')
    expect(LINES).toMatch(/revoke all on public\.car_activation_flags from public, anon, authenticated;/)
    expect(LINES).not.toMatch(/create policy/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.car_activation_flags/i)
  })

  it('stores a pseudonym only: two 10-byte hashes and a random device id, never a serial or the code text', () => {
    const table = LINES.slice(LINES.indexOf('create table if not exists public.car_activation_flags'), LINES.indexOf(');', LINES.indexOf('create table if not exists public.car_activation_flags')))
    expect(table).toMatch(/car_hash bytea not null check \(octet_length\(car_hash\) = 10\)/)
    expect(table).toMatch(/prev_hash bytea check \(prev_hash is null or octet_length\(prev_hash\) = 10\)/)
    expect(table).toMatch(/device_id uuid not null references public\.car_devices \(id\) on delete cascade/)
    expect(table).not.toMatch(/\b(serial|vin|plate|imei|code|text)\b\s+(text|varchar)/i)
    expect(table.match(/\btext\b/g)?.length).toBe(2) // kind and review_note: nothing else is free text
    expect(table).toMatch(/kind in \('never_issued', 'shared_code', 'changed_code'\)/)
    expect(table).toMatch(/unique \(device_id, kind, car_hash\)/) // one record per finding: the check is idempotent
  })

  it('is flag only: nothing in the migration refuses, suspends, revokes, deletes or touches an account, a car set, an issue or a request', () => {
    for (const touched of [
      'installer_activation_accounts',
      'installer_activation_issues',
      'installer_activation_requests',
      'vehicle_members',
      'profiles',
    ])
      expect(LINES, touched).not.toMatch(new RegExp(`(update|delete from|insert into)\\s+public\\.${touched}\\b`, 'i'))
    expect(LINES).not.toMatch(/(update|delete from|insert into)\s+public\.installer_activation_cars\b/i)
    expect(LINES).not.toMatch(/revoked_at\s*=/) // a screen is never unlinked by a flag
    for (const name of ['car_activation_check', 'car_act_store']) {
      expect(body(name), name).not.toMatch(/raise\s|return jsonb_build_object\('error'/i) // never a refusal
    }
    expect(LINES).not.toMatch(/create or replace function public\.(car_device_accept|car_poll_orders|installer_activation_begin|car_submit_diag_part)\b/)
  })

  it('logs nothing: no raise notice, log or warning anywhere', () => {
    expect(LINES).not.toMatch(/raise\s+(notice|log|warning|info|debug)/i)
    expect(LINES).not.toMatch(/\bpg_notify\b|\bpg_log\b/i)
  })

  it('checks only when the code changes or at the hourly refresh, and reads one row by primary key on the common poll', () => {
    const b = body('car_act_store')
    expect(b).toMatch(/where d\.id = p_device and d\.revoked_at is null;/)
    expect(b).toMatch(/if v_old is not distinct from v_hash and v_seen is not null and v_seen >= now\(\) - interval '1 hour' then\s+return;/)
    expect(b.indexOf('return;   ')).toBeLessThan(b.indexOf('perform public.car_activation_check'))
    expect(b).toMatch(/perform public\.car_activation_check\(p_device, v_hash, v_old\);/)
    // the shape rules of 0097 stay: exactly one key, a code with its check bits, anything else ignored
    expect(b).toMatch(/k <> 'req'/)
    expect(b).toMatch(/installer_activation_parse_request\(p_act ->> 'req'\)/)
  })

  it('the check writes the three flags as upserts (idempotent), and a first report is not a change', () => {
    const b = body('car_activation_check')
    expect(b).toMatch(/not exists \(select 1 from public\.installer_activation_cars c where c\.car_hash = p_hash\)/)
    expect(b).toMatch(/d\.act_car_hash = p_hash and d\.revoked_at is null and d\.id <> p_device/)
    expect(b).toMatch(/p_prev is not null and p_prev <> p_hash/)
    expect([...b.matchAll(/on conflict \(device_id, kind, car_hash\) do update set last_flagged_at = now\(\)/g)]).toHaveLength(3)
    expect(b).not.toMatch(/reviewed_at/) // seeing a finding again never reopens a reviewed one
  })

  it('every function is a security definer with a fixed search_path', () => {
    for (const name of ['car_activation_check', 'car_act_store', 'admin_car_activation_flags', 'admin_car_activation_flag_review']) {
      const b = body(name)
      expect(b, name).toMatch(/security definer/)
      expect(b, name).toMatch(/set search_path = public/)
    }
  })

  it("keeps the moderators' two functions behind assert_moderator(), and returns hashes as hex only", () => {
    for (const name of ['admin_car_activation_flags', 'admin_car_activation_flag_review']) expect(body(name), name).toMatch(/perform public\.assert_moderator\(\);/)
    const list = body('admin_car_activation_flags')
    expect(list).toMatch(/encode\(f\.car_hash, 'hex'\) as car_hash/)
    expect(list).toMatch(/encode\(f\.prev_hash, 'hex'\) as prev_hash/)
    expect(list).not.toMatch(/public_key|act_car_hash\s+as|serial/i)
  })

  it('lets only the intended roles run each function', () => {
    for (const sig of ['car_activation_check\\(uuid, bytea, bytea\\)', 'car_act_store\\(uuid, jsonb\\)']) {
      expect(LINES, sig).toMatch(new RegExp(`revoke execute on function public\\.${sig} from public, anon, authenticated, service_role;`))
      expect(LINES, sig).not.toMatch(new RegExp(`grant execute on function public\\.${sig}`))
    }
    for (const sig of ['admin_car_activation_flags\\(\\)', 'admin_car_activation_flag_review\\(bigint, boolean, text\\)']) {
      expect(LINES, sig).toMatch(new RegExp(`revoke execute on function public\\.${sig} from public, anon;`))
      expect(LINES, sig).toMatch(new RegExp(`grant execute on function public\\.${sig} to authenticated;`))
    }
    expect(LINES).not.toMatch(/grant [^;]* to anon/i)
  })
})
