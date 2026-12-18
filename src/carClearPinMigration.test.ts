// specs/car-clear-pin.md (#220): migration 0112 and the two other places that list the order kinds and result codes (the car-device Edge
// Function, which accepts the car's codes, and the page, which says them in words) stay in step. The behaviour itself is checked in PGlite by
// scripts/db-checks/car_clear_pin.mjs.
import { describe, it, expect } from 'vitest'
import { ORDER_RESULT_CODES } from '../supabase/functions/_shared/carDevice'
import { orderKindLabel, RESULT_WORDS } from './lib/carRemote'

const FILES = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const sql = (
  Object.entries(FILES).find(([name]) => name.endsWith('/0112_car_clear_pin.sql'))?.[1] ?? ''
).replace(/\r/g, '')
const code = sql.replace(/--.*$/gm, '')

const list = (re: RegExp): string[] => {
  const m = re.exec(code)
  if (!m) throw new Error('list not found: ' + re.source)
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])
}

describe('migration 0112 (clear_pin)', () => {
  it('adds clear_pin to the table check and to create_car_order, and nothing else', () => {
    const table = list(/car_orders_kind_check\s+check \(kind in \(([^)]*)\)/)
    const fn = list(/p_kind not in \(([^)]*)\)/)
    expect(table).toEqual(fn)
    expect(table).toEqual([
      'windows_open_all',
      'windows_close_all',
      'ventilate',
      'charge_limit',
      'charge_stop',
      'navigate',
      'clear_pin',
    ])
  })

  it('the car codes the function accepts are the ones the Edge Function accepts, and the page says each in words', () => {
    const accepted = list(/p_code not in \(([^)]*)\)/)
    expect([...accepted].sort()).toEqual([...ORDER_RESULT_CODES].sort())
    const table = list(/car_orders_result_code_check check \(result_code in \(([^)]*)\)\)/)
    expect([...table].sort()).toEqual([...accepted, 'not_picked_up', 'superseded'].sort())
    for (const c of table.filter((c) => c !== 'ok')) expect(RESULT_WORDS[c], c).toBeTruthy()
  })

  it('carries the role-trigger fix of #224 with 0110 body (either may land first)', () => {
    expect(code).toMatch(
      /if tg_table_name = 'car_devices' and tg_op = 'UPDATE' then\n\s+if new\.revoked_at is not distinct from old\.revoked_at then/
    )
  })

  it('names the order in words', () => {
    expect(orderKindLabel({ kind: 'clear_pin', args: {} })).toBe('Quitar el PIN')
  })

  it('grants nothing to anon', () => {
    expect(code).not.toMatch(/grant [^;]* to [^;]*anon/)
  })
})
