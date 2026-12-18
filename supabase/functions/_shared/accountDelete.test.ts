// @vitest-environment node
// specs/account-deletion.md, the function side: a fake database and a fake Auth admin API stand in (the SQL itself is checked against
// every migration in scripts/db-checks/account_deletion.mjs).
import { describe, it, expect, vi } from 'vitest'
import { CONFIRM_WORD, authAdminDeleteUser, handleAccountDelete } from './accountDelete'
import type { Rpc, RpcResult } from './carDevice'

const USER = '11111111-2222-4333-8444-555555555555'
const FAMILY = '66666666-7777-4888-8999-000000000000'

function deps(prepare: RpcResult = { data: { ok: true, vehicles: [FAMILY] }, error: null }, deleted = true) {
  const rpc = vi.fn<Rpc>((fn) => Promise.resolve(fn === 'account_delete_prepare' ? prepare : { data: 1, error: null }))
  const deleteUser = vi.fn<(id: string) => Promise<boolean>>(() => Promise.resolve(deleted))
  const log = vi.fn<(message: string) => void>()
  const userId = vi.fn<(jwt: string) => Promise<string | null>>((jwt) => Promise.resolve(jwt === 'good' ? USER : null))
  return { rpc, deleteUser, log, userId }
}

const post = (body: unknown, jwt = 'good', headers: Record<string, string> = {}) =>
  new Request('https://x/functions/v1/account-delete', {
    method: 'POST',
    headers: { authorization: `Bearer ${jwt}`, origin: 'https://fedeazzato.github.io', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const json = async (r: Response) => (await r.json()) as Record<string, unknown>

describe('handleAccountDelete', () => {
  it('deletes the signed-in account and then the families nobody is left in', async () => {
    const d = deps()
    const r = await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)
    expect(r.status).toBe(200)
    expect(await json(r)).toEqual({ ok: true })
    expect(r.headers.get('access-control-allow-origin')).toBe('https://fedeazzato.github.io')
    expect(d.rpc.mock.calls.map((c) => c[0])).toEqual(['account_delete_prepare', 'account_delete_finish'])
    expect(d.rpc.mock.calls[0][1]).toEqual({ p_user: USER })
    expect(d.rpc.mock.calls[1][1]).toEqual({ p_vehicles: [FAMILY] })
    expect(d.deleteUser).toHaveBeenCalledWith(USER)
    // prepare, then the account, then finish
    expect(d.deleteUser.mock.invocationCallOrder[0]).toBeGreaterThan(d.rpc.mock.invocationCallOrder[0])
    expect(d.deleteUser.mock.invocationCallOrder[0]).toBeLessThan(d.rpc.mock.invocationCallOrder[1])
  })

  it('does not call finish when no family goes (a member of a family)', async () => {
    const d = deps({ data: { ok: true, vehicles: [] }, error: null })
    expect((await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)).status).toBe(200)
    expect(d.rpc).toHaveBeenCalledTimes(1)
  })

  it('refuses without a session, and never takes the account from the body', async () => {
    const d = deps()
    expect((await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD, user: USER }, 'bad'), d)).status).toBe(401)
    const noAuth = new Request('https://x', { method: 'POST', body: JSON.stringify({ v: 1, confirm: CONFIRM_WORD }) })
    expect((await handleAccountDelete(noAuth, d)).status).toBe(401)
    expect(d.rpc).not.toHaveBeenCalled()
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('refuses without the confirmation word, a wrong version, bad JSON or a large body', async () => {
    const d = deps()
    for (const body of [{ v: 1 }, { v: 1, confirm: 'borrar' }, { v: 2, confirm: CONFIRM_WORD }, 'not json', { v: 1, confirm: CONFIRM_WORD, pad: 'x'.repeat(2000) }]) {
      expect((await handleAccountDelete(post(body), d)).status).toBe(400)
    }
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('refuses an administrator with members (409) and deletes nothing', async () => {
    const d = deps({ data: { error: 'admin_with_members', others: 2 }, error: null })
    const r = await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)
    expect(r.status).toBe(409)
    expect(await json(r)).toEqual({ ok: false, error: 'admin_with_members', others: 2 })
    expect(d.deleteUser).not.toHaveBeenCalled()
  })

  it('answers server when the database or the Auth API fails, and logs only the stage', async () => {
    let d = deps({ data: null, error: '500 boom' })
    expect((await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)).status).toBe(500)
    expect(d.deleteUser).not.toHaveBeenCalled()
    d = deps(undefined, false)
    expect((await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)).status).toBe(500)
    expect(d.rpc).toHaveBeenCalledTimes(1) // no finish while the account still exists
    expect(d.log.mock.calls.flat().join(' ')).not.toContain(USER)
  })

  it('still answers ok when the account is gone but finish fails (it is logged; finish can run again)', async () => {
    const d = deps()
    d.rpc.mockImplementation((fn) =>
      Promise.resolve(fn === 'account_delete_prepare' ? { data: { ok: true, vehicles: [FAMILY] }, error: null } : { data: null, error: 'x' })
    )
    expect((await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }), d)).status).toBe(200)
    expect(d.log).toHaveBeenCalledWith('account-delete: finish failed; a family without members is left')
  })

  it('answers the preflight, and gives no CORS grant to an unknown origin', async () => {
    const d = deps()
    const pre = await handleAccountDelete(new Request('https://x', { method: 'OPTIONS', headers: { origin: 'https://fedeazzato.github.io' } }), d)
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
    const r = await handleAccountDelete(post({ v: 1, confirm: CONFIRM_WORD }, 'good', { origin: 'https://evil.example' }), deps())
    expect(r.headers.get('access-control-allow-origin')).toBeNull()
    expect((await handleAccountDelete(new Request('https://x', { method: 'GET' }), d)).status).toBe(400)
  })
})

describe('authAdminDeleteUser', () => {
  it('calls DELETE /auth/v1/admin/users/{id} with the service key, and takes 404 as already gone', async () => {
    const fetchFn = vi.fn<(u: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response(null, { status: 200 })))
    const del = authAdminDeleteUser('https://p.supabase.co', 'sb_secret_x', fetchFn)
    expect(await del(USER)).toBe(true)
    expect(fetchFn).toHaveBeenCalledWith(`https://p.supabase.co/auth/v1/admin/users/${USER}`, {
      method: 'DELETE',
      headers: { apikey: 'sb_secret_x' },
    })
    expect(await authAdminDeleteUser('https://p', 'k', () => Promise.resolve(new Response(null, { status: 404 })))(USER)).toBe(true)
    expect(await authAdminDeleteUser('https://p', 'k', () => Promise.resolve(new Response(null, { status: 500 })))(USER)).toBe(false)
    expect(await authAdminDeleteUser('https://p', 'k', () => Promise.reject(new Error('down')))(USER)).toBe(false)
    expect(await authAdminDeleteUser('https://p', 'k', fetchFn)('not-a-uuid')).toBe(false)
  })

  it('sends a legacy JWT service key as Bearer too', async () => {
    const fetchFn = vi.fn<(u: string, init: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response(null, { status: 200 })))
    await authAdminDeleteUser('https://p', 'eyJa.eyJb.c', fetchFn)(USER)
    expect(fetchFn.mock.calls[0][1]).toEqual({ method: 'DELETE', headers: { apikey: 'eyJa.eyJb.c', Authorization: 'Bearer eyJa.eyJb.c' } })
  })
})
