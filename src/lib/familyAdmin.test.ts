// «Pasar la administración» (#213, migration 0120): the client reads its open offer and calls the three functions.
import { describe, it, expect, vi, beforeEach } from 'vitest'

interface Holder {
  result: { data: unknown[] | null; error: unknown }
  throws: boolean
  rpc: ReturnType<typeof vi.fn<(...a: unknown[]) => Promise<{ data: unknown; error: unknown }>>>
}
const h = vi.hoisted((): Holder => ({
  result: { data: [], error: null },
  throws: false,
  rpc: vi.fn<(...a: unknown[]) => Promise<{ data: unknown; error: unknown }>>(),
}))

vi.mock('./supabaseClient', () => {
  const q = {
    select: () => q,
    is: () => q,
    gt: () => q,
    order: () => q,
    limit: () => (h.throws ? Promise.reject(new Error('boom')) : Promise.resolve(h.result)),
  }
  return { supabase: { from: () => q, rpc: (...a: unknown[]) => h.rpc(...a) } }
})

import {
  answerFamilyAdminOffer,
  cancelFamilyAdminOffer,
  fetchOpenHandover,
  FAMILY_PERMISSIONS,
  offerFamilyAdmin,
} from './familyAdmin'

beforeEach(() => {
  h.result = { data: [], error: null }
  h.throws = false
  h.rpc.mockReset()
  h.rpc.mockResolvedValue({ data: null, error: null })
})

describe('fetchOpenHandover', () => {
  it('maps the open offer', async () => {
    h.result = {
      data: [
        { id: 'o1', from_user: 'u1', to_user: 'u2', by_moderator: false, expires_at: '2026-12-25T00:00:00Z' },
      ],
      error: null,
    }
    expect(await fetchOpenHandover()).toEqual({
      available: true,
      offer: {
        id: 'o1',
        fromUser: 'u1',
        toUser: 'u2',
        byModerator: false,
        expiresAt: '2026-12-25T00:00:00Z',
      },
    })
  })

  it('no open offer: available, nothing to show', async () => {
    expect(await fetchOpenHandover()).toEqual({ available: true, offer: null })
  })

  it('before migration 0120 (the table is missing) or on any failure: unavailable, never throws', async () => {
    h.result = { data: null, error: { message: 'relation does not exist', code: '42P01' } }
    expect(await fetchOpenHandover()).toEqual({ available: false, offer: null })
    h.throws = true
    expect(await fetchOpenHandover()).toEqual({ available: false, offer: null })
  })
})

describe('the calls', () => {
  it('offer, cancel and answer call the 0120 functions with their arguments', async () => {
    await offerFamilyAdmin('u2')
    expect(h.rpc).toHaveBeenLastCalledWith('offer_family_admin', { p_user: 'u2' })
    await offerFamilyAdmin('u2', 'Lo pidió Beto')
    expect(h.rpc).toHaveBeenLastCalledWith('offer_family_admin', { p_user: 'u2', p_reason: 'Lo pidió Beto' })
    await cancelFamilyAdminOffer()
    expect(h.rpc).toHaveBeenLastCalledWith('cancel_family_admin_offer')
    await answerFamilyAdminOffer('o1', true)
    expect(h.rpc).toHaveBeenLastCalledWith('answer_family_admin_offer', { p_id: 'o1', p_accept: true })
  })

  it("passes the server's own sentence through", async () => {
    h.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Antes de irte, pasale la administración a alguien de tu familia.' },
    })
    expect((await answerFamilyAdminOffer('o1', true)).error).toBe(
      'Antes de irte, pasale la administración a alguien de tu familia.'
    )
  })
})

describe('FAMILY_PERMISSIONS', () => {
  it('the administrator may do everything; control everything but managing people; view only sees', () => {
    for (const row of FAMILY_PERMISSIONS) expect(row.who.admin).toBe(true)
    expect(FAMILY_PERMISSIONS.filter((r) => r.who.view).map((r) => r.what)).toEqual([
      'Estado, avisos y datos',
    ])
    expect(FAMILY_PERMISSIONS.filter((r) => !r.who.control).map((r) => r.what)).toEqual([
      'Invitar con control',
      'Permisos, quitar a alguien',
      'Pasar la administración',
    ])
  })
})
