import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import RequireModerator from './RequireModerator'

const auth = vi.hoisted((): { current: Record<string, unknown> } => ({ current: {} }))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => auth.current,
}))

function renderAt() {
  return render(
    <MemoryRouter initialEntries={['/moderacion']}>
      <Routes>
        <Route path="/login" element={<p>login page</p>} />
        <Route element={<RequireModerator />}>
          <Route path="/moderacion" element={<p>moderation page</p>} />
        </Route>
      </Routes>
    </MemoryRouter>
  )
}

describe('RequireModerator', () => {
  it('shows the loading placeholder while the session loads', () => {
    auth.current = { status: 'loading', profile: null }
    renderAt()
    expect(screen.getByRole('status').textContent).toBe('Cargando…')
  })

  it('shows the loading placeholder while the profile loads', () => {
    auth.current = { status: 'signedIn', profile: null }
    renderAt()
    expect(screen.getByRole('status').textContent).toBe('Cargando…')
  })

  it('sends a signed-out visitor to login', () => {
    auth.current = { status: 'signedOut', profile: null }
    renderAt()
    expect(screen.getByText('login page')).toBeTruthy()
  })

  it('says why a signed-in non-moderator cannot see the page, with a way back', () => {
    auth.current = { status: 'signedIn', profile: { is_moderator: false } }
    renderAt()
    expect(screen.getByText('Esta sección es solo para moderadores.')).toBeTruthy()
    expect(screen.queryByText('moderation page')).toBeNull()
    expect(screen.getByRole('link', { name: 'Ir a Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
  })

  it('renders the page for a moderator', () => {
    auth.current = { status: 'signedIn', profile: { is_moderator: true } }
    renderAt()
    expect(screen.getByText('moderation page')).toBeTruthy()
  })
})
