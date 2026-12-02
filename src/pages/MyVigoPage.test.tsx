import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import type { Profile } from '../types'
import MyVigoPage from './MyVigoPage'
import { CarLinkProvider } from '../context/CarLinkContext'

// Mutable holder so each test can vary the signed-in profile. supabase is
// null in tests, so the page's vehicle/top-trips fetches are skipped.
const auth = vi.hoisted(() => ({
  current: {},
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => auth.current,
}))

// The page asks the shared car link (one read of the devices) whether the vehicle has a connected screen; a card with data is
// stood in for by a flag.
const car = vi.hoisted(() => ({ hasCar: false, showData: false, withStatus: false }))
// How many times the page asked for each of the four car-link reads (issue #48: once, however many cards use them).
const reads = vi.hoisted(() => ({ devices: 0, status: 0, role: 0, beta: 0 }))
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
    return Promise.resolve('owner')
  },
}))
vi.mock('../lib/carBeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carBeta')>()),
  fetchCarBeta: () => {
    reads.beta++
    return Promise.resolve({ allowed: true, beta: false, request: null })
  },
}))
vi.mock('../components/CarDataCard', () => ({
  default: () => (car.showData ? <p>Kilómetros verificados de ejemplo</p> : null),
}))

function makeProfile(displayName: string): Profile {
  return {
    id: 'user-1',
    display_name: displayName,
    city: null,
    model: null,
    color: null,
    is_moderator: false,
    banned_at: null,
    created_at: '2026-07-01T00:00:00Z',
  }
}

const signOut = vi.fn()

beforeEach(() => {
  car.hasCar = false
  car.showData = false
  car.withStatus = false
  reads.devices = reads.status = reads.role = reads.beta = 0
  signOut.mockReset()
})

function renderSignedOut() {
  auth.current = { user: null, profile: null, status: 'signedOut' }
  return render(
    <MemoryRouter>
      <UserPrefsProvider>
        <MyVigoPage />
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

function renderSignedIn(displayName: string) {
  auth.current = {
    user: { id: 'user-1', email: 'ana@example.com' },
    profile: makeProfile(displayName),
    status: 'signedIn',
    refreshProfile: vi.fn(),
    signOut,
  }
  // MemoryRouter because the page links to other routes.
  return render(
    <MemoryRouter>
      <UserPrefsProvider>
        <MyVigoPage />
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

describe('MyVigoPage placeholder-name prompt (A2)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('prompts users still carrying the assigned "Miembro NNNN" name', () => {
    renderSignedIn('Miembro 0421')
    expect(screen.getByText(/Elegí cómo querés aparecer en la comunidad/)).toBeTruthy()
    expect(screen.getByText('Miembro 0421')).toBeTruthy()
  })

  it('does not prompt users with a custom name', () => {
    renderSignedIn('Ana')
    expect(screen.queryByText(/Elegí cómo querés aparecer en la comunidad/)).toBeNull()
  })

  it('does not treat similar but non-placeholder names as placeholders', () => {
    renderSignedIn('Miembro 42')
    expect(screen.queryByText(/Elegí cómo querés aparecer en la comunidad/)).toBeNull()
  })

  it('can be dismissed', () => {
    renderSignedIn('Miembro 0421')
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByText(/Elegí cómo querés aparecer en la comunidad/)).toBeNull()
  })
})

describe('MyVigoPage Bóveda card (specs/secret-vault.md)', () => {
  it('links signed-in members to the vault', () => {
    renderSignedIn('Ana')
    const link = screen.getByRole('link', { name: 'Abrir la bóveda' })
    expect(link.getAttribute('href')).toBe('/mi-vigo/boveda')
  })
})

describe('MyVigoPage "Preparar mi Vigo" card (specs/prepare-my-vigo.md R5)', () => {
  it('links signed-in owners to the preparation page', () => {
    renderSignedIn('Ana')
    expect(screen.getByRole('link', { name: 'Preparar mi Vigo' }).getAttribute('href')).toBe(
      '/mi-vigo/preparar'
    )
  })
})

const headingOf = (name: RegExp, level?: number) => screen.queryByRole('heading', { name, level })

