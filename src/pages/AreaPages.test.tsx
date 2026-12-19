// The area pages of W3a and W3b (specs/my-vigo-ia.md): Controles, Datos and Pantalla y mejoras hold the cards that moved from «Mi auto».
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import ControlesPage from './ControlesPage'
import DatosPage from './DatosPage'
import PantallaPage from './PantallaPage'
import { CarLinkProvider } from '../context/CarLinkContext'
import * as carData from '../lib/carData'

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'ana@example.com' },
    profile: { id: 'u1', display_name: 'Ana', city: null, is_moderator: car.moderator, banned_at: null },
    status: 'signedIn',
  }),
}))

const car = vi.hoisted(() => ({ hasCar: true, withData: false, moderator: false, diagnostics: 0, installerReports: 0 }))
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
vi.mock('../lib/carDiagnostics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carDiagnostics')>()),
  fetchDiagnostics: () => Promise.resolve(Array.from({ length: car.diagnostics }, (_, i) => ({ id: `d${i}` }))),
}))
vi.mock('../lib/installerReports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerReports')>()),
  fetchInstallerReports: () => Promise.resolve(Array.from({ length: car.installerReports }, (_, i) => ({ id: `r${i}` }))),
  fetchConnectedInstallers: () => Promise.resolve([]),
}))
vi.mock('../lib/carData', async (orig) => ({
  ...(await orig<typeof import('../lib/carData')>()),
  fetchMyCarData: vi.fn(),
  fetchFaultCounts: vi.fn(() => Promise.resolve([])),
}))

const empty = { sharing: null, odometer: [], battery: [], drives: [], faults: [] }

beforeEach(() => {
  car.hasCar = true
  car.moderator = false
  car.diagnostics = 0
  car.installerReports = 0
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

describe('Pantalla y mejoras (W3b)', () => {
  it('has what «Configuración y service» held, in the same order, under the area title', async () => {
    view(<PantallaPage />)
    expect(screen.getByRole('heading', { level: 2, name: 'Pantalla y mejoras' })).toBeTruthy()
    const names = [/Pantalla del auto conectada/, /Mejoras de la comunidad/, /¿Vas al service?/]
    const headings = await Promise.all(names.map((n) => screen.findByRole('heading', { level: 3, name: n })))
    headings.slice(1).forEach((h, i) => expect(headings[i].compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy())
    // the software row, once the car reported its version
    expect(await screen.findByText('Software de tu auto')).toBeTruthy()
    expect(screen.getByText(/Pantalla DFRD_TEST/)).toBeTruthy()
    // the links of the cards are the same as before
    expect(screen.getByRole('link', { name: 'Preparar mi Vigo' }).getAttribute('href')).toBe('/mi-vigo/preparar')
    expect(screen.getByRole('link', { name: 'Novedades de las mejoras' }).getAttribute('href')).toBe('/novedades')
    expect(screen.getByRole('link', { name: 'Ver qué cambió en el auto' }).getAttribute('href')).toBe('/mi-vigo/configuracion')
  })

  it('the connected screen card still links the pairing route as it was (the car prints its QR)', async () => {
    car.hasCar = false
    view(<PantallaPage />)
    expect(await screen.findByRole('heading', { name: /Pantalla del auto conectada/ })).toBeTruthy()
    expect(await screen.findByText(/Todavía no conectaste la pantalla de tu Vigo/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Conectar/ }).getAttribute('href')).toBe('/mi-vigo/vincular')
  })

  it('hides «Qué agrega el instalador» from anyone who is not a moderator or a beta tester, and shows it to a moderator', async () => {
    const { unmount } = view(<PantallaPage />)
    await screen.findByRole('heading', { name: /Mejoras de la comunidad/ })
    expect(screen.queryByRole('link', { name: 'Qué agrega el instalador' })).toBeNull()
    unmount()
    car.moderator = true
    view(<PantallaPage />)
    expect((await screen.findByRole('link', { name: 'Qué agrega el instalador' })).getAttribute('href')).toBe(
      '/mi-vigo/preparar/que-agrega'
    )
  })

  it('folds the diagnostics under «Más detalles (para curiosos)», and shows nothing while there are none', async () => {
    const { container, unmount } = view(<PantallaPage />)
    await screen.findByRole('heading', { name: /¿Vas al service?/ })
    expect(container.textContent).not.toMatch(/Más detalles/)
    unmount()
    car.diagnostics = 2
    const second = view(<PantallaPage />)
    const summary = await second.findByText('Más detalles (para curiosos)')
    const details = summary.closest('details')!
    expect(details.open).toBe(false)
    expect(details.textContent).toMatch(/Hay 2 diagnósticos enviados/)
    expect(screen.getByRole('link', { name: 'Ver diagnósticos', hidden: true }).getAttribute('href')).toBe('/mi-vigo/diagnosticos')
  })

  it('puts «Informes del instalador» under «Más detalles», next to the diagnostics (#250)', async () => {
    car.diagnostics = 1
    car.installerReports = 2
    view(<PantallaPage />)
    const summary = await screen.findByText('Más detalles (para curiosos)')
    const details = summary.closest('details')!
    expect(details.textContent).toMatch(/Hay 2 informes enviados/)
    expect(details.textContent).toMatch(/Hay un diagnóstico enviado/)
    expect(screen.getByRole('link', { name: 'Ver informes del instalador', hidden: true }).getAttribute('href')).toBe('/mi-vigo/instalador')
  })
})
