// Every migration that re-creates notifications_kind_check must keep every kind an earlier migration allowed: dropping one would make
// the re-creation fail on existing rows, or silently forbid a notice that code still writes. (0110 first rebuilt the list from 0098 and
// would have dropped 0103's family_admin_* kinds; this test holds the rule for every later migration.)
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** The kinds of each `add constraint notifications_kind_check check (kind in (...))`, in migration order. */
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

  it.each(lists.slice(1).map((l, i) => [l.name, lists[i].name, l.kinds, lists[i].kinds] as const))(
    '%s keeps every kind of %s',
    (_name, _prev, kinds, prevKinds) => {
      expect(prevKinds.filter((k) => !kinds.includes(k))).toEqual([])
    }
  )
})
