import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import GuidePage from './GuidePage'

const auth = vi.hoisted((): { profile: { is_moderator: boolean } | null } => ({ profile: null }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth }))

function renderGuide() {
  return render(
    <MemoryRouter>
      <GuidePage />
    </MemoryRouter>
  )
}

describe('GuidePage («Aprender»)', () => {
  it('ends with Licencias and the code on GitHub, reachable on a phone (site UX audit SW-12)', () => {
    auth.profile = null
    renderGuide()
    const about = screen.getByRole('region', { name: 'Sobre WikiVigo' })
    const licences = within(about).getByRole('link', { name: /Licencias y código fuente/ })
    expect(licences.getAttribute('href')).toBe('/licencias')
    const github = within(about).getByRole('link', { name: /Código en GitHub/ })
    expect(github.getAttribute('href')).toBe('https://github.com/fedeazzato/vigo-uy')
    expect(github.getAttribute('target')).toBe('_blank')
    expect(github.getAttribute('rel')).toContain('noopener')

    // it is the last group for a visitor: nothing after it
    const regions = screen.getAllByRole('region')
    expect(regions[regions.length - 1]).toBe(about)
  })

  it('keeps the moderators-only group after it', () => {
    auth.profile = { is_moderator: true }
    renderGuide()
    const regions = screen.getAllByRole('region')
    expect(regions[regions.length - 1].getAttribute('aria-label')).toBe('Moderación')
    expect(screen.getByRole('region', { name: 'Sobre WikiVigo' })).toBeTruthy()
  })

  it('does not change the other cards of «Aprender»', () => {
    auth.profile = null
    renderGuide()
    // the ten guide pages (with «Compré un Vigo usado», specs/selling-a-car.md R3), plus the two of the «Sobre WikiVigo» group
    expect(screen.getAllByRole('link')).toHaveLength(12)
  })
})
