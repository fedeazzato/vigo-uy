// specs/vault-add-key-flow.md 3.5 (#97): «Recibir la clave desde el auto», the car way, moved out of the former card of the Bóveda.
// Real vault crypto, a fake passkey and an in-memory stand-in for the database calls.
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { renderVaultAt } from '../test/renderVault'
import type { FakeVaultApiDb } from '../test/fakeVaultApi'
import { RECOVERY_VECTORS } from '../lib/vault/testVectors'
import { encryptForInbox } from '../lib/vault/inbox'
import { enableInbox, enrolPasskey } from '../lib/vault/vault'
import { fetchCarConfirms, fetchInbox, publishInboxKey } from '../lib/vault/vaultApi'
import type { VaultInboxRow } from '../types'
import { ADD_KEY_CAR_PATH, ADD_KEY_PATH } from './vault/paths'

const WORDS = RECOVERY_VECTORS[3].words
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

function sending(id: string, keyId: string): VaultInboxRow {
  return {
    id,
    kind: 'dashcam_recovery',
    key_id: keyId,
    epk: 'e',
    iv: 'i',
    ciphertext: 'c',
    created_at: '2026-11-21T16:00:00Z',
    car_devices: { name: 'Mi Vigo' },
  }
}

async function withPasskey() {
  expect((await enrolPasskey(USER, 'Pixel', [])).error).toBeNull()
}

/** A passkey and the car's permission, made by the real flows. */
async function withPermission() {
  await withPasskey()
  expect((await enableInbox(USER, db.keys)).error).toBeNull()
}

let confirmSpy: MockInstance<(message?: string) => boolean>

beforeEach(() => {
  vi.clearAllMocks()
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
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
})

