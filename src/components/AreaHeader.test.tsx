import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import AreaHeader from './AreaHeader'
import css from './AreaHeader.module.css?raw'

const view = (ui: React.ReactElement, path = '/mi-vigo/datos') => render(<MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>)

describe('AreaHeader (specs/my-vigo-ia.md W7)', () => {
  it('is a back link to the hub and an h1 by default, with the subtitle', () => {
    view(<AreaHeader title="Una página" subtitle="Lo que hace." />)
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('heading', { level: 1, name: 'Una página' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByText('Lo que hace.')).toBeTruthy()
  })

  it('takes the parent the page belongs to', () => {
    view(<AreaHeader title="Una página" backTo="/mi-vigo/pantalla" backLabel="Pantalla y mejoras" />)
    const link = screen.getByRole('link', { name: 'Pantalla y mejoras' })
    expect(link.getAttribute('href')).toBe('/mi-vigo/pantalla')
  })

  it('shows its line glyph before the title, hidden from screen readers, and the back glyph in the link', () => {
    view(<AreaHeader title="Conectar la pantalla" icon="link" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Conectar la pantalla' })).toBeTruthy()
    const glyph = document.querySelector('h1 [data-icon="link"]')
    expect(glyph?.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('a [data-icon="back"]')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('is an h2 under the Mi Vigo title when asked, and has no area buttons unless asked', () => {
    view(<AreaHeader title="Datos" as="h2" />)
    expect(screen.getByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Áreas de Mi Vigo' })).toBeNull()
  })

  it('shows the area buttons with the current one marked, and hides the back link from 900 px only then', () => {
    view(<AreaHeader title="Datos" as="h2" areas />)
    const nav = screen.getByRole('navigation', { name: 'Áreas de Mi Vigo' })
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('Datos')
    const back = screen.getByRole('link', { name: 'Mi Vigo' })
    expect(back.className).toContain('backHiddenWide')
    // a page without the buttons keeps its back link on every width
    view(<AreaHeader title="Otra" />)
    expect(screen.getAllByRole('link', { name: 'Mi Vigo' })[1].className).not.toContain('backHiddenWide')
  })

  // jsdom has no layout: this reads the style sheet. The back link is composed from the touch helper, whose own display rule beats a
  // lone class, so the desktop rule that hides it (the area buttons replace it from 900 px) must out-rank that class.
  it('hides the back link from 900 px with a selector that beats the composed touch link', () => {
    const wide = css.slice(css.indexOf('@media (min-width: 900px)'))
    expect(wide).toMatch(/a\.backHiddenWide\s*\{[^}]*display:\s*none/)
  })
})
