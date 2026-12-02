import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import type { Profile } from '../types'
import MyVigoHub from './MyVigoHub'
import { CarLinkProvider } from '../context/CarLinkContext'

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

// A row of the areas list (the compact status also links to Controles, so the class tells them apart).
const row = (name: string) => {
  const role = name === 'Bóveda' || name === 'Controles' || name === 'Datos' || name === 'Familia' ? 'link' : 'button'
  const found = screen.getAllByRole(role, { name: new RegExp(`^${name}`) }).filter((el) => el.className.includes('areaRow'))
  expect(found).toHaveLength(1)
  return found[0]
}

describe('MyVigoHub rows (specs/my-vigo-ia.md W3a)', () => {
  it('has the six areas, in order, each with a one-line state; Controles, Datos, Familia and Bóveda go to their pages', async () => {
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
    expect(row('Bóveda').getAttribute('href')).toBe('/mi-vigo/boveda')
    // the states: from what the page already knows
    await waitFor(() => expect(row('Bóveda').textContent).toMatch(/Activada · 2 llaves/))
    expect(row('Cuenta').textContent).toMatch(/Ana · Salto/)
    await waitFor(() => expect(row('Familia').textContent).toMatch(/2 integrantes · vos: creador/))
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

describe('MyVigoHub areas that still open in place (W3b and W3d move them)', () => {
  it('«Pantalla y mejoras» opens its cards under the row and closes again; «Preparar mi Vigo» is reachable', async () => {
    car.hasCar = true
    renderSignedIn('Ana')
    const screenRow = row('Pantalla y mejoras')
    expect(screenRow.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('link', { name: 'Preparar mi Vigo' })).toBeNull()
    fireEvent.click(screenRow)
    expect(screenRow.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('link', { name: 'Preparar mi Vigo' }).getAttribute('href')).toBe('/mi-vigo/preparar')
    expect(screen.getByRole('link', { name: 'Ver qué cambió en el auto' }).getAttribute('href')).toBe('/mi-vigo/configuracion')
    expect(await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })).toBeTruthy()
    // every card of the old «Configuración y service» group is under this row (the Bóveda card is its own row now)
    expect(screen.getByRole('heading', { name: /Mejoras de la comunidad/ })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /¿Vas al service?/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Novedades de las mejoras' }).getAttribute('href')).toBe('/novedades')
    fireEvent.click(screenRow)
    expect(screen.queryByRole('link', { name: 'Preparar mi Vigo' })).toBeNull()
  })

  it('«Familia» is a page of its own: no member card on the hub, and the row says the people and the role', async () => {
    counts.members = 1
    renderSignedIn('Ana')
    expect(row('Familia').getAttribute('aria-expanded')).toBeNull()
    await waitFor(() => expect(row('Familia').textContent).toMatch(/1 integrante · vos: creador/))
    expect(screen.queryByRole('heading', { name: /Mi vehículo/ })).toBeNull()
  })

  it('«Familia» keeps the role-only line when the members cannot be counted', async () => {
    counts.members = null
    renderSignedIn('Ana')
    await waitFor(() => expect(counts.membered).toBe(1))
    expect(row('Familia').textContent).toMatch(/Vos creaste este grupo/)
  })

  it('«Cuenta» opens the profile and the sign-out; the e-mail is shown once', async () => {
    renderSignedIn('Ana')
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
    fireEvent.click(row('Cuenta'))
    const profile = await screen.findByRole('heading', { level: 3, name: /Mi perfil/ })
    const button = screen.getByRole('button', { name: 'Cerrar sesión' })
    expect(profile.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('ana@example.com')).toBeTruthy()
    fireEvent.click(button)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('opens the group the navigation asks for (the desktop area buttons)', async () => {
    renderSignedIn('Ana', {}, { pathname: '/mi-vigo', state: { open: 'account' } })
    expect(row('Cuenta').getAttribute('aria-expanded')).toBe('true')
    expect(await screen.findByRole('heading', { level: 3, name: /Mi perfil/ })).toBeTruthy()
  })

  it('does not show «Qué agrega el instalador» to anyone else', async () => {
    renderSignedIn('Ana')
    fireEvent.click(row('Pantalla y mejoras'))
    expect(screen.queryByRole('link', { name: 'Qué agrega el instalador' })).toBeNull()
  })

  it('shows «Qué agrega el instalador» to a moderator', async () => {
    renderSignedIn('Ana', { is_moderator: true })
    fireEvent.click(row('Pantalla y mejoras'))
    expect(screen.getByRole('link', { name: 'Qué agrega el instalador' }).getAttribute('href')).toBe(
      '/mi-vigo/preparar/que-agrega'
    )
  })
})

describe('MyVigoHub «Para hacer» (what the data supports)', () => {
  it('lists drafts, a vault that was never set up and the default name, each where it is done', async () => {
    counts.drafts = 2
    counts.vaultKeys = 0
    renderSignedIn('Miembro 0421')
    const list = await screen.findByRole('list')
    expect(within(list).getByText('Hay 2 borradores del auto esperando tu revisión.')).toBeTruthy()
    const drafts = within(list).getByRole('link', { name: /borradores del auto/ })
    expect(drafts.getAttribute('href')).toBe('/mi-vigo/borradores')
    expect(within(list).getByRole('link', { name: /Activá la bóveda/ }).getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(within(list).getByRole('button', { name: /Elegí cómo querés aparecer/ })).toBeTruthy()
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

  it('the default-name to-do opens «Cuenta», where the name is chosen, and «Ocultar» takes it away', async () => {
    renderSignedIn('Miembro 0421')
    fireEvent.click(await screen.findByRole('button', { name: /Elegí cómo querés aparecer/ }))
    expect(row('Cuenta').getAttribute('aria-expanded')).toBe('true')
    expect((await screen.findAllByText('Miembro 0421')).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByText(/Elegí cómo querés aparecer en la comunidad/)).toBeNull()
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

  it('puts the connect-the-screen card first when there is no car, and only once', async () => {
    renderSignedIn('Ana')
    const connect = await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(connect).toBeTruthy()
    expect(screen.queryByText('Tu auto ahora')).toBeNull()
    expect(identity.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // opening «Pantalla y mejoras» does not repeat it
    fireEvent.click(row('Pantalla y mejoras'))
    expect(screen.getAllByRole('heading', { name: /Pantalla del auto conectada/ })).toHaveLength(1)
  })

  it('with a car the screen card is under «Pantalla y mejoras», not on the hub', async () => {
    car.hasCar = true
    renderSignedIn('Ana')
    await waitFor(() => expect(row('Pantalla y mejoras').textContent).not.toMatch(/Sin pantalla/))
    expect(screen.queryByRole('heading', { name: /Pantalla del auto conectada/ })).toBeNull()
    fireEvent.click(row('Pantalla y mejoras'))
    expect(await screen.findAllByRole('heading', { name: /Pantalla del auto conectada/ })).toHaveLength(1)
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
  it('the cards of the hub are h2; the areas have a heading for assistive technology; cards that open under a row are h3', async () => {
    renderSignedIn('Ana')
    expect(await screen.findByRole('heading', { level: 2, name: 'Tu Vigo' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Para hacer' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Áreas de Mi Vigo' })).toBeTruthy()
    fireEvent.click(row('Cuenta'))
    expect(await screen.findByRole('heading', { level: 3, name: /Mi perfil/ })).toBeTruthy()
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
    // the beta state is read only when a card that shows it opens (W3c: the hub saves that request for the members count)
    expect(reads).toEqual({ devices: 1, status: 1, role: 1, beta: 0 })
    expect(counts).toMatchObject({ drafted: 1, vaulted: 1, membered: 1, entries: 1 })
    fireEvent.click(row('Pantalla y mejoras'))
    await waitFor(() => expect(reads.beta).toBe(1))
  })
})

describe('MyVigoHub «Tu Vigo» identity card (specs/my-vigo-ia.md W2, F-2)', () => {
  it('replaces the strip and the two pickers: no second model/colour editor on Mi auto', () => {
    renderSignedIn('Ana')
    expect(screen.queryByRole('heading', { name: 'Modelo' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Color' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Limpiar/ })).toBeNull()
    expect(screen.queryByText(/Tu Vigo es/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'E2+' })).toBeNull()
  })

  it('shows the model and colour once, with the «Lo cargaste vos» chip, and links to the editor', () => {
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
