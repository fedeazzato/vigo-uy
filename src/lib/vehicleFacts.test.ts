import { describe, it, expect } from 'vitest'
import { carDevice } from '../test/carLinkFixtures'
import {
  autoColor,
  autoModel,
  compareColor,
  NO_REPORT,
  reportedFromDevices,
  batteryFact,
  compareModel,
  connectionView,
  formatKm,
  softwareSummary,
  whenLabel,
  MODEL_INFO,
} from './vehicleFacts'

const NOW = new Date('2026-12-02T12:00:00Z')
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

describe('MODEL_INFO', () => {
  it('has the factory battery of each model', () => {
    expect(MODEL_INFO.E2.nominalKwh).toBe(44.94)
    expect(MODEL_INFO['E2+'].nominalKwh).toBe(51.87)
  })
})

describe('formatKm / whenLabel', () => {
  it('words the odometer and when it was read', () => {
    expect(formatKm(18420)).toMatch(/^18[.\s]420 km$/)
    expect(whenLabel(ago(60_000), NOW)).toBe('hace 1 min')
    expect(whenLabel(null, NOW)).toBeUndefined()
    expect(whenLabel('not a date', NOW)).toBeUndefined()
  })
})

describe('softwareSummary: three versions, named once', () => {
  it('joins what is known, in a fixed order', () => {
    expect(softwareSummary({ firmware: '1.4.2', appVersion: '2.38', updateSerial: 12 })).toBe(
      'Pantalla 1.4.2 · Mi Vigo 2.38 · Mejoras: versión 12'
    )
    expect(softwareSummary({ firmware: null, appVersion: '2.38', updateSerial: null })).toBe('Mi Vigo 2.38')
    expect(softwareSummary({ firmware: null, appVersion: null, updateSerial: 0 })).toBe('Mejoras: versión 0')
  })
  it('is null when the car reported none', () => {
    expect(softwareSummary({ firmware: null, appVersion: null, updateSerial: null })).toBeNull()
  })
})

describe('connectionView: one «en línea / visto hace…»', () => {
  it('is online within the last seconds', () => {
    expect(connectionView(ago(10_000), NOW)).toEqual({ online: true, value: 'En línea', note: null })
  })
  it('says when it was last seen when offline', () => {
    expect(connectionView(ago(2 * 3_600_000), NOW)).toEqual({
      online: false,
      value: 'Sin conexión',
      note: 'Visto hace 2 h.',
    })
  })
  it('says it never connected', () => {
    expect(connectionView(null, NOW)).toEqual({
      online: false,
      value: 'Sin conexión',
      note: 'Todavía no se conectó.',
    })
  })
})

describe('batteryFact: nominal vs estimated, once', () => {
  it('shows the estimate with the factory figure as its basis', () => {
    const f = batteryFact('E2+', 51.1)!
    expect(f.source).toBe('estimate')
    expect(f.value).toBe('≈ 51,1 kWh útiles')
    expect(f.note).toContain('De fábrica el E2+ trae 51,87 kWh')
  })
  it("shows the factory figure of the chosen model while there is no estimate, as the owner's choice", () => {
    const f = batteryFact('E2', null)!
    expect(f.source).toBe('user')
    expect(f.value).toBe('44,94 kWh')
    expect(f.note).toContain('E2')
  })
  it('shows the estimate without a model, asking for it to compare', () => {
    const f = batteryFact(null, 44.2)!
    expect(f.source).toBe('estimate')
    expect(f.note).toContain('Elegí tu modelo')
  })
  it('is null with neither', () => {
    expect(batteryFact(null, null)).toBeNull()
  })
})

describe("compareModel: the car's model never overwrites silently", () => {
  it('is silent when the car reports none (today)', () => {
    expect(compareModel('E2+', null)).toEqual({ kind: 'user-only', chosen: 'E2+' })
    expect(compareModel(null, null)).toEqual({ kind: 'none' })
  })
  it('agrees, differs, or is the only one', () => {
    expect(compareModel('E2+', 'E2+')).toEqual({ kind: 'agree', chosen: 'E2+' })
    expect(compareModel('E2', 'E2+')).toEqual({ kind: 'differs', chosen: 'E2', reported: 'E2+' })
    expect(compareModel(null, 'E2')).toEqual({ kind: 'car-only', reported: 'E2' })
  })
})

describe('compareColor', () => {
  it('has the same four cases as the model', () => {
    expect(compareColor('Verde', null)).toEqual({ kind: 'user-only', chosen: 'Verde' })
    expect(compareColor('Verde', 'Verde')).toEqual({ kind: 'agree', chosen: 'Verde' })
    expect(compareColor('Gris', 'Verde')).toEqual({ kind: 'differs', chosen: 'Gris', reported: 'Verde' })
    expect(compareColor(null, 'Verde')).toEqual({ kind: 'car-only', reported: 'Verde' })
  })
})

