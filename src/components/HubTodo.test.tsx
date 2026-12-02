import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import HubTodo from './HubTodo'
import type { HubTodoItem } from '../lib/hubSummary'

const items: HubTodoItem[] = [
  { id: 'a', text: 'Primero', to: '/mi-vigo/borradores' },
  { id: 'b', text: 'Segundo', to: '/mi-vigo/cuenta' },
  { id: 'c', text: 'Tercero', to: '/mi-vigo/boveda' },
  { id: 'd', text: 'Cuarto', to: '/mi-vigo/datos' },
]

const view = (props: Partial<React.ComponentProps<typeof HubTodo>> = {}) =>
  render(
    <MemoryRouter>
      <HubTodo items={items} loaded {...props} />
    </MemoryRouter>
  )

describe('HubTodo', () => {
  it('shows three items and «Ver todo (4)», which shows the fourth and then «Ver menos»', () => {
    view()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.queryByText('Cuarto')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Ver todo (4)' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByRole('link', { name: /Cuarto/ }).getAttribute('href')).toBe('/mi-vigo/datos')
    fireEvent.click(screen.getByRole('button', { name: 'Ver menos' }))
    expect(screen.queryByText('Cuarto')).toBeNull()
  })

  it('every item is a link to where it is done', () => {
    view()
    expect(screen.getByRole('link', { name: /Primero/ }).getAttribute('href')).toBe('/mi-vigo/borradores')
    expect(screen.getByRole('link', { name: /Segundo/ }).getAttribute('href')).toBe('/mi-vigo/cuenta')
    expect(screen.queryByRole('button', { name: /Segundo/ })).toBeNull()
  })

  it('says there is nothing pending when every source answered and there is nothing', () => {
    view({ items: [] })
    expect(screen.getByText('No tenés nada pendiente.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Ver todo/ })).toBeNull()
  })

  it('does not say it before the sources answered', () => {
    view({ items: [], loaded: false })
    expect(screen.queryByText('No tenés nada pendiente.')).toBeNull()
  })
})
