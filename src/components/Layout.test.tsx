// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import Layout from './Layout'

const auth = vi.hoisted(() => ({ moderator: false }))
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'a@example.com' }, profile: { is_moderator: auth.moderator }, status: 'signedIn', signOut: () => {} }),
}))
vi.mock('../context/UserPrefsContext', async (original) => ({
  ...(await original<typeof import('../context/UserPrefsContext')>()),
  useUserPrefs: () => ({ model: null, color: null, effectiveTheme: 'light', setTheme: () => {} }),
}))
vi.mock('../lib/notifications', () => ({ useUnreadNotifications: () => 0 }))
vi.mock('./SiteSearch', () => ({ default: () => null }))
vi.mock('./OfflineBanner', () => ({ default: () => null }))
vi.mock('./UpdateCard', () => ({ default: () => null }))

vi.mock('../lib/contact', () => ({ CONTACT_EMAIL: 'contacto@wikivigo.test' }))

afterEach(cleanup)

const show = () =>
  render(
    <MemoryRouter>
      <Layout />
    </MemoryRouter>,
  )

describe('Layout', () => {
  it('gives a moderator a Moderación button in the phone header (and the sidebar link)', () => {
    auth.moderator = true
    show()
    const links = screen.getAllByRole('link', { name: 'Moderación' })
    expect(links).toHaveLength(2)
    expect(links.every((l) => l.getAttribute('href') === '/moderacion')).toBe(true)
  })

  it('shows nobody else a moderation link', () => {
    auth.moderator = false
    show()
    expect(screen.queryByRole('link', { name: 'Moderación' })).toBeNull()
  })

  it('shows the whole contact address, with a mail link, in the sidebar and under the page', () => {
    show()
    const links = screen.getAllByRole('link', { name: 'contacto@wikivigo.test' })
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['mailto:contacto@wikivigo.test', 'mailto:contacto@wikivigo.test'])
    expect(links[0].closest('aside')).not.toBeNull()
    expect(links[1].closest('main')).not.toBeNull()
  })

  it('starts with «Saltar al contenido», the first focusable element, and it moves focus to the main landmark', () => {
    const { container } = show()
    const focusable = container.querySelector<HTMLElement>('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')
    const skip = screen.getByRole('button', { name: 'Saltar al contenido' })
    expect(focusable).toBe(skip)
    const main = screen.getByRole('main')
    expect(main.getAttribute('tabindex')).toBe('-1')
    fireEvent.click(skip)
    expect(document.activeElement).toBe(main)
  })

  it('titles the page from the route', () => {
    render(
      <MemoryRouter initialEntries={['/carga']}>
        <Layout />
      </MemoryRouter>,
    )
    expect(document.title).toBe('Carga · WikiVigo')
  })

  it('has no suggestion form any more', () => {
    const { container } = show()
    expect(container.querySelector('a[href*="forms.gle"]')).toBeNull()
    expect(screen.queryByText('Sugerir info')).toBeNull()
  })

  describe('the Registrar sheet is a modal dialog (site UX audit SW-13)', () => {
    function openSheet() {
      auth.moderator = false
      show()
      const opener = screen.getByRole('button', { name: 'Registrar' })
      opener.focus()
      fireEvent.click(opener)
      return opener
    }

    it('says it is modal and takes the focus', () => {
      openSheet()
      const dialog = screen.getByRole('dialog', { name: '¿Qué querés registrar?' })
      expect(dialog.getAttribute('aria-modal')).toBe('true')
      expect(dialog.contains(document.activeElement)).toBe(true)
    })

    it('keeps Tab inside: after the last option it wraps to the first, and back', () => {
      openSheet()
      const dialog = screen.getByRole('dialog', { name: '¿Qué querés registrar?' })
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button'))
      const first = controls[0]
      const last = controls[controls.length - 1]
      last.focus()
      fireEvent.keyDown(last, { key: 'Tab' })
      expect(document.activeElement).toBe(first)
      fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
      expect(document.activeElement).toBe(last)
    })

    it('gives the focus back to «Registrar» on Escape and on «Cerrar»', () => {
      const opener = openSheet()
      fireEvent.keyDown(window, { key: 'Escape' })
      expect(screen.queryByRole('dialog', { name: '¿Qué querés registrar?' })).toBeNull()
      expect(document.activeElement).toBe(opener)

      fireEvent.click(opener)
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
      expect(screen.queryByRole('dialog', { name: '¿Qué querés registrar?' })).toBeNull()
      expect(document.activeElement).toBe(opener)
    })
  })
})
