// «Borrar mi cuenta» (issue #216, specs/account-deletion.md): the Edge Function's logic. A signed-in person sends
// {"v":1,"confirm":"BORRAR"}; the database checks the family rule and lists the families that go (account_delete_prepare, 0130), the
// Auth admin API deletes the account (every reference to it cascades or is set to null), and the database deletes those families when
// nobody is left in them (account_delete_finish). The database calls, the user lookup and the deletion are injected, and
// `account-delete/index.ts` only wires them, so Vitest tests this under Node and Deno runs it as is. Nothing personal is ever logged:
// only the stage that failed.
import type { Rpc } from './carDevice.ts'
import { DEFAULT_ALLOWED_ORIGINS } from './installerActivation.ts'

/** The word the person types on the page; the function asks for it too, so no stray call deletes an account. */
export const CONFIRM_WORD = 'BORRAR'
const MAX_BODY_BYTES = 1024

export type AccountDeleteError = 'bad_request' | 'unauthorized' | 'admin_with_members' | 'server'
export const ERROR_STATUS: Record<AccountDeleteError, number> = {
  bad_request: 400,
  unauthorized: 401,
  admin_with_members: 409,
  server: 500,
}

export interface AccountDeleteDeps {
  rpc: Rpc
  /** The user id of a JWT, or null (no user, bad token). */
  userId: (jwt: string) => Promise<string | null>
  /** Deletes the auth user; true when the account no longer exists. */
  deleteUser: (id: string) => Promise<boolean>
  /** Stages only, never an id, an e-mail or a database message. */
  log?: (message: string) => void
  allowedOrigins?: readonly string[]
}

function corsHeaders(origin: string | null, allowed: readonly string[]): Record<string, string> {
  const h: Record<string, string> = { Vary: 'Origin' }
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin
  return h
}

function reply(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors },
  })
}

function failure(error: AccountDeleteError, cors: Record<string, string>, extra: Record<string, unknown> = {}): Response {
  return reply(ERROR_STATUS[error], { ok: false, error, ...extra }, cors)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function handleAccountDelete(req: Request, deps: AccountDeleteDeps): Promise<Response> {
  const log = deps.log ?? (() => undefined)
  const cors = corsHeaders(req.headers.get('origin'), deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS)
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'apikey, authorization, x-client-info, content-type',
        'Access-Control-Max-Age': '86400',
      },
    })
  }
  if (req.method !== 'POST') return failure('bad_request', { ...cors, Allow: 'POST, OPTIONS' })

  // 1. signed in: the account is the one of the session, never one named in the body
  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? ''
  const user = jwt ? await deps.userId(jwt) : null
  if (!user || !UUID.test(user)) return failure('unauthorized', cors)

  // 2. the body: {"v":1,"confirm":"BORRAR"}, at most 1 KB
  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) return failure('bad_request', cors)
  const text = await req.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return failure('bad_request', cors)
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    return failure('bad_request', cors)
  }
  const b = (typeof body === 'object' && body !== null ? body : {}) as { v?: unknown; confirm?: unknown }
  if (b.v !== 1 || b.confirm !== CONFIRM_WORD) return failure('bad_request', cors)

  // 3. the family rule, and which families go with the account
  const prepared = await deps.rpc('account_delete_prepare', { p_user: user })
  if (prepared.error) {
    log('account-delete: prepare failed')
    return failure('server', cors)
  }
  const p = (prepared.data ?? {}) as { ok?: unknown; error?: unknown; others?: unknown; vehicles?: unknown }
  if (p.error === 'admin_with_members') return failure('admin_with_members', cors, { others: typeof p.others === 'number' ? p.others : null })
  if (p.ok !== true) {
    log('account-delete: prepare refused')
    return failure('server', cors)
  }
  const vehicles = Array.isArray(p.vehicles) ? p.vehicles.filter((v): v is string => typeof v === 'string' && UUID.test(v)) : []

  // 4. the account
  if (!(await deps.deleteUser(user))) {
    log('account-delete: deleting the auth user failed')
    return failure('server', cors)
  }

  // 5. the families nobody is left in. The account is already gone, so a failure here is logged and the answer stays ok; finish
  // only deletes families with no members, so running it again later is safe.
  if (vehicles.length > 0) {
    const finished = await deps.rpc('account_delete_finish', { p_vehicles: vehicles })
    if (finished.error) log('account-delete: finish failed; a family without members is left')
  }
  return reply(200, { ok: true }, cors)
}

/** Auth admin API: DELETE /auth/v1/admin/users/{id} with the service role key (what supabase-js auth.admin.deleteUser calls). */
export function authAdminDeleteUser(
  supabaseUrl: string,
  serviceKey: string,
  fetchFn: (url: string, init: RequestInit) => Promise<Response>
): (id: string) => Promise<boolean> {
  return async (id) => {
    if (!supabaseUrl || !serviceKey || !UUID.test(id)) return false
    const headers: Record<string, string> = { apikey: serviceKey }
    // Legacy service_role keys are JWTs (also sent as Bearer); the newer secret keys travel in `apikey` only (as serviceRpc.ts).
    if (serviceKey.startsWith('eyJ') && serviceKey.split('.').length === 3) headers.Authorization = `Bearer ${serviceKey}`
    try {
      const res = await fetchFn(`${supabaseUrl}/auth/v1/admin/users/${id}`, { method: 'DELETE', headers })
      // 404: already gone (a retry after a lost answer)
      return res.ok || res.status === 404
    } catch {
      return false
    }
  }
}
