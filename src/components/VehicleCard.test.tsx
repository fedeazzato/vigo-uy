// The family card (issue #214): inviting opens «Invitar a tu familia» (a single-use link or QR, the permission first); no typed code
// remains, to give or to enter.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const h = vi.hoisted((): { role: 'owner' | 'control' | 'view' } => ({ role: 'owner' }))

const vehicleRow = { id: 'v1', created_by: 'u1', plate: null, join_code: null, model: null, color: null, created_at: '' }

vi.mock('../lib/supabaseClient', () => {
  const builder = {
    select: () => builder,
    maybeSingle: () => Promise.resolve({ data: vehicleRow, error: null }),
    then: (resolve: (v: unknown) => void) => resolve({ data: [{ user_id: 'u1', car_role: 'control' }], error: null }),
  }
  return { supabase: { from: () => builder, rpc: vi.fn() } }
})
vi.mock('../lib/communityData', () => ({ fetchAuthorNames: () => Promise.resolve({ u1: 'Ana' }) }))
// A stable object: a new user on every render would re-run the card's load effect forever.
const authValue = vi.hoisted(() => ({ user: { id: 'u1' } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => authValue }))
vi.mock('../context/CarLinkContext', () => ({ useCarLink: () => ({ role: h.role }) }))

import VehicleCard from './VehicleCard'

const view = () =>
  render(
    <MemoryRouter>
      <VehicleCard />
    </MemoryRouter>
  )

beforeEach(() => {
  h.role = 'owner'
})

describe('VehicleCard invites', () => {
  it('«Invitar a alguien» opens the invite page', async () => {
    view()
    const link = await screen.findByRole('link', { name: 'Invitar a alguien' })
    expect(link.getAttribute('href')).toBe('/mi-vigo/familia/invitar')
  })

  it('a member with control may invite too (with «Solo ver», said on that page)', async () => {
    h.role = 'control'
    view()
    expect(await screen.findByRole('link', { name: 'Invitar a alguien' })).toBeTruthy()
  })

  it('a view-only member cannot invite', async () => {
    h.role = 'view'
    view()
    expect(await screen.findByText(/pedile a quien administra la familia que invite/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Invitar a alguien' })).toBeNull()
  })

  it('no typed code remains: none shown, none asked for', async () => {
    const { container } = view()
    await screen.findByRole('link', { name: 'Invitar a alguien' })
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.queryByText(/¿Te pasaron un código\?/)).toBeNull()
    expect(screen.getByText(/¿Te invitaron a otra familia\? Abrí el enlace que te mandaron\./)).toBeTruthy()
    expect(container.textContent?.toLowerCase()).not.toMatch(/vincul|te pasaron un código|escribí el código/)
  })
})
