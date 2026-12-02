// The two area pages of W3a (specs/my-vigo-ia.md): Controles and Datos hold the cards that moved from «Mi auto».
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import ControlesPage from './ControlesPage'
import DatosPage from './DatosPage'
import { CarLinkProvider } from '../context/CarLinkContext'
import * as carData from '../lib/carData'

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'ana@example.com' },
    profile: { id: 'u1', display_name: 'Ana', city: null, is_moderator: false, banned_at: null },
    status: 'signedIn',
  }),
}))

const car = vi.hoisted(() => ({ hasCar: true, withData: false }))
vi.mock('../lib/carLink', async (importOriginal) => {
  const fixtures = await import('../test/carLinkFixtures')
  return {
    ...(await importOriginal<typeof import('../lib/carLink')>()),
    fetchCarDevices: () => Promise.resolve(car.hasCar ? fixtures.oneCar(new Date().toISOString()) : fixtures.noCar()),
  }
})
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: () =>
    Promise.resolve({
      vehicle_id: 'v1',
      event: 'trip_end',
      soc: 64,
      range_km: 190,
      charging: false,
      plugged: false,
      charge_end_reason: null,
      remain_charge_min: null,
      limit_pct: null,
      observed_at: new Date().toISOString(),
      received_at: new Date().toISOString(),
      odometer_km: 9000,
      fw_version: 'DFRD_TEST',
    }),
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: () => Promise.resolve('owner'),
}))
vi.mock('../lib/serviceReminder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/serviceReminder')>()),
  fetchServiceEntries: () => Promise.resolve([]),
}))
vi.mock('../lib/carData', async (orig) => ({
  ...(await orig<typeof import('../lib/carData')>()),
  fetchMyCarData: vi.fn(),
  fetchFaultCounts: vi.fn(() => Promise.resolve([])),
}))

const empty = { sharing: null, odometer: [], battery: [], drives: [], faults: [] }

beforeEach(() => {
  car.hasCar = true
  vi.mocked(carData.fetchMyCarData).mockResolvedValue(empty)
})

const view = (page: React.ReactElement) =>
  render(
    <MemoryRouter>
      <CarLinkProvider>{page}</CarLinkProvider>
    </MemoryRouter>
  )

describe('Controles', () => {
  it('has «Tu auto ahora» with the car status, under the area title', async () => {
    view(<ControlesPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'Controles' })).toBeTruthy()
    expect(await screen.findByRole('heading', { level: 3, name: /Tu auto ahora/ })).toBeTruthy()
    expect(await screen.findByText(/64 %/)).toBeTruthy()
  })

  it('without a connected screen shows the card that connects it instead of controls that cannot work', async () => {
    car.hasCar = false
    view(<ControlesPage />)
    expect(await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /Tu auto ahora/ })).toBeNull()
  })
})

describe('Datos', () => {
  it('has the next service, and «Privacidad» last; it says when there is no car data yet', async () => {
    const { container } = view(<DatosPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
    expect(await screen.findByRole('heading', { name: 'Próximo service' })).toBeTruthy()
    expect(await screen.findByText(/Todavía no llegaron datos de tu auto/)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Privacidad' })).toBeNull() // nothing to share or delete yet
    expect(container.textContent).not.toMatch(/Eliminar/)
  })

  it('with car data shows the statistics and, as the last card, «Privacidad» with the switches and the delete buttons', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue({
      ...empty,
      odometer: [
        { vehicle_id: 'v', day: '2026-11-01', odometer_km: 1000, anomaly: false },
        { vehicle_id: 'v', day: '2026-11-02', odometer_km: 1100, anomaly: false },
      ],
    })
    view(<DatosPage />)
    const stats = await screen.findByRole('heading', { name: /Datos del auto/ })
    const service = await screen.findByRole('heading', { name: 'Próximo service' })
    const privacy = await screen.findByRole('heading', { name: 'Privacidad' })
    expect(stats.compareDocumentPosition(service) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(service.compareDocumentPosition(privacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('switch')).toHaveLength(5)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Odómetro' })).toBeTruthy())
    expect(screen.queryByText(/Todavía no llegaron datos/)).toBeNull()
  })

  it('without a screen says what connecting it adds and links back to Mi Vigo', async () => {
    car.hasCar = false
    view(<DatosPage />)
    expect(await screen.findByText(/Cuando conectes la pantalla de tu auto/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Volver a Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
  })
})
