// «Enviar al auto» from a shared link (issue #256, specs/place-link-function.md): the Edge Function `place-link` expands a Google Maps
// short link (`maps.app.goo.gl/…`, the old `goo.gl/maps/…`) or an Apple Maps one (`maps.apple/…`, #291) into the Maps URL it points to, which the browser then parses (the browser
// cannot follow these redirects itself: cross-origin, a manual redirect is opaque). It is not a general fetcher:
//   - signed-in people only (a session JWT checked with the Auth server; the anon key is a JWT too) and the site's origin only;
//   - https, default port, no user info, an EXACT host allow-list for the first URL and for every redirect step;
//   - at most 3 steps, 4 s each and 8 s in all; only the Location header is read, every body is cancelled unread;
//   - it stops at the first step that lands on a Maps URL without fetching it (no consent page, no HTML);
//   - it stores nothing and logs only a status word, never a URL or a place.
// The fetch, the user lookup and the log are injected, and `place-link/index.ts` only wires them, so Vitest tests this under Node and
// Deno runs it as is.
import { DEFAULT_ALLOWED_ORIGINS } from './installerActivation.ts'

/** Hosts a shared link may start at. `goo.gl` only with a `/maps/` path (the old Maps short links). */
export const FIRST_HOSTS: readonly string[] = ['maps.app.goo.gl', 'goo.gl', 'maps.apple']
/** Hosts a redirect step may go to. Anything else ends the expansion as `unsupported`. */
export const STEP_HOSTS: readonly string[] = [
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
  'maps.apple.com', // where a `maps.apple` link goes in one step; never fetched (isMapsUrl)
]
export const MAX_STEPS = 3
export const STEP_TIMEOUT_MS = 4000
export const TOTAL_TIMEOUT_MS = 8000
const MAX_BODY_BYTES = 4096
const MAX_URL_LENGTH = 2048
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

export type PlaceLinkError = 'bad_request' | 'unauthorized' | 'unsupported' | 'not_found' | 'timeout'
/** The word logged for each outcome: the only thing this function ever logs. */
export type PlaceLinkStatus = 'expanded' | PlaceLinkError

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>

export interface PlaceLinkDeps {
  /** The user id of a session JWT, or null (no user, bad token, the anon key). */
  userId: (jwt: string) => Promise<string | null>
  /** The network, for the redirect steps only. */
  fetch: FetchFn
  /** A status word only (PlaceLinkStatus), never a URL, a place or an id. */
  log?: (status: PlaceLinkStatus) => void
  allowedOrigins?: readonly string[]
  /** Test hooks. */
  stepTimeoutMs?: number
  totalTimeoutMs?: number
}

