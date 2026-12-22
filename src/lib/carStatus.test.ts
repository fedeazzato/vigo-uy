// specs/car-status-e1.md R4: wording of the last known status.
import { describe, it, expect } from 'vitest'
import { describeCarStatus, formatRemain, isLiveFresh, carStatusNotes } from './carStatus'
import type { CarStatus } from '../types'

const NOW = new Date('2026-11-21T18:00:00Z')

function row(over: Partial<CarStatus>): CarStatus {
  return {
    vehicle_id: 'v',
    event: 'charge_end',
    soc: 80,
    range_km: 266,
    charging: false,
    plugged: true,
    charge_end_reason: 'limite',
    remain_charge_min: null,
    limit_pct: null,
    observed_at: '2026-11-21T16:00:00Z',
    received_at: '2026-11-21T16:00:05Z',
    ...over,
  }
}

describe('describeCarStatus', () => {
  it('words a charge end like the spec', () => {
    expect(describeCarStatus(row({}), NOW)).toEqual({
      battery: '80 %',
      range: '266 km',
      rangeLabel: 'Autonomía',
      plug: 'Enchufado',
      when: 'al terminar una carga: llegó al límite · hace 2 h',
      live: false,
      remain: null,
      limit: null,
    })
  })

  it('names the cycle of the range only when the car said it (specs/range-cycle.md)', () => {
    expect(describeCarStatus({ ...row({}), range_cycle: 'NEDC' }, NOW)).toMatchObject({ range: '266 km', rangeLabel: 'Autonomía (NEDC)' })
    expect(describeCarStatus({ ...row({}), range_cycle: null }, NOW).rangeLabel).toBe('Autonomía')
  })

  it('words a trip end without a reason', () => {
    const v = describeCarStatus(row({ event: 'trip_end', charge_end_reason: null, plugged: false }), NOW)
    expect(v.plug).toBe('Desenchufado')
    expect(v.when).toBe('al terminar un viaje · hace 2 h')
  })

  it('charging wins over plugged; unknown values are left out', () => {
    expect(describeCarStatus(row({ charging: true }), NOW).plug).toBe('Cargando')
    const v = describeCarStatus(row({ soc: null, range_km: null, charging: null, plugged: null }), NOW)
    expect(v).toMatchObject({ battery: null, range: null, plug: null })
  })

  it('words a live snapshot (specs/car-remote-e3.md R2)', () => {
    const v = describeCarStatus(row({ event: 'live', charge_end_reason: null, charging: true }), NOW)
    expect(v.plug).toBe('Cargando')
    expect(v.when).toBe('con el auto encendido · hace 2 h')
  })

  it('sin_datos and unknown reasons add no words; a bad timestamp drops the age', () => {
    expect(describeCarStatus(row({ charge_end_reason: 'sin_datos' }), NOW).when).toBe('al terminar una carga · hace 2 h')
    expect(describeCarStatus(row({ observed_at: 'not a date' }), NOW).when).toBe('al terminar una carga: llegó al límite')
  })

  it('a fresh live row adds time to full (only while charging) and the limit (specs/car-remote-e3.md R2)', () => {
    const fresh = row({
      event: 'live',
      charge_end_reason: null,
      charging: true,
      remain_charge_min: 95,
      limit_pct: 90,
      observed_at: '2026-11-21T17:59:50Z',
      received_at: '2026-11-21T17:59:55Z',
    })
    expect(describeCarStatus(fresh, NOW)).toMatchObject({
      plug: 'Cargando',
      live: true,
      remain: 'Carga completa en ~1 h 35 min',
      limit: 'Límite de carga 90 %',
    })
    expect(describeCarStatus(fresh, NOW).when).toMatch(/^con el auto encendido · /)
    expect(describeCarStatus({ ...fresh, charging: false }, NOW)).toMatchObject({ remain: null, limit: 'Límite de carga 90 %' })
    expect(describeCarStatus({ ...fresh, remain_charge_min: null, limit_pct: null }, NOW)).toMatchObject({ remain: null, limit: null })
  })

  it('a stale live row or a non-live row shows neither time to full nor the limit', () => {
    const stale = row({ event: 'live', charging: true, remain_charge_min: 95, limit_pct: 90, received_at: '2026-11-21T17:57:00Z' })
    expect(describeCarStatus(stale, NOW)).toMatchObject({ live: false, remain: null, limit: null })
    const ended = row({ charging: true, remain_charge_min: 95, limit_pct: 90, received_at: '2026-11-21T17:59:55Z' })
    expect(describeCarStatus(ended, NOW)).toMatchObject({ live: false, remain: null, limit: null })
  })
})