describe('VaultAddKeyCarPage', () => {
  it('has the shared header: «‹ Agregar una clave», one h1 and the explanation as its subtitle', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    const h1 = screen.getByRole('heading', { level: 1, name: 'Recibir la clave desde el auto' })
    expect(h1.querySelector('[data-icon="lock"]')).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'Agregar una clave' }).getAttribute('href')).toBe(ADD_KEY_PATH)
    expect(
      screen.getByText(
        'Así el auto envía tu clave de privacidad directo a tu Bóveda, sin escribir nada. Viaja cifrada: WikiVigo no puede leerla. Lo que llega se guarda junto a las claves que ya tenés: ninguna se reemplaza.'
      )
    ).toBeTruthy()
    await screen.findByText('Cómo se hace')
  })

  it('with the car way switched off it only says it is not available, and the inbox is never queried', async () => {
    flag.on = false
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText('Recibir la clave desde el auto no está disponible en este momento.')).toBeTruthy()
    expect(screen.queryByText('Cómo se hace')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Permitir que el auto envíe la clave' })).toBeNull()
    expect(db.inboxFetches).toBe(0)
    expect(vi.mocked(fetchInbox)).not.toHaveBeenCalled()
    expect(vi.mocked(fetchCarConfirms)).not.toHaveBeenCalled()
  })

  it('the steps are the card\'s, word for word, and the only code to scan is the one that confirms the vault', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    await screen.findByText('Cómo se hace')
    expect(screen.getByText('Acá, una sola vez: «Permitir que el auto envíe la clave».')).toBeTruthy()
    expect(
      screen.getByText(
        'En el auto: «Guardar mi clave en la Bóveda» en la primera pantalla de la Dashcam, o Dashcam › Ajustes › Clave de privacidad › «Guardar en WikiVigo».'
      )
    ).toBeTruthy()
    expect(
      screen.getByText(
        'Si el auto muestra un código QR, escanealo con este teléfono y tocá «Confirmar». Lo pide la primera vez y cada vez que renueves el permiso.'
      )
    ).toBeTruthy()
    expect(screen.getByText('De vuelta acá: «Guardar en la Bóveda» en el envío que aparece.')).toBeTruthy()
    expect(document.body.textContent?.match(/escane\p{L}*/giu)).toEqual(['escanealo'])
  })

  it('says «clave», never «frase» or «llave», for what the car sends', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    await screen.findByText('Cómo se hace')
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/frase(?! de respaldo)|[Cc]laves? de la dashcam/)
    expect(text).toContain('Permitir que el auto envíe la clave')
  })

  it('first time: «Sin activar.», one button; allowing publishes the key, says so and offers «Renovar el permiso»', async () => {
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText('Sin activar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText('Listo: el auto ya puede enviar tu clave de privacidad a tu Bóveda.')
    expect(db.items.some((i) => i.kind === 'vault_inbox_private_key')).toBe(true)
    expect(db.inboxKey).not.toBeNull()
    expect(await screen.findByText(/^Activado el /)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Renovar el permiso' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Permitir que el auto envíe la clave' })).toBeNull()
  })

  it('a server refusal shows what is wrong and what to do, and the status stays «Sin activar.»', async () => {
    const refused = 'El servidor de WikiVigo rechazó el permiso para que el auto envíe la clave. (prueba)'
    vi.mocked(publishInboxKey).mockResolvedValueOnce({ keyId: null, error: refused })
    await withPasskey()
    renderVaultAt(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(refused)
    expect(db.items.some((i) => i.kind === 'vault_inbox_private_key')).toBe(false)
    expect(screen.getByText('Sin activar.')).toBeTruthy()
  })

  it('without a passkey it says to activate the Bóveda first and offers no button to press', async () => {
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText(/Primero activá la Bóveda con una llave de la Bóveda\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a las llaves' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(screen.getByRole('button', { name: 'Permitir que el auto envíe la clave' }).hasAttribute('disabled')).toBe(true)
  })

  it('a key that arrived is the top card, with its two buttons; saving shows the message, the count and «Ir a las claves»', async () => {
    await withPermission()
    const key = db.inboxKey!
    const ct = await encryptForInbox(key.public_key, USER.id, 'dashcam_recovery', key.key_id, WORDS)
    db.inbox = [{ ...sending('r1', key.key_id), ...ct }]
    renderVaultAt(ADD_KEY_CAR_PATH)
    const title = await screen.findByText('Tu auto envió una clave de privacidad')
    // on top: before the steps
    expect(title.compareDocumentPosition(screen.getByText('Cómo se hace')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Descartar' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    expect(db.inbox).toHaveLength(0)
    expect(await screen.findByText('1 clave guardada.')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a las claves' }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(screen.queryByText('Tu auto envió una clave de privacidad')).toBeNull()
  })

  it('«Ir a las claves» replaces the entry: Back from the Bóveda is the page before the car way', async () => {
    await withPermission()
    const key = db.inboxKey!
    const ct = await encryptForInbox(key.public_key, USER.id, 'dashcam_recovery', key.key_id, WORDS)
    db.inbox = [{ ...sending('r1', key.key_id), ...ct }]
    const { router } = renderVaultAt(ADD_KEY_CAR_PATH, ['/mi-vigo/boveda', ADD_KEY_PATH, ADD_KEY_CAR_PATH])
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    fireEvent.click(screen.getByRole('link', { name: 'Ir a las claves' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/mi-vigo/boveda'))
    await router.navigate(-1)
    expect(router.state.location.pathname).toBe(ADD_KEY_PATH)
  })

  it('a save error is a danger alert on the card, the row stays and nothing is saved', async () => {
    await withPasskey()
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    db.inbox = [sending('r1', db.inboxKey.key_id)]
    renderVaultAt(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText(/Falta el permiso del envío: tocá de nuevo «Permitir que el auto envíe la clave»/)
    expect(db.inbox).toHaveLength(1)
    expect(db.items).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Guardar en la Bóveda' })).toBeTruthy()
  })

  it('a new inbox key warns about the sendings still waiting, and the card above lists them (the same card as the Bóveda)', async () => {
    await withPermission()
    db.inbox = [sending('r1', db.inboxKey!.key_id), sending('r2', db.inboxKey!.key_id)]
    vi.mocked(publishInboxKey).mockClear()
    confirmSpy.mockReturnValue(false)
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText('Tu auto envió 2 claves de privacidad')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Renovar el permiso' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/^Hay 2 envíos del auto sin guardar\..*¿Renovar el permiso igual\?$/)
    expect(publishInboxKey).not.toHaveBeenCalled()
  })

  it('renewing with nothing waiting asks the plain question', async () => {
    await withPermission()
    confirmSpy.mockReturnValue(false)
    renderVaultAt(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Renovar el permiso' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/^Ya está activado\./)
  })

  it('sendings that cannot be opened any more (no private half) do not hold up a new inbox key', async () => {
    await withPasskey()
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    db.inbox = [sending('r1', db.inboxKey.key_id), sending('r2', db.inboxKey.key_id)]
    confirmSpy.mockReturnValue(false)
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findAllByRole('button', { name: 'Descartar' })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Renovar el permiso' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/^Ya está activado\./)
  })

  it('says when the sendings are full (6) and a sending to an earlier key is marked and holds no place', async () => {
    await withPasskey()
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    db.inbox = Array.from({ length: 6 }, (_, i) => sending(`r${i + 1}`, db.inboxKey!.key_id))
    const first = renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText(/Hay 6 envíos sin guardar, el máximo\./)).toBeTruthy()
    expect(screen.getByText('Tu auto envió 6 claves de privacidad')).toBeTruthy()
    first.unmount()
    db.inbox[0] = { ...db.inbox[0], key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000009' }
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText(/de antes de la última renovación del permiso/)).toBeTruthy()
    expect(screen.queryByText(/el máximo/)).toBeNull()
  })

  it('a screen that waits for a confirmation shows here too, linking to the code page', async () => {
    await withPasskey()
    db.requests = [
      {
        id: '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9',
        car_tag: 't',
        created_at: '2026-12-01T12:00:00Z',
        expires_at: '2026-12-01T12:10:00Z',
        car_devices: { name: 'Mi Vigo' },
      },
    ]
    renderVaultAt(ADD_KEY_CAR_PATH)
    expect(await screen.findByText('Tu auto espera tu confirmación')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Escribir el código' }).getAttribute('href')).toBe('/mi-vigo/boveda/auto')
  })

  it('a key left published with no passkey: the stranded notice is here too, and stopping it says so', async () => {
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    renderVaultAt(ADD_KEY_CAR_PATH)
    await screen.findByText(/sigue activado, pero la Bóveda ya no tiene ninguna llave/)
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir desde el auto' }))
    await screen.findByText(/ningún auto puede enviar claves de privacidad a tu Bóveda hasta que vuelvas a activarlo/)
    expect(db.inboxKey).toBeNull()
  })

  // #39: the last passkey takes the inbox key with it; the owner's own step publishes a new one.
  it('after removing the only passkey the status is «Sin activar.», and a new passkey and «Permitir» publish a fresh key', async () => {
    const { router } = renderVaultAt(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('link', { name: 'Ir a las llaves' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    await router.navigate(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    const firstPublicKey = db.inboxKey!.public_key

    await router.navigate('/mi-vigo/boveda')
    fireEvent.click(await screen.findByRole('button', { name: /^Quitar / }))
    await screen.findByText(/se quitó de la Bóveda\./)
    expect(db.inboxKey).toBeNull()

    await router.navigate(ADD_KEY_CAR_PATH)
    expect(await screen.findByText('Sin activar.')).toBeTruthy()
    await router.navigate('/mi-vigo/boveda')
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    expect(db.inboxKey).toBeNull()
    await router.navigate(ADD_KEY_CAR_PATH)
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    expect(db.inboxKey!.public_key).not.toBe(firstPublicKey)
  })
})
