// specs/trip-publish.md, page tests: one tap when nothing is missing, what waits, what asks, and that no service is told where a trip
// starts or ends.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { PublishChoice, PublishPreview } from '../lib/tripPublish'
import type { CarTripDraftRow } from '../types'

const mocks = vi.hoisted(() => ({
  fetchPublishDraft: vi.fn(),
  fetchDraftRow: vi.fn(),
  fetchTripFields: vi.fn(),
  previewTrip: vi.fn(),
  publishTrip: vi.fn(),
  deleteFullRoute: vi.fn(),
  confirmDialog: vi.fn(),
  markDraft: vi.fn(),
  fetchRoute: vi.fn(),
  geocodeCity: vi.fn(),
}))
vi.mock('../lib/tripPublish', async (original) => ({
  ...(await original<typeof import('../lib/tripPublish')>()),
  fetchPublishDraft: mocks.fetchPublishDraft,
  fetchDraftRow: mocks.fetchDraftRow,
  fetchTripFields: mocks.fetchTripFields,
  previewTrip: mocks.previewTrip,
  publishTrip: mocks.publishTrip,
  deleteFullRoute: mocks.deleteFullRoute,
}))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))
vi.mock('../lib/carTripDrafts', async (original) => ({ ...(await original<typeof import('../lib/carTripDrafts')>()), markDraft: mocks.markDraft }))
vi.mock('../lib/osrmRouting', () => ({ fetchRoute: mocks.fetchRoute }))
vi.mock('../lib/nominatimGeocoding', () => ({ geocodeCity: mocks.geocodeCity }))
vi.mock('../lib/communityData', async (original) => ({
  ...(await original<typeof import('../lib/communityData')>()),
  fetchChargingStations: () => Promise.resolve({ stations: [], error: null }),
  fetchChargingNetworks: () => Promise.resolve({ networks: [], error: null }),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }))
vi.mock('../components/BaseMap', () => ({ BaseMap: () => null }))
vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Marker: () => <div data-testid="marker" />,
  Popup: () => null,
  Circle: () => <div data-testid="area" />,
  Polyline: ({ positions }: { positions: unknown }) => <div data-testid="line" data-positions={JSON.stringify(positions)} />,
  useMap: () => ({ fitBounds: vi.fn(), setView: vi.fn() }),
}))

import TripPublishPage from './TripPublishPage'
import { toPublishDraft } from '../lib/tripPublish'
import { UserPrefsProvider } from '../context/UserPrefsContext'

const T0 = Date.UTC(2026, 10, 14, 11, 10)
const H = 3600_000
const MVD = [-34.9, -56.18]
const SALTO = [-31.39, -57.96]
const ROW = {
  id: 'd1',
  started_at: new Date(T0).toISOString(),
  ended_at: new Date(T0 + 27 * H).toISOString(),
  trip_count: 2,
  distance_km: 496.3,
  route: [MVD, [-33.5, -56.9], [-33.5, -56.9], SALTO],
  charges: [{ started_at: T0 + 3 * H, ended_at: T0 + 10 * H, start_soc: 35, end_soc: 100 }],
} as unknown as CarTripDraftRow
const DRIVES = [
  { started_at: T0, ended_at: T0 + 3 * H, driving_s: 9000, distance_km: 192, points: 2, start_soc: 98, end_soc: 35, climate_pct: 82, temp_c: 27 },
  { started_at: T0 + 25 * H, ended_at: T0 + 27 * H, driving_s: 7000, distance_km: 304.3, points: 2, temp_c: 31, temp_approx: true },
]
const draft = (o: { tripId?: string; route?: unknown; real?: boolean; choice?: PublishChoice } = {}) =>
  toPublishDraft({ ...ROW, ...(o.route ? { route: o.route as never } : {}) }, o.real === false ? null : DRIVES, o.tripId ?? null, (o.choice ?? null) as never)

