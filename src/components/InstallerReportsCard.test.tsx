// Moderación › Instalador links to «Informes del instalador» (specs/installer-reports.md «The page», #250).
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import InstallerReportsCard, { InstallerReportsModerationCard } from './InstallerReportsCard'

describe('InstallerReportsModerationCard', () => {
  it('says moderators see every report and links to the page', () => {
    render(
      <MemoryRouter>
        <InstallerReportsModerationCard />
      </MemoryRouter>
    )
    expect(screen.getByRole('heading', { name: 'Informes del instalador' })).toBeTruthy()
    expect(screen.getByText(/ves los informes de todas las cuentas/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver informes del instalador' }).getAttribute('href')).toBe('/mi-vigo/instalador')
  })
})

describe('InstallerReportsCard', () => {
  it('counts one report in the singular and leaves out installers when there are none', () => {
    render(
      <MemoryRouter>
        <InstallerReportsCard reports={1} installers={0} />
      </MemoryRouter>
    )
    expect(screen.getByText('Hay un informe enviado desde el instalador de Windows.')).toBeTruthy()
  })
})
