// specs/car-link-phase0.md, "Consent at activation" (issue #202): what migration 0103 must never become. The rules themselves are run against
// a real Postgres by scripts/db-checks/car_link_consent.mjs; this test reads the migration and holds its shape: the consent needs an install
// code issued to the caller moments before, the silent link re-checks the role, the vehicle, the «no screen of this car» rule and the cap
// under the vehicle lock, the reply of the anon code request does not change, the anon surface does not grow, nothing is granted to a client.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0103_car_link_consent.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

/** The body of `function public.<name>(` up to its closing `$$;`. */
function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0103 (the screen connects with the consent given at activation)', () => {
  it('is found and says it is not applied without the lead\'s OK', () => {
    expect(SQL.length).toBeGreaterThan(1000)
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('keeps the consents out of every client: RLS on, no policy, no grant', () => {
    expect(LINES).toMatch(/create table if not exists public\.car_link_consents \(/)
    expect(LINES).toMatch(/alter table public\.car_link_consents enable row level security;/)
    expect(LINES).toMatch(/revoke all on table public\.car_link_consents from public, anon, authenticated;/)
    expect(LINES).not.toMatch(/create policy/i)
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.car_/i)
  })

  it('installer_link_consent: signed in, an install code for that car in the last hour, control of the car, a 48-hour window', () => {
    const b = body('installer_link_consent')
    expect(b).toMatch(/window_len constant interval := interval '48 hours';/)
    expect(b).toMatch(/if v_uid is null then\s+raise exception 'No autorizado\.';/)
    expect(b).toMatch(/v_hash := public\.installer_activation_parse_request\(p_request\);/)
    expect(b).toMatch(/from public\.installer_activation_issues i\s+where i\.user_id = v_uid and i\.car_hash = v_hash and i\.created_at > now\(\) - interval '1 hour'/)
    expect(b).toMatch(/v_reason := 'view_only';/)
    expect(b).toMatch(/v_reason := 'linked';/)
    expect(b).toMatch(/m\.car_role = 'control'/)
  })

  it('request_car_pairing: the silent link re-checks everything under the vehicle lock and spends the consent', () => {
    const b = body('request_car_pairing')
    const pick = b.indexOf('from public.car_link_consents c')
    const lock = b.indexOf('perform 1 from public.vehicles v where v.id = v_consent.vehicle_id for update;')
    const insert = b.indexOf('insert into public.car_devices')
    expect(pick).toBeGreaterThan(0)
    expect(lock).toBeGreaterThan(pick)
    expect(insert).toBeGreaterThan(lock)
    const checks = b.slice(lock, insert)
    expect(checks).toMatch(/not public\.is_user_banned\(v_consent\.user_id\)/)
    expect(checks).toMatch(/m\.vehicle_id = v_consent\.vehicle_id and m\.user_id = v_consent\.user_id/)
    expect(checks).toMatch(/m\.car_role = 'control'/)
    expect(checks).toMatch(/and not exists \(\s+select 1 from public\.car_devices d\s+where d\.vehicle_id = v_consent\.vehicle_id and d\.revoked_at is null and d\.act_car_hash = v_hash/)
    expect(checks).toMatch(/\) < max_devices/)
    expect(b).toMatch(/where c\.car_hash = v_hash and c\.used_at is null and c\.expires_at > now\(\)/)
    expect(b).toMatch(/set used_at = now\(\), device_id = v_device/)
    // a silent link never replaces a screen
    expect(b).not.toMatch(/revoked_at = now\(\)/)
    expect(b).toMatch(/max_devices constant integer := 3;/)
  })

  it('request_car_pairing: no new refusal, and the reply is 0045\'s', () => {
    const b = body('request_car_pairing')
    expect(LINES).toMatch(/function public\.request_car_pairing\(p_public_key text, p_device_name text default null, p_act text default null\)/)
    expect(b.match(/raise exception/g)).toHaveLength(4)
    expect(b).toMatch(/jsonb_build_object\(\s+'code', v_code,\s+'expires_at', v_expires,\s+'ttl_seconds', extract\(epoch from ttl\)::integer\s+\)/)
  })

  it('keeps the anon surface: anon may only request a code; the consent is for signed-in accounts', () => {
    expect(LINES).toMatch(/grant execute on function public\.request_car_pairing\(text, text, text\) to anon, authenticated;/)
    expect(LINES).toMatch(/revoke execute on function public\.installer_link_consent\(text, boolean\) from public, anon;/)
    expect(LINES).toMatch(/grant execute on function public\.installer_link_consent\(text, boolean\) to authenticated;/)
    const grantsToAnon = [...LINES.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to ([^;]*);/g)]
      .filter((m) => /\banon\b/.test(m[2]))
      .map((m) => m[1])
    expect(grantsToAnon).toEqual(['request_car_pairing'])
    expect(LINES).not.toMatch(/drop function/)
  })
})
