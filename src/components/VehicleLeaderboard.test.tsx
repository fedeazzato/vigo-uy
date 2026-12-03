// Medals became number badges (site-ux-audit §3.3, SW-3c).
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import VehicleLeaderboard from './VehicleLeaderboard'
import type { VehicleLeaderboardEntry } from '../types'

const rows: VehicleLeaderboardEntry[] = [10000, 8000, 6000, 4000].map((km, i) => ({
  vehicle_id: `v${i}`,
  member_names: [`Dueño ${i + 1}`],
  total_km: km,
  trip_count: 3,
}))

describe('VehicleLeaderboard', () => {
  it('numbers every place and draws no medal', () => {
    const { container } = render(<VehicleLeaderboard rows={rows} />)
    const ranks = [...container.querySelectorAll('li > span[aria-hidden="true"]')].map((e) => e.textContent)
    expect(ranks).toEqual(['1', '2', '3', '4'])
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(screen.getByText('Dueño 1')).toBeTruthy()
  })

  it('gives the first three places the podium badge and the fourth the plain one', () => {
    const { container } = render(<VehicleLeaderboard rows={rows} />)
    const badges = [...container.querySelectorAll('li > span[aria-hidden="true"]')]
    expect(badges.map((b) => /podium/.test(b.className))).toEqual([true, true, true, false])
  })
})
