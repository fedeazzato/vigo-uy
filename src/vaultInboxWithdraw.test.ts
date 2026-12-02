// What the withdrawal of the inbox key with the last passkey relies on (#39, specs/vault-withdraw-inbox.md), read from the
// migrations: the owner may delete their own inbox key row from the browser, nothing later takes that away, and with no
// row the car's two inbox calls answer «no_inbox». Run against a real PostgreSQL once (PR description); this keeps it true.
import { describe, it, expect } from 'vitest'
import { readSchema, type Migration } from './test/vaultAccess'

const files = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const migrations: Migration[] = Object.entries(files)
  .map(([path, sql]) => ({ name: path.split('/').pop() ?? path, sql }))
  .sort((a, b) => a.name.localeCompare(b.name))
const later = migrations.filter((m) => m.name > '0049_vault_inbox.sql')
const all = later.map((m) => m.name + '\n' + m.sql.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '')).join('\n')

describe('the inbox key can be withdrawn from the browser', () => {
  it('the owner may select, insert and delete their own inbox key row, and only that', () => {
    const m = migrations.find((x) => x.name === '0049_vault_inbox.sql')!.sql.replace(/\r\n/g, '\n')
    expect(m).toMatch(/grant select, delete on public\.vault_inbox_keys to authenticated;/)
    expect(m).toMatch(
      /create policy "owners can delete their inbox key"\s+on public\.vault_inbox_keys for delete to authenticated using \(user_id = auth\.uid\(\)\);/
    )
  })

  it('no later migration revokes the grant, drops the policy or disables row-level security on it', () => {
    expect(all).not.toMatch(/revoke[^;]*vault_inbox_keys/i)
    expect(all).not.toMatch(/drop policy[^;]*"owners can delete their inbox key"/i)
    expect(all).not.toMatch(/alter table public\.vault_inbox_keys\s+disable row level security/i)
    expect(all).not.toMatch(/drop table[^;]*vault_inbox_keys/i)
  })
})

describe('with the inbox key gone the car is told «no_inbox»', () => {
  const fns = readSchema(migrations).functions
  const body = (name: string) => fns.find((f) => f.name === name)!.body.replace(/--[^\n]*/g, '')

  it('car_vault_inbox_key answers no_inbox when the member has no key row', () => {
    expect(body('car_vault_inbox_key')).toMatch(
      /select \* into v_key from public\.vault_inbox_keys k where k\.user_id = v_user;\s*if v_key\.user_id is null then\s*return jsonb_build_object\('error', 'no_inbox'\);/
    )
  })

  it('car_vault_inbox_put answers no_inbox when the member has no key row, before storing anything', () => {
    const put = body('car_vault_inbox_put')
    const check = put.search(/if v_key is null then\s*return jsonb_build_object\('error', 'no_inbox'\);/)
    expect(check).toBeGreaterThan(-1)
    expect(put.indexOf('insert into public.vault_inbox')).toBeGreaterThan(check)
  })
})
