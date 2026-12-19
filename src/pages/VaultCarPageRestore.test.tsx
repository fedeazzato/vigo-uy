// specs/vault-restore.md R5: the page that answers a screen's request for the saved keys (#/mi-vigo/boveda/auto) and the card on
// top of the Bóveda. Real vault crypto and envelope, a fake passkey, an in-memory stand-in for the database calls; the screen's
// half is `openRestoreAnswer` with the fixed vector's screen key. Public test words only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { RESTORE_VECTOR as V } from '../lib/vault/restoreVectors'
import { RECOVERY_VECTORS } from '../lib/vault/testVectors'
import { CAR_CONFIRM_VECTOR as CV } from '../lib/vault/carConfirmVectors'
import type { VaultCarConfirmRow, VaultCarRestoreRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../types'
import { tolerateLoad } from '../test/loadTolerance'

// Sending seals the keys with real WebCrypto; under load that ran past the 1 s wait, and the late answer then landed in the next
// test's `db.answers` (#225).
tolerateLoad()

const flags = vi.hoisted(() => ({ inbox: true, restore: true }))
vi.mock('../lib/vault/inboxFlag', () => ({
  get VAULT_INBOX_ENABLED() {
    return flags.inbox
  },
}))
vi.mock('../lib/vault/restoreFlag', () => ({
  get VAULT_RESTORE_ENABLED() {
    return flags.restore
  },
}))

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

const db = vi.hoisted(() => ({
  keys: [] as VaultKeyRow[],
  items: [] as VaultItemRow[],
  inboxKey: null as { key_id: string; public_key: string; created_at: string } | null,
  inbox: [] as VaultInboxRow[],
  restores: [] as VaultCarRestoreRow[],
  confirms: [] as VaultCarConfirmRow[],
  answers: [] as { requestId: string; epk: string; iv: string; ciphertext: string }[],
  rejected: [] as string[],
  answerError: null as string | null,
  restoreError: null as string | null,
}))
vi.mock('../lib/vault/vaultApi', async () => ({
  ...(await import('../test/fakeDashcamApi')).fakeDashcamApi(db),
  fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    db.items = [...db.items.filter((i) => i.kind !== item.kind), { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' }]
    return Promise.resolve({ error: null })
  }),
  publishInboxKey: vi.fn((publicKey: string) => {
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: publicKey, created_at: '2026-11-21T15:00:00Z' }
    return Promise.resolve({ keyId: db.inboxKey.key_id, error: null })
  }),
  deleteInboxKey: vi.fn(() => Promise.resolve({ error: null })),
  deleteInboxRow: vi.fn((id: string) => {
    db.inbox = db.inbox.filter((r) => r.id !== id)
    return Promise.resolve({ error: null })
  }),
  fetchInbox: vi.fn(() => Promise.resolve({ key: db.inboxKey, rows: [...db.inbox], error: null })),
  fetchCarConfirms: vi.fn(() => Promise.resolve({ requests: [...db.confirms], error: null })),
  answerCarConfirm: vi.fn(() => Promise.resolve({ error: null })),
  rejectCarConfirm: vi.fn(() => Promise.resolve({ error: null })),
  fetchCarRestores: vi.fn(() => Promise.resolve({ requests: [...db.restores], error: db.restoreError })),
  answerCarRestore: vi.fn((requestId: string, epk: string, iv: string, ciphertext: string) => {
    if (db.answerError) return Promise.resolve({ error: db.answerError })
    db.answers.push({ requestId, epk, iv, ciphertext })
    db.restores = db.restores.filter((r) => r.id !== requestId)
    return Promise.resolve({ error: null })
  }),
  rejectCarRestore: vi.fn((requestId: string) => {
    db.rejected.push(requestId)
    db.restores = db.restores.filter((r) => r.id !== requestId)
    return Promise.resolve({ error: null })
  }),
}))

import VaultCarPage from './VaultCarPage'
import { CarRestoreCard } from './vault/CarRestoreCard'
import { enableInbox, enrolPasskey, saveDashcamKey } from '../lib/vault/vault'
import { answerCarConfirm, answerCarRestore, fetchCarRestores } from '../lib/vault/vaultApi'
import { encryptForInbox } from '../lib/vault/inbox'
import { openRestoreAnswer } from '../lib/vault/restore'

const USER = V.userId
const A = RECOVERY_VECTORS[3].words
const B = RECOVERY_VECTORS[4].words
const REQUEST: VaultCarRestoreRow = {
  id: V.requestId,
  car_epk: V.carEpk,
  tag: V.tag,
  created_at: '2026-12-09T12:00:00Z',
  expires_at: '2026-12-09T12:10:00Z',
  car_devices: { name: 'Mi Vigo' },
}

function Address() {
  const { pathname, search } = useLocation()
  return <p data-testid="address">{pathname + search}</p>
}

function renderPage(url = `/mi-vigo/boveda/auto?k=${V.code}`) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <VaultCarPage />
      <Address />
    </MemoryRouter>
  )
}

const user = { id: USER, name: 'ana@x.uy' }

