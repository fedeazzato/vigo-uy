import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { HashRouter, MemoryRouter, Route, Routes } from 'react-router'

const mocks = vi.hoisted(() => ({
  claimCarPairing: vi.fn(),
  fetchMyVehicleMemberNames: vi.fn(),
}))

// A non-null client so the page is usable; the data calls are mocked below.
vi.mock('../lib/supabaseClient', () => ({ supabase: {} }))

vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  claimCarPairing: mocks.claimCarPairing,
  fetchMyVehicleMemberNames: mocks.fetchMyVehicleMemberNames,
}))

// The Bóveda checklist has its own tests (VaultChecklist.test.tsx).
vi.mock('../components/VaultChecklist', () => ({ default: () => <div>Checklist de la Bóveda</div> }))

import LinkCarPage from './LinkCarPage'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mi-vigo/vincular" element={<LinkCarPage />} />
      </Routes>
    </MemoryRouter>
  )
}

const codeInput = () => screen.getByLabelText<HTMLInputElement>('Código')
const submit = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Conectar la pantalla' })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.fetchMyVehicleMemberNames.mockResolvedValue(['Ana', 'Juan'])
})

describe('LinkCarPage', () => {
  it('prefills the code from ?c= (normalized)', async () => {
    renderAt('/mi-vigo/vincular?c=k7q-2m9')
    expect(codeInput().value).toBe('K7Q2M9')
    expect(submit().disabled).toBe(false)
    await screen.findByText('Ana, Juan')
  })

  it('reads ?c= through a real HashRouter (the QR link shape)', () => {
    window.location.hash = '#/mi-vigo/vincular?c=k7q2m9'
    render(
      <HashRouter>
        <Routes>
          <Route path="/mi-vigo/vincular" element={<LinkCarPage />} />
        </Routes>
      </HashRouter>
    )
    expect(codeInput().value).toBe('K7Q2M9')
    window.location.hash = ''
  })

  it('keeps the button disabled for an incomplete or lookalike code and explains why', () => {
    renderAt('/mi-vigo/vincular')
    expect(submit().disabled).toBe(true)
    fireEvent.change(codeInput(), { target: { value: 'k7q2m0' } })
    expect(codeInput().value).toBe('K7Q2M0')
    expect(submit().disabled).toBe(true)
    expect(screen.getByText(/no usa las letras I, L ni O/)).toBeTruthy()
  })

  it('accepts a pasted link in the field', () => {
    renderAt('/mi-vigo/vincular')
    fireEvent.change(codeInput(), {
      target: { value: 'https://fedeazzato.github.io/vigo-uy/#/mi-vigo/vincular?c=K7Q2M9' },
    })
    expect(codeInput().value).toBe('K7Q2M9')
  })

  it('claims and shows the confirmation', async () => {
    mocks.claimCarPairing.mockResolvedValue({ device: { deviceId: 'dev-1', name: 'Mi Vigo', replaced: 0 }, error: null })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.change(screen.getByLabelText('Nombre del auto (opcional)'), { target: { value: 'Mi Vigo' } })
    fireEvent.click(submit())
    await screen.findByText(/quedó conectado a tu Vigo/)
    expect(mocks.claimCarPairing).toHaveBeenCalledWith('K7Q2M9', 'Mi Vigo', undefined)
    // the list of screens is on «Pantalla y mejoras»
    expect(screen.getByRole('link', { name: 'Ver pantallas conectadas' }).getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.queryByText(/Reemplazó/)).toBeNull()
    expect(screen.getByText('Checklist de la Bóveda')).toBeTruthy() // vault-onboarding.md Phase B
  })

  it('says in one line when the claim replaced the same car\'s old screens (#196)', async () => {
    mocks.claimCarPairing.mockResolvedValue({ device: { deviceId: 'dev-1', name: 'Vigo', replaced: 1 }, error: null })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.click(submit())
    await screen.findByText(/Reemplazó a la pantalla anterior de este auto, que quedó desconectada\./)
  })

  it('says how many when it replaced more than one', async () => {
    mocks.claimCarPairing.mockResolvedValue({ device: { deviceId: 'dev-2', name: 'Vigo', replaced: 3 }, error: null })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.click(submit())
    await screen.findByText(/Reemplazó a las 3 pantallas anteriores de este auto, que quedaron desconectadas\./)
  })

  it('links the cap error to the list of screens (#196), and only that error', async () => {
    mocks.claimCarPairing.mockResolvedValue({
      device: null,
      error: 'Tu Vigo ya tiene 3 pantallas conectadas. Desconectá una antes de conectar otra.',
      capReached: true,
    })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.click(submit())
    const link = await screen.findByRole('link', { name: 'Ver pantallas conectadas' })
    expect(link.getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByText(/Tu Vigo ya tiene 3 pantallas conectadas/)).toBeTruthy()
    // editing the code clears the error and its link
    fireEvent.change(codeInput(), { target: { value: 'K7Q2M8' } })
    expect(screen.queryByRole('link', { name: 'Ver pantallas conectadas' })).toBeNull()
  })

  it('several cars and a screen that does not say which: asks, and claims the same code with the chosen car', async () => {
    mocks.claimCarPairing.mockResolvedValueOnce({
      device: null,
      error: null,
      chooseCar: [
        { id: 'car-1', label: 'Vigo 1', screens: ['Pantalla de Ana'] },
        { id: 'car-2', label: 'Vigo 2', screens: [] },
      ],
    })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.click(submit())
    const second = await screen.findByRole('radio', { name: /Vigo 2.*Sin pantalla conectada/ })
    expect(screen.getByRole('radio', { name: /Vigo 1.*Pantalla de Ana/ })).toBeTruthy()
    expect(submit().disabled).toBe(true) // nothing chosen for them
    mocks.claimCarPairing.mockResolvedValueOnce({ device: { deviceId: 'd', name: 'Vigo', replaced: 0 }, error: null })
    fireEvent.click(second)
    fireEvent.click(submit())
    await screen.findByText(/quedó conectado a tu Vigo/)
    expect(mocks.claimCarPairing.mock.calls).toEqual([
      ['K7Q2M9', '', undefined],
      ['K7Q2M9', '', 'car-2'],
    ])
  })

  it('shows the server error and keeps the form', async () => {
    mocks.claimCarPairing.mockResolvedValue({
      device: null,
      error: 'Código no válido o vencido. Pedí uno nuevo en la pantalla del auto.',
    })
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    fireEvent.click(submit())
    await waitFor(() => expect(screen.getByText(/Código no válido o vencido/)).toBeTruthy())
    expect(codeInput()).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Ver pantallas conectadas' })).toBeNull()
  })
})

describe('LinkCarPage header (specs/my-vigo-ia.md W7)', () => {
  it('has the shared header: «‹ Pantalla y mejoras», one h1 «Conectar la pantalla»', () => {
    renderAt('/mi-vigo/vincular?c=K7Q2M9')
    const back = screen.getByRole('link', { name: 'Pantalla y mejoras' })
    expect(back.getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByRole('heading', { level: 1, name: 'Conectar la pantalla' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})
