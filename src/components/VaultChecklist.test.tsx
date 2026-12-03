// specs/vault-onboarding.md Phase B: the post-pairing Bóveda checklist. Step 3 is one button into the «Agregar una clave a la Bóveda»
// flow (specs/vault-add-key-flow.md 3.8, #99): the words are typed on their own screen (VaultAddKeyWords.test.tsx).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { RECOVERY_VECTORS } from '../lib/vault/testVectors'
import { saveDashcamKey } from '../lib/vault/vault'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import type { VaultItemRow, VaultKeyRow } from '../types'

const WORDS = RECOVERY_VECTORS[3].words
const USER = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }
const ADD_KEY_BUTTON = 'Agregar una clave a la Bóveda'

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

const db = vi.hoisted(() => ({ keys: [] as VaultKeyRow[], items: [] as VaultItemRow[] }))
vi.mock('../lib/vault/vaultApi', async () => ({
  ...(await import('../test/fakeDashcamApi')).fakeDashcamApi(db),
  fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  deleteVaultKey: vi.fn(() => Promise.resolve({ error: null })),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    db.items = [
      ...db.items.filter((i) => i.kind !== item.kind),
      { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' },
    ]
    return Promise.resolve({ error: null })
  }),
  deleteVaultItem: vi.fn(() => Promise.resolve({ error: null })),
}))

const flag = vi.hoisted(() => ({ on: false }))
vi.mock('../lib/vault/inboxFlag', () => ({
  get VAULT_INBOX_ENABLED() {
    return flag.on
  },
}))

import VaultChecklist from './VaultChecklist'

let fake: FakeAuthenticator

function renderIt() {
  return render(
    <MemoryRouter>
      <VaultChecklist />
    </MemoryRouter>
  )
}

beforeEach(() => {
  flag.on = false
  db.keys = []
  db.items = []
  auth.current = { user: { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', email: 'ana@x.uy' }, status: 'signedIn' }
  fake = new FakeAuthenticator('on-get').install()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } })
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
})