const PREVIEW: PublishPreview = {
  public: {
    distance_km: 495,
    distance_approx: true,
    consumption_kwh_100km: 16.1,
    average_speed_kmh: 88,
    starting_charge_percentage: 100,
    ending_charge_percentage: 65,
    climate_pct: null,
    outside_temp_c: 29,
    outside_temp_approx: true,
    drives: [
      { after_stops: 0, climate_pct: 80, outside_temp_c: 27, consumption_kwh_100km: 16 },
      { after_stops: 1, outside_temp_c: 31, outside_temp_approx: true },
    ],
    charging_stops: [{ name: 'Parada sin mostrar el lugar', arrival_percentage: 35, departure_percentage: 100, duration_minutes: 420 }],
    lines: [[[-34.8, -56.2], [-33.6, -56.9]]],
    start_hidden: true,
    end_hidden: true,
    hidden_stops: 1,
    has_gap: false,
  },
  own: {
    km: 1,
    areas: [{ lat: -34.9, lng: -56.18, r: 2.3 }],
    places: [
      { key: 'start', hidden: true, default: true, locked: false },
      { key: 'end', hidden: true, default: true, locked: false },
      { key: 'charge:0', hidden: true, default: true, locked: false, reason: 'no_station', at: T0 + 3 * H, stay_min: 420 },
    ],
    charges: [{ n: 0, started_at: T0 + 3 * H, ended_at: T0 + 10 * H, start_soc: 35, end_soc: 100, station_id: null, station_name: null, included: true, hidden: true, located: true }],
    drives_in: [0, 1],
  },
  fingerprint: 'f1',
}
const preview = (pub: Partial<PublishPreview['public']> = {}, own: Partial<PublishPreview['own']> = {}): PublishPreview => ({
  ...PREVIEW,
  public: { ...PREVIEW.public, ...pub },
  own: { ...PREVIEW.own, ...own },
})

function renderPage(model: string | null = 'E2+') {
  localStorage.setItem('vigo-prefs', JSON.stringify({ model }))
  return render(
    <UserPrefsProvider>
      <MemoryRouter initialEntries={['/mi-vigo/borradores/d1']}>
        <Routes>
          <Route path="/mi-vigo/borradores/:id" element={<TripPublishPage />} />
          <Route path="/viajes/nuevo" element={<p>formulario de viaje</p>} />
          <Route path="/mi-vigo/registros" element={<p>mi actividad</p>} />
        </Routes>
      </MemoryRouter>
    </UserPrefsProvider>
  )
}
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>('button', { name })
const lastChoice = () => mocks.previewTrip.mock.lastCall?.[1] as PublishChoice

beforeEach(() => {
  localStorage.clear()
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.fetchPublishDraft.mockResolvedValue(draft())
  mocks.previewTrip.mockResolvedValue(PREVIEW)
  mocks.publishTrip.mockResolvedValue({ tripId: 't1' })
  mocks.confirmDialog.mockResolvedValue(true)
  mocks.markDraft.mockResolvedValue(true)
})

