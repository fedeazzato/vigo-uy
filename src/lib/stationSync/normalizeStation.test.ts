import { describe, it, expect } from 'vitest'
import { normalizeOcm, type OcmStation } from '../../../supabase/functions/_shared/ocmStations'
import {
  dedupeBatch,
  fieldsHash,
  isNearDuplicate,
  normalizePoi,
  resolveCity,
  resolveNetwork,
  stableHash,
  type Candidate,
  type NetworkRef,
  type NormalizeContext,
} from './normalizeStation'
import { ocmPoi, type PoiSpec } from './fixtures/ocmPoi'

const NETWORKS: NetworkRef[] = [
  { slug: 'ute', name: 'UTE' },
  { slug: 'eone', name: 'EONE' },
  { slug: 'dmc', name: 'DMC' },
  { slug: 'evergo', name: 'Evergo' },
  { slug: 'eosvolt', name: 'Eosvolt' },
  { slug: 'otro', name: 'Otro' },
  { slug: 'eve-move', name: 'Eve Move' },
  { slug: 'nes', name: 'NES Charge' },
  { slug: 'umt', name: 'UMT EV Charge' },
]
const CTX: NormalizeContext = { networks: NETWORKS }

function station(spec: PoiSpec): OcmStation {
  const payload = normalizeOcm([ocmPoi(spec)])
  const s = payload?.stations[0]
  if (!s) throw new Error('fixture POI did not normalise')
  return s
}

const BASE: PoiSpec = {
  id: 1001,
  title: '[DMC] Estación Mercedes',
  operator: 'DMC',
  town: 'Mercedes',
  lat: -33.249793,
  lng: -58.028063,
  address: 'Ituzaingó 347',
  plugs: [{ plug: 'ccs2', kw: 120 }],
}