function safeUrl(raw: string, base?: URL): URL | null {
  if (raw.length > MAX_URL_LENGTH) return null
  let u: URL
  try {
    u = base ? new URL(raw, base) : new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return null
  return u
}

/** The first URL: https, a short-link host, and for `goo.gl` a `/maps/` path. */
export function acceptFirstUrl(raw: string): URL | null {
  const u = safeUrl(raw.trim())
  if (!u || !FIRST_HOSTS.includes(u.hostname)) return null
  if (u.hostname === 'goo.gl' && !u.pathname.startsWith('/maps/')) return null
  if (u.pathname.length < 2) return null
  return u
}

/** A redirect target: https, default port, no user info, a step host. Relative Locations resolve against the step's URL. */
export function acceptStepUrl(location: string, from: URL): URL | null {
  const u = safeUrl(location, from)
  return u && STEP_HOSTS.includes(u.hostname) ? u : null
}

/** A Google or Apple Maps URL the browser can parse: the expansion stops here without fetching it. */
export function isMapsUrl(u: URL): boolean {
  if (u.hostname === 'maps.google.com' || u.hostname === 'maps.apple.com') return true
  return (u.hostname === 'www.google.com' || u.hostname === 'google.com') && (u.pathname === '/maps' || u.pathname.startsWith('/maps/'))
}

export type ExpandResult = { ok: true; url: string } | { ok: false; error: 'unsupported' | 'not_found' | 'timeout' }

/** Follows the redirects of a short link (see the header). Never throws. */
export async function expandShortLink(
  raw: string,
  fetchFn: FetchFn,
  stepTimeoutMs = STEP_TIMEOUT_MS,
  totalTimeoutMs = TOTAL_TIMEOUT_MS
): Promise<ExpandResult> {
  let current = acceptFirstUrl(raw)
  if (!current) return { ok: false, error: 'unsupported' }
  const total = AbortSignal.timeout(totalTimeoutMs)
  for (let step = 0; step < MAX_STEPS; step++) {
    let res: Response
    try {
      res = await fetchFn(current.href, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers: { Accept: 'text/html' },
        signal: AbortSignal.any([total, AbortSignal.timeout(stepTimeoutMs)]),
      })
    } catch (e) {
      const name = (e as { name?: unknown } | null)?.name
      return { ok: false, error: name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'not_found' }
    }
    // Only the Location header is read; the body is dropped unread.
    const location = res.headers.get('location')
    await res.body?.cancel().catch(() => undefined)
    if (!REDIRECT_STATUSES.has(res.status) || !location) return { ok: false, error: 'not_found' }
    const next = acceptStepUrl(location, current)
    if (!next) return { ok: false, error: 'unsupported' }
    if (isMapsUrl(next)) return { ok: true, url: next.href }
    current = next
  }
  return { ok: false, error: 'not_found' }
}

const ERROR_STATUS: Record<'bad_request' | 'unauthorized', number> = { bad_request: 400, unauthorized: 401 }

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

/**
 * POST {"url": "<short link>"} → 200 {"ok":true,"url":"<Maps URL>"} or 200 {"ok":false,"error":"unsupported"|"not_found"|"timeout"};
 * 400 bad_request, 401 unauthorized, 403 for another origin.
 */
export async function handlePlaceLink(req: Request, deps: PlaceLinkDeps): Promise<Response> {
  const log = deps.log ?? (() => undefined)
  const allowed = deps.allowedOrigins ?? DEFAULT_ALLOWED_ORIGINS
  const origin = req.headers.get('origin')
  const cors = corsHeaders(origin, allowed)
  // The site's origin only: a browser call from anywhere else is refused before anything else happens. (A non-browser caller sends no
  // Origin; it still needs a session, and the host allow-list makes the function useless as a fetcher.)
  if (origin !== null && !allowed.includes(origin)) return reply(403, { ok: false, error: 'bad_request' }, cors)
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
  const fail = (error: 'bad_request' | 'unauthorized', extra: Record<string, string> = {}) => {
    log(error)
    return reply(ERROR_STATUS[error], { ok: false, error }, { ...cors, ...extra })
  }
  if (req.method !== 'POST') return fail('bad_request', { Allow: 'POST, OPTIONS' })

  const jwt = /^Bearer\s+(\S+)$/i.exec(req.headers.get('authorization') ?? '')?.[1] ?? ''
  const user = jwt ? await deps.userId(jwt) : null
  if (!user) return fail('unauthorized')

  if (Number(req.headers.get('content-length') ?? '0') > MAX_BODY_BYTES) return fail('bad_request')
  const text = await req.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return fail('bad_request')
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    return fail('bad_request')
  }
  const url = typeof body === 'object' && body !== null ? (body as { url?: unknown }).url : undefined
  if (typeof url !== 'string' || url.length === 0 || url.length > MAX_URL_LENGTH) return fail('bad_request')

  const result = await expandShortLink(url, deps.fetch, deps.stepTimeoutMs, deps.totalTimeoutMs)
  log(result.ok ? 'expanded' : result.error)
  return reply(200, result, cors)
}
