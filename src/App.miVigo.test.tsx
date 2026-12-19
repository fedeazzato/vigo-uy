// The Mi Vigo route table (specs/my-vigo-ia.md W3a, migration note 5.1): the real App routes, with the site chrome stood in for.
import { Suspense } from 'react'
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Outlet, createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { UserPrefsProvider } from './context/UserPrefsContext'
import App from './App'
import { tolerateLoad } from './test/loadTolerance'

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('./context/AuthContext', () => ({ useAuth: () => auth.current }))
vi.mock('./lib/supabaseClient', () => ({ supabase: null }))
vi.mock('./components/Layout', () => ({
  default: () => (
    <Suspense fallback={<p>cargando</p>}>
      <Outlet />
    </Suspense>
  ),
}))
vi.mock('./components/ProfilePrefsSync', () => ({ default: () => null }))
// The pages that are not the subject: a marker each is enough to know the route resolved.
vi.mock('./pages/LoginPage', () => ({
  default: function LoginMarker() {
    const l = useLocation()
    return <p>login desde {JSON.stringify((l.state as { from?: string } | null)?.from ?? null)}</p>
  },
}))
vi.mock('./pages/LinkCarPage', () => ({ default: () => <p>vincular</p> }))
vi.mock('./pages/VaultPage', () => ({ default: () => <p>Bóveda</p> }))
vi.mock('./pages/VaultAddKeyPage', () => ({ default: () => <p>elegir cómo agregar</p> }))
vi.mock('./pages/VaultAddKeyCarPage', () => ({ default: () => <p>agregar desde el auto</p> }))
vi.mock('./pages/VaultAddKeyWordsPage', () => ({ default: () => <p>agregar con palabras</p> }))

function signedIn() {
  auth.current = {
    user: { id: 'u1', email: 'ana@example.com' },
    profile: { id: 'u1', display_name: 'Ana', city: null, model: null, color: null, is_moderator: false, banned_at: null, created_at: '2026-07-01T00:00:00Z' },
    status: 'signedIn',
    refreshProfile: vi.fn(),
    signOut: vi.fn(),
  }
}

const at = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <UserPrefsProvider>
      <App />
    </UserPrefsProvider>
  </MemoryRouter>
)

// The pages are lazy chunks, compiled on demand the first time a test renders them: under load that took more than 5 s (#225).
// Load them once before the tests, with the time compiling really needs, so each test only waits for its route to render.
tolerateLoad()
beforeAll(async () => {
  await Promise.all([
    import('./pages/MyVigoLayout'),
    import('./pages/MyVigoHub'),
    import('./pages/ControlesPage'),
    import('./pages/DatosPage'),
    import('./pages/FamiliaPage'),
    import('./pages/CuentaPage'),
    import('./pages/PantallaPage'),
  ])
}, 120_000)

beforeEach(() => {
  localStorage.clear()
  signedIn()
})

