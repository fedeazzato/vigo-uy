// specs/car-navigate-b2.md R5 + specs/family-car-roles.md: the "Enviar un destino al auto" card is for members who may control
// the car; a view-only member sees no destination form (UX audit F-9).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const mocks = vi.hoisted(() => ({
  fetchCarDevices: vi.fn(),
  fetchMyCarRole: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: 'signedIn' }) }))
// The connected screen and the role come from the shared car link (CarLinkContext), whose store reads these.
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))

import SendPlaceCard from './SendPlaceCard'
import { noCar, oneCar } from '../test/carLinkFixtures'

const renderCard = () =>
  render(
    <MemoryRouter>
      <SendPlaceCard />
    </MemoryRouter>
  )

beforeEach(() => {
  mocks.fetchCarDevices.mockReset()
  mocks.fetchMyCarRole.mockReset()
  mocks.fetchCarDevices.mockResolvedValue(oneCar())
})

describe('SendPlaceCard', () => {
  it.each(['owner', 'control', null] as const)('shows the destination form to the %s role', async (role) => {
    mocks.fetchMyCarRole.mockResolvedValue(role)
    renderCard()
    expect(await screen.findByLabelText('Lugar, dirección o enlace')).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Enviar un destino al auto/ })).toBeTruthy()
  })

  it('shows nothing to a view-only member', async () => {
    mocks.fetchMyCarRole.mockResolvedValue('view')
    const { container } = renderCard()
    await waitFor(() => expect(mocks.fetchMyCarRole).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })

  it('shows nothing without a connected car', async () => {
    mocks.fetchCarDevices.mockResolvedValue(noCar())
    mocks.fetchMyCarRole.mockResolvedValue('owner')
    const { container } = renderCard()
    await waitFor(() => expect(mocks.fetchCarDevices).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })
})
