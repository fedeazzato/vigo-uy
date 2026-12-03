// Test-only in-memory stand-in for the Dashcam-key calls of lib/vault/vaultApi, with the rules the database enforces
// (0092): one row per reference, at most 6 keys, nothing rewritten but a missing reference.
import { vi } from 'vitest'
import { MAX_DASHCAM_KEYS } from '../lib/vault/limits'
import type { VaultItemRow } from '../types'

export interface FakeVaultDb {
  items: VaultItemRow[]
  /** Every payload a flow sent, when the test records them. */
  sent?: unknown[]
}

export const FAKE_FULL_MESSAGE = 'Tu bóveda ya tiene 6 claves de la dashcam. Borrá una antes de guardar otra.'

export function fakeDashcamApi(db: FakeVaultDb) {
  let added = 0
  const keys = () => db.items.filter((i) => i.kind === 'dashcam_recovery')
  const done = (error: string | null = null) => Promise.resolve({ error })
  return {
    fetchDashcamKeys: vi.fn(() =>
      Promise.resolve({ keys: keys().map((k) => ({ ...k })), error: null as string | null })
    ),
    addDashcamKey: vi.fn((item: Pick<VaultItemRow, 'ref' | 'version' | 'iv' | 'ciphertext'>) => {
      db.sent?.push(item)
      if (keys().some((k) => k.ref === item.ref)) return done('duplicate')
      if (keys().length >= MAX_DASHCAM_KEYS) return done(FAKE_FULL_MESSAGE)
      added++
      const updated_at = `2026-11-22T15:${String(added).padStart(2, '0')}:00Z`
      db.items = [...db.items, { kind: 'dashcam_recovery', ...item, updated_at }]
      return done()
    }),
    setDashcamKeyRef: vi.fn((iv: string, ref: string) => {
      db.sent?.push({ iv, ref })
      if (keys().some((k) => k.iv !== iv && k.ref === ref)) return done('duplicate')
      if (keys().some((k) => k.iv === iv && k.ref !== '' && k.ref !== ref)) return done('rewrite refused')
      db.items = db.items.map((i) => (i.kind === 'dashcam_recovery' && i.iv === iv ? { ...i, ref } : i))
      return done()
    }),
    deleteDashcamKey: vi.fn((iv: string) => {
      db.sent?.push({ delete: iv })
      const before = db.items.length
      db.items = db.items.filter((i) => !(i.kind === 'dashcam_recovery' && i.iv === iv))
      return done(db.items.length < before ? null : 'Esa clave ya no estaba en la Bóveda.')
    }),
  }
}
