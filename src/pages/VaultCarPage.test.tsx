// specs/vault-find-key.md R3: confirming the inbox key from the car's code. Real vault crypto, a fake passkey and an
// in-memory stand-in for the database calls.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { CAR_CONFIRM_VECTOR as V } from '../lib/vault/carConfirmVectors'
import type { VaultCarConfirmRow, VaultItemRow, VaultKeyRow } from '../types'

const flag = vi.hoisted(() => ({ on: true }))
vi.mock('../lib/vault/inboxFlag', () => ({
  get VAULT_INBOX_ENABLED() {
    return flag.on
  },
}))

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

const db = vi.hoisted(() => ({
  keys: [] as VaultKeyRow[],
  items: [] as VaultItemRow[],
  inboxKey: null as { key_id: string; public_key: string; created_at: string } | null,
  requests: [] as VaultCarConfirmRow[],
  confirmError: null as string | null,
  /** Everything any call to the server carried. */
  sent: [] as unknown[],
}))
vi.mock('../lib/vault/vaultApi', () => ({
  fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    db.items = [
      ...db.items.filter((i) => i.kind !== item.kind),
      { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' },
    ]
    return Promise.resolve({ error: null })
  }),
  publishInboxKey: vi.fn((publicKey: string) => {
    db.inboxKey = {
      key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001',
      public_key: publicKey,
      created_at: '2026-11-21T15:00:00Z',
    }
    return Promise.resolve({ keyId: db.inboxKey.key_id, error: null })
  }),
  deleteInboxKey: vi.fn(() => Promise.resolve({ error: null })),
  fetchInbox: vi.fn(() => Promise.resolve({ key: db.inboxKey, rows: [], error: null })),
  fetchCarConfirms: vi.fn(() => Promise.resolve({ requests: [...db.requests], error: db.confirmError })),
  answerCarConfirm: vi.fn((requestId: string, keyId: string, tag: string) => {
    db.sent.push({ requestId, keyId, tag })
    db.requests = db.requests.filter((r) => r.id !== requestId)
    return Promise.resolve({ error: null })
  }),
  rejectCarConfirm: vi.fn((requestId: string) => {
    db.sent.push({ reject: requestId })
    return Promise.resolve({ error: null })
  }),
}))

import VaultCarPage from './VaultCarPage'
import {
  enableInbox,
  enrolPasskey,
  INBOX_KEY_MISMATCH_MESSAGE,
  INBOX_KEY_OLD_MESSAGE,
} from '../lib/vault/vault'
import { answerCarConfirm, fetchCarConfirms, rejectCarConfirm } from '../lib/vault/vaultApi'
import { confirmAnswerTag } from '../lib/vault/carConfirm'
import { generateInboxKeyPair } from '../lib/vault/inbox'

