import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import { NO_REPORT, type ReportedCar } from '../lib/vehicleFacts'
import VehicleEditor from './VehicleEditor'

function renderEditor(props: Parameters<typeof VehicleEditor>[0] = {}, prefs?: { model?: string; color?: string }) {
  localStorage.clear()
  if (prefs) localStorage.setItem('vigo-prefs', JSON.stringify({ model: null, color: null, theme: null, ...prefs }))
  return render(
    <UserPrefsProvider>
      <VehicleEditor {...props} />
    </UserPrefsProvider>
  )
}

const stored = () => JSON.parse(localStorage.getItem('vigo-prefs') ?? '{}') as { model?: string; color?: string }

describe('VehicleEditor (the one model and colour editor)', () => {
  beforeEach(() => localStorage.clear())

  it('picks the model and the colour through UserPrefsContext (what ProfilePrefsSync mirrors)', () => {
    renderEditor()
    fireEvent.click(screen.getByRole('button', { name: /^E2\+/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Verde' }))
    expect(stored()).toMatchObject({ model: 'E2+', color: 'Verde' })
    expect(screen.getByRole('button', { name: /^E2\+/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('does not repeat the battery of each model: «Tu Vigo» shows it once, as a fact', () => {
    const { container } = renderEditor()
    expect(container.textContent).not.toMatch(/kWh/)
  })

  it("marks model and colour as the owner's choice, and says what the choice is used for", () => {
    renderEditor({ signedIn: true })
    expect(screen.getAllByText('Lo cargaste vos')).toHaveLength(2)
    expect(screen.getByText(/Ficha técnica, Carga y Costos de tu modelo/)).toBeTruthy()
    expect(screen.getByText(/Se guarda en tu cuenta/)).toBeTruthy()
  })

  it('does not promise saving to the account to a visitor', () => {
    renderEditor()
    expect(screen.queryByText(/Se guarda en tu cuenta/)).toBeNull()
  })

  it('«Limpiar» clears both and is there only when something is chosen', () => {
    renderEditor({}, { model: 'E2', color: 'Gris' })
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar modelo y color' }))
    expect(stored()).toMatchObject({ model: null, color: null })
    expect(screen.queryByRole('button', { name: /Limpiar/ })).toBeNull()
  })

  it('says the car does not report its model yet, only when a screen is linked', () => {
    const { unmount } = renderEditor({ hasCar: true }, { model: 'E2' })
    expect(screen.getByText('Tu auto todavía no lo informa.')).toBeTruthy()
    unmount()
    renderEditor({ hasCar: false }, { model: 'E2' })
    expect(screen.queryByText('Tu auto todavía no lo informa.')).toBeNull()
  })

  describe('when a car reports its model (designed for; the site reads none today)', () => {
    it('offers «Usar el del auto» when it differs, and changes nothing until it is tapped', () => {
      renderEditor({ carModel: 'E2+', hasCar: true }, { model: 'E2' })
      expect(screen.getByText(/Cargaste E2\./)).toBeTruthy()
      expect(screen.getByText('E2+', { selector: 'strong' })).toBeTruthy()
      expect(stored().model).toBe('E2')
      fireEvent.click(screen.getByRole('button', { name: 'Usar el del auto' }))
      expect(stored().model).toBe('E2+')
    })

    it('then both agree: one chip from the car, no button', () => {
      renderEditor({ carModel: 'E2+', hasCar: true }, { model: 'E2+' })
      expect(screen.queryByRole('button', { name: 'Usar el del auto' })).toBeNull()
      expect(screen.getByText('Lo informa tu auto')).toBeTruthy()
      expect(screen.getByText('Coincide con lo que cargaste.')).toBeTruthy()
    })

    it('offers it too when the owner chose nothing yet', () => {
      renderEditor({ carModel: 'E2', hasCar: true })
      fireEvent.click(screen.getByRole('button', { name: 'Usar el del auto' }))
      expect(stored().model).toBe('E2')
    })
  })
})

describe('VehicleEditor: the car reports its model and color (specs/car-model-color.md)', () => {
  const NOW = new Date('2026-12-03T12:00:00Z')
  const rep = (over: Partial<ReportedCar>): ReportedCar => ({
    ...NO_REPORT,
    model: 'E2+',
    trim: 3,
    modelAt: '2026-12-03T11:55:00Z',
    color: 'Verde',
    colorIndex: 8,
    colorAt: '2026-12-03T11:55:00Z',
    ...over,
  })

  it('agree: both cards say where the value comes from, with when, and offer no button', () => {
    renderEditor({ reported: rep({}), now: NOW, hasCar: true }, { model: 'E2+', color: 'Verde' })
    expect(screen.getAllByText('Lo informa tu auto · hace 5 min')).toHaveLength(2)
    expect(screen.getAllByText('Coincide con lo que cargaste.')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Usar el del auto' })).toBeNull()
  })

  it('differs: the color card has its own line and button, and nothing changes until it is tapped', () => {
    renderEditor({ reported: rep({}), now: NOW, hasCar: true }, { model: 'E2+', color: 'Gris' })
    expect(screen.getByText(/Cargaste Gris\./)).toBeTruthy()
    expect(stored().color).toBe('Gris')
    fireEvent.click(screen.getByRole('button', { name: 'Usar el del auto' }))
    expect(stored().color).toBe('Verde')
  })

  it('car only: both cards offer the car’s value', () => {
    renderEditor({ reported: rep({}), now: NOW, hasCar: true })
    const buttons = screen.getAllByRole('button', { name: 'Usar el del auto' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1])
    expect(stored().color).toBe('Verde')
    expect(stored().model).toBeNull()
  })

  it('white is offered with a reminder that it may be the factory color, never applied', () => {
    renderEditor({ reported: rep({ color: 'Blanco', colorIndex: 1 }), now: NOW, hasCar: true }, { model: 'E2+' })
    expect(screen.getByText(/puede ser el color de fábrica/)).toBeTruthy()
    expect(stored().color).toBeNull()
  })

  it('a trim the site does not know yet is said once, with no number, and does not claim the car reports nothing', () => {
    renderEditor({ reported: rep({ model: null, trim: 4 }), now: NOW, hasCar: true }, { model: 'E2' })
    expect(screen.getByText('Tu auto informa un modelo que el sitio no conoce todavía.')).toBeTruthy()
    expect(screen.queryByText('Tu auto todavía no lo informa.')).toBeNull()
    expect(screen.queryByText(/\b4\b/)).toBeNull()
  })

  it('a paint the site has no name for: the blue is named, any other is not', () => {
    const { unmount } = renderEditor({ reported: rep({ color: null, colorIndex: 4 }), now: NOW, hasCar: true })
    expect(screen.getByText('Tu auto informa un color que el sitio no tiene (azul).')).toBeTruthy()
    unmount()
    renderEditor({ reported: rep({ color: null, colorIndex: 6 }), now: NOW, hasCar: true })
    expect(screen.getByText('Tu auto informa un color que no conocemos.')).toBeTruthy()
  })

  it('two screens that disagree: says so, names the newest and still waits for the owner', () => {
    renderEditor({ reported: rep({ modelConflict: true }), now: NOW, hasCar: true }, { model: 'E2' })
    expect(screen.getByText(/Tus pantallas no coinciden/)).toBeTruthy()
    expect(stored().model).toBe('E2')
  })

  it('a linked car that reports nothing says so for the color too', () => {
    renderEditor({ hasCar: true }, { color: 'Gris' })
    expect(screen.getByText('Tu auto todavía no lo informa.')).toBeTruthy()
  })
})