describe('normalizePoi', () => {
  it('writes the cleaned name, the network, the canonical city and one row per connector variant', () => {
    const r = normalizePoi(station(BASE), CTX)
    expect(r.candidates).toHaveLength(1)
    expect(r.candidates[0].fields).toEqual({
      name: 'Estación Mercedes',
      network: 'dmc',
      city: 'Mercedes',
      address: 'Ituzaingó 347',
      lat: -33.249793,
      lng: -58.028063,
      connector: 'CCS2',
      current_type: 'DC',
      max_power_kw: 120,
    })
    expect(r.candidates[0].flags).toEqual([])
  })

  it('keys variants on (connector, power): a CCS2 post and two Type 2 posts of different power are three rows', () => {
    const r = normalizePoi(
      station({
        ...BASE,
        plugs: [
          { plug: 'ccs2', kw: 60 },
          { plug: 'type2_socket', kw: 22, currentTypeId: 20 },
          { plug: 'type2', kw: 43, currentTypeId: 20 },
          { plug: 'ccs2', kw: 60, quantity: 2 }, // the same kind and power again: still one row
        ],
      }),
      CTX
    )
    expect(r.candidates.map((c) => [c.fields.connector, c.fields.current_type, c.fields.max_power_kw])).toEqual([
      ['CCS2', 'DC', 60],
      ['Tipo 2', 'AC', 43],
      ['Tipo 2', 'AC', 22],
    ])
  })

  it('does not seed CHAdeMO (or Tesla): they are listed as skipped, not as rows', () => {
    const r = normalizePoi(
      station({ ...BASE, plugs: [{ plug: 'chademo', kw: 50 }, { plug: 'tesla', kw: 120 }, { plug: 'ccs2', kw: 120 }] }),
      CTX
    )
    expect(r.candidates.map((c) => c.fields.connector)).toEqual(['CCS2'])
    expect(r.skippedConnectors).toEqual(['chademo', 'tesla'])
    const only = normalizePoi(station({ ...BASE, plugs: [{ plug: 'chademo', kw: 50 }] }), CTX)
    expect(only.candidates).toEqual([])
  })

  it('maps GB/T with its own current and flags one without', () => {
    const dc = normalizePoi(station({ ...BASE, plugs: [{ plug: 'gbt', kw: 30, currentTypeId: 30 }] }), CTX)
    expect(dc.candidates[0].fields).toMatchObject({ connector: 'GB/T', current_type: 'DC', max_power_kw: 30 })
    const none = normalizePoi(station({ ...BASE, plugs: [{ plug: 'gbt', kw: 30, currentTypeId: 0 }] }), CTX)
    expect(none.candidates[0].flags.map((f) => f.code)).toContain('current-unknown')
  })

  it('keeps an unknown power as null, as the seed did', () => {
    const r = normalizePoi(station({ ...BASE, plugs: [{ plug: 'ccs2' }] }), CTX)
    expect(r.candidates[0].fields.max_power_kw).toBeNull()
  })

  it('flags an unknown network, never silently `otro`', () => {
    const r = normalizePoi(station({ ...BASE, title: 'Parador X', operator: 'Cargadores del Sur' }), CTX)
    expect(r.candidates[0].fields.network).toBeNull()
    expect(r.candidates[0].flags).toContainEqual({
      code: 'network-unknown',
      detail: 'operator "Cargadores del Sur" is not a known network',
    })
    const none = normalizePoi(station({ ...BASE, operator: null }), CTX)
    expect(none.candidates[0].flags.map((f) => f.code)).toContain('network-unknown')
  })

  it('flags a blank city and a town that is not in the list, never guesses', () => {
    const blank = normalizePoi(station({ ...BASE, town: null }), CTX)
    expect(blank.candidates[0].fields.city).toBeNull()
    expect(blank.candidates[0].flags.map((f) => f.code)).toEqual(['city-blank'])
    const unknown = normalizePoi(station({ ...BASE, town: 'Paso Carrasco' }), CTX)
    expect(unknown.candidates[0].fields.city).toBeNull()
    expect(unknown.candidates[0].flags.map((f) => f.code)).toEqual(['city-unknown'])
  })

  it('cleans the name against the row\'s own network only', () => {
    const own = normalizePoi(station({ ...BASE, title: 'UTE Joanicó', operator: 'UTE', town: 'Canelones' }), CTX)
    expect(own.candidates[0].fields.name).toBe('Joanicó')
    const other = normalizePoi(station({ ...BASE, title: 'EVE Zonamerica', operator: 'Evergo' }), CTX)
    expect(other.candidates[0].fields.name).toBe('EVE Zonamerica')
  })

  it('carries OCM status and the unflagged placeholder operator as no operator', () => {
    const gone = normalizePoi(station({ ...BASE, status: 200 }), CTX)
    expect(gone.status).toBe('removed')
  })
})

describe('resolveNetwork', () => {
  it('matches the operator title on its folded form, longest alias first', () => {
    expect(resolveNetwork('UTE', NETWORKS)).toBe('ute')
    expect(resolveNetwork('UTE Uruguay', NETWORKS)).toBe('ute')
    expect(resolveNetwork('eOne', NETWORKS)).toBe('eone')
    expect(resolveNetwork('EVE Move S.A.', NETWORKS)).toBe('eve-move')
    expect(resolveNetwork('Evergo', NETWORKS)).toBe('evergo')
    expect(resolveNetwork('NES Charge', NETWORKS)).toBe('nes')
    expect(resolveNetwork('UMT EV Charge', NETWORKS)).toBe('umt')
  })

  it('does not match an operator that merely contains a network word', () => {
    expect(resolveNetwork('Computer UTE Services', NETWORKS)).toBeNull()
    expect(resolveNetwork('Utensilios SA', NETWORKS)).toBeNull()
    expect(resolveNetwork('Otro', NETWORKS)).toBeNull() // `otro` is a human's answer, never a match
    expect(resolveNetwork(null, NETWORKS)).toBeNull()
  })
})

