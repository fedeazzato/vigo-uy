// Every migration that re-creates notifications_kind_check must keep every kind an earlier migration allowed: dropping one would make
// the re-creation fail on existing rows, or silently forbid a notice that code still writes. Each list is compared with the union of
// all the lists before it, so a new migration that copies an older list cannot drop a kind added in between.
import { describe, it, expect } from 'vitest'
import { NOTIFICATION_ICON } from './lib/notifications'

const FILES = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/**
 * Kinds a list may lack because the migration that adds them was APPLIED after it although its number is lower. 0110 (car_released,
 * #210) was written in parallel with 0120 and applied after it, and 0110's list already holds 0120's two family_admin_* kinds.
 */
const APPLIED_LATER: Record<string, string[]> = {
  '0120_family_admin_handover.sql': ['car_released'],
}

/** The kinds of each `add constraint notifications_kind_check check (kind in (...))`, in file order. */
const lists = Object.entries(FILES)
  .sort(([a], [b]) => a.localeCompare(b))
  .flatMap(([name, sql]) => {
    const code = sql.replace(/\r/g, '').replace(/--.*$/gm, '')
    return [...code.matchAll(/notifications_kind_check\s+check\s*\(\s*kind in \(([^)]*)\)/g)].map((m) => ({
      name: name.split('/').pop() ?? name,
      kinds: [...m[1].matchAll(/'([a-z_]+)'/g)].map((k) => k[1]),
    }))
  })

describe('notifications_kind_check across migrations', () => {
  it('is found in several migrations', () => {
    expect(lists.length).toBeGreaterThan(3)
  })

  it.each(
    lists.slice(1).map((l, i) => [l.name, l.kinds, lists.slice(0, i + 1).flatMap((p) => p.kinds)] as const)
  )('%s keeps every kind of the lists before it', (name, kinds, before) => {
    const allowed = APPLIED_LATER[name] ?? []
    expect([...new Set(before)].filter((k) => !kinds.includes(k) && !allowed.includes(k))).toEqual([])
  })

  it('the site knows every kind the database allows', () => {
    const all = [...new Set(lists.flatMap((l) => l.kinds))].sort()
    expect(Object.keys(NOTIFICATION_ICON).sort()).toEqual(all)
  })
})
