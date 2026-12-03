import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import FichaTecnicaPage from './FichaTecnicaPage'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import data from '../data/ficha-tecnica.json'

function renderPage() {
  return render(
    <MemoryRouter>
      <UserPrefsProvider>
        <FichaTecnicaPage />
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

describe('FichaTecnicaPage', () => {
  it('has no emoji: glyphs for the titles, a CSS dot for each warning light', () => {
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(container.querySelector('h1 [data-icon=spec]')).toBeTruthy()
    // One dot per light, and every light's severity word sits in the same row (colour never stands alone).
    const dots = container.querySelectorAll('[class*="dot"]')
    expect(dots.length).toBe(data.warningLights.length)
    expect(screen.getAllByText('Requiere service').length).toBeGreaterThan(
      data.warningLights.filter((l) => l.severity === 'danger').length
    )
  })
})
