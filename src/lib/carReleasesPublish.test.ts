// specs/car-updates-incremental.md: what publishing sends, so it stays safe on a database from before steps (0091).
import { describe, it, expect, vi, beforeEach } from 'vitest'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('./supabaseClient', () => ({ supabase: { rpc } }))

import { publishRelease, STEPS_NOT_READY } from './carReleases'

const args = {
  channel: 'beta' as const,
  manifest: 'vigo-update 1\nend\n',
  signature: ' c2ln ',
  downloadBase: 'https://github.com/fedeazzato/vigo-releases/releases/download/r9/ ',
  note: '',
}

describe('publishRelease', () => {
  beforeEach(() => {
    rpc.mockReset()
    rpc.mockResolvedValue({ error: null })
  })

  it('a fully contained release sends nothing new', async () => {
    expect(await publishRelease(args)).toBeNull()
    expect(Object.keys(rpc.mock.calls[0][1] as Record<string, unknown>)).toEqual([
      'p_channel',
      'p_manifest',
      'p_signature',
      'p_download_base',
      'p_note',
    ])
  })

  it('a step sends p_after; a confirmation sends p_confirm', async () => {
    await publishRelease({ ...args, after: 8, confirm: false })
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_after: 8 })
    expect(rpc.mock.calls[0][1]).not.toHaveProperty('p_confirm')
    await publishRelease({ ...args, confirm: true, cap: 0 })
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_confirm: true, p_cap: 0 })
  })

  it('a database from before steps refuses a step with a clear message', async () => {
    rpc.mockResolvedValue({ error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await publishRelease({ ...args, after: 8 })).toBe(STEPS_NOT_READY)
  })

  it("passes the server's own messages through", async () => {
    rpc.mockResolvedValue({ error: { code: 'P0001', message: 'Confirmación necesaria: algo.' } })
    expect(await publishRelease(args)).toBe('Confirmación necesaria: algo.')
  })
})
