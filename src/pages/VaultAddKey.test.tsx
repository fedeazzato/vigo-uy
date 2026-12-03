// specs/vault-add-key-flow.md 3.4 (#97): the choice «Agregar una clave a la Bóveda». It reads only the vault, never the inbox.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { screen, fireEvent, waitFor, within } from '@testing-library/react'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { renderVaultAt } from '../test/renderVault'
import type { FakeVaultApiDb } from '../test/fakeVaultApi'
import { RECOVERY_VECTORS } from '../lib/vault/testVectors'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import { enrolPasskey, saveDashcamKey } from '../lib/vault/vault'
import { ADD_KEY_CAR_PATH, ADD_KEY_PATH, ADD_KEY_WORDS_PATH } from './vault/paths'

const USER = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }

const flag = vi.hoisted(() => ({ on: true }))
vi.mock('../lib/vault/inboxFlag', () => ({
  get VAULT_INBOX_ENABLED() {
    return flag.on
  },
}))
const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))
const db = vi.hoisted(
  (): FakeVaultApiDb => ({
    keys: [],
    items: [],
    inboxKey: null,
    inbox: [],
    inboxFetches: 0,
    requests: [],
    rejected: [],
    sent: [],
  })
)
vi.mock('../lib/vault/vaultApi', async () => (await import('../test/fakeVaultApi')).fakeVaultApi(db))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: (m: string) => Promise.resolve(window.confirm(m)) }))

async function withPasskey() {
  expect((await enrolPasskey(USER, 'Pixel', [])).error).toBeNull()
}

const CAR_OPTION = /Recibir la clave desde el auto/
const WORDS_OPTION = /Escribir las 24 palabras/

beforeEach(() => {
  flag.on = true
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.inboxFetches = 0
  db.requests = []
  db.rejected = []
  db.sent = []
  auth.current = { user: { id: USER.id, email: USER.name }, status: 'signedIn' }
  new FakeAuthenticator('on-get').install()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
})

describe('VaultAddKeyPage (the choice)', () => {
  it('has the shared header (one h1, «‹ Bóveda» to the Bóveda, the lock glyph) and its subtitle', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_PATH)
    const h1 = screen.getByRole('heading', { level: 1, name: 'Agregar una clave a la Bóveda' })
    expect(h1.querySelector('[data-icon="lock"]')).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Bóveda' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(screen.getByText('Elegí cómo agregar tu clave de privacidad. Guardar otra no borra las anteriores.')).toBeTruthy()
    await screen.findByRole('link', { name: CAR_OPTION })
  })

  it('offers the car way first, with its badge, and typing second, as whole-card links', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_PATH)
    const car = await screen.findByRole('link', { name: CAR_OPTION })
    const words = screen.getByRole('link', { name: WORDS_OPTION })
    expect(car.getAttribute('href')).toBe(ADD_KEY_CAR_PATH)
    expect(words.getAttribute('href')).toBe(ADD_KEY_WORDS_PATH)
    // the car way comes first in the document
    expect(car.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // glyphs: download = receiving from the car, pencil = typing
    expect(car.querySelector('[data-icon="download"]')).toBeTruthy()
    expect(words.querySelector('[data-icon="pencil"]')).toBeTruthy()
    // the badge says which is easier; the other is not hidden and has no badge
    expect(within(car).getByText('Lo más fácil')).toBeTruthy()
    expect(within(words).queryByText('Lo más fácil')).toBeNull()
    expect(within(car).getByText('El auto la envía cifrada directo a tu Bóveda: no escribís nada.')).toBeTruthy()
    expect(
      within(car).getByText('Para cuando la Dashcam está instalada y la pantalla del auto ya está conectada a tu cuenta.')
    ).toBeTruthy()
    expect(within(words).getByText('Copiás las 24 palabras de la pantalla del auto o de tu papel.')).toBeTruthy()
    expect(
      within(words).getByText(
        'Para cuando la pantalla no está conectada, el auto no tiene internet o la clave es de un auto anterior.'
      )
    ).toBeTruthy()
  })

  it('each option leads to its own screen (a push)', async () => {
    await withPasskey()
    const { router } = renderVaultAt(ADD_KEY_PATH)
    fireEvent.click(await screen.findByRole('link', { name: CAR_OPTION }))
    await waitFor(() => expect(router.state.location.pathname).toBe(ADD_KEY_CAR_PATH))
    expect(router.state.historyAction).toBe('PUSH')
    await router.navigate(-1)
    fireEvent.click(await screen.findByRole('link', { name: WORDS_OPTION }))
    await waitFor(() => expect(router.state.location.pathname).toBe(ADD_KEY_WORDS_PATH))
    expect(router.state.location.search).toBe('')
    expect(router.state.location.state).toBeNull()
  })

  it('without a passkey: says to activate the Bóveda, links to the keys, and the options are disabled buttons, not links', async () => {
    renderVaultAt(ADD_KEY_PATH)
    expect(await screen.findByText(/Primero activá la Bóveda con una llave de la Bóveda\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a las llaves' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    for (const name of [CAR_OPTION, WORDS_OPTION]) {
      expect(screen.queryByRole('link', { name })).toBeNull()
      const option = screen.getByRole('button', { name })
      expect(option.hasAttribute('disabled')).toBe(true)
      expect(option.hasAttribute('href')).toBe(false)
    }
  })

  it('on a browser without PRF: the page\'s alert, and the options disabled', async () => {
    uninstallFakeAuthenticator()
    const fake = new FakeAuthenticator('none')
    fake.capabilities = { 'extension:prf': false }
    fake.install()
    renderVaultAt(ADD_KEY_PATH)
    await screen.findByText(PRF_UNSUPPORTED_MESSAGE)
    await waitFor(() => expect(screen.getByRole('button', { name: CAR_OPTION }).hasAttribute('disabled')).toBe(true))
    expect(screen.queryByRole('link', { name: CAR_OPTION })).toBeNull()
    expect(screen.queryByRole('link', { name: WORDS_OPTION })).toBeNull()
  })

  it('with six keys: the maximum notice, and the options stay usable', async () => {
    await withPasskey()
    for (const v of RECOVERY_VECTORS.slice(0, 6)) await saveDashcamKey(USER, db.keys, v.words, 'typed')
    renderVaultAt(ADD_KEY_PATH)
    expect(await screen.findByText(/ya tiene 6 claves de privacidad, el máximo/)).toBeTruthy()
    expect(screen.getByRole('link', { name: CAR_OPTION })).toBeTruthy()
    expect(screen.getByRole('link', { name: WORDS_OPTION })).toBeTruthy()
  })

  it('reads only the vault: the inbox is never queried', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_PATH)
    await screen.findByRole('link', { name: CAR_OPTION })
    expect(db.inboxFetches).toBe(0)
  })

  it('with the car way switched off there is no choice: it replaces itself with the typing screen and reads no inbox', async () => {
    await withPasskey()
    flag.on = false
    const { router } = renderVaultAt(ADD_KEY_PATH)
    await screen.findByRole('heading', { level: 1, name: 'Escribir las 24 palabras' })
    expect(router.state.location.pathname).toBe(ADD_KEY_WORDS_PATH)
    expect(router.state.historyAction).toBe('REPLACE')
    expect(screen.queryByText('Lo más fácil')).toBeNull()
    expect(db.inboxFetches).toBe(0)
  })
})
