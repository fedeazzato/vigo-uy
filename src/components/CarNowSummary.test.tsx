// «Tu auto ahora» on the hub (specs/my-vigo-ia.md W3a): the compact, read-only view of the shared car link.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { CarStatus } from '../types'

const mocks = vi.hoisted(() => ({ fetchCarStatus: vi.fn(), fetchCarDevices: vi.fn() }))

vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: mocks.fetchCarStatus,
}))

import CarNowSummary from './CarNowSummary'
import { noCar, oneCar } from '../test/carLinkFixtures'

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()

const LIVE: CarStatus = {
  vehicle_id: 'v',
  event: 'live',
  soc: 64,
  range_km: 212,
  charging: true,
  plugged: true,
  charge_end_reason: null,
  remain_charge_min: 95,
  limit_pct: 90,
  observed_at: iso(6_000),
  received_at: iso(5_000),
}

const view = () =>
  render(
    <MemoryRouter>
      <CarNowSummary />
    </MemoryRouter>
  )

describe('CarNowSummary', () => {
  beforeEach(() => {
    mocks.fetchCarStatus.mockReset()
    mocks.fetchCarDevices.mockReset()
  })
  afterEach(() => vi.restoreAllMocks())

  it('shows online, battery, range, cable and time to full, with a link to Controles and no remote buttons', async () => {
    mocks.fetchCarDevices.mockResolvedValue(oneCar(iso(20_000)))
    mocks.fetchCarStatus.mockResolvedValue(LIVE)
    view()
    expect(await screen.findByText('64 %')).toBeTruthy()
    expect(screen.getByRole('heading', { name: /Tu auto ahora/ })).toBeTruthy()
    expect(screen.getByText('212 km')).toBeTruthy()
    expect(screen.getByText('Autonomía')).toBeTruthy()
    expect(screen.getByText('Cargando')).toBeTruthy()
    expect(screen.getByText('Carga completa en ~1 h 35 min')).toBeTruthy()
    expect(screen.getByText('Lo informa tu auto')).toBeTruthy()
    expect(screen.getByRole('link', { name: /abrir Controles/ }).getAttribute('href')).toBe('/mi-vigo/controles')
    // read-only: the hub has no buttons (decision 2026-12-02)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('names the cycle of the range when the car sent it (specs/range-cycle.md)', async () => {
    mocks.fetchCarDevices.mockResolvedValue(oneCar(iso(20_000)))
    mocks.fetchCarStatus.mockResolvedValue({ ...LIVE, range_cycle: 'NEDC' })
    view()
    expect(await screen.findByText('Autonomía (NEDC)')).toBeTruthy()
    expect(screen.getByText('212 km')).toBeTruthy()
  })

  it('renders nothing without a connected screen (the hub shows the connect card instead)', async () => {
    mocks.fetchCarDevices.mockResolvedValue(noCar())
    mocks.fetchCarStatus.mockResolvedValue(null)
    const { container } = view()
    await new Promise((r) => setTimeout(r, 20))
    expect(mocks.fetchCarDevices).toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('keeps the three figures in the compact one-row grid', async () => {
    mocks.fetchCarDevices.mockResolvedValue(oneCar(iso(20_000)))
    mocks.fetchCarStatus.mockResolvedValue(LIVE)
    view()
    const battery = await screen.findByText('64 %')
    expect(battery.closest('[class*="statGridCompact"]')).not.toBeNull()
  })
})
