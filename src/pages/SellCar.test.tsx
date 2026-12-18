// specs/selling-a-car.md R3 test plan: the three steps of «Vender o entregar el auto», the buyer's card and the guide.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'

const mocks = vi.hoisted(() => ({
  releaseMyCar: vi.fn(),
  shareUsedCarGuide: vi.fn(),
  fetchMyCarRole: vi.fn(),
  fetchCarDevices: vi.fn(),
  confirmDialog: vi.fn(),
}))
vi.mock('../lib/carRelease', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRelease')>()),
  releaseMyCar: mocks.releaseMyCar,
  shareUsedCarGuide: mocks.shareUsedCarGuide,
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))

import SellCarPage from './SellCarPage'
import SellCarReviewPage from './SellCarReviewPage'
import SellCarDonePage from './SellCarDonePage'
import UsedCarGuidePage from './UsedCarGuidePage'
import UsedCarCard from '../components/UsedCarCard'

function Where() {
  const loc = useLocation()
  return <p>at {loc.pathname + loc.search}</p>
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mi-vigo/vender" element={<SellCarPage />} />
        <Route path="/mi-vigo/vender/antes" element={<SellCarReviewPage />} />
        <Route path="/mi-vigo/vender/listo" element={<SellCarDonePage />} />
        <Route path="/aprender/auto-usado" element={<UsedCarGuidePage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  )
}

const device = (revoked: string | null) => ({ id: 'd1', name: 'Vigo', revoked_at: revoked, created_at: '2026-12-01T10:00:00Z', last_seen_at: null })

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.fetchMyCarRole.mockResolvedValue('owner')
  mocks.fetchCarDevices.mockResolvedValue({ devices: [device(null)], error: null })
  mocks.confirmDialog.mockResolvedValue(true)
  mocks.releaseMyCar.mockResolvedValue({ ok: true, screens: 1, dataDeleted: false })
})

describe('Vender o entregar el auto', () => {
  it('step 1 asks how the handover goes and carries the answer to step 2', async () => {
    renderAt('/mi-vigo/vender')
    expect(screen.getByRole('heading', { level: 1, name: 'Vender o entregar el auto' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Pantalla y mejoras/ }).getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /Estoy con quien lo compra/ }).checked).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /Ya no tengo el auto/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Seguir' }))
    expect(await screen.findByRole('heading', { name: 'Antes de liberarlo' })).toBeTruthy()
  })

  it('step 2 says what goes and what stays, with the data option unticked', async () => {
    renderAt('/mi-vigo/vender/antes')
    for (const t of ['Pantalla', 'Ubicación', 'Instalador', 'Tu historial', 'Tus claves de privacidad', 'Tu familia']) expect(screen.getByText(t)).toBeTruthy()
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: /Borrar también los datos que mandó este auto/ })
    expect(box.checked).toBe(false)
    expect(screen.getByText(/Si el auto está en modo invitado, apagalo antes/)).toBeTruthy()
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Liberar el auto' }).disabled).toBe(false))
  })

  it('releases only after the confirmation, keeping the data, and goes to the last step', async () => {
    renderAt('/mi-vigo/vender/antes?entrega=sin')
    const button = await screen.findByRole('button', { name: 'Liberar el auto' })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    mocks.confirmDialog.mockResolvedValueOnce(false)
    fireEvent.click(button)
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalledTimes(1))
    expect(mocks.releaseMyCar).not.toHaveBeenCalled()
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(/Tu historial queda en tu cuenta/)
    expect(mocks.confirmDialog.mock.calls[0][1]).toMatchObject({ confirmLabel: 'Liberar el auto', danger: true })
    fireEvent.click(button)
    await waitFor(() => expect(mocks.releaseMyCar).toHaveBeenCalledWith(false))
    expect(await screen.findByRole('heading', { name: 'El auto quedó libre' })).toBeTruthy()
    expect(screen.getByText('Si todavía podés, en el auto')).toBeTruthy()
  })

  it('deletes the data only when ticked, and says so in the confirmation', async () => {
    renderAt('/mi-vigo/vender/antes')
    const button = await screen.findByRole('button', { name: 'Liberar el auto' })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole('checkbox', { name: /Borrar también/ }))
    fireEvent.click(button)
    await waitFor(() => expect(mocks.releaseMyCar).toHaveBeenCalledWith(true))
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(/también los datos que mandó el auto/)
  })

  it('shows the server\'s refusal in words and stays', async () => {
    mocks.releaseMyCar.mockResolvedValue({ ok: false, reason: 'not_ready', message: 'Liberar el auto todavía no está disponible. Probá más tarde.' })
    renderAt('/mi-vigo/vender/antes')
    const button = await screen.findByRole('button', { name: 'Liberar el auto' })
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(button)
    expect(await screen.findByText(/todavía no está disponible/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Antes de liberarlo' })).toBeTruthy()
  })

  it('a member who may only view is told so and gets no button', async () => {
    mocks.fetchMyCarRole.mockResolvedValue('view')
    renderAt('/mi-vigo/vender/antes')
    expect(await screen.findByText(/Tu permiso en esta familia es solo ver/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Liberar el auto' })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('says when the screen is already disconnected, and still offers what is left', async () => {
    mocks.fetchCarDevices.mockResolvedValue({ devices: [device('2026-12-10T10:00:00Z')], error: null })
    renderAt('/mi-vigo/vender/antes')
    expect(await screen.findByText(/La pantalla ya está desconectada/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Liberar el auto' })).toBeTruthy()
  })

  it('step 3: the seller ticks the car-side steps, and shares the guide', async () => {
    mocks.shareUsedCarGuide.mockResolvedValue('copied')
    renderAt('/mi-vigo/vender/listo?entrega=con')
    expect(screen.getByText('Antes de entregarlo, en el auto')).toBeTruthy()
    expect(screen.getByText('Las marcás vos: el sitio no puede ver el auto.')).toBeTruthy()
    const boxes = screen.getAllByRole<HTMLInputElement>('checkbox')
    expect(boxes).toHaveLength(5)
    expect(boxes.every((b) => !b.checked)).toBe(true)
    fireEvent.click(boxes[1])
    expect(boxes[1].checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Compartir la guía' }))
    expect(await screen.findByText(/Copiamos el enlace de la guía/)).toBeTruthy()
  })
})

describe('the buyer', () => {
  it('the card after a connection lists the buyer\'s steps and links Controles and the guide', () => {
    render(
      <MemoryRouter>
        <UsedCarCard />
      </MemoryRouter>
    )
    expect(screen.getByRole('heading', { name: 'Si el auto ya tuvo dueño' })).toBeTruthy()
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    expect(screen.getByRole('link', { name: 'Ir a Controles' }).getAttribute('href')).toBe('/mi-vigo/controles')
    expect(screen.getByRole('link', { name: /Compré un Vigo usado/ }).getAttribute('href')).toBe('/aprender/auto-usado')
  })

  it('the guide is public and says nothing about who had the car', () => {
    renderAt('/aprender/auto-usado')
    expect(screen.getByRole('heading', { level: 1, name: 'Compré un Vigo usado' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Conectar la pantalla' }).getAttribute('href')).toBe('/mi-vigo/vincular')
    expect(screen.getByRole('link', { name: 'Controles' }).getAttribute('href')).toBe('/mi-vigo/controles')
    expect(document.body.textContent).not.toMatch(/vehículo/i)
  })
})