async function withKey(words = A) {
  expect((await enrolPasskey(user, 'Pixel', [])).error).toBeNull()
  expect((await saveDashcamKey(user, db.keys, words, 'typed')).error).toBeNull()
  db.restores = [REQUEST]
}

async function carSends(words: string, name: string): Promise<VaultInboxRow> {
  const key = db.inboxKey!
  const ct = await encryptForInbox(key.public_key, USER, 'dashcam_recovery', key.key_id, words)
  const row: VaultInboxRow = {
    id: `row-${db.inbox.length + 1}`,
    kind: 'dashcam_recovery',
    key_id: key.key_id,
    created_at: '2026-12-09T11:00:00Z',
    car_devices: { name },
    ...ct,
  }
  db.inbox.push(row)
  return row
}

const screenOpens = () =>
  openRestoreAnswer({ code: V.code, requestId: V.requestId, userId: USER, carEpk: V.carEpk }, V.carPkcs8, db.answers[0])

beforeEach(() => {
  flags.inbox = true
  flags.restore = true
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.restores = []
  db.confirms = []
  db.answers = []
  db.rejected = []
  db.answerError = null
  db.restoreError = null
  auth.current = { user: { id: USER, email: 'ana@x.uy' }, status: 'signedIn' }
  new FakeAuthenticator('on-get').install()
})

afterEach(() => {
  cleanup()
  uninstallFakeAuthenticator()
  vi.clearAllMocks()
})

