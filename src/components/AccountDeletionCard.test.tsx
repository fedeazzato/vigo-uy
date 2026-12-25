import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import AccountDeletionCard from './AccountDeletionCard'

const signOut = vi.hoisted(() => vi.fn(async () => {}))
const summary = vi.hoisted(() => vi.fn())
const del = vi.hoisted(() => vi.fn())
const exportStart = vi.hoisted(() => vi.fn())
const fates = vi.hoisted(() => vi.fn())
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ signOut }) }))
vi.mock('../lib/useAccountExport', () => ({ useAccountExport: () => ({ start: exportStart, busy: false, error: null, savedAs: null }) }))
vi.mock('../lib/accountDeletion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/accountDeletion')>()),
  fetchDeletionSummary: summary,
  deleteMyAccount: del,
}))

vi.mock('../lib/myLicenses', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/myLicenses')>()), fetchLicenseFates: fates }))

const ready = (over: Record<string, unknown> = {}) => ({
  state: 'ready',
  summary: {
    entries: { trip_logs: 3 },
    vault: { keys: 0, items: 0 },
    family: { others: 0, admin: true },
    car: { screens: 0, trips: 5, charges: 2, other: 0 },
    blocked: null,
    ...over,
  },
})

const view = () =>
  render(
    <MemoryRouter initialEntries={['/mi-vigo/cuenta']}>
      <Routes>
        <Route path="/mi-vigo/cuenta" element={<AccountDeletionCard />} />
        <Route path="/" element={<p>Inicio</p>} />
      </Routes>
    </MemoryRouter>
  )

beforeEach(() => {
  signOut.mockClear()
  summary.mockReset()
  del.mockReset()
  exportStart.mockReset()
  fates.mockReset().mockResolvedValue(null)
})

describe('AccountDeletionCard', () => {
  it('offers the export first, before anything is counted', () => {
    view()
    const exportButton = screen.getByRole('button', { name: 'Descargar mis datos primero' })
    const start = screen.getByRole('button', { name: 'Borrar mi cuenta…' })
    expect(exportButton.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(exportButton)
    expect(exportStart).toHaveBeenCalledTimes(1)
    expect(summary).not.toHaveBeenCalled()
  })

  it('says what happens to the licenses, and nothing of them while they are not in use', async () => {
    summary.mockResolvedValue(ready())
    fates.mockResolvedValue({ family: 0, stays: 1, ends: 0, withdrawn: 0, deleted: 1 })
    const first = view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(await screen.findByText('Licencias libres: 1')).toBeTruthy()
    expect(screen.getByText(/La licencia queda en el auto, para la próxima cuenta que lo conecte/)).toBeTruthy()
    first.unmount()
    fates.mockResolvedValue(null)
    const { container } = view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(await screen.findByText('Viajes: 3')).toBeTruthy()
    expect(container.textContent).not.toMatch(/licencia/i)
  })

  it('lists what goes with its counts, and deletes only after the word is typed', async () => {
    summary.mockResolvedValue(ready())
    del.mockResolvedValue({ ok: true })
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(await screen.findByText('Viajes: 3')).toBeTruthy()
    expect(screen.getByText('Lo que mandó tu Vigo: 5 viajes y 2 cargas')).toBeTruthy()
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Borrar mi cuenta para siempre' })
    expect(confirm.disabled).toBe(true)
    const field = screen.getByLabelText('Para confirmar, escribí BORRAR')
    fireEvent.change(field, { target: { value: 'borra' } })
    expect(confirm.disabled).toBe(true)
    fireEvent.change(field, { target: { value: ' Borrar ' } })
    expect(confirm.disabled).toBe(false)
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fireEvent.click(confirm)
    expect(await screen.findByText('Tu cuenta se borró. Cerramos la sesión.')).toBeTruthy()
    expect(del).toHaveBeenCalledTimes(1)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    vi.useRealTimers()
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Inicio')).toBeTruthy()
  })

  it('refuses an administrator with members and points to the family', async () => {
    summary.mockResolvedValue(ready({ blocked: 'admin_with_members', family: { others: 2, admin: true }, car: null }))
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(
      await screen.findByText('Administrás una familia con 2 personas más. Antes de borrar tu cuenta, pasale la administración a alguien.')
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ir a Mi familia' }).getAttribute('href')).toBe('/mi-vigo/familia')
    expect(screen.queryByLabelText(/Para confirmar/)).toBeNull()
  })

  it('says the car data stays with the family for a member', async () => {
    summary.mockResolvedValue(ready({ family: { others: 1, admin: false }, car: null }))
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(await screen.findByText('Los datos del auto quedan con tu familia (1 persona).')).toBeTruthy()
  })

  it('says when deletion is not available yet (before the migration or the function)', async () => {
    summary.mockResolvedValue({ state: 'not_ready' })
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    expect(await screen.findByText(/todavía no está disponible/)).toBeTruthy()
  })

  it('keeps the person signed in and says nothing was deleted when the deletion fails', async () => {
    summary.mockResolvedValue(ready())
    del.mockResolvedValue({ ok: false, error: 'failed' })
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    fireEvent.change(await screen.findByLabelText('Para confirmar, escribí BORRAR'), { target: { value: 'BORRAR' } })
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta para siempre' }))
    expect(await screen.findByText('No pudimos borrar tu cuenta. No se borró nada; probá de nuevo en un rato.')).toBeTruthy()
    expect(signOut).not.toHaveBeenCalled()
  })

  it('«Cancelar» goes back to the start', async () => {
    summary.mockResolvedValue(ready())
    view()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar mi cuenta…' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('button', { name: 'Borrar mi cuenta…' })).toBeTruthy()
  })
})
