// specs/car-remote-e3.md R6: the "Control remoto" buttons (inside "Tu auto ahora" since owner decision 2026-11-24 #2).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import type { CarOrder, CarStatus } from '../types'
import { noCar, oneCar } from '../test/carLinkFixtures'

const mocks = vi.hoisted(() => ({
  fetchCarOrders: vi.fn(),
  fetchCarDevices: vi.fn(),
  fetchCarStatus: vi.fn(),
  createCarOrder: vi.fn(),
  cancelCarOrder: vi.fn(),
  fetchMyCarRole: vi.fn(),
}))

vi.mock('../lib/carRemote', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRemote')>()),
  fetchCarOrders: mocks.fetchCarOrders,
  createCarOrder: mocks.createCarOrder,
  cancelCarOrder: mocks.cancelCarOrder,
}))

// The car, its status and the caller's role come from the shared car link (CarLinkContext), whose store reads these.
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: mocks.fetchCarStatus,
}))

vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))

// «Quitar el PIN» is behind its own build flag (specs/car-clear-pin.md R3); the tests switch it.
const pinFlag = vi.hoisted(() => ({ on: false }))
vi.mock('../lib/carClearPinFlag', () => ({
  get CAR_CLEAR_PIN_ENABLED() {
    return pinFlag.on
  },
}))

import CarRemoteCard from './CarRemoteCard'

// The site's confirm dialog (lib/confirmDialog) is answered through the window.confirm spy below.
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: (m: string) => Promise.resolve(window.confirm(m)) }))

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()

interface Fixture {
  hasCar: boolean
  lastSeenAt: string | null
  status: CarStatus | null
  orders: CarOrder[]
  names: Record<string, string>
}

function data(over: Partial<Fixture> = {}): Fixture {
  return {
    hasCar: true,
    lastSeenAt: iso(5_000),
    status: {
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
    },
    orders: [
      {
        id: 'o1',
        kind: 'windows_close_all',
        args: {},
        state: 'queued',
        created_by: 'u1',
        created_at: iso(10_000),
        expires_at: new Date(Date.now() + 100_000).toISOString(),
        taken_at: null,
        finished_at: null,
        result_code: null,
        result_text: null,
      },
      {
        id: 'o2',
        kind: 'ventilate',
        args: {},
        state: 'failed',
        created_by: 'u2',
        created_at: iso(600_000),
        expires_at: iso(480_000),
        taken_at: iso(590_000),
        finished_at: iso(589_000),
        result_code: 'remote_off',
        result_text: 'Comandos remotos apagados.',
      },
    ],
    names: { u1: 'Ana', u2: 'Juan' },
    ...over,
  }
}

// Answers of the three reads behind the card: orders (its own), devices and status (the shared car link). null = every read fails.
function given(d: Fixture | null) {
  mocks.fetchCarOrders.mockResolvedValue(d && { orders: d.orders, names: d.names })
  mocks.fetchCarDevices.mockResolvedValue(d?.hasCar ? oneCar(d.lastSeenAt) : noCar())
  mocks.fetchCarStatus.mockResolvedValue(d?.status ?? null)
}