describe('reportedFromDevices: what the screens report, newest active screen per pair', () => {
  const rep = (over: Record<string, unknown>) =>
    carDevice({ reported_at: '2026-12-02T10:00:00Z', ...over })

  it('reports nothing before the migration, with no screens, or when no screen ever reported', () => {
    expect(reportedFromDevices(undefined)).toEqual(NO_REPORT)
    expect(reportedFromDevices([])).toEqual(NO_REPORT)
    expect(reportedFromDevices([carDevice()])).toEqual(NO_REPORT)
  })

  it('car only: one screen with a model and a color', () => {
    const r = reportedFromDevices([
      rep({ reported_model: 'E2+', reported_trim: 3, reported_color: 'Verde', reported_color_index: 8 }),
    ])
    expect(r).toEqual({
      model: 'E2+',
      trim: 3,
      modelAt: '2026-12-02T10:00:00Z',
      modelConflict: false,
      color: 'Verde',
      colorIndex: 8,
      colorAt: '2026-12-02T10:00:00Z',
      colorConflict: false,
    })
    expect(autoModel(r)).toBe('E2+')
    expect(autoColor(r)).toBe('Verde')
  })

  it('two screens that agree are no conflict; the newest report supplies the time', () => {
    const r = reportedFromDevices([
      rep({ id: 'a', reported_model: 'E2', reported_trim: 2, reported_at: '2026-12-01T10:00:00Z' }),
      rep({ id: 'b', reported_model: 'E2', reported_trim: 2, reported_at: '2026-12-02T10:00:00Z' }),
    ])
    expect(r.modelConflict).toBe(false)
    expect(r.modelAt).toBe('2026-12-02T10:00:00Z')
    expect(autoModel(r)).toBe('E2')
  })

  it('two active screens that disagree: the newest is named and nothing is applied by itself', () => {
    const r = reportedFromDevices([
      rep({ id: 'old', reported_model: 'E2', reported_trim: 2, reported_color: 'Gris', reported_color_index: 5, reported_at: '2026-12-01T10:00:00Z' }),
      rep({ id: 'new', reported_model: 'E2+', reported_trim: 3, reported_color: 'Verde', reported_color_index: 8, reported_at: '2026-12-02T10:00:00Z' }),
    ])
    expect(r).toMatchObject({ model: 'E2+', modelConflict: true, color: 'Verde', colorConflict: true })
    expect(autoModel(r)).toBeNull()
    expect(autoColor(r)).toBeNull()
  })

  it('a revoked screen is ignored, even when it is the newest', () => {
    const r = reportedFromDevices([
      rep({ id: 'a', reported_model: 'E2', reported_trim: 2, reported_at: '2026-12-01T10:00:00Z' }),
      rep({ id: 'gone', reported_model: 'E2+', reported_trim: 3, reported_at: '2026-12-03T10:00:00Z', revoked_at: '2026-12-03T11:00:00Z' }),
    ])
    expect(r).toMatchObject({ model: 'E2', modelConflict: false })
  })

  it('a trim the site does not know: the number is kept, no model, nothing to apply', () => {
    const r = reportedFromDevices([rep({ reported_model: null, reported_trim: 4 })])
    expect(r).toMatchObject({ model: null, trim: 4 })
    expect(autoModel(r)).toBeNull()
  })

  it('a paint the site has no name for: the index is kept, no color, nothing to apply', () => {
    const r = reportedFromDevices([rep({ reported_color: null, reported_color_index: 4 })])
    expect(r).toMatchObject({ color: null, colorIndex: 4 })
    expect(autoColor(r)).toBeNull()
  })

  it('white is shown but never applied by itself (paint index 1 is also what an untouched car reports)', () => {
    const r = reportedFromDevices([rep({ reported_color: 'Blanco', reported_color_index: 1 })])
    expect(r.color).toBe('Blanco')
    expect(autoColor(r)).toBeNull()
    // A name without its index is still not applied for white.
    expect(autoColor({ ...r, colorIndex: null })).toBeNull()
  })

  it('a yellow paint arrives as Beige and is applied', () => {
    const r = reportedFromDevices([rep({ reported_color: 'Beige', reported_color_index: 3 })])
    expect(autoColor(r)).toBe('Beige')
  })

  it('ignores a value the site does not offer (a defensive read of a row the database should not hold)', () => {
    const r = reportedFromDevices([rep({ reported_model: 'E9', reported_trim: 3, reported_color: 'Rosa', reported_color_index: 7 })])
    expect(r).toMatchObject({ model: null, color: null })
  })
})
