import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import DataExportCard from './DataExportCard'

const build = vi.hoisted(() => vi.fn())
const download = vi.hoisted(() => vi.fn())
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1', email: 'ana@example.com' } }) }))
vi.mock('../lib/accountExport', () => ({ buildAccountExport: build }))
vi.mock('../lib/csvExport', () => ({ downloadBlob: download }))

beforeEach(() => {
  build.mockReset()
  download.mockReset()
})

describe('DataExportCard', () => {
  it('says what is in the file and what is not', () => {
    render(<DataExportCard />)
    expect(screen.getByRole('heading', { name: 'Tus datos' })).toBeTruthy()
    expect(screen.getByText(/No incluye tu Bóveda/)).toBeTruthy()
  })

  it('one tap builds the file for the signed-in person and downloads it, «Preparando…» meanwhile', async () => {
    let finish: (v: { fileName: string; blob: Blob }) => void = () => {}
    build.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<DataExportCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Descargar mis datos' }))
    const busy = await screen.findByRole('button', { name: 'Preparando…' })
    expect((busy as HTMLButtonElement).disabled).toBe(true)
    expect(build).toHaveBeenCalledWith({ id: 'u1', email: 'ana@example.com' })
    const blob = new Blob(['x'])
    finish({ fileName: 'wikivigo-mis-datos-2026-12-18.zip', blob })
    await screen.findByText(/se descargó «wikivigo-mis-datos-2026-12-18.zip»/)
    expect(download).toHaveBeenCalledWith('wikivigo-mis-datos-2026-12-18.zip', blob)
    expect(screen.getByRole('button', { name: 'Descargar mis datos' })).toBeTruthy()
  })

  it('says so when the file cannot be made, and lets the person try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    build.mockRejectedValue(new Error('trip_logs: timeout'))
    render(<DataExportCard />)
    fireEvent.click(screen.getByRole('button', { name: 'Descargar mis datos' }))
    await screen.findByText('No pudimos preparar tus datos. Probá de nuevo en un rato.')
    expect(download).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Descargar mis datos' }).disabled).toBe(false))
  })
})
