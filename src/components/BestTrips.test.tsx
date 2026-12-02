import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

interface Db {
  vehicle: { id: string } | null
  trips: Array<Record<string, unknown>>
  limit: Mock<(n: number) => void>
  eq: Mock<(...a: unknown[]) => void>
}
const db = vi.hoisted((): Db => ({ vehicle: { id: 'v1' }, trips: [], limit: vi.fn(), eq: vi.fn() }))

// vehicles → select('id').maybeSingle(); trip_logs → select('*').eq().not().order().limit(3), as the card chains them.
vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () =>
        table === 'vehicles'
          ? { maybeSingle: () => Promise.resolve({ data: db.vehicle, error: null }) }
          : {
              eq: (...a: unknown[]) => {
                db.eq(...a)
                return {
                  not: () => ({
                    order: () => ({
                      limit: (n: number) => {
                        db.limit(n)
                        return Promise.resolve({ data: db.trips, error: null })
                      },
                    }),
                  }),
                }
              },
            },
    }),
  },
}))

import BestTrips from './BestTrips'

const trip = (id: string, title: string, km: number) => ({
  id,
  title,
  origin: 'Origen',
  destination: 'Destino',
  trip_date: '2026-11-05',
  distance_km: km,
})

describe('BestTrips («Tus viajes más largos», in the Datos area)', () => {
  beforeEach(() => {
    db.vehicle = { id: 'v1' }
    db.trips = []
    db.limit.mockReset()
    db.eq.mockReset()
  })

  it("asks for the three longest trips of the caller's vehicle and lists them with its rank in a ring each", async () => {
    db.trips = [trip('a', 'Ida larga', 612.5), trip('b', 'Costa', 340), trip('c', 'Paseo', 120)]
    render(<BestTrips />)
    expect(await screen.findByRole('heading', { name: 'Tus viajes más largos' })).toBeTruthy()
    expect(db.eq).toHaveBeenCalledWith('vehicle_id', 'v1')
    expect(db.limit).toHaveBeenCalledWith(3)
    const items = screen.getAllByRole('listitem').map((li) => li.textContent ?? '')
    expect(items).toHaveLength(3)
    expect(items[0]).toMatch(/^1.*Ida larga.*Origen → Destino.*612,5 km/)
    expect(items[1]).toMatch(/^2.*Costa/)
    expect(items[2]).toMatch(/^3.*Paseo/)
  })

  it('shows nothing, and no empty card, while there are no trips', async () => {
    const { container } = render(<BestTrips />)
    await waitFor(() => expect(db.limit).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })

  it('shows nothing, and reads no trips, when the account has no vehicle', async () => {
    db.vehicle = null
    const { container } = render(<BestTrips />)
    await new Promise((r) => setTimeout(r, 20))
    expect(db.limit).not.toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })
})
