// specs/vault-restore.md R3: answerCarRestore end to end with the fake passkey, the fake vault and a fake screen
// (the screen's half is `openRestoreAnswer`). Public test words only.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../../test/fakeAuthenticator'
import type { VaultCarRestoreRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../../types'

const db = vi.hoisted(() => ({
  keys: [] as VaultKeyRow[],
  items: [] as VaultItemRow[],
  inboxKey: null as { key_id: string; public_key: string } | null,
  inbox: [] as VaultInboxRow[],
  keySeq: 0,
  answers: [] as { requestId: string; epk: string; iv: string; ciphertext: string }[],
  answerError: null as string | null,
}))

vi.mock('./vaultApi', async () => ({
  ...(await import('../../test/fakeDashcamApi')).fakeDashcamApi(db),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  deleteVaultKey: vi.fn(() => Promise.resolve({ error: null })),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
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
  deleteInboxKey: vi.fn(() => Promise.resolve({ error: null })),
  deleteInboxRow: vi.fn((id: string) => {
    db.inbox = db.inbox.filter((r) => r.id !== id)
    return Promise.resolve({ error: null })
  }),
  answerCarRestore: vi.fn((requestId: string, epk: string, iv: string, ciphertext: string) => {
    if (db.answerError) return Promise.resolve({ error: db.answerError })
    db.answers.push({ requestId, epk, iv, ciphertext })
    return Promise.resolve({ error: null })
  }),
}))

import { NO_KEYS_TO_SEND_MESSAGE, answerCarRestore, enableInbox, enrolPasskey, saveDashcamKey, type VaultUser } from './vault'
import { encryptForInbox } from './inbox'
import { generateRestoreKeyPair, openRestoreAnswer, restoreTag } from './restore'
import { RECOVERY_VECTORS } from './testVectors'

const ana: VaultUser = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }
const REQUEST_ID = '9c4e2a10-7b3d-4f6a-8e15-2d0b7a6c1f38'
const CODE = 'K7QM2XWDH4RT'
const A = RECOVERY_VECTORS[3].words
const B = RECOVERY_VECTORS[4].words
const C = RECOVERY_VECTORS[5].words

let screen: { publicKey: string; privateKey: string }
let request: VaultCarRestoreRow

const privateItem = () => db.items.find((i) => i.kind === 'vault_inbox_private_key') ?? null
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 12))

async function carSends(words: string, name = 'Mi Vigo'): Promise<VaultInboxRow> {
  const key = db.inboxKey!
  const ct = await encryptForInbox(key.public_key, ana.id, 'dashcam_recovery', key.key_id, words)
  const row: VaultInboxRow = {
    id: `row-${db.inbox.length + 1}`,
    kind: 'dashcam_recovery',
    key_id: key.key_id,
    created_at: '2026-11-21T16:00:00Z',
    car_devices: { name },
    ...ct,
  }
  db.inbox.push(row)
  return row
}

const opened = async () => {
  const a = db.answers[0]
  return openRestoreAnswer(
    { code: CODE, requestId: REQUEST_ID, userId: ana.id, carEpk: screen.publicKey },
    screen.privateKey,
    a
  )
}

beforeEach(async () => {
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.keySeq = 0
  db.answers = []
  db.answerError = null
  new FakeAuthenticator('on-get').install()
  expect((await enrolPasskey(ana, 'Pixel', [])).error).toBeNull()
  screen = await generateRestoreKeyPair()
  request = {
    id: REQUEST_ID,
    car_epk: screen.publicKey,
    tag: await restoreTag(CODE, REQUEST_ID, screen.publicKey),
    created_at: '2026-11-21T16:00:00Z',
    expires_at: '2026-11-21T16:10:00Z',
    car_devices: { name: 'Mi Vigo' },
  }
})

afterEach(() => uninstallFakeAuthenticator())

