import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import AreaPage from './AreaPage'
import { CardTitle } from './UI'

const view = (path = '/mi-vigo/datos') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AreaPage title="Datos" subtitle="Lo que tu auto juntó.">
        <CardTitle>Una tarjeta</CardTitle>
      </AreaPage>
    </MemoryRouter>
  )

describe('AreaPage', () => {
  it('has the back link to the hub, the area title and a subtitle', () => {
    view()
    expect(screen.getByRole('link', { name: '‹ Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
    expect(screen.getByText('Lo que tu auto juntó.')).toBeTruthy()
  })

  it('puts the cards one level below the title', () => {
    view()
    expect(screen.getByRole('heading', { level: 3, name: 'Una tarjeta' })).toBeTruthy()
  })

  it('has the area buttons for every area, the current one marked, pages of their own going to their page', () => {
    view()
    const nav = screen.getByRole('navigation', { name: 'Áreas de Mi Vigo' })
    const links = Array.from(nav.querySelectorAll('a'))
    expect(links.map((a) => a.textContent)).toEqual([
      'Resumen',
      'Controles',
      'Datos',
      'Pantalla y mejoras',
      'Familia',
      'Bóveda',
      'Cuenta',
    ])
    const link = (name: string) => links.find((a) => a.textContent === name)!
    expect(link('Controles').getAttribute('href')).toBe('/mi-vigo/controles')
    expect(link('Bóveda').getAttribute('href')).toBe('/mi-vigo/boveda')
    expect(link('Pantalla y mejoras').getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(link('Cuenta').getAttribute('href')).toBe('/mi-vigo/cuenta')
    expect(link('Datos').getAttribute('aria-current')).toBe('page')
    expect(link('Controles').getAttribute('aria-current')).toBeNull()
    // the areas without a page yet go to the hub, which opens them
    expect(link('Familia').getAttribute('href')).toBe('/mi-vigo')
    expect(link('Familia').getAttribute('aria-current')).toBeNull()
  })

})
