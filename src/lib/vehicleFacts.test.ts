import { describe, it, expect } from 'vitest'
import {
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