describe('answerCarRestore', () => {
  it('seals every saved key, newest first, for this request only', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    await saveDashcamKey(ana, db.keys, B, 'typed', day(3))
    await saveDashcamKey(ana, db.keys, C, 'typed', day(2))
    const result = await answerCarRestore(ana, db.keys, null, request, CODE)
    expect(result).toEqual({ error: null, savedNow: 0, sent: 3 })
    expect(db.answers).toHaveLength(1)
    expect(db.answers[0].requestId).toBe(REQUEST_ID)
    expect(await opened()).toEqual([B, C, A])
    // Nothing readable travels.
    const wire = JSON.stringify(db.answers[0])
    for (const w of [A, B, C]) expect(wire).not.toContain(w.split(' ')[0] + ' ' + w.split(' ')[1])
    expect(wire).not.toContain(CODE)
  })

  it('a ticked sending is saved, removed from the waiting list and goes after the keys saved before', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    await enableInbox(ana, db.keys)
    const own = await carSends(B)
    const other = await carSends(C, 'Otra pantalla')
    const result = await answerCarRestore(ana, db.keys, privateItem(), request, CODE, [
      { row: own, fromRequestingScreen: true },
      { row: other, fromRequestingScreen: false },
    ])
    expect(result).toEqual({ error: null, savedNow: 2, sent: 3 })
    expect(db.inbox).toHaveLength(0)
    expect(db.items.filter((i) => i.kind === 'dashcam_recovery')).toHaveLength(3)
    // Saved before first; then other screens; the requesting screen's own last.
    expect(await opened()).toEqual([A, C, B])
  })

  it('a ticked sending that is saved already is not added twice and keeps its place', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    await enableInbox(ana, db.keys)
    const row = await carSends(A)
    const result = await answerCarRestore(ana, db.keys, privateItem(), request, CODE, [
      { row, fromRequestingScreen: true },
    ])
    expect(result).toEqual({ error: null, savedNow: 0, sent: 1 })
    expect(await opened()).toEqual([A])
  })

  it('a wrong code seals nothing and saves nothing (the tag is checked before the passkey prompt)', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    await enableInbox(ana, db.keys)
    const row = await carSends(B)
    const result = await answerCarRestore(ana, db.keys, privateItem(), request, 'AAAAAAAAAAAA', [
      { row, fromRequestingScreen: true },
    ])
    expect(result.error).toMatch(/no se puede comprobar/)
    expect(result.sent).toBe(0)
    expect(db.answers).toHaveLength(0)
    expect(db.inbox).toHaveLength(1)
    expect(db.items.filter((i) => i.kind === 'dashcam_recovery')).toHaveLength(1)
  })

  it('a screen key the server swapped is refused', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    const other = await generateRestoreKeyPair()
    const result = await answerCarRestore(ana, db.keys, null, { ...request, car_epk: other.publicKey }, CODE)
    expect(result.error).toMatch(/no se puede comprobar/)
    expect(db.answers).toHaveLength(0)
  })

  it('a sending that cannot be saved stops everything: nothing is sent', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    await enableInbox(ana, db.keys)
    const good = await carSends(B)
    const bad = await carSends('estas no son las palabras')
    const result = await answerCarRestore(ana, db.keys, privateItem(), request, CODE, [
      { row: good, fromRequestingScreen: false },
      { row: bad, fromRequestingScreen: true },
    ])
    expect(result.error).toBeTruthy()
    expect(result.sent).toBe(0)
    expect(result.savedNow).toBe(1)
    expect(db.answers).toHaveLength(0)
    expect(db.inbox.map((r) => r.id)).toEqual([bad.id])
  })

  it('an old inbox key is explained and nothing is sent', async () => {
    await enableInbox(ana, db.keys)
    const row = await carSends(B)
    await enableInbox(ana, db.keys)
    const result = await answerCarRestore(ana, db.keys, privateItem(), request, CODE, [
      { row, fromRequestingScreen: true },
    ])
    expect(result.error).toMatch(/llave anterior/)
    expect(db.answers).toHaveLength(0)
  })

  it('an empty vault has nothing to send', async () => {
    const result = await answerCarRestore(ana, db.keys, null, request, CODE)
    expect(result).toEqual({ error: NO_KEYS_TO_SEND_MESSAGE, savedNow: 0, sent: 0 })
    expect(db.answers).toHaveLength(0)
  })

  it('needs a passkey', async () => {
    expect((await answerCarRestore(ana, [], null, request, CODE)).error).toMatch(/ninguna llave/)
  })

  it('shows the server refusal and reports nothing sent', async () => {
    await saveDashcamKey(ana, db.keys, A, 'typed', day(1))
    db.answerError = 'Esa solicitud ya no está vigente.'
    const result = await answerCarRestore(ana, db.keys, null, request, CODE)
    expect(result).toEqual({ error: 'Esa solicitud ya no está vigente.', savedNow: 0, sent: 0 })
  })
})
