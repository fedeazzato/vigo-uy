import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import { NO_REPORT, type VehicleFacts } from '../lib/vehicleFacts'
import VehiclePage from './VehiclePage'

const auth = vi.hoisted(() => ({ current: {} }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

const mocks = vi.hoisted(() => ({
  facts: null as VehicleFacts | null,
  estimate: null as number | null,
}))
vi.mock('../lib/useVehicleFacts', () => ({
  useVehicleFacts: () => ({ facts: mocks.facts, now: new Date('2026-12-02T12:00:00Z') }),
}))
vi.mock('../lib/vehicleFacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/vehicleFacts')>()),
  fetchBatteryEstimate: () => Promise.resolve(mocks.estimate),
}))
// The plate editor has its own test (it needs the database).
vi.mock('../components/PlateField', () => ({ default: () => <p>campo de la matrícula</p> }))

const CAR: VehicleFacts = {
  hasCar: true,
  odometer: { km: 18420, at: '2026-12-02T11:59:00Z' },
  lastSeenAt: '2026-12-02T11:59:50Z',
  firmware: '1.4.2',
  appVersion: '2.38',
  updateSerial: 12,
  reportedModel: null,
  reportedColor: null,
  reported: NO_REPORT,
}

function renderPage() {
  return render(
    <MemoryRouter>
      <UserPrefsProvider>
        <VehiclePage />
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

const signedIn = () => {
  auth.current = { status: 'signedIn', user: { id: 'u1' }, profile: null }
}

const prefs = (p: { model?: string | null; color?: string | null }) =>
  localStorage.setItem('vigo-prefs', JSON.stringify({ model: null, color: null, theme: null, ...p }))
const storedModel = () => (JSON.parse(localStorage.getItem('vigo-prefs') ?? '{}') as { model?: string }).model

describe('VehiclePage «Tu Vigo» (specs/my-vigo-ia.md W2)', () => {
  beforeEach(() => {
    localStorage.clear()
    mocks.facts = null
    mocks.estimate = null
  })

  it('is titled «Tu Vigo», links back to Mi Vigo and holds the model and colour editor', () => {
    signedIn()
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Tu Vigo' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(screen.getByRole('heading', { name: 'Modelo' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Color' })).toBeTruthy()
  })

  it('shows each car fact once, in a list, each with exactly one chip', async () => {
    signedIn()
    mocks.facts = CAR
    mocks.estimate = 51.1
    prefs({ model: 'E2+', color: 'Blanco' })
    renderPage()
    expect(await screen.findByText('≈ 51,1 kWh útiles')).toBeTruthy()
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'Odómetro',
      'Batería',
      'Software',
      'Conexión',
    ])
    const defs = screen.getAllByRole('definition')
    expect(defs).toHaveLength(4)
    const chip = (d: HTMLElement) => /Lo informa tu auto|Lo cargaste vos|Estimado/.exec(d.textContent ?? '')?.[0]
    expect(defs.map(chip)).toEqual(['Lo informa tu auto', 'Estimado', 'Lo informa tu auto', 'Lo informa tu auto'])
    // odometer once, with when; nominal vs estimated battery related; the three versions named once; online once
    expect(defs[0].textContent).toMatch(/18[.\s]420 km/)
    expect(defs[0].textContent).toContain('hace 1 min')
    expect(defs[1].textContent).toContain('De fábrica el E2+ trae 51,87 kWh')
    expect(defs[2].textContent).toContain('Pantalla 1.4.2 · Mi Vigo 2.38 · Mejoras: versión 12')
    expect(defs[3].textContent).toContain('En línea')
    expect(screen.getAllByText(/18[.\s]420/)).toHaveLength(1)
    expect(screen.getAllByText(/51,87/)).toHaveLength(1)
  })

  it('without a screen: the factory battery of the chosen model as the owner\'s choice, and how to connect', () => {
    signedIn()
    mocks.facts = { ...CAR, hasCar: false, odometer: null, firmware: null, appVersion: null, updateSerial: null }
    prefs({ model: 'E2' })
    renderPage()
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['Batería'])
    expect(screen.getByText('44,94 kWh')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Conectar la pantalla' }).getAttribute('href')).toBe(
      '/mi-vigo/vincular'
    )
    expect(screen.queryByText('En línea')).toBeNull()
  })

  it('says «Sin conexión» with when it was last seen', () => {
    signedIn()
    mocks.facts = { ...CAR, lastSeenAt: '2026-12-02T10:00:00Z' }
    renderPage()
    expect(screen.getByText('Sin conexión')).toBeTruthy()
    expect(screen.getByText('Visto hace 2 h.')).toBeTruthy()
  })

  it('keeps the plate in its own card, only for a signed-in owner', () => {
    signedIn()
    mocks.facts = CAR
    const { unmount } = renderPage()
    const card = screen.getByRole('heading', { name: 'Matrícula' }).closest('div')!
    expect(within(card).getByText('campo de la matrícula')).toBeTruthy()
    unmount()
    auth.current = { status: 'signedOut', user: null, profile: null }
    renderPage()
    expect(screen.queryByRole('heading', { name: 'Matrícula' })).toBeNull()
  })

  it('lets a visitor choose a model and colour here, and invites them to sign in', () => {
    auth.current = { status: 'signedOut', user: null, profile: null }
    renderPage()
    expect(screen.getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe('/login')
    fireEvent.click(screen.getByRole('button', { name: /^E2\+/ }))
    expect(storedModel()).toBe('E2+')
    expect(screen.queryByRole('heading', { name: 'Datos de tu Vigo' })).toBeNull()
  })

  it('offers «Usar el del auto» when the car reports another model, and only then changes it', () => {
    signedIn()
    mocks.facts = { ...CAR, reportedModel: 'E2' }
    prefs({ model: 'E2+' })
    renderPage()
    expect(screen.getByText(/Cargaste E2\+\./)).toBeTruthy()
    expect(storedModel()).toBe('E2+')
    fireEvent.click(screen.getByRole('button', { name: 'Usar el del auto' }))
    expect(storedModel()).toBe('E2')
  })
})
