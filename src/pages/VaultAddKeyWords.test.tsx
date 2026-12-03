// specs/vault-add-key-flow.md 3.6 (#97): «Escribir las 24 palabras», the typing way, moved out of the «Claves de privacidad» card.
// Real vault crypto, a fake passkey and an in-memory stand-in for the database calls.
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { renderVaultAt } from '../test/renderVault'
import type { FakeVaultApiDb } from '../test/fakeVaultApi'
import { RECOVERY_VECTORS, SAMPLE_PAYLOAD } from '../lib/vault/testVectors'
import { enrolPasskey, saveDashcamKey } from '../lib/vault/vault'
import { ADD_KEY_PATH, ADD_KEY_WORDS_PATH } from './vault/paths'

const WORDS = RECOVERY_VECTORS[3].words
const USER = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }

const flag = vi.hoisted(() => ({ on: false }))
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

const SUBTITLE =
  /Las palabras de la clave que usa el auto están en Dashcam › Ajustes › Clave de privacidad › «Ver las palabras»\. Si la Dashcam todavía no está instalada en el auto, aún no hay clave\./

let fake: FakeAuthenticator
let confirmSpy: MockInstance<(message?: string) => boolean>

/** A vault with one passkey, made by the real flow. */
async function withPasskey() {
  expect((await enrolPasskey(USER, 'Pixel', [])).error).toBeNull()
}

async function typeWords(text: string) {
  fireEvent.change(await screen.findByLabelText('Las 24 palabras'), { target: { value: text } })
  await screen.findByText('Las 24 palabras pasan el control.')
}

beforeEach(() => {
  flag.on = false
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.inboxFetches = 0
  db.requests = []
  db.rejected = []
  db.sent = []
  auth.current = { user: { id: USER.id, email: USER.name }, status: 'signedIn' }
  fake = new FakeAuthenticator('on-get').install()
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
})

