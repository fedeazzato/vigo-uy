// «Más detalles (para curiosos)» of Pantalla y mejoras: «Diagnósticos del auto» (specs/car-diagnostics.md R3) and «Informes del
// instalador» (specs/installer-reports.md «The page», #250), each only when it has something, and no section at all when neither has.
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import CarMoreDetails from './CarMoreDetails'

const mocks = vi.hoisted(() => ({
  fetchDiagnostics: vi.fn(),
  fetchInstallerReports: vi.fn(),
  fetchConnectedInstallers: vi.fn(),
}))
vi.mock('../lib/carDiagnostics', () => ({ fetchDiagnostics: mocks.fetchDiagnostics }))
vi.mock('../lib/installerReports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerReports')>()),
  fetchInstallerReports: mocks.fetchInstallerReports,
  fetchConnectedInstallers: mocks.fetchConnectedInstallers,
}))

function renderSection() {
  return render(
    <MemoryRouter>
      <CarMoreDetails summary="Más detalles (para curiosos)" />
    </MemoryRouter>
  )
}

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }))

describe('CarMoreDetails', () => {
  beforeEach(() => {
    mocks.fetchDiagnostics.mockReset().mockResolvedValue([])
    mocks.fetchInstallerReports.mockReset().mockResolvedValue([])
    mocks.fetchConnectedInstallers.mockReset().mockResolvedValue([])
  })

  it('renders nothing, not even the collapsible section, without diagnostics, reports or installers', async () => {
    const { container } = renderSection()
    await waitFor(() => expect(mocks.fetchConnectedInstallers).toHaveBeenCalled())
    await Promise.resolve()
    expect(container.querySelector('details')).toBeNull()
    expect(container.textContent).toBe('')
  })

  it('renders nothing when the reads fail (feature absent)', async () => {
    mocks.fetchDiagnostics.mockResolvedValue(null)
    mocks.fetchInstallerReports.mockResolvedValue(null)
    mocks.fetchConnectedInstallers.mockResolvedValue(null)
    const { container } = renderSection()
    await waitFor(() => expect(mocks.fetchConnectedInstallers).toHaveBeenCalled())
    await Promise.resolve()
    expect(container.textContent).toBe('')
  })

  it('shows a closed "Más detalles" section with the diagnostics card only, when there are diagnostics', async () => {
    mocks.fetchDiagnostics.mockResolvedValue(rows(2))
    const { container } = renderSection()
    await screen.findByText(/Hay 2 diagnósticos enviados/)
    const details = container.querySelector('details')
    expect(details?.open).toBe(false)
    expect(details?.querySelector('summary')?.textContent).toMatch(/Más detalles/)
    expect(screen.getByRole('link', { name: 'Ver diagnósticos', hidden: true }).getAttribute('href')).toBe('/mi-vigo/diagnosticos')
    expect(screen.queryByText('Informes del instalador')).toBeNull()
  })

  it('shows «Informes del instalador» next to the diagnostics, linking to the page, when there are reports', async () => {
    mocks.fetchDiagnostics.mockResolvedValue(rows(1))
    mocks.fetchInstallerReports.mockResolvedValue(rows(3))
    mocks.fetchConnectedInstallers.mockResolvedValue(rows(1))
    const { container } = renderSection()
    await screen.findByText(/Hay 3 informes enviados desde el instalador de Windows, con un instalador conectado\./)
    const titles = [...container.querySelectorAll('h2, h3')].map((h) => h.textContent)
    expect(titles).toEqual(['Diagnósticos del auto', 'Informes del instalador'])
    expect(screen.getByRole('link', { name: 'Ver informes del instalador', hidden: true }).getAttribute('href')).toBe('/mi-vigo/instalador')
  })

  it('shows the installer card alone (still folded) for an account with a connected installer and no report yet', async () => {
    mocks.fetchConnectedInstallers.mockResolvedValue(rows(2))
    const { container } = renderSection()
    await screen.findByText(/Todavía no hay informes enviados desde el instalador de Windows, con 2 instaladores conectados\./)
    expect(container.querySelector('details')?.open).toBe(false)
    expect(screen.queryByText('Diagnósticos del auto')).toBeNull()
  })
})
