// specs/vault-onboarding.md Phase C: the Bóveda inbox card (flag on), and its absence with the flag off.
import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { FakeAuthenticator, uninstallFakeAuthenticator } from '../test/fakeAuthenticator'
import { RECOVERY_VECTORS } from '../lib/vault/testVectors'
import type { VaultCarConfirmRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../types'

const WORDS = RECOVERY_VECTORS[3].words
const USER = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'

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
  inbox: [] as VaultInboxRow[],
  inboxFetches: 0,
  requests: [] as VaultCarConfirmRow[],
  rejected: [] as string[],
}))
vi.mock('../lib/vault/vaultApi', async () => ({
  ...(await import('../test/fakeDashcamApi')).fakeDashcamApi(db),
  fetchVault: vi.fn(() => Promise.resolve({ keys: [...db.keys], items: [...db.items], error: null })),
  insertVaultKey: vi.fn((row: Omit<VaultKeyRow, 'created_at'>) => {
    db.keys.push({ ...row, created_at: '2026-11-21T15:00:00Z' })
    return Promise.resolve({ error: null })
  }),
  deleteVaultKey: vi.fn((id: string) => {
    db.keys = db.keys.filter((k) => k.credential_id !== id)
    return Promise.resolve({ error: null })
  }),
  saveVaultItem: vi.fn((item: Omit<VaultItemRow, 'updated_at' | 'ref'>) => {
    db.items = [
      ...db.items.filter((i) => i.kind !== item.kind),
      { ref: '', ...item, updated_at: '2026-11-21T15:00:00Z' },
    ]
    return Promise.resolve({ error: null })
  }),
  deleteVaultItem: vi.fn((kind: string) => {
    db.items = db.items.filter((i) => i.kind !== kind)
    return Promise.resolve({ error: null })
  }),
  fetchInbox: vi.fn(() => {
    db.inboxFetches++
    return Promise.resolve({ key: db.inboxKey, rows: [...db.inbox], error: null })
  }),
  publishInboxKey: vi.fn((publicKey: string) => {
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: publicKey, created_at: '2026-11-21T15:00:00Z' }
    return Promise.resolve({ keyId: db.inboxKey.key_id, error: null })
  }),
  deleteInboxKey: vi.fn(() => {
    db.inboxKey = null
    return Promise.resolve({ error: null })
  }),
  deleteInboxRow: vi.fn((id: string) => {
    db.inbox = db.inbox.filter((r) => r.id !== id)
    return Promise.resolve({ error: null })
  }),
  fetchCarConfirms: vi.fn(() => Promise.resolve({ requests: [...db.requests], error: null })),
  rejectCarConfirm: vi.fn((id: string) => {
    db.rejected.push(id)
    db.requests = db.requests.filter((r) => r.id !== id)
    return Promise.resolve({ error: null })
  }),
}))

import VaultPage from './VaultPage'
import { encryptForInbox } from '../lib/vault/inbox'
import { deleteInboxKey, publishInboxKey } from '../lib/vault/vaultApi'
import { saveDashcamKey } from '../lib/vault/vault'

// The site's confirm dialog (lib/confirmDialog) is answered through the window.confirm spy below.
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

/** A vault with a passkey, the inbox on and `count` sendings waiting (their content is never opened). */
function withInbox(count: number) {
  db.keys = [{ credential_id: 'a', prf_salt: 's', wrapped_dk: 'w', label: 'Pixel', created_at: '2026-11-20T00:00:00Z' }]
  db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
  db.inbox = Array.from({ length: count }, (_, i) => sending(`r${i + 1}`, db.inboxKey!.key_id))
}

function renderPage() {
  return render(
    <MemoryRouter>
      <VaultPage />
    </MemoryRouter>
  )
}

let confirmSpy: MockInstance<(message?: string) => boolean>

beforeEach(() => {
  flag.on = true
  db.keys = []
  db.items = []
  db.inboxKey = null
  db.inbox = []
  db.inboxFetches = 0
  db.requests = []
  db.rejected = []
  auth.current = { user: { id: USER, email: 'ana@x.uy' }, status: 'signedIn' }
  new FakeAuthenticator('on-get').install()
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  uninstallFakeAuthenticator()
  vi.restoreAllMocks()
})

