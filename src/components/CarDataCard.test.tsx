import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CarDataCard, { CarDataPrivacy } from './CarDataCard'
import { useMyCarData } from '../lib/useMyCarData'
import { HeadingLevel } from './UI'
import * as carData from '../lib/carData'

vi.mock('../lib/carData', async (orig) => {
  const real = await orig<typeof import('../lib/carData')>()
  return {
    ...real,
    fetchMyCarData: vi.fn(),
    fetchFaultCounts: vi.fn(() => Promise.resolve([{ source: 'tpms', code: 'tpms_fl', vehicles: 4 }])),
    setSharing: vi.fn(() => Promise.resolve(null)),
    deleteMyCarData: vi.fn(() => Promise.resolve(true)),
  }
})

// The page reads once (useMyCarData) and gives the state to the card and to «Privacidad», as the Datos page does.
function Both({ privacy = true }: { privacy?: boolean }) {
  const state = useMyCarData()
  return (
    <>
      <CarDataCard state={state} />
      {privacy && <CarDataPrivacy state={state} />}
    </>
  )
}

const empty = { sharing: null, odometer: [], battery: [], drives: [], faults: [] }

describe('CarDataCard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders nothing without car data', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue(empty)
    const { container } = render(<Both />)
    await waitFor(() => expect(carData.fetchMyCarData).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })

  it('headings: title h2 with its parts h3, or h3 with h4 when the page nests it under a section (F-12)', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue({
      ...empty,
      odometer: [
        { vehicle_id: 'v', day: '2026-11-01', odometer_km: 1000, anomaly: false },
        { vehicle_id: 'v', day: '2026-11-02', odometer_km: 1100, anomaly: false },
      ],
    })
    const { unmount } = render(<Both />)
    expect(await screen.findByRole('heading', { level: 2, name: /Datos del auto/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Kilómetros verificados' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Privacidad' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Eliminar mis datos' })).toBeTruthy()
    expect(screen.queryAllByRole('heading', { level: 4 })).toHaveLength(0)
    unmount()
    render(
      <HeadingLevel level={3}>
        <Both />
      </HeadingLevel>
    )
    expect(await screen.findByRole('heading', { level: 3, name: /Datos del auto/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 4, name: 'Kilómetros verificados' })).toBeTruthy()
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0)
  })

  it('shows verified km, warnings with the community count, and all switches off by default', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue({
      ...empty,
      odometer: [
        { vehicle_id: 'v', day: '2026-11-01', odometer_km: 1000, anomaly: false },
        { vehicle_id: 'v', day: '2026-11-02', odometer_km: 1100, anomaly: false },
      ],
      faults: [
        {
          id: 'f',
          vehicle_id: 'v',
          device_id: null,
          client_id: 'c',
          observed_at: '2026-11-02T10:00:00Z',
          source: 'tpms',
          code: 'tpms_fl',
          value: 1,
          odometer_km: 1100,
          received_at: '2026-11-02T10:00:00Z',
        },
      ],
    })
    render(<Both />)
    // the odometer itself is shown once, in «Tu Vigo»: this card says how far was verified (the 1.100 km left is a warning's)
    expect((await screen.findAllByText(/100 km/)).length).toBeGreaterThan(0)
    expect(screen.getByText('Presión neumático delantero izquierdo')).toBeTruthy()
    expect(await screen.findByText(/otros 4 dueños/)).toBeTruthy()
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(5)
    switches.forEach((s) => expect((s as HTMLInputElement).checked).toBe(false))
    expect(screen.getByText(/te saca de los rankings al instante, y de los promedios de consumo y de batería desde el próximo mes/)).toBeTruthy()
    fireEvent.click(switches[0])
    await waitFor(() => expect(carData.setSharing).toHaveBeenCalledWith('verified_km_public', true))
  })

  it('«Privacidad» is its own card: the statistics card has no switch and no delete button (W3a)', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue({
      ...empty,
      odometer: [
        { vehicle_id: 'v', day: '2026-11-01', odometer_km: 1000, anomaly: false },
        { vehicle_id: 'v', day: '2026-11-02', odometer_km: 1100, anomaly: false },
      ],
    })
    const { container } = render(<Both />)
    const privacy = await screen.findByRole('heading', { name: 'Privacidad' })
    const cards = container.children.length
    expect(cards).toBe(2)
    const [stats, priv] = Array.from(container.children)
    expect(stats.querySelectorAll('[role="switch"]')).toHaveLength(0)
    expect(stats.textContent).not.toMatch(/Eliminar/)
    expect(priv.contains(privacy)).toBe(true)
    expect(priv.querySelectorAll('[role="switch"]')).toHaveLength(5)
    expect(priv.textContent).toMatch(/Eliminar mis datos/)
  })

  it('deleting asks first and then deletes only that kind', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue({
      ...empty,
      odometer: [{ vehicle_id: 'v', day: '2026-11-01', odometer_km: 1000, anomaly: false }],
    })
    const dialog = await import('../lib/confirmDialog')
    const ask = vi.spyOn(dialog, 'confirmDialog').mockResolvedValue(true)
    render(<Both />)
    fireEvent.click(await screen.findByRole('button', { name: 'Odómetro' }))
    await waitFor(() => expect(carData.deleteMyCarData).toHaveBeenCalledWith('odometer'))
    expect(ask).toHaveBeenCalledTimes(1)
    ask.mockRestore()
  })

  it('shows neither card without data', async () => {
    vi.mocked(carData.fetchMyCarData).mockResolvedValue(empty)
    const { container } = render(<Both />)
    await waitFor(() => expect(carData.fetchMyCarData).toHaveBeenCalled())
    expect(container.innerHTML).toBe('')
  })
})
