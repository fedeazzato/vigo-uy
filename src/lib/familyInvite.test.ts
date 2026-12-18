// Family invites by a single-use link (issue #214, migration 0121): the link, the code read back from it, the permission sent with
// the invite, the fallbacks before the migration, the preview and the join.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args?: unknown) => Promise<{ data: unknown; error: unknown }>>(),
}))
vi.mock('./supabaseClient', () => ({ supabase: { rpc: (name: string, args?: unknown) => h.rpc(name, args) } }))

import {
  createFamilyInvite,
  fetchInvitePreview,
  INVITE_NOT_VALID,
  INVITE_TTL_HOURS,
  inviteLink,
  inviteShareText,
  joinFamily,
  JOIN_PATH,
  readInviteCode,
} from './familyInvite'

const MISSING = { code: 'PGRST202', message: 'Could not find the function public.create_family_invite(p_role)' }

beforeEach(() => {
  h.rpc.mockReset()
})

describe('the link', () => {
  it('is the site address, the hash route and the code', () => {
    expect(inviteLink('ABCD2345', 'https://example.org', '/vigo-uy/')).toBe(
      'https://example.org/vigo-uy/#/mi-vigo/familia/unirse?c=ABCD2345'
    )
    expect(JOIN_PATH).toBe('/mi-vigo/familia/unirse')
  })

  it('the share text carries the link, one person and the expiry; never asks to type a code', () => {
    const t = inviteShareText('https://example.org/x')
    expect(t).toContain('https://example.org/x')
    expect(t).toContain('una persona')
    expect(t).toContain(`${INVITE_TTL_HOURS} h`)
    expect(t).not.toMatch(/escrib|código/i)
  })

  it('reads the code back: letters and digits, upper case, eight of them', () => {
    expect(readInviteCode('abcd-2345')).toBe('ABCD2345')
    expect(readInviteCode('ABCD 2345')).toBe('ABCD2345')
    expect(readInviteCode('ABC')).toBeNull()
    expect(readInviteCode(null)).toBeNull()
  })
})

describe('createFamilyInvite', () => {
  it('sends the permission and returns it', async () => {
    h.rpc.mockResolvedValue({ data: [{ code: 'ABCD2345', expires_at: 'x', car_role: 'control' }], error: null })
    const r = await createFamilyInvite('control')
    expect(h.rpc).toHaveBeenCalledWith('create_family_invite', { p_role: 'control' })
    expect(r).toEqual({ invite: { code: 'ABCD2345', expiresAt: 'x', role: 'control' }, error: null })
  })

  it('before 0121: «Solo ver» falls back to the old function; «control» says it is not possible yet', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: MISSING })
    h.rpc.mockResolvedValueOnce({ data: [{ code: 'ABCD2345', expires_at: 'x' }], error: null })
    const view = await createFamilyInvite('view')
    expect(h.rpc).toHaveBeenLastCalledWith('create_family_invite', {})
    expect(view.invite).toEqual({ code: 'ABCD2345', expiresAt: 'x', role: 'view' })

    h.rpc.mockResolvedValueOnce({ data: null, error: MISSING })
    const control = await createFamilyInvite('control')
    expect(control.invite).toBeNull()
    expect(control.error).toMatch(/Todavía no se puede invitar con control/)
  })

  it('passes the server\'s refusal through', async () => {
    h.rpc.mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'Solo quien administra la familia puede invitar con permiso de control.' },
    })
    expect((await createFamilyInvite('control')).error).toBe(
      'Solo quien administra la familia puede invitar con permiso de control.'
    )
  })
})

describe('preview and join', () => {
  it('maps the preview', async () => {
    h.rpc.mockResolvedValue({
      data: {
        ok: true,
        inviter: 'Ana',
        car_role: 'control',
        expires_at: 'x',
        already_member: false,
        must_hand_over: false,
        others_in_my_family: 2,
      },
      error: null,
    })
    const r = await fetchInvitePreview('ABCD2345')
    expect(h.rpc).toHaveBeenCalledWith('family_invite_preview', { p_code: 'ABCD2345' })
    expect(r.preview).toEqual({
      ok: true,
      inviter: 'Ana',
      role: 'control',
      expiresAt: 'x',
      alreadyMember: false,
      mustHandOver: false,
      othersInMyFamily: 2,
    })
  })

  it('before 0121 the preview is unavailable, not an error', async () => {
    h.rpc.mockResolvedValue({ data: null, error: MISSING })
    expect(await fetchInvitePreview('ABCD2345')).toEqual({ available: false, preview: null, error: null })
  })

  it('a link that does not work (null) says so; a working one joins', async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: null })
    expect((await joinFamily('ABCD2345')).error).toBe(INVITE_NOT_VALID)
    h.rpc.mockResolvedValueOnce({ data: 'v1', error: null })
    expect((await joinFamily('ABCD2345')).error).toBeNull()
    expect(h.rpc).toHaveBeenLastCalledWith('join_vehicle_by_code', { code: 'ABCD2345' })
  })
})
