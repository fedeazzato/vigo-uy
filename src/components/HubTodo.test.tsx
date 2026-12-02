import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import HubTodo from './HubTodo'
import type { HubTodoItem } from '../lib/hubSummary'

const items: HubTodoItem[] = [
  { id: 'a', text: 'Primero', to: '/mi-vigo/borradores' },
  { id: 'b', text: 'Segundo', open: 'account' },
  { id: 'c', text: 'Tercero', to: '/mi-vigo/boveda' },
  { id: 'd', text: 'Cuarto', to: '/mi-vigo/datos' },
]

const view = (props: Partial<React.ComponentProps<typeof HubTodo>> = {}) =>
  render(
    <MemoryRouter>
      <HubTodo items={items} loaded onOpen={() => {}} {...props} />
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

  it('an item with a route is a link; an item with an area to open is a button that asks the hub to open it', () => {
    const onOpen = vi.fn()
    view({ onOpen })
    expect(screen.getByRole('link', { name: /Primero/ }).getAttribute('href')).toBe('/mi-vigo/borradores')
    fireEvent.click(screen.getByRole('button', { name: /Segundo/ }))
    expect(onOpen).toHaveBeenCalledWith('account')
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
