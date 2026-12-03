import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { RECOVERY_VECTORS, SAMPLE_PAYLOAD } from '../lib/vault/testVectors'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import { saveDashcamKey } from '../lib/vault/vault'
import type { VaultItemRow, VaultKeyRow } from '../types'

const WORDS = RECOVERY_VECTORS[3].words
const OTHER_WORDS = RECOVERY_VECTORS[4].words
const USER = { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', name: 'ana@x.uy' }

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

// In-memory Supabase stand-in; `sent` records every payload a flow sends.
const db = vi.hoisted(() => ({
  keys: [] as VaultKeyRow[],
  items: [] as VaultItemRow[],
  sent: [] as unknown[],
}))
vi.mock('../lib/vault/vaultApi', async () => ({
  ...(await import('../test/fakeDashcamApi')).fakeDashcamApi(db),
  fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.sent.push(row)
    db.keys.push({ ...row, created_at: '2026-11-20T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  deleteVaultKey: vi.fn((id: string) => {
    db.sent.push({ delete: id })
    db.keys = db.keys.filter((k) => k.credential_id !== id)
    return Promise.resolve({ error: null })
  }),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    db.sent.push(item)
    db.items = [
      ...db.items.filter((i) => i.kind !== item.kind),
      { ref: '', ...item, updated_at: '2026-11-20T15:00:00Z' },
    ]
    return Promise.resolve({ error: null })
  }),
  deleteInboxKey: vi.fn(() => Promise.resolve({ error: null })),
  deleteVaultItem: vi.fn((kind: string) => {
    db.sent.push({ delete: kind })
    db.items = db.items.filter((i) => i.kind !== kind)
    return Promise.resolve({ error: null })
  }),
}))

import VaultPage from './VaultPage'
import { LOGIN_PASSKEY, VAULT_KEY } from '../lib/credentials'

// The site's confirm dialog (lib/confirmDialog) is answered through the window.confirm spy below.
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: (m: string) => Promise.resolve(window.confirm(m)) }))

let fake: FakeAuthenticator
let confirmSpy: MockInstance<(message?: string) => boolean>
let writeText: ReturnType<typeof vi.fn>

function renderPage() {
  return render(
    <MemoryRouter>
      <VaultPage />
    </MemoryRouter>
  )
}

async function enrol(label = 'Pixel de Ana') {
  fireEvent.change(await screen.findByLabelText('Nombre de este dispositivo'), { target: { value: label } })
  fireEvent.click(screen.getByRole('button', { name: 'Activar con huella o rostro' }))
  await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
}

async function typeAndSave(text: string, said = 'Clave guardada cifrada en la Bóveda.') {
  fireEvent.click(screen.getByRole('button', { name: 'Escribir las 24 palabras' }))
  fireEvent.change(screen.getByLabelText('Las 24 palabras'), { target: { value: text } })
  await screen.findByText('Las 24 palabras pasan el control.')
  fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
  await screen.findByText(said)
}

const savedKeys = () =>
  within(screen.getByRole('list', { name: 'Claves de privacidad guardadas' })).getAllByRole('listitem', {
    // the opened words are a list of their own inside a line
    name: '',
  }).filter((li) => li.textContent?.includes('Clave guardada el'))

