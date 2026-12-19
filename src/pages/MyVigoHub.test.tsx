import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import type { Profile } from '../types'
import MyVigoHub from './MyVigoHub'
import { CarLinkProvider } from '../context/CarLinkContext'
import { tolerateLoad } from '../test/loadTolerance'

// Many cards mount and read at once; under load their waits ran past 1 s (#201).
tolerateLoad()

// Mutable holder so each test can vary the signed-in profile. supabase is
// null in tests, so the page's own vehicle fetches are skipped.
const auth = vi.hoisted(() => ({
  current: {},
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => auth.current,
}))

// The hub asks the shared car link (one read of the devices, the status, the role and the beta state); a car is stood in for by flags.
const car = vi.hoisted(() => ({ hasCar: false, withStatus: false, role: 'owner' }))
// How many times the page asked for each of the four car-link reads (issue #48: once, however many cards use them).
const reads = vi.hoisted(() => ({ devices: 0, status: 0, role: 0, beta: 0 }))
// What the hub's own counts answer (null = unknown) and the vehicle's service entries.
interface Counts {
  drafts: number | null
  vaultKeys: number | null
  members: number | null
  drafted: number
  vaulted: number
  membered: number
  entries: number
}
const counts = vi.hoisted((): Counts => ({ drafts: 0, vaultKeys: 2, members: 2, drafted: 0, vaulted: 0, membered: 0, entries: 0 }))
vi.mock('../lib/carLink', async (importOriginal) => {
  const fixtures = await import('../test/carLinkFixtures')
  return {
    ...(await importOriginal<typeof import('../lib/carLink')>()),
    fetchCarDevices: () => {
      reads.devices++
      return Promise.resolve(car.hasCar ? fixtures.oneCar(new Date().toISOString()) : fixtures.noCar())
    },
  }
})
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: () => {
    reads.status++
    return Promise.resolve(
      car.withStatus
        ? {
            vehicle_id: 'v1',
            event: 'trip_end',
            soc: 81,
            range_km: 250,
            charging: false,
            plugged: false,
            charge_end_reason: null,
            remain_charge_min: null,
            limit_pct: null,
            observed_at: new Date().toISOString(),
            received_at: new Date().toISOString(),
            odometer_km: 9000,
            fw_version: 'DFRD_TEST',
          }
        : null
    )
  },
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: () => {
    reads.role++
    return Promise.resolve(car.role)
  },
}))
vi.mock('../lib/carBeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carBeta')>()),
  fetchCarBeta: () => {
    reads.beta++
    return Promise.resolve({ allowed: true, beta: false, request: null })
  },
}))
vi.mock('../lib/hubSummary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/hubSummary')>()),
  fetchPendingDraftCount: () => {
    counts.drafted++
    return Promise.resolve(counts.drafts)
  },
  fetchVaultKeyCount: () => {
    counts.vaulted++
    return Promise.resolve(counts.vaultKeys)
  },
  fetchMemberCount: () => {
    counts.membered++
    return Promise.resolve(counts.members)
  },
}))
// «Empezar con tu Vigo» (specs/setup-checklist.md): the server's part (null = the read failed) and the Bóveda's saved keys.
interface SetupMock {
  server: import('../lib/setupProgress').SetupServer | null
  keys: number | null
  serverReads: number
  keyReads: number
}
const setupMock = vi.hoisted((): SetupMock => ({ server: null, keys: 0, serverReads: 0, keyReads: 0 }))
vi.mock('../lib/setupProgress', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/setupProgress')>()),
  fetchSetupServer: () => {
    setupMock.serverReads++
    return Promise.resolve(setupMock.server)
  },
  fetchSavedKeyCount: () => {
    setupMock.keyReads++
    return Promise.resolve(setupMock.keys)
  },
}))
vi.mock('../lib/serviceReminder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/serviceReminder')>()),
  fetchServiceEntries: () => {
    counts.entries++
    return Promise.resolve([])
  },
}))

function makeProfile(displayName: string, over: Partial<Profile> = {}): Profile {
  return {
    id: 'user-1',
    display_name: displayName,
    city: null,
    model: null,
    color: null,
    is_moderator: false,
    banned_at: null,
    created_at: '2026-07-01T00:00:00Z',
    ...over,
  }
}

const signOut = vi.fn()

