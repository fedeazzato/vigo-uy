// Issue #48: one read of the status row serves every Mi Vigo card (battery, odometer, firmware, remote switch). Before migration 0054
// the extra columns do not exist: the read falls back to the base columns instead of hiding the status.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { selects, answers } = vi.hoisted(() => ({
  selects: [] as string[],
  answers: [] as { data: unknown; error: unknown }[],
}))

vi.mock('./supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => {
        selects.push(cols)
        return {
          maybeSingle: () => {
            const next = answers.shift()
            if (next instanceof Error) return Promise.reject(next)
            return Promise.resolve(next ?? { data: null, error: { message: 'no answer' } })
          },
        }
      },
    }),
  },
}))

import { fetchCarStatus, resetCarStatusColumns } from './carStatus'

const ROW = { vehicle_id: 'v1', soc: 80 }
const MISSING = { code: '42703', message: 'column car_status.odometer_km does not exist' }

beforeEach(() => {
  selects.length = 0
  answers.length = 0
  resetCarStatusColumns()
})

describe('fetchCarStatus', () => {
  it('reads the status and the 0054 and 0141 columns in one request', async () => {
    answers.push({ data: { ...ROW, odometer_km: 18420, remote_on: true, fw_version: '1.4.2' }, error: null })
    const row = await fetchCarStatus()
    expect(selects).toHaveLength(1)
    expect(selects[0]).toContain('odometer_km, remote_on, fw_version, range_cycle')
    expect(row).toMatchObject({ vehicle_id: 'v1', odometer_km: 18420, remote_on: true, fw_version: '1.4.2' })
  })

  it('no row yet: null', async () => {
    answers.push({ data: null, error: null })
    expect(await fetchCarStatus()).toBeNull()
  })

  it('before migration 0054 it falls back to the base columns, and then stops asking for the missing ones', async () => {
    answers.push({ data: null, error: MISSING }, { data: null, error: MISSING }, { data: ROW, error: null })
    expect(await fetchCarStatus()).toEqual(ROW)
    expect(selects).toHaveLength(3)
    expect(selects[2]).not.toContain('odometer_km')
    answers.push({ data: ROW, error: null })
    await fetchCarStatus()
    expect(selects).toHaveLength(4) // one request: the base columns straight away
    expect(selects[3]).not.toContain('odometer_km')
  })

  it('before migration 0141 only the cycle is left out, and it is asked for once', async () => {
    const full = { ...ROW, odometer_km: 18420 }
    answers.push({ data: null, error: MISSING }, { data: full, error: null }, { data: full, error: null })
    expect(await fetchCarStatus()).toEqual(full)
    await fetchCarStatus()
    expect(selects).toHaveLength(3)
    expect(selects[0]).toContain('range_cycle')
    for (const s of selects.slice(1)) {
      expect(s).toContain('odometer_km')
      expect(s).not.toContain('range_cycle')
    }
  })

  it('a failure that is not a missing column keeps asking for the extra columns next time', async () => {
    answers.push({ data: null, error: { code: '57014', message: 'timeout' } }, { data: ROW, error: null })
    expect(await fetchCarStatus()).toEqual(ROW)
    answers.push({ data: { ...ROW, odometer_km: 1 }, error: null })
    expect(await fetchCarStatus()).toMatchObject({ odometer_km: 1 })
    expect(selects[2]).toContain('odometer_km')
  })

  it('any error on both reads (or a thrown one) is null: the card stays hidden', async () => {
    answers.push({ data: null, error: { message: 'x' } }, { data: null, error: { message: 'y' } })
    expect(await fetchCarStatus()).toBeNull()
    answers.push(new Error('network') as unknown as { data: unknown; error: unknown })
    answers.push(new Error('network') as unknown as { data: unknown; error: unknown })
    expect(await fetchCarStatus()).toBeNull()
  })
})