describe('live helpers', () => {
  it('isLiveFresh: live event received under 2 min ago (server clock)', () => {
    expect(isLiveFresh(row({ event: 'live', received_at: '2026-11-21T17:58:01Z' }), NOW)).toBe(true)
    expect(isLiveFresh(row({ event: 'live', received_at: '2026-11-21T17:58:00Z' }), NOW)).toBe(false)
    expect(isLiveFresh(row({ event: 'live', received_at: 'bad' }), NOW)).toBe(false)
    expect(isLiveFresh(null, NOW)).toBe(false)
  })

  it('formatRemain', () => {
    expect(formatRemain(95)).toBe('~1 h 35 min')
    expect(formatRemain(60)).toBe('~1 h')
    expect(formatRemain(5)).toBe('~5 min')
    expect(formatRemain(0)).toBe('menos de 1 min')
  })
})

// vigo-hack#1077: «en línea» next to an old battery; an old «hace N días» while the car sleeps.
describe('carStatusNotes', () => {
  const HINT =
    'El auto está en línea, pero no está enviando su batería. Activá «Compartir estado del auto» en Mi Vigo, en los Ajustes de la pantalla del auto.'
  const SLEEP =
    'El auto duerme cuando está apagado. Si lo cargás en casa, guardá el Wi-Fi de tu casa en el auto: así, mientras carga, ves la batería al día.'
  const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
  const live = (receivedMsAgo: number) =>
    row({ event: 'live', observed_at: ago(receivedMsAgo), received_at: ago(receivedMsAgo) })
  const trip = (msAgo: number) => row({ event: 'trip_end', observed_at: ago(msAgo), received_at: ago(msAgo) })

  it('online with the last trip or charge end (the switch is off): the hint, in plain voseo', () => {
    expect(carStatusNotes(trip(2 * 24 * 3_600_000), true, NOW)).toEqual({ hint: HINT, sleepNote: null })
    expect(carStatusNotes(row({ event: 'charge_end' }), true, NOW).hint).toBe(HINT)
  })

  it('online with no row at all: the hint', () => {
    expect(carStatusNotes(null, true, NOW)).toEqual({ hint: HINT, sleepNote: null })
  })

  it('online with a fresh live row: no hint', () => {
    expect(carStatusNotes(live(5_000), true, NOW)).toEqual({ hint: null, sleepNote: null })
  })

  it('online with a live row between 2 and 3 min old: still no hint (margin over the 2 min of "live")', () => {
    expect(isLiveFresh(live(150_000), NOW)).toBe(false)
    expect(carStatusNotes(live(150_000), true, NOW).hint).toBeNull()
  })

  it('online with a live row older than 3 min: the hint (the car is awake but stopped sending)', () => {
    expect(carStatusNotes(live(179_000), true, NOW).hint).toBeNull()
    expect(carStatusNotes(live(180_000), true, NOW).hint).toBe(HINT)
  })

  it('judges the live row by when the server received it, not by the car clock', () => {
    const skewed = row({ event: 'live', observed_at: ago(10 * 60_000), received_at: ago(5_000) })
    expect(carStatusNotes(skewed, true, NOW).hint).toBeNull()
  })

  it('an unreadable received_at counts as no recent live row', () => {
    expect(carStatusNotes(row({ event: 'live', received_at: 'nope' }), true, NOW).hint).toBe(HINT)
  })

  it('offline never gets the hint, whatever the age of the row', () => {
    for (const r of [null, trip(60_000), trip(3 * 3_600_000), trip(5 * 24 * 3_600_000), live(10 * 60_000)])
      expect(carStatusNotes(r, false, NOW).hint).toBeNull()
  })

  it('offline with data 6 h old or more: the sleep note and the home Wi-Fi tip; younger data or no row: nothing', () => {
    expect(carStatusNotes(trip(2 * 24 * 3_600_000), false, NOW)).toEqual({ hint: null, sleepNote: SLEEP })
    expect(carStatusNotes(trip(10 * 3_600_000), false, NOW).sleepNote).toBe(SLEEP)
    expect(carStatusNotes(trip(6 * 3_600_000), false, NOW).sleepNote).toBe(SLEEP)
    expect(carStatusNotes(trip(6 * 3_600_000 - 1), false, NOW).sleepNote).toBeNull()
    expect(carStatusNotes(trip(2 * 3_600_000), false, NOW).sleepNote).toBeNull()
    expect(carStatusNotes(null, false, NOW).sleepNote).toBeNull()
  })

  it('a car parked overnight (a row 8 h old, «hace 8 h») already gets the note (lead, 2026-12-13)', () => {
    const t = trip(8 * 3_600_000)
    expect(describeCarStatus(t, NOW).when).toMatch(/hace 8 h$/)
    expect(carStatusNotes(t, false, NOW).sleepNote).toBe(SLEEP)
  })

  it('an online car never gets the sleep note', () => {
    expect(carStatusNotes(trip(9 * 24 * 3_600_000), true, NOW).sleepNote).toBeNull()
  })
})
