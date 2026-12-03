// specs/car-data-manifests.md: the data manifest as the moderator page reads it, and what publishing / withdrawing sends.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
const order = vi.hoisted(() => vi.fn())
vi.mock('./supabaseClient', () => ({
  supabase: { rpc, from: () => ({ select: () => ({ order: () => ({ limit: order }) }) }) },
}))

import {
  DATA_NOT_READY,
  dataLive,
  dataWithdrawQuestion,
  fetchDataCounts,
  fetchDataManifests,
  parseDataManifest,
  publishDataManifest,
  withdrawDataManifest,
  type CarDataManifestRow,
} from './carDataManifests'

const BASE = 'https://github.com/fedeazzato/vigo-releases/releases/download/d3/'
const H64 = 'a'.repeat(64)
const nl = String.fromCharCode(10)
const lines = (...l: string[]) => l.join(nl) + nl
const GOOD = [
  'vigo-data 1',
  'serial 3',
  'issued 1795000000',
  'expires 1797600000',
  'kill 0',
  'rollout 100 d3',
  'firmware 01.00.36',
  'kit kit-a 2',
  `file dir/one.bin 1000 ${H64} ${'b'.repeat(64)} recipe some-recipe a=1,2`,
  `file dir/two.bin 2000 ${H64} ${'c'.repeat(64)} recipe some-recipe a=3,4`,
  'kit kit-b 1',
  `file dir/three.bin 3000 ${H64} ${'d'.repeat(64)} blob three-id`,
  `source ${BASE}`,
  'end',
]
const text = (...edit: ((l: string[]) => string[])[]) => lines(...edit.reduce((l, f) => f(l), GOOD))
const without = (prefix: string) => (l: string[]) => l.filter((x) => !x.startsWith(prefix))
const replace = (from: string, to: string) => (l: string[]) => l.map((x) => (x.startsWith(from) ? to : x))
const err = (t: string) => {
  const r = parseDataManifest(t)
  return 'error' in r ? r.error : null
}

describe('parseDataManifest', () => {
  it('reads a well-formed manifest: the header, the kits and how many files each', () => {
    const r = parseDataManifest(text())
    if (!('summary' in r)) throw new Error(r.error)
    expect(r.summary).toMatchObject({
      serial: 3,
      issued: 1795000000,
      expires: 1797600000,
      kill: false,
      rolloutPercent: 100,
      rolloutSalt: 'd3',
      firmware: ['01.00.36'],
      source: BASE,
    })
    expect(r.summary.kits).toEqual([
      { id: 'kit-a', revision: 2, files: 2 },
      { id: 'kit-b', revision: 1, files: 1 },
    ])
  })

  it('reads a kill manifest', () => {
    const r = parseDataManifest(text(replace('kill', 'kill 1')))
    expect('summary' in r && r.summary.kill).toBe(true)
  })

  it.each([
    ['CRLF', text().replace(/\n/g, '\r\n'), /CRLF/],
    ['another header', text().replace('vigo-data 1', 'vigo-update 1'), /vigo-data 1/],
    ['no end', text().replace('end\n', ''), /"end"/],
    ['a repeated serial', text((l) => [...l.slice(0, 2), 'serial 4', ...l.slice(2)]), /"serial" está repetida/],
    ['a repeated source', text((l) => [...l.slice(0, 2), `source ${BASE}`, ...l.slice(2)]), /"source" está repetida/],
    ['no serial', text(without('serial')), /faltan/],
    ['no rollout', text(without('rollout')), /faltan/],
    ['a bad rollout percent', text(replace('rollout', 'rollout 101 d3')), /"rollout"/],
    ['a bad kill', text(replace('kill', 'kill 2')), /"kill"/],
    ['expires before issued', text(replace('expires', 'expires 1795000000')), /vence antes/],
    ['serial 0', text(replace('serial', 'serial 0')), /mayor que 0/],
    ['an unknown record', text((l) => [...l.slice(0, 2), 'after 2', ...l.slice(2)]), /desconocida/],
    ['an APK record', text((l) => [...l.slice(0, 2), 'app com.x 1 1 d', ...l.slice(2)]), /desconocida/],
    ['a file before a kit', text((l) => [...l.slice(0, 7), l[8], ...l.slice(7)]), /antes de un "kit"/],
    ['a kit without files', text((l) => [...l.slice(0, 8), 'kit kit-c 1', ...l.slice(8)]), /sin archivos/],
    ['a last kit without files', text((l) => [...l.slice(0, -2), 'kit kit-c 1', 'end']), /al menos un kit/],
    ['no kit at all', lines(...GOOD.slice(0, 7), 'end'), /al menos un kit/],
    ['a bad kit id', text(replace('kit kit-b', 'kit Kit-B 1')), /"kit"/],
    ['a short file line', text(replace('file dir/three', 'file dir/three.bin 3000')), /"file"/],
    ['a double space', text(replace('file dir/two', `file  dir/two.bin 2000 ${H64} ${H64} blob x`)), /"file"/],
    ['a source outside the releases repo', text(replace('source', 'source https://example.org/x/')), /"source"/],
    ['a non-ASCII character', text(replace('firmware', 'firmware 01.ñ')), /ASCII/],
    ['a blank line', text((l) => [...l.slice(0, 3), '', ...l.slice(3)]), /desconocida/],
    ['text after end', text() + 'kit x 1\n', /"end"/],
  ])('refuses %s', (_name, t, re) => {
    expect(err(t)).toMatch(re)
  })

  it('refuses a manifest over 64 KB', () => {
    expect(err(text((l) => [...l.slice(0, -1), ...Array.from({ length: 70 }, () => `firmware ${'x'.repeat(1000)}`), 'end']))).toBeTruthy()
  })
})