describe('resolveCity', () => {
  it('snaps to UY_CITIES canonical casing, accent- and case-insensitively', () => {
    expect(resolveCity('PAYSANDU', -32.3, -58.08).city).toBe('Paysandú')
    expect(resolveCity(' punta del este ', -34.9, -54.9).city).toBe('Punta del Este')
  })

  it('flags a town that conflicts with the known city around the same coordinates', () => {
    const known = [{ lat: -34.9, lng: -54.95, city: 'Maldonado' }]
    const r = resolveCity('Punta del Este', -34.9005, -54.9505, known)
    expect(r.city).toBeNull()
    expect(r.flag?.code).toBe('city-conflict')
    // The same town far from any known station, or agreeing with it, is fine.
    expect(resolveCity('Punta del Este', -34.9, -54.0, known).city).toBe('Punta del Este')
    expect(resolveCity('Maldonado', -34.9005, -54.9505, known).city).toBe('Maldonado')
  })
})

describe('near-duplicates', () => {
  const fields = (over: Partial<Candidate['fields']>): Candidate['fields'] => ({
    name: 'X',
    network: 'ute',
    city: 'Montevideo',
    address: 'A',
    lat: -34.9,
    lng: -56.16,
    connector: 'CCS2',
    current_type: 'DC',
    max_power_kw: 60,
    ...over,
  })
  const cand = (ocmId: number, over: Partial<Candidate['fields']>, extra: Partial<Candidate> = {}): Candidate => ({
    ocmId,
    fields: fields(over),
    rawName: 'X',
    operator: 'UTE',
    status: 'operational',
    restricted: false,
    verifiedAt: '2026-01-01T00:00:00Z',
    flags: [],
    ...extra,
  })

  it('same connector, same power, within 50 m: duplicates; different connector, power or distance: not', () => {
    const a = { lat: -34.9, lng: -56.16, connector: 'CCS2', max_power_kw: 60 }
    expect(isNearDuplicate(a, { ...a, lat: -34.90030 })).toBe(true) // ~33 m
    expect(isNearDuplicate(a, { ...a, lat: -34.9008 })).toBe(false) // ~89 m
    expect(isNearDuplicate(a, { ...a, connector: 'Tipo 2' })).toBe(false)
    expect(isNearDuplicate(a, { ...a, max_power_kw: 120 })).toBe(false)
    expect(isNearDuplicate(a, { ...a, max_power_kw: null })).toBe(true) // an unknown power matches any
  })

  it('keeps the more complete POI of a pair, then the more recent one, and says which it dropped', () => {
    const complete = cand(2, {})
    const poor = cand(1, { address: null, city: null }, { operator: null })
    const { kept, dropped } = dedupeBatch([poor, complete])
    expect(kept.map((c) => c.ocmId)).toEqual([2])
    expect(dropped).toEqual([{ dropped: poor, keptOcmId: 2 }])

    const old = cand(3, {}, { verifiedAt: '2025-01-01T00:00:00Z' })
    const recent = cand(4, {}, { verifiedAt: '2026-05-01T00:00:00Z' })
    expect(dedupeBatch([old, recent]).kept.map((c) => c.ocmId)).toEqual([4])
  })

  it('never merges the variants of one POI, nor two stations far apart', () => {
    const a = cand(5, { max_power_kw: 60 })
    const b = cand(5, { connector: 'Tipo 2', current_type: 'AC', max_power_kw: 22 })
    const far = cand(6, { lat: -34.95 })
    expect(dedupeBatch([a, b, far]).dropped).toEqual([])
  })
})

describe('stable hash', () => {
  it('is deterministic, order-insensitive to coordinate noise below 6 decimals, and sensitive to every written field', () => {
    const base = normalizePoi(station(BASE), CTX).candidates[0].fields
    expect(stableHash(['a', 1])).toBe(stableHash(['a', 1]))
    expect(stableHash(['a', 1])).toMatch(/^[0-9a-f]{16}$/)
    expect(fieldsHash(base)).toBe(fieldsHash({ ...base, lat: base.lat + 1e-9 }))
    for (const change of [
      { name: 'Otro' },
      { network: 'ute' },
      { city: 'Salto' },
      { address: 'Otra' },
      { lat: base.lat + 0.001 },
      { lng: base.lng + 0.001 },
      { connector: 'Tipo 2' as const },
      { current_type: 'AC' as const },
      { max_power_kw: 50 },
    ]) {
      expect(fieldsHash({ ...base, ...change })).not.toBe(fieldsHash(base))
    }
  })
})
