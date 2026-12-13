// specs/car-link-phase0.md, "Same car replaces its old screens" (issue #196): what migration 0102 must never become. The rules themselves are
// run against a real Postgres by scripts/db-checks/car_pairing_same_car.mjs; this test reads the migration and holds its shape: only the
// claimer's own vehicle is touched, the replacement comes before the cap, the anon surface does not grow, one overload each, the request
// code is optional and never a refusal, and nothing new is granted to a client.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0102_car_pairing_same_car.sql', {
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

describe('migration 0102 (the same car replaces its old screens)', () => {
  it('is found and says it is not applied without the lead\'s OK', () => {
    expect(SQL.length).toBeGreaterThan(1000)
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('adds the hash to the pairing request only, and grants it to nobody', () => {
    expect(LINES).toMatch(
      /alter table public\.car_pairing_requests\s+add column if not exists act_car_hash bytea check \(act_car_hash is null or octet_length\(act_car_hash\) = 10\);/
    )
    expect(LINES).not.toMatch(/grant\s+(all|select|insert|update|delete)[^;]*\son\s+(table\s+)?public\.car_(pairing_requests|devices)\b/i)
    expect(LINES).not.toMatch(/create policy/i)
  })

  it('request_car_pairing: p_act is optional and parsed by the 0097 checker, which never raises; the reply is unchanged', () => {
    expect(LINES).toMatch(/drop function if exists public\.request_car_pairing\(text, text\);/)
    expect(LINES).toMatch(/function public\.request_car_pairing\(p_public_key text, p_device_name text default null, p_act text default null\)/)
    const b = body('request_car_pairing')
    expect(b).toMatch(/v_hash := public\.installer_activation_parse_request\(p_act\);/)
    // no new refusal: the same four raises as 0045
    expect(b.match(/raise exception/g)).toHaveLength(4)
    expect(b).toMatch(/jsonb_build_object\(\s+'code', v_code,\s+'expires_at', v_expires,\s+'ttl_seconds', extract\(epoch from ttl\)::integer\s+\)/)
  })

  it('claim_car_pairing: replaces only active screens of the claimer\'s vehicle with the same hash, under the vehicle lock, before the cap', () => {
    const b = body('claim_car_pairing')
    const lock = b.indexOf('perform 1 from public.vehicles v where v.id = v_vehicle for update;')
    const replace = b.indexOf('update public.car_devices d')
    const cap = b.indexOf('>= max_devices then')
    expect(lock).toBeGreaterThan(0)
    expect(replace).toBeGreaterThan(lock)
    expect(cap).toBeGreaterThan(replace)
    const update = b.slice(replace, b.indexOf(';', replace))
    expect(update).toMatch(/set revoked_at = now\(\), revoked_by = auth\.uid\(\)/)
    expect(update).toMatch(/where d\.vehicle_id = v_vehicle\s+and d\.revoked_at is null\s+and d\.act_car_hash = v_req\.act_car_hash/)
    expect(b).toMatch(/if v_req\.act_car_hash is not null then/)
    // the vehicle is the caller's own membership, never anything the car sent
    expect(b).toMatch(/select m\.vehicle_id into v_vehicle\s+from public\.vehicle_members m\s+where m\.user_id = auth\.uid\(\);/)
    expect(b).toMatch(/max_devices constant integer := 3;/)
    expect(b).toMatch(/'device_id', v_device, 'name', v_name, 'replaced', v_replaced/)
  })

  it('says «Vigo» and «pantallas» in its own sentences (CLAUDE.md, Language rule)', () => {
    expect(body('claim_car_pairing')).toMatch(
      /raise exception 'Tu Vigo ya tiene % pantallas conectadas\. Desconectá una antes de conectar otra\.', max_devices;/
    )
  })

  it('keeps the anon surface: anon may only request a code; one overload each', () => {
    expect(LINES).toMatch(/grant execute on function public\.request_car_pairing\(text, text, text\) to anon, authenticated;/)
    expect(LINES).toMatch(/revoke execute on function public\.claim_car_pairing\(text, text\) from public, anon;/)
    expect(LINES).toMatch(/grant execute on function public\.claim_car_pairing\(text, text\) to authenticated;/)
    const grantsToAnon = [...LINES.matchAll(/grant execute on function public\.(\w+)\([^)]*\) to ([^;]*);/g)]
      .filter((m) => /\banon\b/.test(m[2]))
      .map((m) => m[1])
    expect(grantsToAnon).toEqual(['request_car_pairing'])
    expect(LINES.match(/function public\.request_car_pairing\(p_public_key/g)).toHaveLength(1)
    expect(LINES.match(/function public\.claim_car_pairing\(p_code/g)).toHaveLength(1)
  })
})
