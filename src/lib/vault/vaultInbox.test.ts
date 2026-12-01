// specs/vault-onboarding.md Phase C: enableInbox / importInbox end to end with the fake passkey.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../../test/fakeAuthenticator'
import type { VaultInboxRow, VaultItemRow, VaultKeyRow } from '../../types'

const db = vi.hoisted(() => ({
  keys: [] as VaultKeyRow[],
  items: [] as VaultItemRow[],
  inboxKey: null as { key_id: string; public_key: string } | null,
  inbox: [] as VaultInboxRow[],
  keySeq: 0,
  failSave: null as string | null,
}))

vi.mock('./vaultApi', async () => ({
  ...(await import('../../test/fakeDashcamApi')).fakeDashcamApi(db),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  deleteVaultKey: vi.fn(() => Promise.resolve({ error: null })),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    if (db.failSave) return Promise.resolve({ error: db.failSave })
    db.items = [...db.items.filter((i) => i.kind !== item.kind), { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' }]
    return Promise.resolve({ error: null })
  }),
  deleteVaultItem: vi.fn(() => Promise.resolve({ error: null })),
  publishInboxKey: vi.fn((publicKey: string) => {
    db.keySeq++
    const keyId = `0b9d6a7e-1c2f-4e3d-8a5b-${String(db.keySeq).padStart(12, '0')}`
    db.inboxKey = { key_id: keyId, public_key: publicKey }
    return Promise.resolve({ keyId, error: null })
  }),
  deleteInboxKey: vi.fn(() => {
    db.inboxKey = null
    return Promise.resolve({ error: null })
  }),
  deleteInboxRow: vi.fn((id: string) => {
    db.inbox = db.inbox.filter((r) => r.id !== id)
    return Promise.resolve({ error: null })
  }),
}))

import { enableInbox, enrolPasskey, importInbox, revealSecret, saveDashcamKey, type VaultUser } from './vault'
import { addDashcamKey, deleteInboxRow } from './vaultApi'
import { encryptForInbox } from './inbox'
import { RECOVERY_VECTORS } from './testVectors'
import { FAKE_FULL_MESSAGE } from '../../test/fakeDashcamApi'

const ana: VaultUser = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }
const WORDS = RECOVERY_VECTORS[3].words
const OTHER_WORDS = RECOVERY_VECTORS[4].words

/** What the car does: encrypt to the published key and insert a row. */
async function carSends(words: string): Promise<VaultInboxRow> {
  const key = db.inboxKey
  if (!key) throw new Error('no inbox key')
  const ct = await encryptForInbox(key.public_key, ana.id, 'dashcam_recovery', key.key_id, words)
  const row: VaultInboxRow = {
    id: `row-${db.inbox.length + 1}`,
    kind: 'dashcam_recovery',
    key_id: key.key_id,
    created_at: '2026-11-21T16:00:00Z',
    car_devices: { name: 'Mi Vigo' },
    ...ct,
  }
  db.inbox.push(row)
  return row
}

const privateItem = () => db.items.find((i) => i.kind === 'vault_inbox_private_key')

beforeEach(async () => {
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.keySeq = 0
  db.failSave = null
  new FakeAuthenticator('on-get').install()
  expect((await enrolPasskey(ana, 'Pixel', [])).error).toBeNull()
})

afterEach(() => uninstallFakeAuthenticator())

describe('vault inbox', () => {
  it('enable -> the car sends -> import stores the canonical words as a car-sourced item and clears the inbox', async () => {
    expect((await enableInbox(ana, db.keys)).error).toBeNull()
    expect(db.inboxKey?.public_key).toMatch(/^MFkw/)
    const stored = privateItem()
    expect(stored).toBeTruthy()
    // the private key is only stored encrypted
    expect(JSON.stringify(stored)).not.toContain('MIGH')

    const row = await carSends(WORDS)
    expect((await importInbox(ana, db.keys, stored!, row)).error).toBeNull()
    expect(db.inbox).toHaveLength(0)
    const item = db.items.find((i) => i.kind === 'dashcam_recovery')!
    const revealed = await revealSecret(ana, db.keys, item)
    expect(revealed.plaintext?.value).toBe(WORDS)
    expect(revealed.plaintext?.source).toBe('car')
  })

  it('refuses a row encrypted to a rotated key and keeps it', async () => {
    await enableInbox(ana, db.keys)
    const row = await carSends(WORDS)
    await enableInbox(ana, db.keys) // rotation: new key_id
    const result = await importInbox(ana, db.keys, privateItem()!, row)
    expect(result.error).toMatch(/llave anterior/)
    expect(db.inbox).toHaveLength(1)
    expect(db.items.some((i) => i.kind === 'dashcam_recovery')).toBe(false)
  })

  it('refuses words that fail the recovery-code check', async () => {
    await enableInbox(ana, db.keys)
    const row = await carSends('estas no son las palabras')
    const result = await importInbox(ana, db.keys, privateItem()!, row)
    expect(result.error).toBeTruthy()
    expect(db.items.some((i) => i.kind === 'dashcam_recovery')).toBe(false)
  })

  it('withdraws the published key when the private half cannot be saved', async () => {
    db.failSave = 'Límite diario'
    const result = await enableInbox(ana, db.keys)
    expect(result.error).toBe('Límite diario')
    expect(db.inboxKey).toBeNull()
  })

  it('needs a passkey first', async () => {
    expect((await enableInbox(ana, [])).error).toMatch(/Primero activá/)
  })
})