beforeEach(() => {
  car.hasCar = false
  car.withStatus = false
  car.role = 'owner'
  counts.drafts = 0
  counts.vaultKeys = 2
  counts.members = 2
  counts.drafted = counts.vaulted = counts.membered = counts.entries = 0
  reads.devices = reads.status = reads.role = reads.beta = 0
  setupMock.server = { installer: { allowed: true, cars: 1 }, consent: null }
  setupMock.keys = 0
  setupMock.serverReads = setupMock.keyReads = 0
  signOut.mockReset()
  localStorage.clear()
})

function page(initialEntry: string | { pathname: string; state: unknown } = '/mi-vigo') {
  return (
    <MemoryRouter initialEntries={[initialEntry]}>
      <UserPrefsProvider>
        <CarLinkProvider>
          <MyVigoHub />
        </CarLinkProvider>
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

function signIn(displayName: string, over: Partial<Profile> = {}) {
  auth.current = {
    user: { id: 'user-1', email: 'ana@example.com' },
    profile: makeProfile(displayName, over),
    status: 'signedIn',
    refreshProfile: vi.fn(),
    signOut,
  }
}

function renderSignedOut() {
  auth.current = { user: null, profile: null, status: 'signedOut' }
  return render(page())
}

function renderSignedIn(displayName: string, over: Partial<Profile> = {}, entry?: Parameters<typeof page>[0]) {
  signIn(displayName, over)
  return render(page(entry))
}

// A row of the areas list (the compact status also links to Controles, so the class tells them apart). Every row is a link.
const row = (name: string) => {
  const found = screen.getAllByRole('link', { name: new RegExp(`^${name}`) }).filter((el) => el.className.includes('areaRow'))
  expect(found).toHaveLength(1)
  return found[0]
}

describe('MyVigoHub rows (specs/my-vigo-ia.md W3a)', () => {
  it('has the six areas, in order, each with a one-line state; every row is a link to its page', async () => {
    car.hasCar = true
    car.withStatus = true
    const { container } = renderSignedIn('Ana', { city: 'Salto' })
    await screen.findByText('Tu auto ahora')
    const names = ['Controles', 'Datos', 'Pantalla y mejoras', 'Familia', 'Bóveda', 'Cuenta']
    const text = container.textContent ?? ''
    const positions = names.map((n) => text.indexOf(n))
    positions.forEach((p) => expect(p).toBeGreaterThan(-1))
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(row('Controles').getAttribute('href')).toBe('/mi-vigo/controles')
    expect(row('Datos').getAttribute('href')).toBe('/mi-vigo/datos')
    expect(row('Familia').getAttribute('href')).toBe('/mi-vigo/familia')
    expect(row('Pantalla y mejoras').getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(row('Bóveda').getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(row('Cuenta').getAttribute('href')).toBe('/mi-vigo/cuenta')
    // the states: from what the page already knows
    await waitFor(() => expect(row('Bóveda').textContent).toMatch(/Activada · 2 llaves/))
    expect(row('Cuenta').textContent).toMatch(/Ana · Salto/)
    await waitFor(() => expect(row('Familia').textContent).toMatch(/2 integrantes · vos: administrás la familia/))
    await waitFor(() => expect(row('Pantalla y mejoras').textContent).toMatch(/Pantalla DFRD_TEST/))
  })

  it('says «Sin activar» for a vault that was never set up, and «Sin pantalla conectada» for a new account', async () => {
    counts.vaultKeys = 0
    renderSignedIn('Ana')
    await waitFor(() => expect(row('Bóveda').textContent).toMatch(/Sin activar/))
    expect(row('Pantalla y mejoras').textContent).toMatch(/Sin pantalla conectada/)
    expect(row('Controles').textContent).toMatch(/Primero conectá la pantalla de tu auto/)
  })

  it('does not put any long card on the hub: the cards of an area wait behind their row', async () => {
    car.hasCar = true
    car.withStatus = true
    const { container } = renderSignedIn('Ana')
    await screen.findByText('Tu auto ahora')
    for (const gone of [/Modo invitado/, /Próximo service/, /Datos del auto/, /Mejoras de la comunidad/, /Mi perfil/, /Sesión iniciada/]) {
      expect(container.textContent).not.toMatch(gone)
    }
    // the remote buttons are not on the hub: it is read-only
    expect(screen.queryByRole('button', { name: /ventanas/i })).toBeNull()
  })
})

describe('MyVigoHub rows that are pages of their own (W3b, W3c, W3d)', () => {
  it('«Pantalla y mejoras» is a page of its own (W3b): the row links to it and none of its cards is on the hub', async () => {
    car.hasCar = true
    const { container } = renderSignedIn('Ana')
    expect(row('Pantalla y mejoras').getAttribute('href')).toBe('/mi-vigo/pantalla')
    await waitFor(() => expect(row('Pantalla y mejoras').textContent).not.toMatch(/Sin pantalla/))
    for (const gone of [/Mejoras de la comunidad/, /¿Vas al service?/, /Probar versiones beta/, /Preparar mi Vigo/]) {
      expect(container.textContent).not.toMatch(gone)
    }
  })

  it('«Familia» is a page of its own: no member card on the hub, and the row says the people and the role', async () => {
    counts.members = 1
    renderSignedIn('Ana')
    await waitFor(() => expect(row('Familia').textContent).toMatch(/1 integrante · vos: administrás la familia/))
    expect(screen.queryByRole('heading', { name: /Mi familia/ })).toBeNull()
  })

  it('«Familia» keeps the role-only line when the members cannot be counted', async () => {
    counts.members = null
    renderSignedIn('Ana')
    await waitFor(() => expect(counts.membered).toBe(1))
    expect(row('Familia').textContent).toMatch(/Vos administrás la familia/)
  })

  it('«Cuenta» is a page now: its row is a link and the hub holds neither the profile nor the sign-out', async () => {
    renderSignedIn('Ana')
    expect(row('Cuenta').getAttribute('href')).toBe('/mi-vigo/cuenta')
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Mi perfil/ })).toBeNull()
  })

})

describe('MyVigoHub «Para hacer» (what the data supports)', () => {
  it('lists drafts, a vault that was never set up and the default name, each where it is done (setup remembered as done)', async () => {
    counts.drafts = 2
    counts.vaultKeys = 0
    car.hasCar = true
    localStorage.setItem('vigo-setup-done', JSON.stringify(['user-1']))
    renderSignedIn('Miembro 0421')
    const list = await screen.findByRole('list')
    expect(within(list).getByText('Hay 2 borradores del auto esperando tu revisión.')).toBeTruthy()
    const drafts = within(list).getByRole('link', { name: /borradores del auto/ })
    expect(drafts.getAttribute('href')).toBe('/mi-vigo/borradores')
    expect(within(list).getByRole('link', { name: /Activá la Bóveda/ }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(within(list).getByRole('link', { name: /Elegí cómo querés aparecer/ })).toBeTruthy()
    // three items: no «Ver todo»
    expect(screen.queryByRole('button', { name: /Ver todo/ })).toBeNull()
  })

  it('says nothing is pending only once every source answered, and then says it', async () => {
    renderSignedIn('Ana')
    expect(await screen.findByText('No tenés nada pendiente.')).toBeTruthy()
    expect(counts.drafted).toBe(1)
    expect(counts.vaulted).toBe(1)
  })

  it('does not guess: unknown counts add nothing', async () => {
    counts.drafts = null
    counts.vaultKeys = null
    renderSignedIn('Ana')
    expect(await screen.findByText('No tenés nada pendiente.')).toBeTruthy()
  })

  it('a due service is a to-do that links to Datos', async () => {
    car.hasCar = true
    car.withStatus = true // 9.000 km with no service logged: the first one (5.000 km) is long past
    renderSignedIn('Ana')
    const link = await screen.findByRole('link', { name: /Te toca el próximo service/ })
    expect(link.getAttribute('href')).toBe('/mi-vigo/datos')
    expect(counts.entries).toBe(1)
  })

  it('the default name is step 1 of «Empezar con tu Vigo», which links to «Cuenta»; «Para hacer» does not repeat it', async () => {
    counts.vaultKeys = 0
    renderSignedIn('Miembro 0421')
    const step = await screen.findByRole('link', { name: /Tu cuenta.*Elegí cómo querés aparecer/ })
    expect(step.getAttribute('href')).toBe('/mi-vigo/cuenta')
    await screen.findByText('No tenés nada pendiente.')
    expect(screen.getAllByText(/Elegí cómo querés aparecer/)).toHaveLength(1)
    expect(screen.queryByText(/Activá la Bóveda/)).toBeNull()
  })

  it('does not nag a user with a custom name', async () => {
    renderSignedIn('Ana')
    await screen.findByText('No tenés nada pendiente.')
    expect(screen.queryByText(/Elegí cómo querés aparecer/)).toBeNull()
  })

  it('«Ver todo» shows the items beyond the third', async () => {
    car.hasCar = true
    car.withStatus = true
    counts.drafts = 1
    counts.vaultKeys = 1
    localStorage.setItem('vigo-setup-done', JSON.stringify(['user-1']))
    renderSignedIn('Miembro 0421')
    await screen.findByRole('link', { name: /borrador del auto/ })
    const items = () => screen.getAllByRole('listitem').filter((li) => li.className.includes('item'))
    expect(items()).toHaveLength(3)
    fireEvent.click(screen.getByRole('button', { name: 'Ver todo (4)' }))
    expect(items()).toHaveLength(4)
    expect(screen.getByRole('link', { name: /una sola llave/ }).getAttribute('href')).toBe('/mi-vigo/boveda')
  })
})

describe('MyVigoHub «Tu auto ahora» and the screen card', () => {
  it('shows the compact status with a connected screen, without the remote buttons', async () => {
    car.hasCar = true
    car.withStatus = true
    renderSignedIn('Ana')
    expect(await screen.findByText('Tu auto ahora')).toBeTruthy()
    expect(await screen.findByText('81 %')).toBeTruthy()
    expect(screen.getByRole('link', { name: /abrir Controles/ }).getAttribute('href')).toBe('/mi-vigo/controles')
  })

  it('with no car, «Empezar con tu Vigo» is the first card and replaces «Pantalla del auto conectada» (#217)', async () => {
    renderSignedIn('Ana')
    const setup = await screen.findByRole('heading', { name: 'Empezar con tu Vigo' })
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(setup.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByText('Tu auto ahora')).toBeNull()
    expect(screen.queryByRole('heading', { name: /Pantalla del auto conectada/ })).toBeNull()
    // the connect step is a link to the code path
    expect(screen.getByRole('link', { name: /Conectar la pantalla/ }).getAttribute('href')).toBe('/mi-vigo/vincular')
    expect(await screen.findByText('2 de 5 pasos')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver los pasos en detalle' }).getAttribute('href')).toBe('/mi-vigo/empezar')
  })

  it('has no dismiss control', async () => {
    renderSignedIn('Ana')
    await screen.findByText('2 de 5 pasos')
    expect(screen.queryByRole('button', { name: /cerrar|ocultar|descartar/i })).toBeNull()
  })

  it('is gone once all five are done, and the hub remembers it: the next visit reads nothing for it', async () => {
    car.hasCar = true
    setupMock.keys = 1
    const { unmount } = renderSignedIn('Ana')
    await screen.findByText('Tu auto ahora')
    await waitFor(() => expect(localStorage.getItem('vigo-setup-done')).toBe(JSON.stringify(['user-1'])))
    expect(screen.queryByRole('heading', { name: 'Empezar con tu Vigo' })).toBeNull()
    expect(setupMock.serverReads).toBe(1)
    unmount()
    setupMock.serverReads = setupMock.keyReads = 0
    renderSignedIn('Ana')
    await screen.findByText('Tu auto ahora')
    await screen.findByText('No tenés nada pendiente.')
    expect(setupMock.serverReads + setupMock.keyReads).toBe(0)
    expect(screen.queryByRole('heading', { name: 'Empezar con tu Vigo' })).toBeNull()
  })

  it('does not read the saved keys when there is no Bóveda (the summary already counted 0 passkeys)', async () => {
    counts.vaultKeys = 0
    renderSignedIn('Ana')
    await screen.findByText('2 de 5 pasos')
    expect(setupMock.serverReads).toBe(1)
    expect(setupMock.keyReads).toBe(0)
  })

  it('a failed read is an error with «Reintentar», never a guess; retrying reads again', async () => {
    setupMock.server = null
    renderSignedIn('Ana')
    expect(await screen.findByText(/No pudimos cargar tu progreso/)).toBeTruthy()
    expect(screen.queryByText(/de 5 pasos/)).toBeNull()
    setupMock.server = { installer: { allowed: true, cars: 1 }, consent: null }
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('2 de 5 pasos')).toBeTruthy()
    expect(setupMock.serverReads).toBe(2)
  })

  it('offers «Sumar a tu familia» to a creator alone in the family', async () => {
    counts.members = 1
    renderSignedIn('Ana')
    const invite = await screen.findByRole('link', { name: 'Invitar a alguien' })
    expect(invite.getAttribute('href')).toBe('/mi-vigo/familia')
  })

  it('with a car the screen card is on the page of «Pantalla y mejoras», not on the hub', async () => {
    car.hasCar = true
    renderSignedIn('Ana')
    await waitFor(() => expect(row('Pantalla y mejoras').textContent).not.toMatch(/Sin pantalla/))
    expect(screen.queryByRole('heading', { name: /Pantalla del auto conectada/ })).toBeNull()
  })

  it('a view-only member is told what they can do', async () => {
    car.hasCar = true
    car.role = 'view'
    renderSignedIn('Ana')
    await waitFor(() => expect(row('Controles').textContent).toMatch(/Solo podés mirar/))
    await waitFor(() => expect(row('Familia').textContent).toMatch(/2 integrantes · vos: solo ver/))
  })

  it('shows a suspended account at the top', () => {
    renderSignedIn('Ana', { banned_at: '2026-11-01T00:00:00Z' })
    expect(screen.getByText(/Tu cuenta está suspendida/)).toBeTruthy()
  })
})

describe('MyVigoHub headings (UX audit F-12)', () => {
  it('the cards of the hub are h2; the areas have a heading for assistive technology', async () => {
    renderSignedIn('Ana')
    expect(await screen.findByRole('heading', { level: 2, name: 'Tu Vigo' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Para hacer' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Áreas de Mi Vigo' })).toBeTruthy()
  })
})

describe('MyVigoHub signed out (UX audit F-7)', () => {
  it('says what signing in adds, with «Iniciar sesión», above the identity card, and shows no area', () => {
    renderSignedOut()
    const login = screen.getByRole('link', { name: 'Iniciar sesión' })
    expect(login.getAttribute('href')).toBe('/login')
    expect(screen.getByText(/Iniciá sesión para conectar la pantalla de tu auto/)).toBeTruthy()
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(login.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Áreas de Mi Vigo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
    expect(counts.drafted + counts.vaulted).toBe(0)
  })

  it('does not show the invitation while the session is loading or once signed in', () => {
    auth.current = { user: null, profile: null, status: 'loading' }
    const { unmount } = render(page())
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull()
    unmount()
    renderSignedIn('Ana')
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull()
  })
})

describe('MyVigoHub requests (issue #48, specs/my-vigo-ia.md F-13)', () => {
  it('reads the devices, the status and the role once, one count each for drafts, vault and members, and no beta state', async () => {
    car.hasCar = true
    car.withStatus = true
    renderSignedIn('Ana')
    expect(await screen.findByText('Tu auto ahora')).toBeTruthy()
    await waitFor(() => expect(row('Pantalla y mejoras').textContent).toMatch(/DFRD_TEST/))
    await screen.findByText(/Te toca el próximo service/)
    // the beta state is read only when a card that shows it is on the page (Pantalla y mejoras): the hub saves that request for the members count
    expect(reads).toEqual({ devices: 1, status: 1, role: 1, beta: 0 })
    expect(counts).toMatchObject({ drafted: 1, vaulted: 1, membered: 1, entries: 1 })
  })
})

describe('MyVigoHub «Tu Vigo» identity card (specs/my-vigo-ia.md W2, F-2)', () => {
  it('replaces the strip and the two pickers: no second model/color editor on Mi auto', () => {
    renderSignedIn('Ana')
    expect(screen.queryByRole('heading', { name: 'Modelo' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Color' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Limpiar/ })).toBeNull()
    expect(screen.queryByText(/Tu Vigo es/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'E2+' })).toBeNull()
  })

  it('shows the model and color once, with the «Lo cargaste vos» chip, and links to the editor', () => {
    localStorage.setItem('vigo-prefs', JSON.stringify({ model: 'E2+', color: 'Blanco', theme: null }))
    const { container } = renderSignedIn('Ana')
    expect(screen.getAllByText('Vigo E2+ Blanco')).toHaveLength(1)
    expect(screen.getByText('Lo cargaste vos')).toBeTruthy()
    expect(container.textContent).not.toMatch(/51,87/)
    expect(screen.getByRole('link', { name: 'Editar' }).getAttribute('href')).toBe('/mi-vigo/vehiculo')
  })

  it('invites a visitor with nothing chosen to choose, on the page of the editor', () => {
    renderSignedOut()
    expect(screen.getByText(/Todavía no elegiste el modelo y el color/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Elegir modelo y color' }).getAttribute('href')).toBe('/mi-vigo/vehiculo')
  })
})