describe('CarRemoteCard', () => {
  beforeEach(() => {
    mocks.fetchCarOrders.mockReset()
    mocks.fetchCarDevices.mockReset()
    mocks.fetchCarStatus.mockReset()
    mocks.createCarOrder.mockReset().mockResolvedValue({ error: null })
    mocks.cancelCarOrder.mockReset().mockResolvedValue({ error: null })
    mocks.fetchMyCarRole.mockReset().mockResolvedValue(null)
    pinFlag.on = false
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders nothing when the fetch fails (migration not applied) or there is no linked car', async () => {
    given(null)
    const { container, unmount } = render(<CarRemoteCard />)
    await waitFor(() => expect(mocks.fetchCarOrders).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
    unmount()
    given(data({ hasCar: false }))
    const second = render(<CarRemoteCard />)
    await waitFor(() => expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(2))
    expect(second.container.innerHTML).toBe('')
  })

  it('shows the buttons and the orders, but not the status or connection ("Tu auto ahora" shows them)', async () => {
    given(data())
    render(<CarRemoteCard />)
    expect(await screen.findByRole('region', { name: 'Control remoto' })).toBeTruthy()
    // buttons only: no card title of its own, it lives inside "Tu auto ahora" (owner decision 2026-11-24 #2)
    expect(screen.queryByText('Control remoto')).toBeNull()
    expect(screen.queryByRole('heading', { name: /Control remoto/ })).toBeNull()
    // online/offline moved to "Tu auto ahora" (owner decision 2026-11-24 #2)
    expect(screen.queryByText('En línea')).toBeNull()
    expect(screen.getByText(/si no la recibe en 2 minutos, se cancela\. Un destino lo espera hasta 15 minutos\./)).toBeTruthy()
    // owner at the car 2026-11-22: no repeated battery / range / cable / time to full
    expect(screen.queryByText('64 %')).toBeNull()
    expect(screen.queryByText('212 km')).toBeNull()
    expect(screen.queryByText('Cargando')).toBeNull()
    expect(screen.queryByText(/Carga completa en/)).toBeNull()
    expect(screen.queryByText('Batería')).toBeNull()
    // the status still drives the controls
    expect(screen.getByRole('button', { name: 'Detener la carga' })).toBeTruthy()
    expect(screen.getByText('Cerrar todas las ventanas', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText(/En cola/)).toBeTruthy()
    expect(screen.getByText(/Falló: los comandos remotos están apagados en Copiloto/)).toBeTruthy()
    expect(screen.getByText('Comandos remotos apagados.')).toBeTruthy()
    expect(screen.getByText(/Juan · hace 10 min/)).toBeTruthy()
    // only the queued order can be canceled
    expect(screen.getAllByRole('button', { name: 'Cancelar' })).toHaveLength(1)
  })

  it('a taken order shows "Recibida", then "Sin respuesta del auto" after 60 s; never cancellable', async () => {
    const taken = { ...data().orders[0], id: 'o3', state: 'taken', taken_at: iso(10_000) }
    const stale = { ...taken, id: 'o4', kind: 'windows_open_all', taken_at: iso(61_000) }
    given(data({ orders: [taken, stale] }))
    render(<CarRemoteCard />)
    expect(await screen.findByText(/^Recibida/)).toBeTruthy()
    expect(screen.getByText(/^Sin respuesta del auto: La recibió pero no avisó si la hizo/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull()
  })

  it('offline: no connection line here, no stop button when not charging', async () => {
    given(
      data({
        lastSeenAt: iso(2 * 3600_000),
        status: { ...data().status!, event: 'charge_end', charging: false, received_at: iso(2 * 3600_000) },
        orders: [],
      })
    )
    render(<CarRemoteCard />)
    expect(await screen.findByRole('region', { name: 'Control remoto' })).toBeTruthy()
    expect(screen.queryByText(/Sin conexión/)).toBeNull()
    expect(screen.queryByText(/Carga completa en/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Detener la carga' })).toBeNull()
    expect(screen.queryByText('Ver últimas órdenes')).toBeNull()
  })

  it('"Ventilar" is hidden while ventilar is off on the car (owner option B)', async () => {
    given(data())
    render(<CarRemoteCard />)
    await screen.findByRole('button', { name: 'Abrir todas las ventanas' })
    expect(screen.queryByRole('button', { name: 'Ventilar' })).toBeNull()
  })

  it('"Abrir" asks for one confirmation; "Cerrar" does not', async () => {
    given(data())
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<CarRemoteCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir todas las ventanas' }))
    expect(confirmSpy).toHaveBeenCalledWith('¿Abrir las 4 ventanas?')
    expect(mocks.createCarOrder).not.toHaveBeenCalled()
    confirmSpy.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Abrir todas las ventanas' }))
    await waitFor(() => expect(mocks.createCarOrder).toHaveBeenCalledWith('windows_open_all', undefined))
    confirmSpy.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar todas las ventanas' }))
    await waitFor(() => expect(mocks.createCarOrder).toHaveBeenCalledWith('windows_close_all', undefined))
    expect(confirmSpy).not.toHaveBeenCalled()
  })

  it('charge limit stepper starts at the car limit, moves by 5 within 60-100, and applies', async () => {
    given(data())
    render(<CarRemoteCard />)
    expect(await screen.findByText('90 %', { selector: 'span' })).toBeTruthy()
    const up = screen.getByRole('button', { name: 'Subir el límite' })
    fireEvent.click(up)
    expect(screen.getByText('95 %', { selector: 'span' })).toBeTruthy()
    fireEvent.click(up)
    expect((up as HTMLButtonElement).disabled).toBe(true)
    const down = screen.getByRole('button', { name: 'Bajar el límite' })
    for (let i = 0; i < 10; i++) fireEvent.click(down)
    expect(screen.getByText('60 %', { selector: 'span' })).toBeTruthy()
    expect((down as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))
    await waitFor(() => expect(mocks.createCarOrder).toHaveBeenCalledWith('charge_limit', 60))
  })

  it('shows a refusal and cancels a queued order', async () => {
    given(data())
    mocks.createCarOrder.mockResolvedValue({ error: 'Mandaste muchas órdenes seguidas.' })
    render(<CarRemoteCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Cerrar todas las ventanas' }))
    expect(await screen.findByText('Mandaste muchas órdenes seguidas.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(mocks.cancelCarOrder).toHaveBeenCalledWith('o1'))
  })

  // Issue #48: the orders are re-read every 3 s (with the shared status) only while one is on its way to the car; every 30 s otherwise.
  it('polls every 3 s while an order is on its way, and stops when the page is hidden', async () => {
    vi.useFakeTimers()
    given(data()) // o1 is queued
    let visibility: DocumentVisibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    const { unmount } = render(<CarRemoteCard />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(1)
    const statusReadsAtStart = mocks.fetchCarStatus.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(3)
    // the shared status follows the order at the same pace (the stop-charging button, the online dot)
    expect(mocks.fetchCarStatus.mock.calls.length).toBeGreaterThanOrEqual(statusReadsAtStart + 2)
    visibility = 'hidden'
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(3)
    visibility = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(4)
    unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(4)
  })

  it('#290: a destination still waiting after 2 minutes is followed every 10 s, says so, and can be canceled', async () => {
    vi.useFakeTimers()
    const destination: CarOrder = {
      ...data().orders[0],
      kind: 'navigate',
      args: { lat: -34.9, lon: -56.1, label: 'Plaza Independencia' },
      created_at: iso(180_000),
      expires_at: iso(180_000 - 15 * 60_000),
    }
    given(data({ orders: [destination] }))
    const { unmount } = render(<CarRemoteCard />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByText('En cola: Esperando que el auto la reciba (hasta 15 minutos)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('with no order on its way it re-reads the orders only every 30 s', async () => {
    vi.useFakeTimers()
    const done = { ...data().orders[0], state: 'done', finished_at: iso(1000) }
    given(data({ orders: [done] }))
    const { unmount } = render(<CarRemoteCard />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(29_000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('sending an order goes back to the 3 s pace at once (no waiting for the 30 s tick)', async () => {
    vi.useFakeTimers()
    const done = { ...data().orders[0], state: 'done', finished_at: iso(1000) }
    given(data({ orders: [done] }))
    render(<CarRemoteCard />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(1)
    mocks.createCarOrder.mockResolvedValue({ error: null })
    given(data()) // the new order is queued
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar todas las ventanas' }))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(2)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })
    expect(mocks.fetchCarOrders).toHaveBeenCalledTimes(3)
  })

  it('E2: a view-only member sees the orders but no buttons and no cancel', async () => {
    mocks.fetchMyCarRole.mockResolvedValue('view')
    given(data())
    render(<CarRemoteCard />)
    expect(await screen.findByText(/Tu permiso en esta familia es solo ver/)).toBeTruthy()
    expect(screen.queryByText('Abrir todas las ventanas')).toBeNull()
    expect(screen.queryByText('Aplicar')).toBeNull()
    expect(screen.queryByText('Cancelar')).toBeNull()
    // owner decision 2026-11-24 #6: the list is folded under "Ver últimas órdenes"
    expect(screen.getByText('Ver últimas órdenes').closest('details')!.open).toBe(false)
  })

  it('E2: control and owner keep the buttons', async () => {
    mocks.fetchMyCarRole.mockResolvedValue('control')
    given(data())
    render(<CarRemoteCard />)
    expect(await screen.findByText('Abrir todas las ventanas')).toBeTruthy()
    expect(screen.queryByText(/solo ver/)).toBeNull()
  })

  // specs/car-clear-pin.md R3 (#220): «Quitar el PIN», control members only, with a confirmation; the car is the judge.
  describe('«Quitar el PIN»', () => {
    it('is hidden while the build flag is off', async () => {
      given(data())
      render(<CarRemoteCard />)
      await screen.findByRole('button', { name: 'Cerrar todas las ventanas' })
      expect(screen.queryByRole('button', { name: 'Quitar el PIN' })).toBeNull()
    })

    it('asks for a confirmation that says the car decides, then sends clear_pin', async () => {
      pinFlag.on = true
      mocks.fetchMyCarRole.mockResolvedValue('control')
      given(data())
      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
      render(<CarRemoteCard />)
      fireEvent.click(await screen.findByRole('button', { name: 'Quitar el PIN' }))
      await waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(1))
      expect(confirmSpy.mock.calls[0][0]).toMatch(/antes de conectarlo a tu familia/)
      expect(mocks.createCarOrder).not.toHaveBeenCalled()
      confirmSpy.mockReturnValue(true)
      fireEvent.click(screen.getByRole('button', { name: 'Quitar el PIN' }))
      await waitFor(() => expect(mocks.createCarOrder).toHaveBeenCalledWith('clear_pin', undefined))
    })

    it('is not offered to a view-only member', async () => {
      pinFlag.on = true
      mocks.fetchMyCarRole.mockResolvedValue('view')
      given(data())
      render(<CarRemoteCard />)
      await screen.findByText(/Tu permiso en esta familia es solo ver/)
      expect(screen.queryByRole('button', { name: 'Quitar el PIN' })).toBeNull()
    })

    it('shows the car refusal in words in the order list', async () => {
      const refused: CarOrder = {
        ...data().orders[1],
        id: 'o3',
        kind: 'clear_pin',
        result_code: 'pin_current',
        result_text: null,
      }
      given(data({ orders: [refused] }))
      render(<CarRemoteCard />)
      expect(await screen.findByText('Quitar el PIN', { selector: 'span' })).toBeTruthy()
      expect(
        screen.getByText(/Falló: el PIN se eligió después de conectar el auto a tu familia/)
      ).toBeTruthy()
    })
  })
})
