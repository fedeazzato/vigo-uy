import { describe, it, expect } from 'vitest'
import { cleanStationName, labelsForNetwork } from './cleanName'
import fixture from './fixtures/nameCleanup.json'

// The 59 reviewed pairs of migration 0035 (before = the seed's name of 0034, after = what 0035 wrote), plus the 150 seeded
// names it left alone. If a rule drifts, this suite fails: that is its job.
const pairs = fixture.pairs as { network: string; before: string; after: string }[]
const untouched = fixture.untouched as { network: string; name: string }[]

const migrations = import.meta.glob<string>('../../../supabase/migrations/003[45]_*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const sql = (prefix: string): string =>
  Object.entries(migrations).find(([path]) => path.includes(`/${prefix}_`))?.[1] ?? ''

const clean = (name: string, network: string) => cleanStationName(name, labelsForNetwork(network)).name

describe('the fixture is really extracted from the migrations', () => {
  it('lists the 59 names that 0035 wrote, and nothing else', () => {
    const written = [...sql('0035').matchAll(/set name = '((?:[^']|'')*)' where/g)].map((m) => m[1].replace(/''/g, "'"))
    expect(written).toHaveLength(59)
    expect(pairs.map((p) => p.after).sort()).toEqual([...written].sort())
  })

  it('lists every row of the 0034 seed (209) as a pair or as untouched', () => {
    const seedRows = sql('0034')
      .split('\n')
      .filter((line) => /^\s+\(\d+, '/.test(line))
    expect(seedRows).toHaveLength(209)
    expect(pairs).toHaveLength(59)
    // Untouched is deduplicated by (network, name); every seed name must be found in one of the two lists.
    for (const row of seedRows) {
      const quoted = [...row.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replace(/''/g, "'"))
      const [name, network] = quoted
      const known =
        pairs.some((p) => p.before === name && p.network === network) ||
        untouched.some((u) => u.name === name && u.network === network)
      expect(known, `${network}: ${name}`).toBe(true)
    }
  })
})

describe('cleanStationName: the 59 reviewed before/after pairs', () => {
  it.each(pairs.map((p) => [p.network, p.before, p.after]))('%s: "%s" -> "%s"', (network, before, after) => {
    expect(clean(before, network)).toBe(after)
  })

  it('leaves every other seeded name exactly as it was', () => {
    for (const u of untouched) expect(clean(u.name, u.network), `${u.network}: ${u.name}`).toBe(u.name)
  })
})

describe('cleanStationName: edge cases', () => {
  it('strips the longest label first, so "UTE Uruguay" leaves no dangling "Uruguay"', () => {
    expect(clean('UTE Uruguay Joanicó', 'ute')).toBe('Joanicó')
    expect(clean('[UTE Uruguay] Ta-Ta Rocha', 'ute')).toBe('Ta-Ta Rocha')
    expect(clean('ute uruguay Pinamar', 'ute')).toBe('Pinamar')
  })

  it('treats [EOne] and [EONE] and eOne alike (case-insensitive), brackets or not', () => {
    for (const before of ['[EOne] Axion Valdense', '[EONE] Axion Valdense', 'EONE Axion Valdense', 'eOne Axion Valdense']) {
      expect(clean(before, 'eone')).toBe('Axion Valdense')
    }
  })

  it("never strips another network's label: a name that starts with another operator's word stays", () => {
    expect(clean('EVE Zonamerica', 'evergo')).toBe('EVE Zonamerica')
    expect(clean('UTE Joanicó', 'eone')).toBe('UTE Joanicó')
    expect(clean('[DMC] Estación Mercedes', 'ute')).toBe('[DMC] Estación Mercedes')
  })

  it('flags a leading bracketed tag that is not the row\'s own network, never strips it', () => {
    const r = cleanStationName('[DMC] Estación Mercedes', labelsForNetwork('ute'))
    expect(r.flags).toEqual(['foreign-tag'])
    expect(r.removed).toBeNull()
  })

  it('keeps brand and host names that are not the network', () => {
    expect(clean('Ancap Rocha', 'ute')).toBe('Ancap Rocha')
    expect(clean('TaTa Tacuarembó', 'ute')).toBe('TaTa Tacuarembó')
    expect(clean('Estación Mercedes', 'dmc')).toBe('Estación Mercedes')
    expect(clean('Terminal Piriápolis', 'ute')).toBe('Terminal Piriápolis')
  })

  it('only strips a whole word: "UTEX Foo" and "Utensilios" stay', () => {
    expect(clean('UTEX Foo', 'ute')).toBe('UTEX Foo')
    expect(clean('Utensilios', 'ute')).toBe('Utensilios')
  })

  it('collapses double spaces, also in names with nothing to strip', () => {
    expect(clean('UTE Terminal del Cerro  2', 'ute')).toBe('Terminal del Cerro 2')
    expect(clean('Playa   Pascual ', 'eve-move')).toBe('Playa Pascual')
  })

  it('never leaves an empty name: a name that is only the label is kept and flagged', () => {
    const labels = labelsForNetwork('ute')
    expect(cleanStationName('UTE', labels)).toMatchObject({ name: 'UTE', removed: null, flags: ['only-label'] })
    expect(cleanStationName('[UTE]', labels)).toMatchObject({ name: '[UTE]', removed: null, flags: ['only-label'] })
  })

  it('strips one prefix only', () => {
    expect(clean('[UTE] UTE Centro', 'ute')).toBe('UTE Centro')
  })

  it('reports what it removed', () => {
    expect(cleanStationName('[EOne] Axion Valdense', labelsForNetwork('eone')).removed).toBe('[EOne]')
    expect(cleanStationName('UTE Joanicó', labelsForNetwork('ute')).removed).toBe('UTE')
  })

  it('a network with no labels (otro) strips nothing', () => {
    expect(clean('UTE Joanicó', 'otro')).toBe('UTE Joanicó')
  })
})

describe('labelsForNetwork', () => {
  it('orders longest first and adds the network display name once', () => {
    expect(labelsForNetwork('ute', 'UTE')).toEqual(['UTE Uruguay', 'UTE'])
    expect(labelsForNetwork('nes', 'NES Charge')).toEqual(['NES Charge', 'NES'])
    expect(labelsForNetwork('dmc', 'DMC Uruguay')).toEqual(['DMC Uruguay', 'DMC'])
  })
})