describe('MyVigoPage grouping (specs/site-audit-2026-11.md, specs/my-vigo-ia.md W1)', () => {
  it('shows the sections that have something under them, in order, and no empty "Más detalles"', async () => {
    car.hasCar = true
    car.showData = true
    const { container } = renderSignedIn('Ana')
    await screen.findByText('Kilómetros verificados de ejemplo')
    await waitFor(() => expect(headingOf(/Datos y estadísticas/)).toBeTruthy())
    const text = container.textContent ?? ''
    // «Tu auto» has no card with content in this test (the car's cards load their own data), so its header stays out.
    const order = ['Datos y estadísticas', 'Configuración y service', 'Tu cuenta']
    const positions = order.map((label) => text.indexOf(label))
    positions.forEach((p) => expect(p).toBeGreaterThan(-1))
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    // no diagnostics for this user: the collapsible "Más detalles" section must not appear at all (owner 2026-11-24)
    expect(text).not.toMatch(/Más detalles/)
  })

  it('hides a section header with nothing under it (a new account: no car, no data)', async () => {
    const { container } = renderSignedIn('Ana')
    await screen.findByRole('heading', { name: /Tu cuenta/ })
    expect(headingOf(/Tu auto$/)).toBeNull()
    expect(headingOf(/Datos y estadísticas/)).toBeNull()
    expect(container.textContent).not.toMatch(/Lo que tu auto manda es privado/)
    // the sections with always-present cards keep their headers
    expect(headingOf(/Configuración y service/)).toBeTruthy()
  })

  it('shows a header as soon as a card under it has content', async () => {
    car.showData = true
    renderSignedIn('Ana')
    expect(await screen.findByRole('heading', { name: /Datos y estadísticas/ })).toBeTruthy()
  })

  it('puts the connect-the-screen card first when there is no car', async () => {
    renderSignedIn('Ana')
    const connect = await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(connect.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // and only once: it is not repeated under «Configuración y service»
    expect(screen.getAllByRole('heading', { name: /Pantalla del auto conectada/ })).toHaveLength(1)
  })

  it('keeps the screen card under «Configuración y service» when a car is connected', async () => {
    car.hasCar = true
    renderSignedIn('Ana')
    const connect = await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(identity.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('heading', { name: /Pantalla del auto conectada/ })).toHaveLength(1)
  })
})

describe('MyVigoPage headings (UX audit F-12)', () => {
  it('section headers are h2 and the cards under them h3; the identity card above any section is h2', async () => {
    renderSignedIn('Ana')
    expect(await screen.findByRole('heading', { level: 2, name: /Tu cuenta/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: /Configuración y service/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: /Bóveda/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: /Mi perfil/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Tu Vigo' })).toBeTruthy()
  })
})

describe('MyVigoPage sign-out on phones (UX audit F-4)', () => {
  it('ends «Tu cuenta» with the signed-in e-mail and «Cerrar sesión»', async () => {
    renderSignedIn('Ana')
    const header = await screen.findByRole('heading', { level: 2, name: /Tu cuenta/ })
    expect(screen.getByText('ana@example.com')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Cerrar sesión' })
    // after the vehicle card, which is the last card of the section before it
    const vehicle = screen.getByRole('heading', { name: /Mi vehículo/ })
    expect(header.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(vehicle.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(button)
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('is not there for a signed-out visitor', () => {
    renderSignedOut()
    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
  })
})

describe('MyVigoPage signed out (UX audit F-7)', () => {
  it('says what signing in adds, with «Iniciar sesión», above the identity card', () => {
    renderSignedOut()
    const login = screen.getByRole('link', { name: 'Iniciar sesión' })
    expect(login.getAttribute('href')).toBe('/login')
    expect(screen.getByText(/Iniciá sesión para conectar la pantalla de tu auto/)).toBeTruthy()
    const identity = screen.getByRole('heading', { name: 'Tu Vigo' })
    expect(login.compareDocumentPosition(identity) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // none of the signed-in sections
    expect(headingOf(/Tu cuenta/)).toBeNull()
  })

  it('does not show the invitation while the session is loading or once signed in', () => {
    auth.current = { user: null, profile: null, status: 'loading' }
    const { unmount } = render(
      <MemoryRouter>
        <UserPrefsProvider>
          <MyVigoPage />
        </UserPrefsProvider>
      </MemoryRouter>
    )
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull()
    unmount()
    renderSignedIn('Ana')
    expect(screen.queryByRole('link', { name: 'Iniciar sesión' })).toBeNull()
  })
})

describe('MyVigoPage «Qué agrega el instalador» button (beta testers and moderators only)', () => {
  it('is shown to a moderator', () => {
    renderSignedIn('Ana')
    expect(screen.queryByRole('link', { name: 'Qué agrega el instalador' })).toBeNull()
    auth.current = { ...auth.current, profile: { ...makeProfile('Ana'), is_moderator: true } }
    render(
      <MemoryRouter>
        <UserPrefsProvider>
          <MyVigoPage />
        </UserPrefsProvider>
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: 'Qué agrega el instalador' }).getAttribute('href')).toBe(
      '/mi-vigo/preparar/que-agrega'
    )
  })
})

describe('MyVigoPage car-link reads (issue #48, specs/my-vigo-ia.md F-13)', () => {
  it('reads the devices, the status, the role and the beta state once for all the cards that use them', async () => {
    car.hasCar = true
    car.withStatus = true
    auth.current = {
      user: { id: 'user-1', email: 'ana@example.com' },
      profile: makeProfile('Ana'),
      status: 'signedIn',
      refreshProfile: vi.fn(),
      signOut,
    }
    render(
      <MemoryRouter>
        <UserPrefsProvider>
          <CarLinkProvider>
            <MyVigoPage />
          </CarLinkProvider>
        </UserPrefsProvider>
      </MemoryRouter>
    )
    // the status card, the service reminder and the firmware line all show what the one status read brought
    expect(await screen.findByText('Tu auto ahora')).toBeTruthy()
    expect(await screen.findByText(/DFRD_TEST/)).toBeTruthy()
    expect(await screen.findByText('Próximo service')).toBeTruthy()
    expect(await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })).toBeTruthy()
    expect(reads).toEqual({ devices: 1, status: 1, role: 1, beta: 1 })
  })
})

describe('MyVigoPage «Tu Vigo» identity card (specs/my-vigo-ia.md W2, F-2)', () => {
  beforeEach(() => {
    localStorage.clear()
  })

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
    expect(container.textContent).not.toMatch(/51,87/) // the battery is a fact of «Tu Vigo», not a button label
    expect(screen.getByRole('link', { name: 'Editar' }).getAttribute('href')).toBe('/mi-vigo/vehiculo')
  })

  it('invites a visitor with nothing chosen to choose, on the page of the editor', () => {
    renderSignedOut()
    expect(screen.getByText(/Todavía no elegiste el modelo y el color/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Elegir modelo y color' }).getAttribute('href')).toBe(
      '/mi-vigo/vehiculo'
    )
  })
})
