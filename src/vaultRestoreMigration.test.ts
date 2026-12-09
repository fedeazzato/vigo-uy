// Migration 0098 (Bóveda: restore requests, specs/vault-restore.md). The rules themselves (limits, expiry, who may answer, the
// answer wiped by every way a request ends) are run against a real Postgres by scripts/db-checks/vault_restore.mjs; this test reads
// the migration (like vaultAccess.test.ts) and holds the shape that keeps the sealed answer where it belongs: a table no client can
// read the answer of, a constraint and a trigger that wipe it, a poll that hands it over only while «answered», definer functions
// with a fixed search_path, who may execute what, and the notice kinds of every earlier migration still allowed.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.entries(FILES).find(([name]) => name.endsWith('/0098_vault_restore.sql'))?.[1] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

const CAR = ['car_vault_restore_request', 'car_vault_restore_poll', 'car_vault_restore_finish']
const OWNER = ['answer_car_vault_restore', 'reject_car_vault_restore']
const INTERNAL = ['vault_restore_sweep', 'vault_restore_wipe_answer']

/** The text of `create function public.<name>(` up to its closing `$$;`. */
function body(name: string): string {
  const start = LINES.indexOf(`create function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0098 (restore requests)', () => {
  it('is found, and is the next number after 0097', () => {
    expect(SQL.length).toBeGreaterThan(1000)
    const names = Object.keys(FILES).map((n) => n.split('/').pop() ?? '')
    expect(names).toContain('0097_installer_activation_car_code.sql')
    expect(names.filter((n) => n.startsWith('0098_'))).toHaveLength(1)
  })

  it('creates one table, with row level security and no client write', () => {
    const created = [...LINES.matchAll(/create table (?:if not exists )?public\.([a-z_]+)/g)].map((m) => m[1])
    expect(created).toEqual(['vault_restore_requests'])
    expect(LINES).toContain('alter table public.vault_restore_requests enable row level security;')
    expect(LINES).toContain('revoke all on public.vault_restore_requests from anon, authenticated;')
    expect(LINES).not.toMatch(/grant\s+(all|insert|update|delete)[^;]*\son\s+(table\s+)?public\.vault_restore_requests/i)
    expect(LINES).not.toMatch(/create (or replace )?view/i)
  })

  it('grants the owner the columns of a request and never the answer', () => {
    const grant = /grant select \(([^)]*)\)\s+on public\.vault_restore_requests to authenticated;/.exec(LINES)
    expect(grant).not.toBeNull()
    const columns = grant![1].split(',').map((c) => c.trim())
    expect(columns).toEqual(
      expect.arrayContaining(['id', 'user_id', 'device_id', 'car_epk', 'tag', 'state', 'result', 'expires_at'])
    )
    for (const secret of ['epk', 'iv', 'ciphertext']) expect(columns).not.toContain(secret)
    expect(LINES).toMatch(/create policy "owners can select their restore requests"[^;]*using \(user_id = auth\.uid\(\)\)/)
  })

  it('keeps the answer only while «answered», by a constraint and by a trigger', () => {
    expect(LINES).toMatch(
      /constraint vault_restore_answer_only_while_answered check \(\s*case when state = 'answered'\s+then epk is not null and iv is not null and ciphertext is not null and answered_at is not null\s+else epk is null and iv is null and ciphertext is null\s+end\s*\)/
    )
    const wipe = body('vault_restore_wipe_answer')
    expect(wipe).toMatch(/if new\.state <> 'answered' then\s+new\.epk := null;\s+new\.iv := null;\s+new\.ciphertext := null;/)
    expect(LINES).toMatch(/create trigger vault_restore_10_wipe_answer\s+before update on public\.vault_restore_requests/)
    // It fires before the write limit (name order), and only a pending → answered move counts as a vault write.
    expect(LINES).toMatch(
      /create trigger vault_restore_20_write_limit\s+before update on public\.vault_restore_requests\s+for each row when \(old\.state = 'pending' and new\.state = 'answered'\)\s+execute function public\.enforce_vault_write_limit\(\)/
    )
  })

  it('allows one open request per screen', () => {
    expect(LINES).toMatch(/create unique index vault_restore_one_open_per_device\s+on public\.vault_restore_requests \(device_id\) where state in \('pending', 'answered'\)/)
  })

  it('makes every function a security definer (but the wipe trigger) with a fixed search_path', () => {
    for (const name of [...CAR, ...OWNER, 'vault_restore_sweep']) {
      const b = body(name)
      expect(b, name).toMatch(/security definer/)
      expect(b, name).toMatch(/set search_path = public/)
    }
    expect(body('vault_restore_wipe_answer')).not.toMatch(/security definer/)
  })

  it('lets only the service role run the car functions, a signed-in account the owner ones, nobody the internal ones', () => {
    for (const name of CAR) {
      expect(LINES).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`))
      expect(LINES).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to service_role;`))
      expect(LINES).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to (anon|authenticated|public)`))
    }
    for (const name of OWNER) {
      expect(LINES).toMatch(new RegExp(`revoke execute on function public\\.${name}\\([^)]*\\) from public, anon;`))
      expect(LINES).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`))
      expect(LINES).not.toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to (anon|public|service_role)`))
    }
    for (const name of INTERNAL) {
      expect(LINES).toMatch(new RegExp(`revoke execute on function public\\.${name}\\(\\) from public, anon, authenticated, service_role;`))
    }
  })

  it('starts every car function with the signed-device guard, and the poll on the poll budget', () => {
    for (const name of CAR) expect(body(name), name).toMatch(/begin\s+select \* into g from public\.car_device_accept\(p_device_id, p_ts/)
    expect(body('car_vault_restore_poll')).toContain("car_device_accept(p_device_id, p_ts, 'poll')")
    expect(body('car_vault_restore_request')).not.toContain("'poll'")
  })

  it('hands the answer over only in the poll of the screen that asked, and only while «answered»', () => {
    const poll = body('car_vault_restore_poll')
    expect(poll).toMatch(/r\.id = p_request_id and r\.device_id = p_device_id/)
    const answered = /if v_state = 'answered' then\s+return jsonb_build_object\([^;]*'ciphertext', v_ct\);\s+end if;\s+return jsonb_build_object\('state', v_state, 'expires_in', v_left\);/
    expect(poll).toMatch(answered)
    // No other function reads the answer columns.
    for (const name of [...CAR.filter((n) => n !== 'car_vault_restore_poll'), 'vault_restore_sweep', 'reject_car_vault_restore']) {
      expect(body(name), name).not.toMatch(/\b(epk|iv|ciphertext)\b/)
    }
  })

  it('lets only the account that connected the screen answer, and only a pending request', () => {
    const answer = body('answer_car_vault_restore')
    expect(answer).toMatch(/r\.id = p_request_id and r\.user_id = auth\.uid\(\) for update/)
    expect(answer).toMatch(/v_row\.state <> 'pending' or v_row\.expires_at <= now\(\)/)
    expect(answer).toMatch(/d\.revoked_at is null/)
    expect(answer).toMatch(/public\.car_vault_recipient\(v_row\.device_id\) is distinct from auth\.uid\(\)/)
    expect(body('reject_car_vault_restore')).toMatch(/user_id = auth\.uid\(\) and state in \('pending', 'answered'\)/)
  })

  it('asks the vault only whether a key exists (the narrow exception), in the one function that reads it', () => {
    const readers = [...CAR, ...OWNER, ...INTERNAL].filter((n) => /\bvault_(items|inbox|inbox_keys|keys)\b/.test(body(n)))
    expect(readers).toEqual(['car_vault_restore_request'])
    expect(body('car_vault_restore_request')).toMatch(/exists \(select 1 from public\.vault_items i where/)
  })

  it('keeps the daily limits and the ten-minute life of the design', () => {
    const req = body('car_vault_restore_request')
    expect(req).toContain("ttl constant interval := interval '10 minutes'")
    expect(req).toContain('max_per_device constant integer := 6')
    expect(req).toContain('max_per_user constant integer := 10')
    expect(body('answer_car_vault_restore')).toContain("now() + interval '3 minutes'")
  })

  it('writes the notice kind and keeps every kind the earlier migrations allow', () => {
    const earlier = /alter table public\.notifications add constraint notifications_kind_check\s+check \(kind in \(([^)]*)\)\);/.exec(
      Object.entries(FILES).find(([n]) => n.endsWith('/0091_car_release_steps.sql'))![1].replace(/--.*$/gm, '')
    )
    const now = /alter table public\.notifications add constraint notifications_kind_check\s+check \(kind in \(([^)]*)\)\);/.exec(LINES)
    expect(earlier && now).toBeTruthy()
    const kinds = (m: RegExpExecArray) => m[1].split(',').map((k) => k.trim().replace(/'/g, '')).filter(Boolean)
    expect(kinds(now!)).toEqual([...kinds(earlier!), 'car_vault_restore'])
  })

  it('says nothing about how a car is identified or what its keys protect beyond the site', () => {
    expect(SQL).not.toMatch(/persist\.|getprop|\bimei\b|\bvin\b|keystore/i)
  })
})
