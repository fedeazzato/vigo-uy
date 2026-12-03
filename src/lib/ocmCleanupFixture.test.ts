import { describe, it, expect } from 'vitest'
import { NAME_PAIRS, UNTOUCHED } from '../../supabase/functions/_shared/fixtures/nameCleanupPairs'

// The test data of the name cleanup (supabase/functions/_shared/stationCleanup.test.ts) is extracted from the migrations that
// defined the rules; this keeps it honest: if the fixture drifts from them, this fails.
const migrations = import.meta.glob<string>('../../supabase/migrations/003[45]_*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const sql = (prefix: string): string => Object.entries(migrations).find(([path]) => path.includes(`/${prefix}_`))?.[1] ?? ''

describe('the name cleanup fixture is extracted from migrations 0034 and 0035', () => {
  it('lists exactly the 59 names that 0035 wrote', () => {
    const written = [...sql('0035').matchAll(/set name = '((?:[^']|'')*)' where/g)].map((m) => m[1].replace(/''/g, "'"))
    expect(written).toHaveLength(59)
    expect(NAME_PAIRS.map((p) => p.after).sort()).toEqual([...written].sort())
  })

  it('accounts for every row of the 0034 seed (209) as a pair or as untouched', () => {
    const rows = sql('0034')
      .split('\n')
      .filter((line) => /^\s+\(\d+, '/.test(line))
    expect(rows).toHaveLength(209)
    for (const row of rows) {
      const [name, network] = [...row.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"))
      const known =
        NAME_PAIRS.some((p) => p.before === name && p.network === network) ||
        UNTOUCHED.some((u) => u.name === name && u.network === network)
      expect(known, `${network}: ${name}`).toBe(true)
    }
  })

})