describe('VaultCarPage: the screen asks for the saved key', () => {
  it('takes the code out of the address, names the screen, counts the keys and sends them sealed', async () => {
    await withKey()
    renderPage()
    expect(await screen.findByText('La pantalla «Mi Vigo»')).toBeTruthy()
    expect(screen.getByText(/pide la clave de privacidad de tu dashcam/)).toBeTruthy()
    expect(screen.getByText(/Tenés 1 clave guardada en tu Bóveda/)).toBeTruthy()
    expect(screen.getByText(/vos tocaste «Traer» en el auto/)).toBeTruthy()
    expect(screen.getByTestId('address').textContent).toBe('/mi-vigo/boveda/auto')

    fireEvent.click(screen.getByRole('button', { name: 'Enviar a mi auto' }))
    expect(await screen.findByText('Enviada. Mirá la pantalla del auto.')).toBeTruthy()
    expect(db.answers).toHaveLength(1)
    expect(answerCarRestore).toHaveBeenCalledWith(V.requestId, expect.any(String), expect.any(String), expect.any(String))
    expect(await screenOpens()).toEqual([A])
    // Nothing readable leaves the page.
    const wire = JSON.stringify(db.answers)
    expect(wire).not.toContain(V.code)
    expect(wire).not.toContain(A.split(' ')[0] + ' ' + A.split(' ')[1])
  })

  it('works with no permission for the car\'s sendings (only a passkey and a saved key are needed)', async () => {
    await withKey()
    expect(db.inboxKey).toBeNull()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar a mi auto' }))
    await screen.findByText(/Enviada/)
    expect(await screenOpens()).toEqual([A])
  })

  it('a waiting sending can be ticked: it is saved, removed from the waiting list and sent after the saved keys', async () => {
    await withKey()
    await enableInbox(user, db.keys)
    await carSends(B, 'Mi Vigo')
    renderPage()
    const tick = await screen.findByLabelText(/Guardar y enviar también la que envió «Mi Vigo» el /)
    expect((tick as HTMLInputElement).checked).toBe(false)
    fireEvent.click(tick)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a mi auto' }))
    expect(await screen.findByText(/Enviada\. Mirá la pantalla del auto\. Se guardó 1 clave más en tu Bóveda\./)).toBeTruthy()
    expect(db.inbox).toHaveLength(0)
    expect(db.items.filter((i) => i.kind === 'dashcam_recovery')).toHaveLength(2)
    expect(await screenOpens()).toEqual([A, B])
  })

  it('an unticked sending stays where it is and is not sent', async () => {
    await withKey()
    await enableInbox(user, db.keys)
    await carSends(B, 'Mi Vigo')
    renderPage()
    await screen.findByLabelText(/Guardar y enviar también/)
    fireEvent.click(screen.getByRole('button', { name: 'Enviar a mi auto' }))
    await screen.findByText(/Enviada/)
    expect(db.inbox).toHaveLength(1)
    expect(await screenOpens()).toEqual([A])
  })

  it('«No fui yo» rejects without a passkey prompt', async () => {
    await withKey()
    const authenticator = new FakeAuthenticator('on-get')
    authenticator.install()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'No fui yo' }))
    expect(await screen.findByText(/Pedido rechazado: no se envió nada/)).toBeTruthy()
    expect(db.rejected).toEqual([V.requestId])
    expect(db.answers).toHaveLength(0)
    expect(authenticator.getCalls).toHaveLength(0)
  })

  it('a typed code in any layout finds the request; a wrong one says what may be wrong', async () => {
    await withKey()
    renderPage('/mi-vigo/boveda/auto')
    const input = await screen.findByLabelText('Código de la pantalla del auto')
    fireEvent.change(input, { target: { value: 'K7QM 2XWD H4RS' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(await screen.findByText(/no corresponde a ningún pedido abierto de tu cuenta/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Enviar a mi auto' })).toBeNull()
    fireEvent.change(screen.getByLabelText('Código de la pantalla del auto'), { target: { value: 'k7qm-2xwd-h4rt' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(await screen.findByRole('button', { name: 'Enviar a mi auto' })).toBeTruthy()
    expect(db.answers).toHaveLength(0)
  })

  it('a code whose request is not there yet is found on the next search', async () => {
    await withKey()
    db.restores = []
    renderPage()
    await screen.findByText(/no corresponde a ningún pedido abierto/)
    db.restores = [REQUEST]
    fireEvent.change(screen.getByLabelText('Código de la pantalla del auto'), { target: { value: V.code } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(await screen.findByRole('button', { name: 'Enviar a mi auto' })).toBeTruthy()
    expect(fetchCarRestores).toHaveBeenCalledTimes(2)
  })

  it('a screen key the server swapped sends nothing', async () => {
    await withKey()
    db.restores = [{ ...REQUEST, car_epk: V.browserEpk }]
    renderPage()
    // The tag no longer matches the code, so the page does not even find a request.
    expect(await screen.findByText(/no corresponde a ningún pedido abierto/)).toBeTruthy()
    expect(db.answers).toHaveLength(0)
  })

  it('shows what the server said when the answer is refused, and reports nothing sent', async () => {
    await withKey()
    db.answerError = 'Esa solicitud ya no está vigente.'
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar a mi auto' }))
    expect(await screen.findByText('Esa solicitud ya no está vigente.')).toBeTruthy()
    expect(screen.queryByText(/Enviada/)).toBeNull()
  })

  it('with no passkey it says what to do first and offers nothing to send', async () => {
    db.restores = [REQUEST]
    renderPage()
    expect(await screen.findByText(/Primero activá la Bóveda con una llave de la Bóveda/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Enviar a mi auto' })).toBeNull()
  })

  it('a vault with no saved key and nothing ticked cannot send', async () => {
    expect((await enrolPasskey(user, 'Pixel', [])).error).toBeNull()
    db.restores = [REQUEST]
    renderPage()
    expect(await screen.findByText('No hay claves guardadas en tu Bóveda.')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Enviar a mi auto' }).disabled).toBe(true)
  })

  it('with the feature on, a request to confirm the inbox key is still confirmed as before', async () => {
    expect((await enrolPasskey(user, 'Pixel', [])).error).toBeNull()
    expect((await enableInbox(user, db.keys)).error).toBeNull()
    db.confirms = [
      { id: CV.requestId, car_tag: CV.requestTag, created_at: '2026-12-09T12:00:00Z', expires_at: '2026-12-09T12:10:00Z', car_devices: { name: 'Mi Vigo' } },
    ]
    renderPage(`/mi-vigo/boveda/auto?k=${CV.code}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText(/Confirmado. Mirá la pantalla del auto/)).toBeTruthy()
    expect(answerCarConfirm).toHaveBeenCalled()
    expect(db.answers).toHaveLength(0)
  })

  it('restore off: the requests are never read', async () => {
    flags.restore = false
    await withKey()
    renderPage()
    await screen.findByText(/Primero tocá «Permitir que el auto envíe la clave»/)
    expect(fetchCarRestores).not.toHaveBeenCalled()
  })

  it('both off: nothing is read and the page says so', async () => {
    flags.restore = false
    flags.inbox = false
    renderPage()
    expect(await screen.findByText(/no está disponible en este momento/)).toBeTruthy()
    await waitFor(() => expect(fetchCarRestores).not.toHaveBeenCalled())
  })
})

describe('CarRestoreCard (top of the Bóveda)', () => {
  const renderCard = () =>
    render(
      <MemoryRouter>
        <CarRestoreCard />
      </MemoryRouter>
    )

  it('says nothing when no screen asks', async () => {
    renderCard()
    await waitFor(() => expect(fetchCarRestores).toHaveBeenCalled())
    expect(screen.queryByText('Tu auto pide la clave')).toBeNull()
  })

  it('names the screen, leads to the page that answers and can refuse', async () => {
    db.restores = [REQUEST]
    renderCard()
    expect(await screen.findByText('Tu auto pide la clave')).toBeTruthy()
    expect(screen.getByText(/La pantalla «Mi Vigo» pide la clave de privacidad de tu dashcam/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Escribir el código' }).getAttribute('href')).toBe('/mi-vigo/boveda/auto')
    fireEvent.click(screen.getByRole('button', { name: 'No fui yo' }))
    expect(await screen.findByText(/Pedido rechazado: no se envió nada/)).toBeTruthy()
    expect(db.rejected).toEqual([V.requestId])
  })

  it('flag off: nothing is read', async () => {
    flags.restore = false
    db.restores = [REQUEST]
    renderCard()
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchCarRestores).not.toHaveBeenCalled()
    expect(screen.queryByText('Tu auto pide la clave')).toBeNull()
  })
})
