// specs/car-navigate-b2.md R5 + specs/family-car-roles.md: the "Enviar un destino al auto" card is for members who may control
// the car; a view-only member sees no destination form (UX audit F-9).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const mocks = vi.hoisted(() => ({
  fetchCarLink: vi.fn(),
  fetchMyCarRoleCached: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: 'signedIn' }) }))
vi.mock('../lib/carNavigate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carNavigate')>()),
  fetchCarLink: mocks.fetchCarLink,
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRoleCached: mocks.fetchMyCarRoleCached,
}))

import SendPlaceCard from './SendPlaceCard'

const renderCard = () =>
  render(
    <MemoryRouter>
      <SendPlaceCard />
    </MemoryRouter>
  )

beforeEach(() => {
  mocks.fetchCarLink.mockReset()
  mocks.fetchMyCarRoleCached.mockReset()
  mocks.fetchCarLink.mockResolvedValue({ hasCar: true, remoteOn: true })
})

describe('SendPlaceCard', () => {
  it.each(['owner', 'control', null] as const)('shows the destination form to the %s role', async (role) => {
    mocks.fetchMyCarRoleCached.mockResolvedValue(role)
    renderCard()
    expect(await screen.findByLabelText('Lugar o dirección')).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Enviar un destino al auto/ })).toBeTruthy()
  })

  it('shows nothing to a view-only member', async () => {
    mocks.fetchMyCarRoleCached.mockResolvedValue('view')
    const { container } = renderCard()
    await waitFor(() => expect(mocks.fetchMyCarRoleCached).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })

  it('shows nothing without a connected car', async () => {
    mocks.fetchCarLink.mockResolvedValue({ hasCar: false, remoteOn: null })
    mocks.fetchMyCarRoleCached.mockResolvedValue('owner')
    const { container } = renderCard()
    await waitFor(() => expect(mocks.fetchCarLink).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })
})