describe('VaultPage inbox card', () => {
  it('flag off: no card and the inbox tables are never queried', async () => {
    flag.on = false
    renderPage()
    await screen.findByText('Llaves de la Bóveda')
    expect(screen.queryByText('Recibir la clave desde el auto')).toBeNull()
    expect(db.inboxFetches).toBe(0)
  })

  it('enable, the car sends, save: the words land in the vault and the row is gone', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    expect(db.items.some((i) => i.kind === 'vault_inbox_private_key')).toBe(true)

    // the car encrypts to the published key
    const key = db.inboxKey!
    const ct = await encryptForInbox(key.public_key, USER, 'dashcam_recovery', key.key_id, WORDS)
    db.inbox = [{ ...sending('r1', key.key_id), ...ct }]

    // re-open the page: the card lists the sending
    cleanup()
    renderPage()
    expect(await screen.findByText(/La pantalla «Mi Vigo» envió una clave de privacidad el .+ a las \d\d:\d\d\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Guardar en la Bóveda' }))
    await screen.findByText('Clave guardada cifrada en la Bóveda.')
    expect(db.items.some((i) => i.kind === 'dashcam_recovery')).toBe(true)
    expect(db.inbox).toHaveLength(0)
  })

  it('a sending of a new key is saved next to the saved one, without asking to replace', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    await saveDashcamKey({ id: USER, name: 'ana@x.uy' }, db.keys, RECOVERY_VECTORS[4].words, 'typed')
    const before = db.items.find((i) => i.kind === 'dashcam_recovery')!
    const key = db.inboxKey!
    // the same key sent twice
    for (const id of ['r1', 'r2']) {
      const ct = await encryptForInbox(key.public_key, USER, 'dashcam_recovery', key.key_id, WORDS)
      db.inbox.push({ ...sending(id, key.key_id), ...ct })
    }

    cleanup()
    renderPage()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Guardar en la Bóveda' }))[0])
    await screen.findByText('Clave guardada. Las anteriores se conservaron.')
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(db.items.filter((i) => i.kind === 'dashcam_recovery')).toHaveLength(2)
    expect(db.items).toContainEqual(before)
    // neither sending waits any more
    expect(db.inbox).toHaveLength(0)
    expect(await screen.findByText('2 claves guardadas.')).toBeTruthy()
  })

  it('a server refusal shows what is wrong and what to do, and keeps the card off', async () => {
    const refused = 'El servidor de WikiVigo rechazó el permiso para que el auto envíe la clave. (prueba)'
    vi.mocked(publishInboxKey).mockResolvedValueOnce({ keyId: null, error: refused })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(refused)
    expect(db.items.some((i) => i.kind === 'vault_inbox_private_key')).toBe(false)
    expect(screen.getByText('Sin activar.')).toBeTruthy()
  })

  it('explains both ways: the car sends it, or the 24 words are typed', async () => {
    renderPage()
    const hint = await screen.findByText(/Todavía no guardaste ninguna clave de privacidad./)
    expect(hint.textContent).toContain('Escribir las 24 palabras')
    expect(hint.textContent).toContain('Recibir la clave desde el auto')
    expect(screen.getByText(/«Guardar mi clave en la Bóveda»/)).toBeTruthy()
    // The only code to scan is the one that confirms the vault (specs/vault-find-key.md): the words are never scanned.
    expect(document.body.textContent?.match(/escane\p{L}*/giu)).toEqual(['escanealo'])
    expect(screen.getByText(/Si el auto muestra un código QR/)).toBeTruthy()
  })

  it('the car-send card says «clave», never «frase» or «llave», for what the car sends', async () => {
    renderPage()
    await screen.findByText('Recibir la clave desde el auto')
    const text = document.body.textContent ?? ''
    expect(text).not.toMatch(/frase(?! de respaldo)|[Cc]laves? de la dashcam/)
    expect(text).toContain('Permitir que el auto envíe la clave')
  })

  it('a screen that waits for a confirmation is shown first, and can be rejected', async () => {
    db.requests = [
      {
        id: '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9',
        car_tag: 't',
        created_at: '2026-12-01T12:00:00Z',
        expires_at: '2026-12-01T12:10:00Z',
        car_devices: { name: 'Mi Vigo' },
      },
    ]
    renderPage()
    expect(await screen.findByText('Tu auto espera tu confirmación')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Escribir el código' }).getAttribute('href')).toBe('/mi-vigo/boveda/auto')
    fireEvent.click(screen.getByRole('button', { name: 'No fui yo' }))
    expect(await screen.findByText(/Pedido rechazado: no se envió nada/)).toBeTruthy()
    expect(db.rejected).toEqual(['3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9'])
    expect(screen.queryByRole('link', { name: 'Escribir el código' })).toBeNull()
  })

  it('with nothing waiting there is no card for it', async () => {
    renderPage()
    await screen.findByText('Llaves de la Bóveda')
    expect(screen.queryByText('Tu auto espera tu confirmación')).toBeNull()
  })

  it('a sending can be discarded', async () => {
    withInbox(1)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(db.inbox).toHaveLength(0))
  })

  it('discarding asks first, naming what is lost', async () => {
    withInbox(1)
    confirmSpy.mockReturnValue(false)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Descartar' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/¿Descartar este envío\? Si es la única copia de esa clave/)
    expect(db.inbox).toHaveLength(1)
  })

  it('says when the sendings are full, and who sent each', async () => {
    withInbox(6)
    db.inbox[5] = { ...db.inbox[5], car_devices: null }
    renderPage()
    expect(await screen.findByText(/Hay 6 envíos sin guardar, el máximo\./)).toBeTruthy()
    expect(screen.getAllByText(/^La pantalla «Mi Vigo» envió una clave de privacidad/)).toHaveLength(5)
    expect(screen.getByText(/^El auto envió una clave de privacidad/)).toBeTruthy()
  })

  it('sendings to an earlier inbox key hold no place and are marked', async () => {
    withInbox(6)
    db.inbox[0] = { ...db.inbox[0], key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000009' }
    renderPage()
    expect(await screen.findByText(/de antes de la última renovación del permiso/)).toBeTruthy()
    expect(screen.queryByText(/el máximo/)).toBeNull()
  })

  it('a new inbox key warns about the sendings still waiting', async () => {
    withInbox(2)
    db.items = [
      { kind: 'vault_inbox_private_key', ref: '', version: 1, iv: 'i', ciphertext: 'c', updated_at: '2026-11-20T00:00:00Z' },
    ]
    vi.mocked(publishInboxKey).mockClear()
    confirmSpy.mockReturnValue(false)
    renderPage()
    expect(await screen.findAllByRole('button', { name: 'Descartar' })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Renovar el permiso' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(
      /^Hay 2 envíos del auto sin guardar\..*¿Renovar el permiso igual\?$/
    )
    expect(publishInboxKey).not.toHaveBeenCalled()
  })

  it('sendings that cannot be opened any more (no private half) do not hold up a new inbox key', async () => {
    withInbox(2)
    confirmSpy.mockReturnValue(false)
    renderPage()
    expect(await screen.findAllByRole('button', { name: 'Descartar' })).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Renovar el permiso' }))
    await waitFor(() => expect(confirmSpy).toHaveBeenCalled())
    expect(String(confirmSpy.mock.calls[0][0])).toMatch(/^Ya está activado\./)
  })
})

// #39: the last passkey takes the inbox key with it, so a car is told «no inbox» instead of sending keys nobody can open.
describe('VaultPage: the inbox key leaves with the last passkey (#39)', () => {
  it('removing the only passkey says what happens, withdraws the inbox key and re-enabling publishes a new one', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    expect(db.inboxKey).not.toBeNull()
    const firstPublicKey = db.inboxKey!.public_key

    fireEvent.click(screen.getByRole('button', { name: /^Quitar / }))
    await screen.findByText(/se quitó de la Bóveda\./)
    const question = String(confirmSpy.mock.calls[confirmSpy.mock.calls.length - 1][0])
    expect(question).toMatch(/también se borra lo guardado/)
    expect(question).toMatch(/ningún auto podrá mandarte claves de privacidad hasta que vuelvas a activar «Recibir la clave desde el auto»/)
    expect(db.inboxKey).toBeNull()
    expect(db.keys).toHaveLength(0)
    expect(db.items).toHaveLength(0)
    expect(await screen.findByText('Sin activar.')).toBeTruthy()

    // a new passkey and the owner's own step publish a fresh key (nothing republishes by itself)
    fireEvent.click(await screen.findByRole('button', { name: 'Activar con huella o rostro' }))
    await screen.findByText('¡Listo! La Bóveda quedó activada con esta llave.')
    expect(db.inboxKey).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir que el auto envíe la clave' }))
    await screen.findByText(/el auto ya puede enviar tu clave de privacidad/)
    expect(db.inboxKey).not.toBeNull()
    expect(db.inboxKey!.public_key).not.toBe(firstPublicKey) // a new pair: the old private half is gone
  })

  it('removing one of two passkeys leaves the inbox key published and the question does not mention the car', async () => {
    vi.mocked(deleteInboxKey).mockClear()
    withInbox(0)
    db.keys.push({ credential_id: 'b', prf_salt: 's', wrapped_dk: 'w', label: 'Tablet', created_at: '2026-11-21T00:00:00Z' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar Tablet' }))
    await screen.findByText('«Tablet» se quitó de la Bóveda.')
    expect(String(confirmSpy.mock.calls[confirmSpy.mock.calls.length - 1][0])).not.toMatch(/ningún auto/)
    expect(db.inboxKey).not.toBeNull()
    expect(deleteInboxKey).not.toHaveBeenCalled()
  })

  it('when the inbox key cannot be withdrawn, the passkey and what is stored stay', async () => {
    withInbox(0)
    db.items = [
      { kind: 'dashcam_recovery', ref: '', version: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AAAA', updated_at: '2026-11-20T15:00:00Z' },
    ]
    vi.mocked(deleteInboxKey).mockResolvedValueOnce({ error: 'Sin conexión. Revisá tu internet y probá de nuevo.' })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Quitar Pixel' }))
    await screen.findByText('Sin conexión. Revisá tu internet y probá de nuevo.')
    expect(db.keys).toHaveLength(1)
    expect(db.items).toHaveLength(1)
    expect(db.inboxKey).not.toBeNull()
  })

  it('emptying an orphaned vault withdraws the inbox key too', async () => {
    db.items = [
      { kind: 'dashcam_recovery', ref: '', version: 1, iv: 'AAAAAAAAAAAAAAAA', ciphertext: 'AAAA', updated_at: '2026-11-20T15:00:00Z' },
    ]
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar lo guardado' }))
    await screen.findByText(/Ya podés activar la Bóveda de nuevo/)
    expect(db.inboxKey).toBeNull()
    expect(db.items).toHaveLength(0)
  })

  it('a key left published with no passkey (from before) is offered to be stopped, deleting nothing else', async () => {
    db.inboxKey = { key_id: '0b9d6a7e-1c2f-4e3d-8a5b-000000000001', public_key: 'k', created_at: '2026-11-20T00:00:00Z' }
    db.inbox = [sending('r1', db.inboxKey.key_id)]
    renderPage()
    await screen.findByText(/sigue activado, pero la Bóveda ya no tiene ninguna llave/)
    fireEvent.click(screen.getByRole('button', { name: 'Dejar de recibir desde el auto' }))
    await screen.findByText(/ningún auto puede enviar claves de privacidad a tu Bóveda hasta que vuelvas a activarlo/)
    expect(db.inboxKey).toBeNull()
    expect(db.inbox).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Dejar de recibir desde el auto' })).toBeNull()
  })

  it('with a passkey the stop button is not offered', async () => {
    withInbox(0)
    renderPage()
    await screen.findByText(/Activado el /)
    expect(screen.queryByRole('button', { name: 'Dejar de recibir desde el auto' })).toBeNull()
  })
})
