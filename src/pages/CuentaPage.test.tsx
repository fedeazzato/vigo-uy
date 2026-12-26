// «Cuenta» (specs/my-vigo-ia.md W3d): the account items moved off the hub, nothing of the Bóveda.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import CuentaPage from './CuentaPage'

const auth = vi.hoisted(() => ({ current: {} }))
const signOut = vi.hoisted(() => vi.fn())
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))
// The cards that have their own tests are stood in for: this checks the page, its order and its own blocks.
vi.mock('../components/ProfileCard', () => ({ default: () => <section aria-label="perfil">Mi perfil</section> }))
vi.mock('../components/PasskeyCard', () => ({ default: () => <section aria-label="entrar">Entrar sin código</section> }))
vi.mock('../components/LoginPasskeysCard', () => ({ default: () => <section aria-label="aparatos">Aparatos</section> }))
vi.mock('../components/LicensesCard', () => ({ default: () => <section aria-label="licencias">Tus licencias</section> }))
vi.mock('../components/DataExportCard', () => ({ default: () => <section aria-label="datos">Tus datos</section> }))
vi.mock('../components/AccountDeletionCard', () => ({ default: () => <section aria-label="borrar">Borrar mi cuenta</section> }))

function signedIn(displayName = 'Ana') {
  auth.current = {
    user: { id: 'u1', email: 'ana@example.com' },
    profile: { id: 'u1', display_name: displayName, city: null, is_moderator: false, banned_at: null },
    status: 'signedIn',
    signOut,
  }
}

const view = () =>
  render(
    <MemoryRouter initialEntries={['/mi-vigo/cuenta']}>
      <CuentaPage />
    </MemoryRouter>
  )

beforeEach(() => {
  signOut.mockReset()
  signedIn()
})

describe('CuentaPage', () => {
  it('is an area page: «‹ Mi Vigo», the title «Cuenta» (current in the area buttons) and the cards under it', () => {
    view()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('heading', { level: 2, name: 'Cuenta' })).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Áreas de Mi Vigo' })
    expect(within(nav).getByRole('link', { name: 'Cuenta' }).getAttribute('aria-current')).toBe('page')
  })

  it('has the profile, «Entrar sin código», the passkey list, the notifications link, the sign-out, «Tus datos» and «Borrar mi cuenta», in that order', () => {
    const { container } = view()
    const text = container.textContent ?? ''
    const order = ['Mi perfil', 'Entrar sin código', 'Aparatos', 'Notificaciones', 'Tus licencias', 'Vender o entregar', 'Sesión iniciada', 'Tus datos', 'Borrar mi cuenta']
    const positions = order.map((n) => text.indexOf(n))
    positions.forEach((p) => expect(p).toBeGreaterThan(-1))
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(screen.getByRole('link', { name: 'Ver mis notificaciones' }).getAttribute('href')).toBe('/notificaciones')
  })

  it('shows the e-mail once and signs out with «Cerrar sesión»', () => {
    view()
    expect(screen.getAllByText('ana@example.com')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('asks the owner with the default name to choose one, and «Ocultar» hides the notice', () => {
    signedIn('Miembro 0421')
    view()
    expect(screen.getByText(/Elegí cómo querés aparecer en la comunidad/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar' }))
    expect(screen.queryByText(/Elegí cómo querés aparecer en la comunidad/)).toBeNull()
  })

  it('does not ask an owner who already chose a name', () => {
    view()
    expect(screen.queryByText(/Elegí cómo querés aparecer/)).toBeNull()
  })

  it('has nothing of the Bóveda: no link to it on the page body', () => {
    view()
    const nav = screen.getByRole('navigation', { name: 'Áreas de Mi Vigo' })
    // the area buttons of the shell link to every area, the vault's included; the page's own cards do not
    const links = screen.getAllByRole('link').filter((a) => !nav.contains(a))
    expect(links.map((a) => a.getAttribute('href'))).not.toContain('/mi-vigo/boveda')
  })
})