describe('vault inbox: the vault keeps every key (specs/vault-keys.md)', () => {
  const dashcam = () => db.items.filter((i) => i.kind === 'dashcam_recovery')
  const values = async () =>
    Promise.all(dashcam().map(async (i) => (await revealSecret(ana, db.keys, i)).plaintext?.value))
  /** importInbox with everything waiting, as the page calls it. */
  const save = (row: VaultInboxRow) => importInbox(ana, db.keys, privateItem()!, row, [...db.inbox])

  beforeEach(async () => {
    await enableInbox(ana, db.keys)
  })

  it('a sending of a new key is added next to the saved one, which is not touched', async () => {
    await saveDashcamKey(ana, db.keys, WORDS, 'typed')
    const before = dashcam()[0]
    const row = await carSends(OTHER_WORDS)
    expect(await save(row)).toEqual({ error: null, alreadySaved: false, hasOthers: true })
    expect(dashcam()[0]).toEqual(before)
    expect(await values()).toEqual([WORDS, OTHER_WORDS])
    expect(db.inbox).toHaveLength(0)
  })

  it('a sending of a saved key adds nothing and leaves the inbox', async () => {
    await saveDashcamKey(ana, db.keys, WORDS, 'typed')
    const row = await carSends(WORDS)
    expect(await save(row)).toEqual({ error: null, alreadySaved: true, hasOthers: false })
    expect(dashcam()).toHaveLength(1)
    expect(db.inbox).toHaveLength(0)
  })

  it('removes the other sendings of the same key, and only those', async () => {
    const old = await carSends(WORDS) // to the key before the rotation: cannot be opened any more
    await enableInbox(ana, db.keys)
    const first = await carSends(WORDS)
    await carSends(WORDS) // sent again: cars send nothing that identifies a key
    const other = await carSends(OTHER_WORDS)
    expect((await save(first)).error).toBeNull()
    expect(db.inbox.map((r) => r.id)).toEqual([old.id, other.id])
    expect(await values()).toEqual([WORDS])
  })

  it('a sending of an earlier key and one of the new key can both be saved', async () => {
    const before = await carSends(WORDS)
    const after = await carSends(OTHER_WORDS)
    await save(after)
    await save(before)
    expect(await values()).toEqual([OTHER_WORDS, WORDS])
    expect(db.inbox).toHaveLength(0)
  })

  it('with the vault full the sending stays', async () => {
    for (const v of RECOVERY_VECTORS.slice(0, 6)) await saveDashcamKey(ana, db.keys, v.words, 'typed')
    const row = await carSends(RECOVERY_VECTORS[6].words)
    expect((await save(row)).error).toBe(FAKE_FULL_MESSAGE)
    expect(db.inbox).toEqual([row])
    expect(dashcam()).toHaveLength(6)
  })

  it('a refused save keeps every sending', async () => {
    const row = await carSends(WORDS)
    await carSends(WORDS)
    vi.mocked(addDashcamKey).mockResolvedValueOnce({ error: 'Límite diario' })
    expect((await save(row)).error).toBe('Límite diario')
    expect(db.inbox).toHaveLength(2)
  })

  it('says so when the saved sending cannot be removed, and removes no other', async () => {
    const row = await carSends(WORDS)
    await carSends(WORDS)
    vi.mocked(deleteInboxRow).mockResolvedValueOnce({ error: 'Sin conexión.' })
    expect((await save(row)).error).toBe('Sin conexión.')
    expect(await values()).toEqual([WORDS])
    expect(db.inbox).toHaveLength(2)
  })
})