const USER = V.userId
const REQUEST: VaultCarConfirmRow = {
  id: V.requestId,
  car_tag: V.requestTag,
  created_at: '2026-12-01T12:00:00Z',
  expires_at: '2026-12-01T12:10:00Z',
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

/** A vault with a passkey and the inbox on, made by the real flows. */
async function withInbox() {
  const user = { id: USER, name: 'ana@x.uy' }
  expect((await enrolPasskey(user, 'Pixel', [])).error).toBeNull()
  expect((await enableInbox(user, db.keys)).error).toBeNull()
  db.requests = [REQUEST]
}

beforeEach(() => {
  flag.on = true
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.requests = []
  db.confirmError = null
  db.sent = []
  auth.current = { user: { id: USER, email: 'ana@x.uy' }, status: 'signedIn' }
  new FakeAuthenticator('on-get').install()
})

afterEach(() => {
  cleanup()
  uninstallFakeAuthenticator()
  vi.clearAllMocks()
})

describe('VaultCarPage', () => {
  it('takes the code out of the address, names the screen and confirms with the key of the vault', async () => {
    await withInbox()
    renderPage()
    expect(await screen.findByText('La pantalla «Mi Vigo»')).toBeTruthy()
    expect(screen.getByTestId('address').textContent).toBe('/mi-vigo/boveda/auto')

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await screen.findByText(/Confirmado\. Mirá la pantalla del auto/)
    const key = db.inboxKey!
    const tag = await confirmAnswerTag(V.code, V.requestId, USER, key.key_id, key.public_key)
    expect(answerCarConfirm).toHaveBeenCalledWith(V.requestId, key.key_id, tag)
    // the code itself never leaves the page
    expect(JSON.stringify(db.sent)).not.toContain(V.code)
  })

  it('a typed code, in any layout, finds the request; a wrong one says what may be wrong', async () => {
    await withInbox()
    renderPage('/mi-vigo/boveda/auto')
    const input = await screen.findByLabelText('Código de la pantalla del auto')
    const search = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Buscar' })
    fireEvent.change(input, { target: { value: 'K7QM 2XWD H4R' } })
    expect(search().disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'K7QM 2XWD H4RS' } })
    fireEvent.click(search())
    expect(await screen.findByText(/no corresponde a ningún pedido abierto de tu cuenta/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()

    fireEvent.change(screen.getByLabelText('Código de la pantalla del auto'), {
      target: { value: 'k7qm-2xwd-h4rt' },
    })
    fireEvent.click(search())
    expect(await screen.findByRole('button', { name: 'Confirmar' })).toBeTruthy()
    expect(db.sent).toEqual([])
  })

  it('a code that arrives before its request is found on the next search', async () => {
    await withInbox()
    db.requests = []
    renderPage()
    await screen.findByText(/no corresponde a ningún pedido abierto/)
    db.requests = [REQUEST]
    fireEvent.change(screen.getByLabelText('Código de la pantalla del auto'), { target: { value: V.code } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(await screen.findByRole('button', { name: 'Confirmar' })).toBeTruthy()
    expect(fetchCarConfirms).toHaveBeenCalledTimes(2)
  })

  it('confirms nothing when the published key is not the one of the vault', async () => {
    await withInbox()
    db.inboxKey = { ...db.inboxKey!, public_key: (await generateInboxKeyPair()).publicKey }
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText(INBOX_KEY_MISMATCH_MESSAGE)).toBeTruthy()
    expect(answerCarConfirm).not.toHaveBeenCalled()
  })

  it('confirms nothing for an inbox key whose private half is another', async () => {
    await withInbox()
    db.inboxKey = { ...db.inboxKey!, key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000002' }
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar' }))
    expect(await screen.findByText(INBOX_KEY_OLD_MESSAGE)).toBeTruthy()
    expect(answerCarConfirm).not.toHaveBeenCalled()
  })

  it('«No fui yo» rejects without a passkey prompt', async () => {
    await withInbox()
    const authenticator = new FakeAuthenticator('on-get')
    authenticator.install()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'No fui yo' }))
    expect(await screen.findByText(/Pedido rechazado: no se envió nada/)).toBeTruthy()
    expect(rejectCarConfirm).toHaveBeenCalledWith(V.requestId)
    expect(answerCarConfirm).not.toHaveBeenCalled()
    expect(authenticator.getCalls).toHaveLength(0)
  })

  it.each([
    ['no passkey', false, /Primero activá la Bóveda con una llave de la Bóveda/],
    ['no permission for the car', true, /Primero tocá «Permitir que el auto envíe la clave»/],
  ])('with %s it says what to do first', async (_name, enrolled, text) => {
    if (enrolled) await enrolPasskey({ id: USER, name: 'ana@x.uy' }, 'Pixel', [])
    db.requests = [REQUEST]
    renderPage()
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Confirmar' })).toBeNull()
    // the way on leads to where the permission is now (specs/vault-add-key-flow.md N13), not to the Bóveda
    expect(screen.getByRole('link', { name: 'Ir a recibir la clave' }).getAttribute('href')).toBe('/mi-vigo/boveda/agregar/auto')
    expect(screen.queryByRole('link', { name: 'Ir a la Bóveda' })).toBeNull()
  })

  it('shows what the server said when the requests cannot be read', async () => {
    await withInbox()
    db.requests = []
    db.confirmError = 'Confirmar desde el auto todavía no está habilitado (prueba).'
    renderPage()
    expect(await screen.findByText(db.confirmError)).toBeTruthy()
  })

  it('flag off: nothing is read', async () => {
    flag.on = false
    renderPage()
    expect(await screen.findByText(/no está disponible en este momento/)).toBeTruthy()
    await waitFor(() => expect(fetchCarConfirms).not.toHaveBeenCalled())
  })
})
