// The Dashcam-key calls (0092, specs/vault-keys.md): which statements they send. The database's own rules are checked
// against Postgres (the spec's test plan); here, that the page only adds, addresses one row, and reports what happened.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const sent = vi.hoisted((): { calls: unknown[][]; result: { data: unknown; error: unknown } } => ({
  calls: [],
  result: { data: null, error: null },
}))

vi.mock('../supabaseClient', () => {
  // Every builder method records itself and returns the chain; awaiting it gives the prepared result.
  const chain: Record<string, unknown> = {
    then: (resolve: (r: unknown) => unknown) => resolve(sent.result),
  }
  for (const method of ['select', 'insert', 'update', 'delete', 'eq']) {
    chain[method] = (...args: unknown[]) => {
      sent.calls.push([method, ...args])
      return chain
    }
  }
  return {
    supabase: {
      from: (table: string) => {
        sent.calls.push(['from', table])
        return chain
      },
    },
  }
})

import {
  KEY_ALREADY_GONE_MESSAGE,
  KEY_SAVED_ELSEWHERE_MESSAGE,
  addDashcamKey,
  deleteDashcamKey,
  fetchDashcamKeys,
  setDashcamKeyRef,
} from './vaultApi'

const REF = 'eb0255d83d384bf30214e68b6c5149c5'
const row = { ref: REF, version: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'CT' }

beforeEach(() => {
  sent.calls = []
  sent.result = { data: null, error: null }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('dashcam key calls', () => {
  it('reads the ref with each key', async () => {
    sent.result = { data: [], error: null }
    await expect(fetchDashcamKeys()).resolves.toEqual({ keys: [], error: null })
    expect(sent.calls).toEqual([
      ['from', 'vault_items'],
      ['select', 'kind, ref, version, iv, ciphertext, updated_at'],
      ['eq', 'kind', 'dashcam_recovery'],
    ])
  })

  it('adds with an insert only: no update, no upsert', async () => {
    await expect(addDashcamKey(row)).resolves.toEqual({ error: null })
    expect(sent.calls).toEqual([
      ['from', 'vault_items'],
      ['insert', { kind: 'dashcam_recovery', ...row }],
    ])
  })

  it('a key added meanwhile (unique violation) asks to try again', async () => {
    sent.result = { data: null, error: { code: '23505', message: 'duplicate key value' } }
    await expect(addDashcamKey(row)).resolves.toEqual({ error: KEY_SAVED_ELSEWHERE_MESSAGE })
  })

  it("the database's cap message reaches the owner, with the owner's name for the key", async () => {
    const message = 'Tu bóveda ya tiene 6 claves de la dashcam. Borrá una antes de guardar otra.'
    sent.result = { data: null, error: { code: 'P0001', message } }
    await expect(addDashcamKey(row)).resolves.toEqual({
      error: 'Tu Bóveda ya tiene 6 claves de privacidad. Borrá una antes de guardar otra.',
    })
  })

  it('fills a reference in one row and sends nothing else', async () => {
    await expect(setDashcamKeyRef(row.iv, REF)).resolves.toEqual({ error: null })
    expect(sent.calls).toEqual([
      ['from', 'vault_items'],
      ['update', { ref: REF }],
      ['eq', 'kind', 'dashcam_recovery'],
      ['eq', 'iv', row.iv],
    ])
  })

  it('deletes one row, and says when it was not there', async () => {
    sent.result = { data: [{ iv: row.iv }], error: null }
    await expect(deleteDashcamKey(row.iv)).resolves.toEqual({ error: null })
    expect(sent.calls).toEqual([
      ['from', 'vault_items'],
      ['delete'],
      ['eq', 'kind', 'dashcam_recovery'],
      ['eq', 'iv', row.iv],
      ['select', 'iv'],
    ])
    sent.result = { data: [], error: null }
    await expect(deleteDashcamKey(row.iv)).resolves.toEqual({ error: KEY_ALREADY_GONE_MESSAGE })
  })
})