describe('VaultChecklist', () => {
  it('walks the steps in order with the real state; step 3 is one button that waits for step 1', async () => {
    const first = renderIt()
    expect(await screen.findByText('1. Llave de la Bóveda')).toBeTruthy()
    expect(screen.getAllByText('Por hacer')).toHaveLength(3)
    // steps 2 and 3 need the passkey first; the entry to adding a key is a disabled button, not a link
    expect(screen.getByRole('button', { name: 'Generar una frase de respaldo fuerte' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: ADD_KEY_BUTTON }).hasAttribute('disabled')).toBe(true)
    expect(screen.queryByRole('link', { name: ADD_KEY_BUTTON })).toBeNull()
    expect(screen.getByText('Recibila desde el auto o escribí las 24 palabras.')).toBeTruthy()
    expect(screen.getAllByText('Primero activá la llave de la Bóveda (paso 1).')).toHaveLength(2)

    fireEvent.click(screen.getByRole('button', { name: 'Activar con huella o rostro' }))
    await waitFor(() => expect(db.keys).toHaveLength(1))
    await screen.findByText(/agregá una segunda llave/)

    fireEvent.click(screen.getByRole('button', { name: 'Generar una frase de respaldo fuerte' }))
    const shown = await screen.findByLabelText('Clave de respaldo generada')
    expect(shown.textContent?.length).toBeGreaterThan(20)
    expect(db.items.map((i) => i.kind)).toEqual(['settings_backup_passphrase'])
    // the stored value is ciphertext, never the shown passphrase
    expect(db.items[0].ciphertext).not.toContain(shown.textContent ?? '')

    // with the passkey the button is a link into the flow (the passphrase is still on screen)
    const link = await screen.findByRole('link', { name: ADD_KEY_BUTTON })
    expect(link.getAttribute('href')).toBe('/mi-vigo/boveda/agregar')
    expect(screen.queryByRole('button', { name: ADD_KEY_BUTTON })).toBeNull()
    expect(screen.queryByText('Todo listo', { exact: false })).toBeNull()
    first.unmount()

    // the key is saved on its own screen: the checklist reads it from the vault and finishes
    expect(await saveDashcamKey(USER, db.keys, WORDS, 'typed')).toMatchObject({ error: null })
    renderIt()
    await screen.findByText(/Todo listo/)
    expect(screen.getAllByText('Listo')).toHaveLength(3)
    expect(screen.queryByRole('link', { name: ADD_KEY_BUTTON })).toBeNull()
  })

  it('reflects what the vault already holds', async () => {
    db.keys = [{ credential_id: 'a', prf_salt: 's', wrapped_dk: 'w', label: 'Pixel', created_at: '2026-11-20T00:00:00Z' }]
    db.items = [
      { kind: 'settings_backup_passphrase', ref: '', version: 1, iv: 'i', ciphertext: 'c', updated_at: '2026-11-20T00:00:00Z' },
    ]
    renderIt()
    await screen.findByText('3. Clave de privacidad del auto')
    expect(screen.getAllByText('Listo')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Activar con huella o rostro' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Generar una frase de respaldo fuerte' })).toBeNull()
    expect(screen.getByRole('link', { name: ADD_KEY_BUTTON }).getAttribute('href')).toBe('/mi-vigo/boveda/agregar')
  })

  it('every step can be skipped and then points to the Bóveda', async () => {
    renderIt()
    await screen.findByText('1. Llave de la Bóveda')
    fireEvent.click(screen.getAllByRole('button', { name: 'Más tarde' })[0])
    fireEvent.click(screen.getAllByRole('button', { name: 'Más tarde' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Todavía no tengo la Dashcam' }))
    expect(screen.getAllByText('Pendiente: lo encontrás en la Bóveda')).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Ir a la Bóveda' }).getAttribute('href')).toBe('/mi-vigo/boveda')
  })

  it('says the same with or without the car way (the choice screen holds the detail), has no form and never a QR scan', async () => {
    db.keys = [{ credential_id: 'a', prf_salt: 's', wrapped_dk: 'w', label: 'Pixel', created_at: '2026-11-20T00:00:00Z' }]
    for (const on of [false, true]) {
      flag.on = on
      const view = renderIt()
      await screen.findByText('3. Clave de privacidad del auto')
      expect(screen.getByText('Recibila desde el auto o escribí las 24 palabras.')).toBeTruthy()
      expect(screen.getByRole('link', { name: ADD_KEY_BUTTON }).getAttribute('href')).toBe('/mi-vigo/boveda/agregar')
      // the two ways are no longer described here, and the typing form is not inline
      expect(screen.queryByText('Que la envíe el auto:')).toBeNull()
      expect(screen.queryByText('Escribirla vos:')).toBeNull()
      expect(screen.queryByRole('button', { name: 'Escribir las 24 palabras' })).toBeNull()
      expect(screen.queryByLabelText('Las 24 palabras')).toBeNull()
      expect(document.body.textContent).not.toMatch(/escane|QR/i)
      view.unmount()
    }
  })

  it('without PRF shows the message and offers no step actions', async () => {
    uninstallFakeAuthenticator()
    fake = new FakeAuthenticator('none')
    fake.capabilities = { 'extension:prf': false }
    fake.install()
    renderIt()
    await screen.findByText(PRF_UNSUPPORTED_MESSAGE)
    expect(screen.queryByRole('button', { name: 'Activar con huella o rostro' })).toBeNull()
  })

  it('the generated passphrase disappears when the page is hidden', async () => {
    renderIt()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await waitFor(() => expect(db.keys).toHaveLength(1))
    await screen.findByText(/agregá una segunda llave/)
    fireEvent.click(screen.getByRole('button', { name: 'Generar una frase de respaldo fuerte' }))
    await screen.findByLabelText('Clave de respaldo generada')
    act(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.queryByLabelText('Clave de respaldo generada')).toBeNull()
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  })
})
