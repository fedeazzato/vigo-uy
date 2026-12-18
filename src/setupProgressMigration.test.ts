// specs/setup-checklist.md R6 (issue #217): what migration 0140 must never become. Its rules are run against a real Postgres by
// scripts/db-checks/setup_progress.mjs; this test holds the shape: the caller only, no ids or car hash out, no vault table, authenticated only.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0140_my_setup_progress.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

describe('migration 0140 (my_setup_progress)', () => {
  it('is found and says it is not applied without the lead\'s OK', () => {
    expect(SQL.length).toBeGreaterThan(500)
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('reads only the caller\'s own rows, and the consent only for the caller\'s current vehicle', () => {
    expect(LINES).toMatch(/v_uid uuid := auth\.uid\(\);/)
    expect(LINES).toMatch(/if v_uid is null then\s+return null;/)
    expect(LINES).toMatch(/installer_activation_accounts a where a\.user_id = v_uid and a\.revoked_at is null/)
    expect(LINES).toMatch(/installer_activation_cars c where c\.user_id = v_uid/)
    expect(LINES).toMatch(/where c\.user_id = v_uid and c\.vehicle_id = v_vehicle/)
    // every `where` on a table filters by the caller
    for (const m of LINES.matchAll(/from public\.(\w+) (\w+)\s+where ([^;]*)/g)) {
      expect(m[3], m[1]).toMatch(/user_id = v_uid/)
    }
  })

  it('returns no id, no car hash, no device: only the flags, a count, a date and «used»', () => {
    const out = LINES.slice(LINES.indexOf('return jsonb_build_object('))
    expect(out).not.toMatch(/car_hash|device_id|vehicle_id|user_id|v_vehicle/)
    expect(out).toMatch(/'allowed', v_allowed, 'cars', v_cars/)
    expect(out).toMatch(/'expires_at', v_expires, 'used', v_used is not null/)
  })

  it('names no vault table (the vault exception list is the lead\'s, src/test/vaultAccess.ts)', () => {
    expect(LINES).not.toMatch(/vault_/)
  })

  it('creates no table and grants nothing but EXECUTE to authenticated', () => {
    expect(LINES).not.toMatch(/create table|create policy|create view/i)
    expect(LINES).toMatch(/revoke execute on function public\.my_setup_progress\(\) from public, anon;/)
    expect(LINES).toMatch(/grant execute on function public\.my_setup_progress\(\) to authenticated;/)
    expect(LINES.match(/\bgrant\b/gi)).toHaveLength(1)
    expect(LINES).toMatch(/security definer\s+set search_path = public/)
  })
})
