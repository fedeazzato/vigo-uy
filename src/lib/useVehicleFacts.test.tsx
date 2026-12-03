// Issue #48: useVehicleFacts uses the shared car link inside Mi Vigo (no reads of its own) and reads for itself outside it.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { oneCar } from '../test/carLinkFixtures'

const mocks = vi.hoisted(() => ({
  fetchCarDevices: vi.fn(),
  fetchCarStatus: vi.fn(),
  fetchFactsExtras: vi.fn(),
  fetchVehicleFacts: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('./carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('./carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./carStatus')>()),
  fetchCarStatus: mocks.fetchCarStatus,
}))
vi.mock('./vehicleFacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./vehicleFacts')>()),
  fetchFactsExtras: mocks.fetchFactsExtras,
  fetchVehicleFacts: mocks.fetchVehicleFacts,
}))

import { CarLinkProvider } from '../context/CarLinkContext'
import { useVehicleFacts } from './useVehicleFacts'
import { NO_REPORT } from './vehicleFacts'

function Probe({ name, enabled = true }: { name: string; enabled?: boolean }) {
  const { facts } = useVehicleFacts({ enabled })
  return <p data-testid={name}>{facts ? `${facts.hasCar}|${facts.firmware}|${facts.updateSerial}|${facts.odometer?.km}` : 'none'}</p>
}

beforeEach(() => {
  mocks.fetchCarDevices.mockReset().mockResolvedValue(oneCar('2026-12-02T09:59:00Z'))
  mocks.fetchCarStatus.mockReset().mockResolvedValue({
    vehicle_id: 'v1',
    observed_at: '2026-12-02T10:00:00Z',
    odometer_km: 18420,
    fw_version: '1.4.2',
  })
  mocks.fetchFactsExtras.mockReset().mockResolvedValue({ updateSerial: 12, odometerLog: null })
  mocks.fetchVehicleFacts.mockReset().mockResolvedValue({
    hasCar: true,
    odometer: { km: 1, at: null },
    lastSeenAt: null,
    firmware: 'own',
    appVersion: null,
    updateSerial: 3,
    reportedModel: null,
    reportedColor: null,
    reported: NO_REPORT,
  })
})

describe('useVehicleFacts', () => {
  it('inside the provider: facts from the shared link, no read of its own', async () => {
    render(
      <CarLinkProvider>
        <Probe name="a" />
        <Probe name="b" />
      </CarLinkProvider>
    )
    expect(screen.getByTestId('a').textContent).toBe('none')
    expect(await screen.findAllByText('true|1.4.2|12|18420')).toHaveLength(2)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarStatus).toHaveBeenCalledTimes(1)
    expect(mocks.fetchVehicleFacts).not.toHaveBeenCalled()
  })

  it('inside the provider, disabled (signed out): nothing is read', async () => {
    render(
      <CarLinkProvider>
        <Probe name="a" enabled={false} />
      </CarLinkProvider>
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.getByTestId('a').textContent).toBe('none')
    expect(mocks.fetchCarDevices).not.toHaveBeenCalled()
    expect(mocks.fetchFactsExtras).not.toHaveBeenCalled()
  })

  it('outside the provider (the «Tu Vigo» page): it reads for itself, as before', async () => {
    render(<Probe name="solo" />)
    expect(await screen.findByText('true|own|3|1')).toBeTruthy()
    expect(mocks.fetchVehicleFacts).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarDevices).not.toHaveBeenCalled()
  })
})
