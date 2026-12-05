// specs/installer-activation.md test plan: what migration 0097 (the car reports its request code, issue #159) must never become. The rules
// themselves are run against a real Postgres by scripts/db-checks/installer_activation_car_code.mjs; this test reads the migration (like
// installerActivationMigration.test.ts) and holds its shape: the new data stays out of every client's reach, nothing here is granted to
// anon, who may execute what, one overload per replaced function, and nothing that identifies a car or a person is logged or returned.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0097_installer_activation_car_code.sql', {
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

const INTERNAL = [
  'car_devices_forget_act',
  'installer_activation_parse_request',
  'car_act_store',
  'installer_activation_linked_hash',
  'installer_activation_car_status',
]

describe('migration 0097 (the car reports its request code)', () => {
  it('is found', () => {
    expect(SQL.length).toBeGreaterThan(1000)
  })

  it('adds the two columns to car_devices and grants them to nobody', () => {
    expect(LINES).toMatch(/alter table public\.car_devices\s+add column if not exists act_car_hash bytea check \(act_car_hash is null or octet_length\(act_car_hash\) = 10\),\s+add column if not exists act_seen_at timestamptz;/)
    // the members' column grants (0045, 0094) are lists of named columns: nothing here may add the new ones, nor any table-wide grant
    expect(LINES).not.toMatch(/grant\s+select[^;]*(act_car_hash|act_seen_at)/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.car_devices/i)
  })

  it('keeps the code of a report in a table of its own with row level security and no grant or policy', () => {
    expect(LINES).toContain('create table if not exists public.car_diagnostic_cars')
    expect(LINES).toContain('alter table public.car_diagnostic_cars enable row level security;')
    expect(LINES).toMatch(/revoke all on public\.car_diagnostic_cars from public, anon, authenticated;/)
    expect(LINES).not.toMatch(/create policy/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.car_diagnostic_cars/i)
    expect(LINES).toMatch(/references public\.car_diagnostics \(id\) on delete cascade/)
    // the diagnostics table itself is not touched: members and moderators read it, the code must not ride along
    expect(LINES).not.toMatch(/alter table public\.car_diagnostics\b/)
  })

  it('clears what a screen reported when it is unlinked (revoked_at set), with a trigger on that column only', () => {
    expect(LINES).toMatch(/create trigger car_devices_forget_act\s+before update of revoked_at on public\.car_devices/)
    const b = body('car_devices_forget_act')
    expect(b).toMatch(/new\.revoked_at is not null and old\.revoked_at is null/)
    expect(b).toMatch(/new\.act_car_hash := null/)
    expect(b).toMatch(/new\.act_seen_at := null/)
  })

  it('writes the code only when it changed (or hourly), only for a screen that is still linked, and never refuses the poll', () => {
    const b = body('car_act_store')
    expect(b).toMatch(/d\.act_car_hash is distinct from v_hash or d\.act_seen_at is null or d\.act_seen_at < now\(\) - interval '1 hour'/)
    expect(b).toMatch(/d\.revoked_at is null/)
    expect(b).toMatch(/k <> 'req'/) // exactly one key
    expect(b).not.toMatch(/raise\s/i)
    expect(body('car_poll_orders')).toMatch(/if p_act is not null and jsonb_typeof\(p_act\) = 'object' then\s+perform public\.car_act_store\(p_device_id, p_act\);/)
  })

  it('checks the check bits in the database (the boundary), and the parser never raises', () => {
    const b = body('installer_activation_parse_request')
    expect(b).toContain("'vigo-activation-v1/request-check'")
    expect(b).toMatch(/sha256\(/)
    expect(b).not.toMatch(/raise\s/i)
    expect(b).toMatch(/immutable/)
  })

  it('has one overload each of the three replaced service functions, dropping the old one first', () => {
    expect(LINES).toContain('drop function if exists public.installer_activation_begin(uuid, text, text);')
    expect(LINES).toContain('drop function if exists public.car_poll_orders(uuid, bigint, jsonb, jsonb);')
    expect(LINES).toContain('drop function if exists public.car_submit_diag_part(uuid, bigint, uuid, integer, integer, text, jsonb, text);')
    // every new parameter has a default, so the callers that do not pass it (an older Edge Function) keep working
    expect(LINES).toContain('p_linked boolean default false')
    expect(LINES).toContain('p_act jsonb default null')
    expect(LINES).toContain('p_car text default null')
  })

  it('every function is a security definer with a fixed search_path (the trigger and the parser are invoker functions with one)', () => {
    for (const name of [
      'car_act_store',
      'installer_activation_linked_hash',
      'installer_activation_car_status',
      'installer_activation_begin',
      'my_installer_activation',
      'admin_installer_activation_list',
      'car_poll_orders',
      'car_submit_diag_part',
      'car_claim_diag_issue',
    ]) {
      const b = body(name)
      expect(b, name).toMatch(/security definer/)
      expect(b, name).toMatch(/set search_path = public/)
    }
    expect(body('car_devices_forget_act')).toMatch(/set search_path = public/)
    expect(body('installer_activation_parse_request')).toMatch(/set search_path = public/)
  })

  it('keeps the moderators\' list behind assert_moderator() and the account\'s own status on its own account', () => {
    expect(body('admin_installer_activation_list')).toMatch(/perform public\.assert_moderator\(\);/)
    const mine = body('my_installer_activation')
    expect(mine).toMatch(/auth\.uid\(\)/)
    expect(mine).not.toMatch(/'other|other_/i) // nothing about another account's screens for a tester
    expect(mine).not.toMatch(/car_hash'/) // never the hash
    expect(mine).not.toMatch(/\bnote\b|account_tag/)
  })

  it('follows the contract\'s order for the re-issue: allow list, revoked, rate limit (counted), then the linked car, then the car limit', () => {
    const b = body('installer_activation_begin')
    const at = (s: string) => b.indexOf(s)
    expect(at("'not_allowed'")).toBeGreaterThan(0)
    expect(at("'not_allowed'")).toBeLessThan(at("'revoked'"))
    expect(at("'revoked'")).toBeLessThan(at("'rate_limited'"))
    expect(at("'rate_limited'")).toBeLessThan(at('insert into public.installer_activation_requests'))
    expect(at('insert into public.installer_activation_requests')).toBeLessThan(at('installer_activation_linked_hash'))
    expect(at('installer_activation_linked_hash')).toBeLessThan(at("'car_limit'"))
    expect(b).toContain("'no_linked_car'")
  })

  it('lets only the intended roles run each function', () => {
    for (const n of INTERNAL) {
      expect(LINES, n).toMatch(new RegExp(`revoke (all|execute) on function public\\.${n}\\([^)]*\\) from public, anon, authenticated, service_role;`))
      expect(LINES, n).not.toMatch(new RegExp(`grant execute on function public\\.${n}`))
    }
    for (const sig of [
      'installer_activation_begin\\(uuid, text, text, boolean\\)',
      'car_poll_orders\\(uuid, bigint, jsonb, jsonb, jsonb\\)',
      'car_submit_diag_part\\(uuid, bigint, uuid, integer, integer, text, jsonb, text, text\\)',
      'car_claim_diag_issue\\(uuid\\)',
    ]) {
      expect(LINES, sig).toMatch(new RegExp(`revoke execute on function public\\.${sig} from public, anon, authenticated;`))
      expect(LINES, sig).toMatch(new RegExp(`grant execute on function public\\.${sig} to service_role;`))
    }
    for (const fn of ['my_installer_activation', 'admin_installer_activation_list']) {
      expect(LINES, fn).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\(\\) from public, anon;`))
      expect(LINES, fn).toMatch(new RegExp(`grant execute on function public\\.${fn}\\(\\) to authenticated;`))
    }
    expect(LINES).not.toMatch(/grant [^;]* to anon/i)
  })

  it('only the diagnostic claim reads the report\'s code, and it returns the hash as hex for the Edge Function', () => {
    expect(body('car_claim_diag_issue')).toMatch(/'car_hash', \(select encode\(c\.car_hash, 'hex'\) from public\.car_diagnostic_cars c where c\.diagnostic_id = d\.id\)/)
    expect([...LINES.matchAll(/car_diagnostic_cars/g)].length).toBeGreaterThan(3)
    expect(body('car_poll_orders')).not.toMatch(/car_diagnostic_cars/)
  })
})
