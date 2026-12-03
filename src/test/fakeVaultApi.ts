// Test-only in-memory stand-in for lib/vault/vaultApi with the car's inbox calls, shared by the tests of the Bóveda screens
// (VaultPage, the «Agregar una clave» choice, the typing way and the car way). Build it inside `vi.mock('.../vaultApi', ...)`.
import { vi } from 'vitest'
import type { VaultCarConfirmRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../types'
import { fakeDashcamApi } from './fakeDashcamApi'

export interface FakeVaultApiDb {
  keys: VaultKeyRow[]
  items: VaultItemRow[]
  inboxKey: { key_id: string; public_key: string; created_at: string } | null
  inbox: VaultInboxRow[]
  /** How many times the inbox was read: nothing may read it with the car way switched off. */
  inboxFetches: number
  requests: VaultCarConfirmRow[]
  rejected: string[]
  /** Every payload a flow sent. */
  sent: unknown[]
}

export function fakeVaultApi(db: FakeVaultApiDb) {
  return {
    ...fakeDashcamApi(db),
    fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
    insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
      db.sent.push(row)
      db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
      return Promise.resolve({ error: null })
    }),
    deleteVaultKey: vi.fn((id: string) => {
      db.keys = db.keys.filter((k) => k.credential_id !== id)
      return Promise.resolve({ error: null })
    }),
    saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
      db.sent.push(item)
      db.items = [
        ...db.items.filter((i) => i.kind !== item.kind),
        { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' },
      ]
      return Promise.resolve({ error: null })
    }),
    deleteVaultItem: vi.fn((kind: string) => {
      db.items = db.items.filter((i) => i.kind !== kind)
      return Promise.resolve({ error: null })
    }),
    fetchInbox: vi.fn(() => {
      db.inboxFetches++
      return Promise.resolve({ key: db.inboxKey, rows: [...db.inbox], error: null as string | null })
    }),
    publishInboxKey: vi.fn((publicKey: string) => {
      db.inboxKey = {
        key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001',
        public_key: publicKey,
        created_at: '2026-11-21T15:00:00Z',
      }
      return Promise.resolve({ keyId: db.inboxKey.key_id, error: null as string | null })
    }),
    deleteInboxKey: vi.fn(() => {
      db.inboxKey = null
      return Promise.resolve({ error: null as string | null })
    }),
    deleteInboxRow: vi.fn((id: string) => {
      db.inbox = db.inbox.filter((r) => r.id !== id)
      return Promise.resolve({ error: null })
    }),
    fetchCarConfirms: vi.fn(() => Promise.resolve({ requests: [...db.requests], error: null })),
    rejectCarConfirm: vi.fn((id: string) => {
      db.rejected.push(id)
      db.requests = db.requests.filter((r) => r.id !== id)
      return Promise.resolve({ error: null })
    }),
  }
}
