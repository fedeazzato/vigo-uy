import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import { NO_REPORT, type VehicleFacts } from '../lib/vehicleFacts'
import VehicleIdentityCard from './VehicleIdentityCard'
import OwnFirmwareLine from './OwnFirmwareLine'

const mocks = vi.hoisted(() => ({ facts: null as VehicleFacts | null, enabled: [] as boolean[] }))
vi.mock('../lib/useVehicleFacts', () => ({
  useVehicleFacts: ({ enabled = true }: { enabled?: boolean } = {}) => {
    mocks.enabled.push(enabled)
    return { facts: enabled ? mocks.facts : null, now: new Date('2026-12-02T12:00:00Z') }
  },
}))

const CAR: VehicleFacts = {
  hasCar: true,
  odometer: { km: 18420, at: '2026-12-02T11:58:00Z' },
  lastSeenAt: '2026-12-02T11:59:50Z',
  firmware: '1.4.2',
  appVersion: '2.38',
  updateSerial: 12,
  reportedModel: null,
  reportedColor: null,
  reported: NO_REPORT,
}

const wrap = (ui: React.ReactNode) =>
  render(
    <MemoryRouter>
      <UserPrefsProvider>{ui}</UserPrefsProvider>
    </MemoryRouter>
  )

beforeEach(() => {
  localStorage.clear()
  mocks.facts = CAR
  mocks.enabled = []
})

describe('VehicleIdentityCard', () => {
  it('shows the odometer once, with the car chip and when the car said it', () => {
    wrap(<VehicleIdentityCard signedIn />)
    expect(screen.getByRole('term').textContent).toBe('Odómetro')
    expect(screen.getAllByText(/18[.\s]420 km/)).toHaveLength(1)
    expect(screen.getByText('Lo informa tu auto · hace 2 min')).toBeTruthy()
  })

  it('has no odometer without a reading, and reads nothing for a visitor', () => {
    mocks.facts = { ...CAR, odometer: null }
    const { unmount } = wrap(<VehicleIdentityCard signedIn />)
    expect(screen.queryByRole('term')).toBeNull()
    unmount()
    mocks.facts = CAR
    wrap(<VehicleIdentityCard signedIn={false} />)
    expect(screen.queryByRole('term')).toBeNull()
    expect(mocks.enabled[mocks.enabled.length - 1]).toBe(false)
  })
})

describe('OwnFirmwareLine: the «Software» fact of Mi auto', () => {
  it('names the three versions once, with the car chip', () => {
    wrap(<OwnFirmwareLine />)
    expect(screen.getByText('Pantalla 1.4.2 · Mi Vigo 2.38 · Mejoras: versión 12')).toBeTruthy()
    expect(screen.getByText('Lo informa tu auto')).toBeTruthy()
    expect(screen.getByRole('link', { name: '¿Hay una más nueva?' }).getAttribute('href')).toBe('/novedades')
  })

  it('is hidden until the car reported a version', () => {
    mocks.facts = { ...CAR, firmware: null, appVersion: null, updateSerial: null }
    const { container } = wrap(<OwnFirmwareLine />)
    expect(container.textContent).toBe('')
  })
})