beforeEach(() => {
  db.keys = []
  db.items = []
  db.sent = []
  auth.current = {
    user: { id: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', email: 'ana@x.uy' },
    status: 'signedIn',
  }
  fake = new FakeAuthenticator('on-get').install()
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
  writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
})

describe('VaultPage', () => {
  it('names its credential «Llaves de la Bóveda» with its own icon, says it is not «Entrar sin código», and has the area back link (W4, #53)', async () => {
    renderPage()
    const title = await screen.findByRole('heading', { name: new RegExp(VAULT_KEY.listTitle) })
    expect(title.querySelector(`[data-icon="${VAULT_KEY.icon}"]`)).toBeTruthy()
    expect(title.querySelector(`[data-icon="${LOGIN_PASSKEY.icon}"]`)).toBeNull()
    expect(screen.getByText(VAULT_KEY.notTheSame)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    // the page never calls its key by the login's name
    expect(document.body.textContent).not.toMatch(/llaves? de acceso/i)
  })

  it('on a browser without PRF shows the Spanish message and offers no enrollment (no password fallback)', async () => {
    uninstallFakeAuthenticator()
    fake = new FakeAuthenticator('none')
    fake.capabilities = { 'extension:prf': false }
    fake.install()
    renderPage()
    await screen.findByText(PRF_UNSUPPORTED_MESSAGE)
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Activar con huella o rostro' })).toBeNull()
    )
    expect(screen.getByRole('button', { name: 'Escribir las 24 palabras' }).hasAttribute('disabled')).toBe(
      true
    )
    expect(screen.queryByLabelText(/contraseña/i)).toBeNull()
  })

  it('an authenticator without PRF found at enrollment switches the page to the unsupported message', async () => {
    fake.prf = 'none'
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await waitFor(() => expect(screen.getAllByText(PRF_UNSUPPORTED_MESSAGE).length).toBeGreaterThan(0))
    expect(db.keys).toHaveLength(0)
  })

  it('enrolls the first passkey, then nudges for a second one', async () => {
    renderPage()
    expect(await screen.findByText(/No hay contraseña que recordar/)).toBeTruthy()
    await enrol()
    expect(await screen.findByText('Pixel de Ana')).toBeTruthy()
    expect(screen.getByText(/Tenés una sola llave/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Agregar otro dispositivo' })).toBeTruthy()
    expect(db.keys[0].label).toBe('Pixel de Ana')
  })

  it('tells where the dashcam words are when none is saved (specs/vault-onboarding.md R-A1/R-A2)', async () => {
    renderPage()
    await enrol()
    const hint = await screen.findByText(/Todavía no guardaste ninguna clave de privacidad./)
    expect(hint.textContent).toContain('«Escribir las 24 palabras»')
    // flag off in tests: no pointer to the car-send card (see VaultPage.inbox.test.tsx)
    expect(hint.textContent).not.toContain('Recibir la clave desde el auto')
    expect(
      screen.getByText(/Dashcam › Ajustes › Clave de privacidad › «Ver las palabras»/)
    ).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/escane|QR del auto/i)
    expect(screen.getByText(/todavía no está instalada en el auto/)).toBeTruthy()
  })

  // One concept, one name (vigo-hack #491/#501): the owner's key is «clave de privacidad» and its words «las 24 palabras».
  it('names the owner key «clave de privacidad» and never «frase» or «clave de la dashcam»', async () => {
    renderPage()
    await enrol()
    await screen.findByText('Claves de privacidad')
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/las grabaciones de la Dashcam y los recorridos de los viajes/)
    expect(text).not.toMatch(/frase(?! de respaldo)|[Cc]laves? de la dashcam/)
    expect(text).not.toMatch(/bóveda/)
  })

  it('validates pasted words live and saves only ciphertext', async () => {
    renderPage()
    await enrol()
    fireEvent.click(screen.getByRole('button', { name: 'Escribir las 24 palabras' }))
    const box = screen.getByLabelText('Las 24 palabras')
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
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    await typeAndSave(list.map((w, i) => `${i + 1}. ${w.toUpperCase()}`).join('\n'))
    expect(db.items.map((i) => i.kind)).toEqual(['dashcam_recovery'])
    for (const w of list) expect(JSON.stringify(db.sent)).not.toContain(w)
    // the draft is gone after saving
    expect(screen.queryByLabelText('Las 24 palabras')).toBeNull()
    expect(screen.getByText('1 clave guardada.')).toBeTruthy()
    expect(savedKeys()).toHaveLength(1)
  })

  it('refuses a prefixed payload of another version and saves nothing', async () => {
    renderPage()
    await enrol()
    fireEvent.click(screen.getByRole('button', { name: 'Escribir las 24 palabras' }))
    fireEvent.change(screen.getByLabelText('Las 24 palabras'), {
      target: { value: SAMPLE_PAYLOAD.replace(':1:', ':2:') },
    })
    await screen.findByText(/es de una versión más nueva/)
    expect(screen.getByRole('button', { name: 'Guardar en la Bóveda' }).hasAttribute('disabled')).toBe(true)
    expect(db.items).toHaveLength(0)
  })

  it('still opens a phrase saved by the removed QR scan (source "qr")', async () => {
    const first = renderPage()
    await enrol()
    expect(await saveDashcamKey(USER, db.keys, WORDS, 'qr')).toMatchObject({ error: null })
    // as the page before 0092 left it: no reference
    db.items = db.items.map((i) => ({ ...i, ref: '' }))
    first.unmount()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /^Ver la clave guardada/ }))
    const grid = await screen.findByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })
    expect(within(grid).getAllByRole('listitem')).toHaveLength(24)
    expect(grid.textContent).toContain('rivup')
    // opening it added the reference, and the words stay on screen after the list is read again
    await waitFor(() => expect(db.items[0].ref).toMatch(/^[0-9a-f]{32}$/))
    expect(screen.getByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })).toBeTruthy()
  })

  it('reveals the words after a passkey confirmation and hides them when the page is hidden', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    const assertions = fake.getCalls.length
    fireEvent.click(screen.getByRole('button', { name: /^Ver la clave guardada/ }))
    const grid = await screen.findByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })
    expect(fake.getCalls.length).toBe(assertions + 1)
    expect(within(grid).getAllByRole('listitem')).toHaveLength(24)
    expect(grid.textContent).toContain('rivup')

    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    await screen.findByText(/otras apps pueden leerlo/)
    expect(writeText).toHaveBeenCalledWith(WORDS)

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.queryByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })).toBeNull()
    expect(document.body.textContent).not.toContain('rivup')
  })

  it('a canceled confirmation shows nothing', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    fake.nextError = 'NotAllowedError'
    fireEvent.click(screen.getByRole('button', { name: /^Ver la clave guardada/ }))
    await screen.findByText(/Se canceló la confirmación/)
    expect(screen.queryByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })).toBeNull()
  })

  it('generates a strong settings-backup passphrase, stores it encrypted and shows it once', async () => {
    renderPage()
    await enrol()
    fireEvent.click(screen.getByRole('button', { name: 'Generar una frase de respaldo fuerte' }))
    await screen.findByText(/Clave de respaldo generada y guardada cifrada/)
    const shown = screen.getByLabelText('Clave de respaldo').textContent ?? ''
    expect(shown).toMatch(/^[a-z]{4,5}(-[a-z]{4,5}){9}$/)
    expect(db.items.map((i) => i.kind)).toEqual(['settings_backup_passphrase'])
    expect(JSON.stringify(db.sent)).not.toContain(shown)
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByLabelText('Clave de respaldo')).toBeNull()
  })

  // The settings-backup card never says «clave» alone (vigo-hack #491/#501, vocabulary 4.3): its buttons say «frase de respaldo».
  it('names the settings-backup passphrase «clave de respaldo» or «frase de respaldo», never «clave» alone', async () => {
    renderPage()
    await enrol()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar una que ya tengo' }))
    let card = screen.getByText('Clave de respaldo de ajustes').parentElement as HTMLElement
    while (!card.contains(screen.getByLabelText('Tu frase de respaldo actual'))) card = card.parentElement as HTMLElement
    const text = card.textContent ?? ''
    expect(text).toMatch(/Tu frase de respaldo actual/)
    expect(text).not.toMatch(/[Cc]lave(?! de respaldo)/)
  })

  it('keeps an existing passphrase only when it meets backup_car.ps1 rules', async () => {
    renderPage()
    await enrol()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar una que ya tengo' }))
    const input = screen.getByLabelText('Tu frase de respaldo actual')
    fireEvent.change(input, { target: { value: 'corta' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText(/tiene que tener al menos 8 caracteres/)
    expect(db.items).toHaveLength(0)
    fireEvent.change(input, { target: { value: 'una clave larga de prueba' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave de respaldo guardada cifrada en la Bóveda.')
    expect(JSON.stringify(db.sent)).not.toContain('clave larga')
  })

  it('removing the last passkey warns plainly and deletes what was stored', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Pixel de Ana' }))
    await screen.findByText('«Pixel de Ana» se quitó de la Bóveda.')
    expect(String(confirmSpy.mock.calls[confirmSpy.mock.calls.length - 1]?.[0])).toMatch(
      /también se borra lo guardado/
    )
    expect(db.keys).toHaveLength(0)
    expect(db.items).toHaveLength(0)
  })

  it('items left without any passkey can only be deleted', async () => {
    db.items = [
      {
        kind: 'dashcam_recovery',
        ref: '',
        version: 1,
        iv: 'AAAAAAAAAAAAAAAA',
        ciphertext: 'AAAA',
        updated_at: '2026-11-20T15:00:00Z',
      },
    ]
    renderPage()
    await screen.findByText(/ninguna llave que los abra/)
    expect(screen.queryByRole('button', { name: 'Activar con huella o rostro' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar lo guardado' }))
    await screen.findByText(/Ya podés activar la Bóveda de nuevo/)
    expect(db.items).toHaveLength(0)
  })
})

describe('VaultPage dashcam keys: every key is kept (specs/vault-keys.md)', () => {
  it('saving another key adds it without asking to replace anything', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    const first = db.items[0]
    await typeAndSave(OTHER_WORDS, 'Clave guardada. Las anteriores se conservaron.')
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(db.items).toHaveLength(2)
    expect(db.items[0]).toEqual(first)
    expect(screen.getByText('2 claves guardadas.')).toBeTruthy()
    expect(savedKeys()).toHaveLength(2)
    // saved the same day: the time tells them apart
    const labels = savedKeys().map((li) => li.textContent ?? '')
    expect(labels[0]).toMatch(/Clave guardada el .+ a las \d\d:\d\d/)
    expect(new Set(labels).size).toBe(2)
  })

  it('saving a saved key again says so', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    await typeAndSave(WORDS, 'Esa clave ya estaba guardada.')
    expect(db.items).toHaveLength(1)
  })

  it('«Ver» opens only that key, under its own line', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    await typeAndSave(OTHER_WORDS, 'Clave guardada. Las anteriores se conservaron.')
    // the list is newest first: the second line is the first key saved
    const older = savedKeys()[1]
    fireEvent.click(within(older).getByRole('button', { name: /^Ver/ }))
    const grid = await within(older).findByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })
    expect(grid.textContent).toContain('rivup')
    expect(screen.getAllByRole('list', { name: 'Las 24 palabras de la clave de privacidad' })).toHaveLength(1)
  })

  it('«Borrar» names the consequence and deletes that key only', async () => {
    renderPage()
    await enrol()
    await typeAndSave(WORDS)
    await typeAndSave(OTHER_WORDS, 'Clave guardada. Las anteriores se conservaron.')
    const kept = db.items[0]
    const buttons = () => screen.getAllByRole('button', { name: /^Borrar la clave guardada/ })
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(buttons()[0])
    await waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(1))
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/¿Borrar esta clave\? .*en cualquiera de tus autos/)
    expect(db.items).toHaveLength(2)
    fireEvent.click(buttons()[0])
    await screen.findByText('La clave se borró de la Bóveda.')
    expect(db.items).toEqual([kept])
    expect(savedKeys()).toHaveLength(1)
  })

  it('says when the vault holds six keys and refuses a seventh', async () => {
    const first = renderPage()
    await enrol()
    for (const v of RECOVERY_VECTORS.slice(0, 6)) await saveDashcamKey(USER, db.keys, v.words, 'typed')
    first.unmount()
    renderPage()
    expect(await screen.findByText(/ya tiene 6 claves de privacidad, el máximo/)).toBeTruthy()
    expect(savedKeys()).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: 'Escribir las 24 palabras' }))
    fireEvent.change(screen.getByLabelText('Las 24 palabras'), { target: { value: RECOVERY_VECTORS[6].words } })
    await screen.findByText('Las 24 palabras pasan el control.')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText(/Borrá una antes de guardar otra\.$/)
    // the typed words stay in the form
    expect(screen.getByLabelText('Las 24 palabras')).toBeTruthy()
    expect(db.items).toHaveLength(6)
  })
})

describe('VaultPage header (specs/my-vigo-ia.md W7)', () => {
  it('has the shared header: «‹ Mi Vigo» to the hub and one h1 «Bóveda»', async () => {
    renderPage()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('heading', { level: 1, name: 'Bóveda' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    await screen.findByLabelText('Nombre de este dispositivo')
  })
})
