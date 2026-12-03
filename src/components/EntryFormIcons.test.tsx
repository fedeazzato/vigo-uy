// The entry forms and the cards that show their data wear line glyphs, not emoji (SW-3b of the site UX audit, #115):
// a glyph is a decorative SVG before the words, so a label's accessible name is its words only.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import EntryFormShell, { NotesField, RatingField } from './EntryFormShell'
import InsuranceQuoteCard from './InsuranceQuoteCard'
import ServiceEntryCard from './ServiceEntryCard'
import { TripSummaryButton } from './TripCard'
import { RatingStars, StarRating } from './UI'
import { LabelGlyph } from './LabelGlyph'
import type { InsuranceQuote, ServiceEntry, TripLog } from '../types'

// The reactions row talks to Supabase; it is not what these tests look at.
vi.mock('./ContentReactions', () => ({ default: () => null }))

const PICTOGRAPH = /\p{Extended_Pictographic}/u

function glyphsIn(el: HTMLElement): string[] {
  return [...el.querySelectorAll('svg[data-icon]')].map((s) => s.getAttribute('data-icon') ?? '')
}

describe('LabelGlyph', () => {
  it('is a decorative glyph of the icon set', () => {
    const { container } = render(<LabelGlyph name="calendar" />)
    const svg = container.querySelector('svg')
    expect(svg?.getAttribute('data-icon')).toBe('calendar')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('EntryFormShell', () => {
  it('shows the title glyph, the back glyph and a «Notas» label named by its words only', () => {
    const { container } = render(
      <MemoryRouter>
        <EntryFormShell
          title="Nuevo seguro"
          icon="insurance"
          subtitle="Registrá tu póliza"
          loading={false}
          submitting={false}
          onCancel={() => {}}
        >
          <NotesField id="n" value="" onChange={() => {}} placeholder="" />
          <RatingField label="¿Cómo estuvo?" icon="star" value={null} onChange={() => {}} />
        </EntryFormShell>
      </MemoryRouter>
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Nuevo seguro' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy()
    expect(screen.getByLabelText('Notas')).toBeTruthy()
    expect(glyphsIn(container)).toEqual(expect.arrayContaining(['insurance', 'back', 'chat', 'star']))
    expect(container.textContent).not.toMatch(PICTOGRAPH)
  })
})

describe('ratings', () => {
  it('RatingStars draws one filled star per point and is named «3 de 5 estrellas»', () => {
    render(<RatingStars value={3} />)
    const img = screen.getByRole('img', { name: '3 de 5 estrellas' })
    expect(glyphsIn(img)).toEqual(['star', 'star', 'star'])
    expect(img.textContent).toBe('')
  })

  it('StarRating keeps its five buttons, each a star glyph', () => {
    const { container } = render(<StarRating value={2} onChange={() => {}} />)
    const buttons = screen.getAllByRole('button', { name: /estrellas/ })
    expect(buttons).toHaveLength(5)
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true')
    expect(buttons[2].getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelectorAll('svg[data-icon="star"]')).toHaveLength(5)
    expect(container.textContent).not.toContain('★')
  })
})

describe('cards that show an entry', () => {
  it('InsuranceQuoteCard puts a glyph before each fact and no emoji in the text', () => {
    const quote = {
      id: 'q1',
      verified: false,
      coverage_level: 'terceros',
      driver_count: 2,
      average_driver_age: 35,
      zone: 'montevideo',
      hire_date: '2026-03-10',
      period_years: 1,
      total_cost_uyu: 24000,
      cost_per_year_uyu: 24000,
      deductible_uyu: 5000,
      notes: 'Sin siniestros',
    } as unknown as InsuranceQuote
    const { container } = render(
      <InsuranceQuoteCard quote={quote} providerName="Aseguradora de prueba" addons={[]} />
    )
    expect(glyphsIn(container)).toEqual(['document', 'community', 'user', 'pin', 'calendar', 'costs', 'chat'])
    expect(container.textContent).not.toMatch(PICTOGRAPH)
    expect(container.textContent).toContain('Deducible')
  })

  it('ServiceEntryCard puts a glyph before the visit line and the note', () => {
    const entry = {
      id: 's1',
      verified: false,
      service_type: 'Service de 15.000 km',
      service_date: '2026-02-01',
      odometer_km: 15200,
      dealer: 'Taller de prueba',
      city: 'Montevideo',
      cost_uyu: 9000,
      notes: 'Todo bien',
    } as unknown as ServiceEntry
    const { container } = render(<ServiceEntryCard entry={entry} authorName="Ana" />)
    expect(glyphsIn(container)).toEqual(['maintenance', 'chat'])
    expect(container.textContent).not.toMatch(PICTOGRAPH)
  })

  it('TripSummaryButton shows the stars as glyphs and a chevron that turns when open', () => {
    const trip = {
      id: 't1',
      title: 'Costa de prueba',
      model: null,
      trip_date: '2026-01-15',
      origin: 'Montevideo',
      destination: 'Rocha',
      distance_km: 210,
      rating: 4,
    } as unknown as TripLog
    const { container, rerender } = render(
      <TripSummaryButton trip={trip} expanded={false} onToggle={() => {}} />
    )
    const button = screen.getByRole('button')
    expect(within(button).getByRole('img', { name: '4 de 5 estrellas' })).toBeTruthy()
    expect(button.textContent).toContain('Ver detalle')
    expect(container.querySelector('svg[data-icon="chevron"]')).toBeTruthy()
    rerender(<TripSummaryButton trip={trip} expanded onToggle={() => {}} />)
    expect(screen.getByRole('button').textContent).toContain('Ocultar detalle')
    expect(screen.getByRole('button').textContent).not.toMatch(/[▴▾★]/u)
  })
})
