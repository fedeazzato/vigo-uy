// Migration 0100 (installer reports: the per-source limit of `pair`, specs/installer-reports.md R10, issue #189). The rules themselves
// (20 an hour per source, the 21st refused with retry_after, another source untouched, the global 200 still in force, housekeeping)
// are run against a real Postgres by scripts/db-checks/installer_reports.mjs; this test reads the migration and holds the shape that
// keeps the feature safe: a table nobody but the service role reaches, only a keyed hash in it (never an address), one function with the
// new optional argument and no older overload, a refused call that records nothing, and the privileges.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.entries(FILES).find(([name]) => name.endsWith('/0100_installer_pair_source_limit.sql'))?.[1] ?? ''
const CODE = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

describe('migration 0100 (per-source limit of pair)', () => {
  it('is found, follows 0099 and is the only 0100', () => {
    expect(SQL.length).toBeGreaterThan(1000)
    const names = Object.keys(FILES).map((n) => n.split('/').pop() ?? '')
    expect(names).toContain('0099_installer_reports.sql')
    expect(names.filter((n) => n.startsWith('0100_'))).toHaveLength(1)
  })

  it('stops with a clear message without 0099', () => {
    expect(CODE).toMatch(/to_regclass\('public\.installer_sign_ins'\) is null/)
    expect(SQL).toContain('migration 0100 needs 0099 first')
  })

  it('creates one table: a keyed hash and a time, row level security, no grants, no policies', () => {
    const created = [...CODE.matchAll(/create table (?:if not exists )?public\.([a-z_]+)/g)].map((m) => m[1])
    expect(created).toEqual(['installer_pair_sources'])
    expect(CODE).toMatch(/source text not null check \(source ~ '\^\[0-9a-f\]\{32\}\$'\)/)
    expect(CODE).not.toMatch(/\binet\b|\bcidr\b|\bip\b/i) // no column that could hold an address
    expect(CODE).toContain('alter table public.installer_pair_sources enable row level security;')
    expect(CODE).toContain('revoke all on public.installer_pair_sources from public, anon, authenticated;')
    expect(CODE).not.toMatch(/create policy/i)
    expect(CODE).not.toMatch(/grant\s+[^;]*\bon\s+(table\s+)?public\.installer_pair_sources/i)
  })

  it('drops the one-argument function and defines the two-argument one with a default, so no overload is left', () => {
    expect(CODE).toContain('drop function if exists public.request_installer_sign_in(text);')
    expect(CODE).toContain('create or replace function public.request_installer_sign_in(p_secret_hash text, p_source text default null)')
    expect(CODE.indexOf('drop function if exists public.request_installer_sign_in(text)')).toBeLessThan(
      CODE.indexOf('create or replace function public.request_installer_sign_in(')
    )
  })

  it('is a security definer with a fixed search_path, and validates the source before using it', () => {
    const fn = CODE.slice(CODE.indexOf('create or replace function public.request_installer_sign_in('), CODE.lastIndexOf('$$;'))
    expect(fn).toMatch(/security definer\s+set search_path = public/)
    expect(fn).toContain("p_source !~ '^[0-9a-f]{32}$'")
    expect(fn).toMatch(/per_source_limit constant integer := 20;/)
    expect(fn).toMatch(/global_limit constant integer := 200;/)
  })

  it('checks the source before it issues anything, then the global limit, and records the source only when a code is issued', () => {
    const fn = CODE.slice(CODE.indexOf('create or replace function public.request_installer_sign_in('), CODE.lastIndexOf('$$;'))
    const bySource = fn.indexOf('from public.installer_pair_sources where source = p_source')
    const global = fn.indexOf('from public.installer_sign_ins where created_at > now()')
    const issue = fn.indexOf('insert into public.installer_sign_ins')
    const record = fn.indexOf('insert into public.installer_pair_sources')
    expect(bySource).toBeGreaterThan(0)
    expect(bySource).toBeLessThan(global)
    expect(global).toBeLessThan(issue)
    expect(issue).toBeLessThan(record) // nothing is recorded for a refused call: the table cannot be flooded
    expect(fn.match(/insert into public\.installer_pair_sources/g)).toHaveLength(1)
  })

  it('keeps the earlier housekeeping and removes source rows after two hours', () => {
    expect(CODE).toContain("delete from public.installer_pair_sources where created_at < now() - interval '2 hours';")
    for (const kept of ['installer_sign_ins', 'installer_reports', 'installer_report_starts', 'installer_claim_attempts']) {
      expect(CODE).toContain(`delete from public.${kept}`)
    }
  })

  it('answers a refusal as the existing shape (rate_limited, hour) with retry_after, capped at an hour', () => {
    expect(CODE.match(/'error', 'rate_limited'/g)).toHaveLength(2)
    expect(CODE.match(/'limit', 'hour'/g)).toHaveLength(2)
    expect(CODE.match(/'retry_after', least\(3600, greatest\(1,/g)).toHaveLength(2)
  })

  it('lets only the service role execute the function', () => {
    expect(CODE).toContain('revoke execute on function public.request_installer_sign_in(text, text) from public, anon, authenticated;')
    expect(CODE).toContain('grant execute on function public.request_installer_sign_in(text, text) to service_role;')
    expect(CODE).not.toMatch(/grant execute[^;]*to (anon|authenticated|public)/)
  })
})
