import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import GoogleFilesPage from './GoogleFilesPage'

describe('GoogleFilesPage (specs/prepare-my-vigo.md D7)', () => {
  it('links only APKMirror search pages, one per file', () => {
    render(
      <MemoryRouter>
        <GoogleFilesPage />
      </MemoryRouter>
    )
    const external = screen
      .getAllByRole('link')
      .map((a) => a.getAttribute('href') ?? '')
      .filter((h) => h.startsWith('http'))
    expect(external.length).toBe(4)
    for (const h of external) expect(h.startsWith('https://www.apkmirror.com/')).toBe(true)
    expect(external.filter((h) => h.includes('s=')).length).toBe(3)
  })

  it('states the variant rules the installer checks', () => {
    render(
      <MemoryRouter>
        <GoogleFilesPage />
      </MemoryRouter>
    )
    expect(screen.getByText(/la más nueva que sea 26.45 o mayor/)).toBeTruthy()
    expect(screen.getByText(/firma oficial de Google/)).toBeTruthy()
    expect(screen.getAllByText(/arm64-v8a/).length).toBeGreaterThan(1)
    expect(screen.getAllByRole('link', { name: 'Preparar mi Vigo' }).map((l) => l.getAttribute('href'))).toEqual([
      '/mi-vigo/preparar',
      '/mi-vigo/preparar',
    ])
  })
})

describe('GoogleFilesPage: Waze comes from the Play Store (#36)', () => {
  it('asks for the Play Store, Google Play services and the Services Framework, and links no Waze search', () => {
    render(
      <MemoryRouter>
        <GoogleFilesPage />
      </MemoryRouter>
    )
    const steps = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent ?? '')
    expect(steps.some((t) => /Play Store/.test(t))).toBe(true)
    expect(steps.some((t) => /Servicios de Google Play/.test(t))).toBe(true)
    expect(steps.some((t) => /Google Services Framework/.test(t))).toBe(true)
    expect(steps.some((t) => /^\W*(1\W*)?Waze$/.test(t.trim()))).toBe(false)
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href') ?? '')
    expect(hrefs.some((h) => /s=waze/i.test(h))).toBe(false)
    expect(hrefs.some((h) => h.includes('s=google%20play%20store'))).toBe(true)
    expect(screen.getByText(/Waze no se baja acá/)).toBeTruthy()
    expect(screen.getByText(/«\[9\]»/)).toBeTruthy()
  })
})

describe('GoogleFilesPage header (specs/my-vigo-ia.md W7)', () => {
  it('has the shared header: «‹ Preparar mi Vigo», one h1 «Archivos de Google para el instalador»', () => {
    render(
      <MemoryRouter>
        <GoogleFilesPage />
      </MemoryRouter>
    )
    const back = screen.getAllByRole('link', { name: 'Preparar mi Vigo' })[0]
    expect(back.getAttribute('href')).toBe('/mi-vigo/preparar')
    expect(screen.getByRole('heading', { level: 1, name: 'Archivos de Google para el instalador' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})