describe('TripPublishPage', () => {
  it('a complete trip is published with one tap, exactly as previewed', async () => {
    renderPage()
    await screen.findByText('Tu viaje, listo para publicar')
    expect(screen.getByText('Salida, llegada y una parada escondidas.')).toBeTruthy()
    fireEvent.click(button('Publicar viaje'))
    expect(await screen.findByText('Viaje publicado')).toBeTruthy()
    const [id, choice, fields, print] = mocks.publishTrip.mock.calls[0] as [string, PublishChoice, Record<string, unknown>, string]
    expect([id, choice, print]).toEqual(['d1', { km: 1 }, 'f1'])
    expect(fields).toMatchObject({ origin: 'Montevideo', destination: 'Salto', trip_date: '2026-11-14', model: 'E2+', is_public: true })
    expect(mocks.confirmDialog).not.toHaveBeenCalled()
  })

  it('shows the figures of each drive, and never the ones it lacks', async () => {
    renderPage()
    expect(await screen.findByText('Montevideo → Parada sin mostrar el lugar')).toBeTruthy()
    expect(screen.getByText('Climatizador ≈ 80 % del tiempo · 27 °C afuera · ≈ 16 kWh/100 km')).toBeTruthy()
    expect(screen.getAllByText('≈ 31 °C afuera').length).toBeGreaterThan(0)
    expect(screen.queryByText('Del tiempo con climatizador')).toBeNull()
    expect(screen.getByText('≈ 29 °C')).toBeTruthy()
    expect(screen.getByText(/≈ redondeado/)).toBeTruthy()
  })

  it('no end of the trip is sent to a map service', async () => {
    renderPage()
    await screen.findByText('Tu viaje, listo para publicar')
    expect(mocks.geocodeCity).not.toHaveBeenCalled()
    expect(mocks.fetchRoute).not.toHaveBeenCalled()
  })

  it('waits for a town and the model when they are missing', async () => {
    mocks.fetchPublishDraft.mockResolvedValue(draft({ route: [] }))
    mocks.previewTrip.mockResolvedValue(preview({ lines: [] }, { places: [], areas: [] }))
    renderPage(null)
    await screen.findByText('Tu viaje, casi listo')
    expect(button('Publicar viaje').disabled).toBe(true)
    expect(screen.queryByText('Qué se esconde')).toBeNull()
    fireEvent.change(screen.getByLabelText('Origen'), { target: { value: 'Minas' } })
    fireEvent.change(screen.getByLabelText('Destino'), { target: { value: 'Rocha' } })
    expect(button('Publicar viaje').disabled).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: 'E2' }))
    expect(button('Publicar viaje').disabled).toBe(false)
    fireEvent.click(button('Publicar viaje'))
    await screen.findByText('Viaje publicado')
    expect(mocks.publishTrip.mock.calls[0][2]).toMatchObject({ origin: 'Minas', destination: 'Rocha', model: 'E2' })
    expect(mocks.confirmDialog).not.toHaveBeenCalled()
  })

  it('asks once when nothing is hidden, and a no publishes nothing', async () => {
    mocks.previewTrip.mockResolvedValue(preview({}, { areas: [], places: PREVIEW.own.places.map((p) => ({ ...p, hidden: false })) }))
    mocks.confirmDialog.mockResolvedValue(false)
    renderPage()
    expect(await screen.findByText(/No escondés nada/)).toBeTruthy()
    fireEvent.click(button('Publicar viaje'))
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalledTimes(1))
    expect(mocks.publishTrip).not.toHaveBeenCalled()
  })

  it('the choice: an end, the distance, without the route', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar qué se esconde' }))
    fireEvent.click(screen.getByRole('switch', { name: /Esconder la llegada/ }))
    await waitFor(() => expect(lastChoice()).toEqual({ km: 1, places: { end: 'show' } }))
    fireEvent.click(screen.getByRole('radio', { name: '5 km' }))
    await waitFor(() => expect(lastChoice().km).toBe(5))
    fireEvent.click(screen.getByRole('switch', { name: /Publicar sin el recorrido/ }))
    await waitFor(() => expect(lastChoice()).toEqual({ km: 5, places: { end: 'show' }, route: false }))
    expect(screen.queryByTestId('area')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Lo ves vos' }))
    expect(screen.getByTestId('area')).toBeTruthy()
  })

  it('a place hidden in another trip cannot be shown', async () => {
    mocks.previewTrip.mockResolvedValue(preview({}, { places: PREVIEW.own.places.map((p) => ({ ...p, locked: p.key === 'start' })) }))
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Cambiar qué se esconde' }))
    expect(screen.getByRole<HTMLInputElement>('switch', { name: /Esconder la salida/ }).disabled).toBe(true)
    expect(screen.getByText(/Ya lo escondiste en otro viaje/)).toBeTruthy()
  })

  it('takes out a drive and a charge', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: /Sacar el tramo .*192 km/ }))
    await waitFor(() => expect(lastChoice().drives_out).toEqual([0]))
    fireEvent.click(button(/Sacar la carga/))
    await waitFor(() => expect(lastChoice().stops_out).toEqual([0]))
  })

  it('a draft without drives offers no drive to take out', async () => {
    mocks.fetchPublishDraft.mockResolvedValue(draft({ real: false }))
    mocks.previewTrip.mockResolvedValue(preview({ drives: null }, { drives_in: [0] }))
    renderPage()
    await screen.findByText('Tu viaje, listo para publicar')
    expect(screen.queryByRole('button', { name: /Sacar el tramo/ })).toBeNull()
  })

  it('looks again when something changed meanwhile', async () => {
    mocks.publishTrip.mockResolvedValue({ code: 'changed', error: 'Algo cambió' })
    renderPage()
    await screen.findByText('Tu viaje, listo para publicar')
    const before = mocks.previewTrip.mock.calls.length
    fireEvent.click(button('Publicar viaje'))
    await waitFor(() => expect(mocks.previewTrip.mock.calls.length).toBe(before + 1))
    expect(screen.queryByText('Viaje publicado')).toBeNull()
  })

  it('changes a trip already published, keeping its words and its choice', async () => {
    mocks.fetchPublishDraft.mockResolvedValue(draft({ tripId: 't1', choice: { km: 2 } }))
    mocks.fetchTripFields.mockResolvedValue({ id: 't1', user_id: 'me', origin: 'Casa de campo', destination: 'Salto', trip_date: '2026-11-13', model: 'E2', rating: 4, notes: 'hola', is_public: false })
    renderPage()
    await screen.findByText('Cambiar lo que se ve')
    fireEvent.click(button('Guardar cambios'))
    await screen.findByText('Listo, tu viaje cambió')
    expect(mocks.publishTrip.mock.calls[0][1]).toEqual({ km: 2 })
    expect(mocks.publishTrip.mock.calls[0][2]).toMatchObject({ origin: 'Casa de campo', trip_date: '2026-11-13', model: 'E2', rating: 4, notes: 'hola', is_public: false })
  })

  it("does not offer to change another member's trip", async () => {
    mocks.fetchPublishDraft.mockResolvedValue(draft({ tripId: 't1' }))
    mocks.fetchTripFields.mockResolvedValue({ id: 't1', user_id: 'other', origin: 'A', destination: 'B', trip_date: '2026-11-13', model: 'E2', rating: null, notes: null, is_public: true })
    renderPage()
    expect(await screen.findByText(/lo publicó otra persona de tu familia/)).toBeTruthy()
    expect(button('Guardar cambios').disabled).toBe(true)
  })

  it('before the migration, the draft still fills the trip form', async () => {
    mocks.fetchPublishDraft.mockResolvedValue('unavailable')
    mocks.fetchDraftRow.mockResolvedValue(ROW)
    renderPage()
    const use = await screen.findByRole<HTMLButtonElement>('button', { name: 'Usar para registrar el viaje' })
    await waitFor(() => expect(use.disabled).toBe(false))
    fireEvent.click(use)
    expect(await screen.findByText('formulario de viaje')).toBeTruthy()
    expect(mocks.markDraft).toHaveBeenCalledWith('d1', 'used')
    expect(localStorage.getItem('vigo-trip-draft')).toContain('"distanceKm":"496"')
  })

  it('asks before replacing an unfinished trip in the form', async () => {
    mocks.fetchPublishDraft.mockResolvedValue('unavailable')
    mocks.fetchDraftRow.mockResolvedValue(ROW)
    mocks.confirmDialog.mockResolvedValue(false)
    localStorage.setItem('vigo-trip-draft', JSON.stringify({ version: 1, savedAt: new Date().toISOString(), state: { origin: 'x' } }))
    renderPage()
    const use = await screen.findByRole<HTMLButtonElement>('button', { name: 'Usar para registrar el viaje' })
    await waitFor(() => expect(use.disabled).toBe(false))
    fireEvent.click(use)
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalled())
    expect(mocks.markDraft).not.toHaveBeenCalled()
  })
})