describe('Mi Vigo routes', () => {
  it('/mi-vigo is the hub, under the Mi Vigo title and tabs, with «Mi auto» current', async () => {
    render(at('/mi-vigo'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Áreas de Mi Vigo' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: /Mi Vigo/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
  })

  it('/mi-vigo/pantalla is an area page of its own, and needs a session like the others', async () => {
    const { unmount } = render(at('/mi-vigo/pantalla'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pantalla y mejoras' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
    unmount()
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/pantalla'))
    expect(await screen.findByText(/login desde "\/mi-vigo\/pantalla"/)).toBeTruthy()
  })

  it('/mi-vigo/controles and /mi-vigo/datos are area pages; «Mi auto» stays the current tab', async () => {
    const { unmount } = render(at('/mi-vigo/controles'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Controles' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Mis registros' }).getAttribute('aria-current')).toBeNull()
    unmount()
    render(at('/mi-vigo/datos'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
  })

  it('/mi-vigo/familia is the Familia area, with «Mi auto» as the current tab and the hub row pointing to it', async () => {
    const { unmount } = render(at('/mi-vigo/familia'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Familia' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
    const own = screen.getAllByRole('link', { name: 'Familia' }).find((a) => a.getAttribute('aria-current') === 'page')
    expect(own?.getAttribute('href')).toBe('/mi-vigo/familia')
    unmount()
    render(at('/mi-vigo'))
    const row = (await screen.findAllByRole('link', { name: /^Familia/ })).find((el) => el.className.includes('areaRow'))!
    expect(row.getAttribute('href')).toBe('/mi-vigo/familia')
  })

  it('/mi-vigo/cuenta is the account area; «Mi auto» stays the current tab, and it needs a session', async () => {
    const { unmount } = render(at('/mi-vigo/cuenta'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Cuenta' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cerrar sesión' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
    unmount()
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/cuenta'))
    expect(await screen.findByText(/login desde "\/mi-vigo\/cuenta"/)).toBeTruthy()
  })

  it('the areas need a session: signed out they go to the login and come back (RequireAuth, unchanged)', async () => {
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/datos'))
    expect(await screen.findByText(/login desde "\/mi-vigo\/datos"/)).toBeTruthy()
  })

  it('Familia needs a session too: signed out it goes to the login and comes back', async () => {
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/familia'))
    expect(await screen.findByText(/login desde "\/mi-vigo\/familia"/)).toBeTruthy()
  })

  it('the car QR route keeps its path and its query through the login detour', async () => {
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/vincular?c=K7Q2M9'))
    expect(await screen.findByText(/login desde "\/mi-vigo\/vincular\?c=K7Q2M9"/)).toBeTruthy()
  })

  it('the routes that already existed still resolve to their own pages', async () => {
    const { unmount } = render(at('/mi-vigo/vincular?c=K7Q2M9'))
    expect(await screen.findByText('vincular')).toBeTruthy()
    unmount()
    render(at('/mi-vigo/boveda'))
    expect(await screen.findByText('Bóveda')).toBeTruthy()
  })

  // specs/vault-add-key-flow.md R8: five distinct addresses, none shadowing another, the car's QR address among them.
  it.each([
    ['/mi-vigo/boveda', 'Bóveda'],
    ['/mi-vigo/boveda/agregar', 'elegir cómo agregar'],
    ['/mi-vigo/boveda/agregar/auto', 'agregar desde el auto'],
    ['/mi-vigo/boveda/agregar/palabras', 'agregar con palabras'],
  ])('%s resolves to its own page', async (path, marker) => {
    render(at(path))
    expect(await screen.findByText(marker)).toBeTruthy()
  })

  it('the car QR address of the Bóveda keeps its path and its query through the login detour', async () => {
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at('/mi-vigo/boveda/auto?k=K7Q2M9'))
    expect(await screen.findByText('login desde "/mi-vigo/boveda/auto?k=K7Q2M9"')).toBeTruthy()
  })

  it.each([
    '/mi-vigo/boveda/agregar',
    '/mi-vigo/boveda/agregar/auto',
    '/mi-vigo/boveda/agregar/palabras',
  ])('%s needs a session: signed out it goes to the login and comes back', async (path) => {
    auth.current = { user: null, profile: null, status: 'signedOut' }
    render(at(path))
    expect(await screen.findByText(`login desde ${JSON.stringify(path)}`)).toBeTruthy()
  })

  it('/perfil still lands on the hub', async () => {
    render(at('/perfil'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Áreas de Mi Vigo' })).toBeTruthy()
  })

  it('Back from an area returns to the hub (the links push, they do not replace)', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <UserPrefsProvider>
              <App />
            </UserPrefsProvider>
          ),
        },
      ],
      { initialEntries: ['/mi-vigo'] }
    )
    render(<RouterProvider router={router} />)
    const row = (await screen.findAllByRole('link', { name: /^Controles/ })).find((el) => el.className.includes('areaRow'))!
    fireEvent.click(row)
    expect(await screen.findByRole('heading', { level: 2, name: 'Controles' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/mi-vigo/controles')
    await router.navigate(-1)
    await waitFor(() => expect(router.state.location.pathname).toBe('/mi-vigo'))
    expect(await screen.findByRole('heading', { level: 2, name: 'Áreas de Mi Vigo' })).toBeTruthy()
  })
})
