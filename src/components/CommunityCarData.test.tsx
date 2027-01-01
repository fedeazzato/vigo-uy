import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import CommunityCarData from './CommunityCarData'

vi.mock('../lib/carData', async (orig) => ({
  ...(await orig<typeof import('../lib/carData')>()),
  fetchConsumptionAtlas: () =>
    Promise.resolve([{ dimension: 'temp', bucket: 'gt25', vehicles: 10, trips: null, km: null, kwh_per_100km: 15.5 }]),
  fetchEcoLeague: () => Promise.resolve([]),
  fetchBatteryCommunity: () => Promise.resolve([{ model: 'sin_modelo', km_band: 0, vehicles: 6, median_capacity_kwh: 46.5 }]),
}))

// specs/community-averages.md: the number of cars is a minimum, and the texts say how the averages are published.
describe('CommunityCarData', () => {
  it('shows the cars as «o más», the temperature group, and that it is published once a month for 6 cars', async () => {
    const { container } = render(<CommunityCarData />)
    expect(await screen.findByText('10 autos o más')).toBeTruthy()
    expect(screen.getByText('6 autos o más')).toBeTruthy()
    expect(screen.getByText('Más de 25 °C')).toBeTruthy()
    expect(container.textContent?.match(/al menos 6 autos/g)).toHaveLength(2)
    expect(container.textContent?.match(/una vez por mes/g)).toHaveLength(2)
  })
})
