// The vault rule, enforced over the migrations (CLAUDE.md «Bóveda»; narrow exception: specs/vault-find-key.md).
import { describe, it, expect } from 'vitest'
import { ALLOWED, checkVaultAccess, readSchema, type Migration } from './test/vaultAccess'

const files = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const migrations: Migration[] = Object.entries(files).map(([path, sql]) => ({
  name: path.split('/').pop() ?? path,
  sql,
}))

describe('the vault rule over the migrations', () => {
  it('reads the migrations', () => {
    const schema = readSchema(migrations)
    expect(migrations.map((m) => m.name)).toEqual(
      expect.arrayContaining(['0046_secret_vault.sql', '0093_vault_find_key.sql'])
    )
    expect(schema.problems).toEqual([])
    // Every listed function is really there, as a definer function: a stale entry would be a hole waiting for a name.
    for (const name of Object.keys(ALLOWED)) {
      expect(schema.functions.filter((f) => f.name === name).map((f) => f.definer)).toEqual([true])
    }
    // The old signature is gone: one car_vault_inbox_put only.
    expect(schema.functions.filter((f) => f.name === 'car_vault_inbox_put').map((f) => f.key)).toEqual([
      'car_vault_inbox_put/8',
    ])
  })

  it('no function or view reads a vault table beyond the listed exceptions', () => {
    expect(checkVaultAccess(migrations)).toEqual([])
  })
})

// The check itself: each of these must be refused when it is added after the real migrations.
describe('what the check refuses', () => {
  const real = readSchema(migrations).functions.find((f) => f.name === 'car_vault_key_status')!.body
  const status = (body: string): Migration => ({
    name: '9999_changed.sql',
    sql: `create or replace function public.car_vault_key_status(p_device_id uuid, p_ts bigint, p_refs text[])
returns jsonb language plpgsql security definer as $$${body}$$;`,
  })
  const refusals = (extra: Migration) => checkVaultAccess([...migrations, extra])

  it('accepts the function as it is', () => {
    expect(refusals(status(real))).toEqual([])
  })

  it.each([
    [
      'the ciphertext in the answer',
      "'saved', v_saved,",
      "'saved', v_saved, 'data', (select i.ciphertext from public.vault_items i limit 1),",
    ],
    [
      'a ciphertext column read into the count',
      'count(*), count(*) filter',
      'count(i.ciphertext), count(*) filter',
    ],
    ['an unqualified secret column', 'max(i.updated_at)', 'max(wrapped_dk)'],
    ['a whole row', 'max(i.updated_at)', 'max(to_jsonb(i)::text)'],
    ['every column of a row', 'max(i.updated_at)', 'max(row(i.*)::text)'],
    ['another answer key', "'owner', v_owner,", "'owner', v_owner, 'user_id', v_user,"],
    ['another kind of return', "return jsonb_build_object('error', 'no_owner');", 'return to_jsonb(v_user);'],
    [
      'another table',
      'select p.display_name',
      'perform 1 from public.vault_keys v where v.user_id = v_user; select p.display_name',
    ],
    ['dynamic SQL', 'select p.display_name', "execute 'select 1'; select p.display_name"],
    ['an unlisted state', "else 'no'", "else 'hidden'"],
  ])('%s', (_name, from, to) => {
    expect(real).toContain(from)
    expect(refusals(status(real.replace(from, to)))).not.toEqual([])
  })

  it.each([
    [
      'a new definer function reading the vault',
      `create function public.peek() returns text language sql security definer
       as $$ select ciphertext from public.vault_items limit 1 $$;`,
    ],
    [
      'a function without definer that another could call',
      `create function public.peek() returns bigint language sql as $$ select count(*) from vault_keys $$;`,
    ],
    ['a view', 'create view public.peek as select user_id from public.vault_items;'],
    [
      'a new table with ciphertext that is not listed',
      'create table public.vault_more (user_id uuid, ciphertext text);',
    ],
    [
      'dynamic SQL that builds a vault read',
      `create function public.peek() returns void language plpgsql security definer
       as $$ begin execute 'select 1 from public.vault_items'; end $$;`,
    ],
    ['definer added afterwards', 'alter function public.touch_vault_item() security definer;'],
  ])('%s', (_name, sql) => {
    expect(refusals({ name: '9999_added.sql', sql })).not.toEqual([])
  })

  it('is not fooled by comments or strings', () => {
    const sql = `-- create view public.v as select * from public.vault_items;
      create function public.hello() returns text language sql security definer as $$ select 'vault_items' $$;`
    expect(refusals({ name: '9999_harmless.sql', sql })).toEqual([])
  })
})