describe('VaultAddKeyWordsPage', () => {
  it('has the shared header: «‹ Bóveda» with the car way off, «‹ Agregar una clave» with it on, one h1 and the words\' place', async () => {
    renderVaultAt(ADD_KEY_WORDS_PATH)
    expect(screen.getByRole('heading', { level: 1, name: 'Escribir las 24 palabras' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Bóveda' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(screen.getByText(SUBTITLE)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/escane|QR del auto/i)
  })

  it('with the car way on, the back link goes to the choice', async () => {
    flag.on = true
    renderVaultAt(ADD_KEY_WORDS_PATH)
    expect(screen.getByRole('link', { name: 'Agregar una clave' }).getAttribute('href')).toBe(ADD_KEY_PATH)
  })

  it('validates pasted words live and saves only ciphertext', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_WORDS_PATH)
    const box = await screen.findByLabelText('Las 24 palabras')
    expect(box.getAttribute('spellcheck')).toBe('false')
    expect(box.getAttribute('autocomplete')).toBe('off')
    const list = WORDS.split(' ')
    fireEvent.change(box, { target: { value: list.slice(0, 5).join(' ') } })
    await screen.findByText('5 de 24 palabras.')
    const swapped = [...list]
    ;[swapped[0], swapped[1]] = [swapped[1], swapped[0]]
    fireEvent.change(box, { target: { value: swapped.join(' ') } })
    await screen.findByText(/no pasan el control/)
    expect(screen.getByRole('button', { name: 'Guardar en la Bóveda' }).hasAttribute('disabled')).toBe(true)

    await typeWords(list.map((w, i) => `${i + 1}. ${w.toUpperCase()}`).join('\n'))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    expect(db.items.map((i) => i.kind)).toEqual(['dashcam_recovery'])
    for (const w of list) expect(JSON.stringify(db.sent)).not.toContain(w)
    // the form (and the draft with it) is gone; the card says how many keys there are
    expect(screen.queryByLabelText('Las 24 palabras')).toBeNull()
    expect(await screen.findByText('1 clave guardada.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('rivup')
  })

  it('refuses a prefixed payload of another version and saves nothing', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_WORDS_PATH)
    fireEvent.change(await screen.findByLabelText('Las 24 palabras'), {
      target: { value: SAMPLE_PAYLOAD.replace(':1:', ':2:') },
    })
    await screen.findByText(/es de una versión más nueva/)
    expect(screen.getByRole('button', { name: 'Guardar en la Bóveda' }).hasAttribute('disabled')).toBe(true)
    expect(db.items).toHaveLength(0)
  })

  it('a second key is added next to the first and the card says «N claves guardadas.»', async () => {
    await withPasskey()
    expect(await saveDashcamKey(USER, db.keys, WORDS, 'typed')).toMatchObject({ error: null })
    renderVaultAt(ADD_KEY_WORDS_PATH)
    await typeWords(RECOVERY_VECTORS[4].words)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada. Las anteriores se conservaron.')
    expect(await screen.findByText('2 claves guardadas.')).toBeTruthy()
    expect(confirmSpy).not.toHaveBeenCalled()
  })

  it('a refused save (the 7th key) stays above the form, which stays open with the typed words', async () => {
    await withPasskey()
    for (const v of RECOVERY_VECTORS.slice(0, 6)) await saveDashcamKey(USER, db.keys, v.words, 'typed')
    renderVaultAt(ADD_KEY_WORDS_PATH)
    await typeWords(RECOVERY_VECTORS[6].words)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText(/Borrá una antes de guardar otra\.$/)
    expect(screen.getByLabelText<HTMLTextAreaElement>('Las 24 palabras').value).toBe(RECOVERY_VECTORS[6].words)
    expect(db.items).toHaveLength(6)
    expect(screen.queryByRole('link', { name: 'Ir a las claves' })).toBeNull()
  })

  it('a canceled passkey prompt shows the message and keeps the form', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_WORDS_PATH)
    await typeWords(WORDS)
    fake.nextError = 'NotAllowedError'
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText(/Se canceló la confirmación/)
    expect(screen.getByLabelText('Las 24 palabras')).toBeTruthy()
    expect(db.items).toHaveLength(0)
  })

  it('without a passkey it says to activate the Bóveda first, offers the way to the keys and no form', async () => {
    renderVaultAt(ADD_KEY_WORDS_PATH)
    expect(await screen.findByText(/Primero activá la Bóveda con una llave de la Bóveda\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a las llaves' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(screen.queryByLabelText('Las 24 palabras')).toBeNull()
  })

  it('«Cancelar» leads to the choice, replacing the typing entry (the Bóveda with the car way off)', async () => {
    await withPasskey()
    flag.on = true
    const { router } = renderVaultAt(ADD_KEY_WORDS_PATH, ['/mi-vigo/boveda', ADD_KEY_PATH, ADD_KEY_WORDS_PATH])
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(ADD_KEY_PATH))
    expect(router.state.historyAction).toBe('REPLACE')
    expect(router.state.location.state).toBeNull()
  })

  it('«Ir a las claves» replaces the form: Back from the Bóveda is the page before it, not an emptied form (R11)', async () => {
    await withPasskey()
    flag.on = true
    const { router } = renderVaultAt(ADD_KEY_WORDS_PATH, ['/mi-vigo/boveda', ADD_KEY_PATH, ADD_KEY_WORDS_PATH])
    await typeWords(WORDS)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    fireEvent.click(screen.getByRole('link', { name: 'Ir a las claves' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/mi-vigo/boveda'))
    await router.navigate(-1)
    expect(router.state.location.pathname).toBe(ADD_KEY_PATH)
  })

  it('«Agregar otra clave» replaces the entry with the choice (car way on) or reopens an empty form (off)', async () => {
    await withPasskey()
    flag.on = true
    const first = renderVaultAt(ADD_KEY_WORDS_PATH)
    await typeWords(WORDS)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    expect(screen.getByRole('link', { name: 'Agregar otra clave' }).getAttribute('href')).toBe(ADD_KEY_PATH)
    first.unmount()

    flag.on = false
    renderVaultAt(ADD_KEY_WORDS_PATH)
    await typeWords(RECOVERY_VECTORS[4].words)
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada. Las anteriores se conservaron.')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar otra clave' }))
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Las 24 palabras')).value).toBe('')
    expect(screen.queryByText('Clave guardada. Las anteriores se conservaron.')).toBeNull()
  })

  it('the words never reach the address or the router state, and leaving the screen drops the draft', async () => {
    await withPasskey()
    const { router } = renderVaultAt(ADD_KEY_WORDS_PATH)
    const list = WORDS.split(' ')
    fireEvent.change(await screen.findByLabelText('Las 24 palabras'), { target: { value: WORDS } })
    await screen.findByText('Las 24 palabras pasan el control.')
    expect(router.state.location.search).toBe('')
    expect(router.state.location.hash).toBe('')
    expect(router.state.location.state).toBeNull()

    await router.navigate('/mi-vigo/boveda')
    await screen.findByRole('heading', { level: 1, name: 'Bóveda' })
    await router.navigate(ADD_KEY_WORDS_PATH)
    expect((await screen.findByLabelText<HTMLTextAreaElement>('Las 24 palabras')).value).toBe('')

    fireEvent.change(screen.getByLabelText('Las 24 palabras'), { target: { value: WORDS } })
    await screen.findByText('Las 24 palabras pasan el control.')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    expect(JSON.stringify(router.state.location)).not.toContain(list[0] + ' ' + list[1])
    expect(router.state.location.state).toBeNull()
    expect(router.state.location.search).toBe('')
  })

  it('reads nothing from the inbox (it is the vault only)', async () => {
    await withPasskey()
    flag.on = true
    renderVaultAt(ADD_KEY_WORDS_PATH)
    await screen.findByLabelText('Las 24 palabras')
    expect(db.inboxFetches).toBe(0)
  })
})