const row = (serial: number, o: Partial<CarDataManifestRow> = {}): CarDataManifestRow => ({
  id: `id${serial}`,
  channel: 'stable',
  serial,
  manifest: text(),
  signature: 'c2ln',
  is_kill: false,
  rollout_percent: 100,
  rollout_salt: 'd3',
  expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
  note: null,
  created_by: null,
  created_at: '2026-12-03T12:00:00Z',
  withdrawn_at: null,
  withdrawn_by: null,
  ...o,
})

describe('what is still offered', () => {
  it('not withdrawn and not expired', () => {
    expect(dataLive(row(1))).toBe(true)
    expect(dataLive(row(1, { withdrawn_at: '2026-12-04T00:00:00Z' }))).toBe(false)
    expect(dataLive(row(1, { expires_at: '2020-01-01T00:00:00Z' }))).toBe(false)
  })

  it('the withdraw question names what cars get instead', () => {
    const q = dataWithdrawQuestion(row(5), [row(5), row(4), row(3)])
    expect(q).toMatch(/Retirar el manifiesto de datos 5/)
    expect(q).toMatch(/pasan a ver el manifiesto 4/)
    expect(dataWithdrawQuestion(row(5), [row(5)])).toMatch(/no queda ningún manifiesto/)
    // a beta manifest was seen by beta cars only: an older stable one is what they get; a stable one is not replaced by a beta one
    expect(dataWithdrawQuestion(row(5), [row(5), row(4, { channel: 'beta' })])).toMatch(/no queda ningún/)
    expect(dataWithdrawQuestion(row(5, { channel: 'beta' }), [row(5), row(4, { channel: 'beta' })])).toMatch(/manifiesto 4/)
    expect(dataWithdrawQuestion(row(5), [row(5), row(4, { is_kill: true })])).toMatch(/\(un kill switch\)/)
  })
})

describe('talking to the server', () => {
  beforeEach(() => {
    rpc.mockReset()
    order.mockReset()
  })

  it('publishes with the four arguments of admin_publish_car_data', async () => {
    rpc.mockResolvedValue({ error: null })
    expect(await publishDataManifest({ channel: 'beta', manifest: 'm', signature: ' c2ln ', note: '' })).toBeNull()
    expect(rpc).toHaveBeenCalledWith('admin_publish_car_data', {
      p_channel: 'beta',
      p_manifest: 'm',
      p_signature: 'c2ln',
      p_note: '',
    })
  })

  it('a database without 0095 says so; the server own messages pass through', async () => {
    rpc.mockResolvedValue({ error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await publishDataManifest({ channel: 'beta', manifest: 'm', signature: 's', note: '' })).toBe(DATA_NOT_READY)
    rpc.mockResolvedValue({ error: { code: 'P0001', message: 'el serial 3 no es mayor que el último' } })
    expect(await publishDataManifest({ channel: 'beta', manifest: 'm', signature: 's', note: '' })).toMatch(/serial 3/)
  })

  it('withdraws by id', async () => {
    rpc.mockResolvedValue({ error: null })
    expect(await withdrawDataManifest('id1')).toBeNull()
    expect(rpc).toHaveBeenCalledWith('admin_withdraw_car_data', { p_id: 'id1' })
  })

  it('the table missing (site deployed before the migration) is not an error', async () => {
    order.mockResolvedValue({ data: null, error: { code: 'PGRST205', message: 'no table' } })
    expect(await fetchDataManifests()).toEqual({ rows: [], error: null, missing: true })
    order.mockResolvedValue({ data: [row(1)], error: null })
    expect((await fetchDataManifests()).rows).toHaveLength(1)
  })

  it('counts the cars that understand data; nothing before the migration', async () => {
    rpc.mockResolvedValue({ data: [{ cars: 5, with_data: 2 }], error: null })
    expect(await fetchDataCounts()).toEqual({ cars: 5, withData: 2 })
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'x' } })
    expect(await fetchDataCounts()).toBeNull()
  })
})
