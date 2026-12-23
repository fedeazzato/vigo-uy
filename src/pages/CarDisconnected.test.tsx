// specs/car-disconnected-notice.md test plan: the notice's page, «No fui yo» and telling the team.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import type { CarDevice } from '../types'

const mocks = vi.hoisted(() => ({ fetchCarDevices: vi.fn(), fetchCarLocation: vi.fn(), rpc: vi.fn() }))
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/carLocation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLocation')>()),
  fetchCarLocation: mocks.fetchCarLocation,
}))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../components/CarLocationMap', () => ({ default: () => <div>mapa</div> }))

import CarDisconnectedPage from './CarDisconnectedPage'
import CarNotMePage from './CarNotMePage'
import { findDisconnect } from '../lib/carDisconnect'

// 10:40 in the viewer's time zone, whatever it is
const AT = new Date(2026, 11, 14, 10, 40).toISOString()
const device = (over: Partial<CarDevice> = {}): CarDevice => ({
  id: 'd1',
  vehicle_id: 'v',
  name: 'Vigo',
  app_version: null,
  created_by: 'u',
  created_at: '2026-12-01T10:00:00Z',
  last_seen_at: null,
  revoked_at: AT,
  revoked_by: null,
  ...over,
})
const CONNECTED = device({ id: 'd2', revoked_at: null })
const LAST = { kind: 'parked', lat: 10, lon: 10, accM: 12, observedAt: new Date(2026, 11, 14, 10, 39).toISOString() }

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mi-vigo/desconexion" element={<CarDisconnectedPage />} />
        <Route path="/mi-vigo/desconexion/no-fui-yo" element={<CarNotMePage />} />
      </Routes>
    </MemoryRouter>
  )
}
const NOT_ME = '/mi-vigo/desconexion/no-fui-yo?pantalla=d1'

beforeEach(() => {
  mocks.fetchCarDevices.mockReset().mockResolvedValue({ devices: [device()], error: null })
  mocks.fetchCarLocation.mockReset().mockResolvedValue({ allowed: true, mode: 'last', last: LAST, spots: [] })
  mocks.rpc.mockReset().mockResolvedValue({ data: { ok: true, already: false }, error: null })
})

describe('Tu auto se desconectó', () => {
  it('says which screen, when and what it means, with the two ways on', async () => {
    open('/mi-vigo/desconexion?pantalla=d1')
    expect(await screen.findByText(/La pantalla «Vigo» se desconectó/)).toBeTruthy()
    expect(document.body.textContent).toContain('desde el propio auto el lunes 14 de diciembre a las 10:40.')
    expect(screen.getByRole('link', { name: 'Lo vendí o lo entregué' }).getAttribute('href')).toBe('/mi-vigo/vender/antes?entrega=sin')
    expect(screen.getByRole('link', { name: 'No fui yo' }).getAttribute('href')).toBe(NOT_ME)
    expect(screen.getByRole('link', { name: 'Notificaciones' }).getAttribute('href')).toBe('/notificaciones')
  })

  it('with a screen connected again, never offers to release it', async () => {
    mocks.fetchCarDevices.mockResolvedValue({ devices: [CONNECTED, device()], error: null })
    open('/mi-vigo/desconexion?pantalla=d1')
    expect(await screen.findByText(/Tu Vigo tiene una pantalla conectada/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Lo vendí o lo entregué' })).toBeNull()
    expect(screen.getByRole('link', { name: 'No fui yo' })).toBeTruthy()
  })

  it.each(['/mi-vigo/desconexion?pantalla=otra', '/mi-vigo/desconexion', '/mi-vigo/desconexion/no-fui-yo?pantalla=otra'])(
    'offers nothing for a screen that is not of the family (%s)',
    async (path) => {
      open(path)
      expect(await screen.findByText(/una pantalla que ya no está en tu familia/)).toBeTruthy()
      expect(screen.queryByRole('button')).toBeNull()
      expect(screen.queryByRole('link', { name: /Lo vendí|No fui yo/ })).toBeNull()
    }
  )

  it('shows a failed read as an error, not as a missing screen', async () => {
    mocks.fetchCarDevices.mockResolvedValue({ devices: [], error: 'Sin conexión.' })
    open('/mi-vigo/desconexion?pantalla=d1')
    expect(await screen.findByText('Sin conexión.')).toBeTruthy()
    expect(screen.queryByText(/ya no está en tu familia/)).toBeNull()
  })

  it('a screen disconnected on the site, or still connected, is not this notice', () => {
    expect(findDisconnect([device({ revoked_by: 'u' })], 'd1').kind).toBe('missing')
    expect(findDisconnect([CONNECTED], 'd2').kind).toBe('missing')
  })
})

describe('No fui yo', () => {
  it('says what the site cannot do and shows the last location the car sent', async () => {
    open(NOT_ME)
    expect(await screen.findByText(/WikiVigo no puede ubicar, bloquear ni apagar el auto/)).toBeTruthy()
    expect(await screen.findByText('mapa')).toBeTruthy()
    expect(screen.getByText(/Última ubicación que mandó: lunes 14 de diciembre a las 10:39/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Conectar la pantalla' }).getAttribute('href')).toBe('/mi-vigo/vincular')
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('shows no location to a member who may only view, nor when there is none', async () => {
    mocks.fetchCarLocation.mockResolvedValue({ allowed: false })
    open(NOT_ME)
    await waitFor(() => expect(mocks.fetchCarLocation).toHaveBeenCalled())
    expect(await screen.findByText(/Hacé la denuncia policial/)).toBeTruthy()
    expect(screen.queryByText('mapa')).toBeNull()
    expect(screen.queryByText(/Última ubicación/)).toBeNull()
  })

  it('does not show the location of a screen connected afterwards', async () => {
    mocks.fetchCarDevices.mockResolvedValue({ devices: [CONNECTED, device()], error: null })
    open(NOT_ME)
    expect(await screen.findByText(/Hacé la denuncia policial/)).toBeTruthy()
    expect(mocks.fetchCarLocation).not.toHaveBeenCalled()
  })

  it('tells the team once the person asks, and says so', async () => {
    open(NOT_ME)
    fireEvent.click(await screen.findByRole('button', { name: 'Avisarle al equipo de WikiVigo' }))
    expect(await screen.findByText('Listo, el equipo de WikiVigo ya está avisado.')).toBeTruthy()
    expect(mocks.rpc).toHaveBeenCalledWith('report_car_disconnect', { p_device_id: 'd1' })
    expect(screen.queryByRole('button', { name: /Avisarle/ })).toBeNull()
  })

  it.each([
    [{ data: { ok: false, reason: 'not_found' }, error: null }, /Ya no se puede avisar/],
    [{ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }, /todavía no está disponible/],
    [{ data: 'x', error: null }, /No se pudo avisar/],
  ])('shows a failure in words and keeps the button', async (answer, text) => {
    mocks.rpc.mockResolvedValue(answer)
    open(NOT_ME)
    fireEvent.click(await screen.findByRole('button', { name: 'Avisarle al equipo de WikiVigo' }))
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Avisarle al equipo de WikiVigo' })).toBeTruthy()
  })
})
