// @vitest-environment node
// specs/place-link-function.md: the short-link expander. A fake network stands in; nothing here reaches Google.
import { describe, it, expect, vi } from 'vitest'
import {
  MAX_STEPS,
  acceptFirstUrl,
  acceptStepUrl,
  expandShortLink,
  handlePlaceLink,
  isMapsUrl,
  type FetchFn,
  type PlaceLinkStatus,
} from './placeLink'

const USER = '11111111-2222-4333-8444-555555555555'
const SITE = 'https://fedeazzato.github.io'
// Synthetic examples (shapes from the research comment on #256; no real phone capture yet).
const SHORT = 'https://maps.app.goo.gl/AbCdEf123456'
const TARGET = 'https://www.google.com/maps/place/Plaza+Independencia/@-34.9064,-56.2003,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-34.9066!4d-56.1999'

const redirect = (location: string, status = 302) => new Response('<html>moved</html>', { status, headers: { location } })

/** A network that answers each URL from the map, and records what was fetched. */
function net(routes: Record<string, () => Response | Promise<Response>>) {
  return vi.fn<FetchFn>((url) => {
    const r = routes[url]
    return r ? Promise.resolve(r()) : Promise.reject(new TypeError('network'))
  })
}

describe('acceptFirstUrl', () => {
  it.each([SHORT, 'https://goo.gl/maps/AbCdEf12345', 'https://maps.apple/p/AbCdEf123456', '  https://maps.app.goo.gl/x?g_st=iw  '])('accepts %s', (u) => {
    expect(acceptFirstUrl(u)).not.toBeNull()
  })
  it.each([
    'http://maps.app.goo.gl/AbCdEf', // not https
    'https://maps.app.goo.gl:8443/AbCdEf', // a port
    'https://user:pw@maps.app.goo.gl/AbCdEf', // user info
    'https://goo.gl/AbCdEf', // goo.gl outside /maps/
    'https://maps.app.goo.gl/', // no token
    'https://maps.app.goo.gl.evil.example/AbCdEf', // look-alike host
    'https://evil.example/?u=maps.app.goo.gl', // another host
    'https://127.0.0.1/maps', // an address
    'https://www.google.com/maps/place/x', // already a full link: the browser parses it, nothing to expand
    'http://maps.apple/p/AbCdEf', // Apple's, not https
    'https://maps.apple:8443/p/AbCdEf',
    'https://maps.apple/', // no token
    'https://x.maps.apple/p/AbCdEf', // a subdomain
    'https://apple/p/AbCdEf',
    'https://maps.apple.evil.example/p/AbCdEf',
    'https://maps.apple.com/place?coordinate=-34.9,-56.1', // already a full link
    'file:///etc/passwd',
    'not a url',
    `https://maps.app.goo.gl/${'a'.repeat(2100)}`, // too long
  ])('refuses %s', (u) => {
    expect(acceptFirstUrl(u)).toBeNull()
  })
})

describe('acceptStepUrl and isMapsUrl', () => {
  const from = new URL(SHORT)
  it('resolves a relative Location against the step', () => {
    expect(acceptStepUrl('/XyZ', from)?.href).toBe('https://maps.app.goo.gl/XyZ')
  })
  it.each(['https://consent.google.com/m?continue=x', 'http://www.google.com/maps', 'https://www.google.com:444/maps', 'https://evil.example/', 'http://maps.apple.com/place', 'https://www.apple.com/maps/', 'https://maps.apple.com.evil.example/'])(
    'refuses a step to %s',
    (loc) => {
      expect(acceptStepUrl(loc, from)).toBeNull()
    }
  )
  it.each([
    ['https://www.google.com/maps/place/x', true],
    ['https://google.com/maps?q=-34.9,-56.1', true],
    ['https://maps.google.com/?q=Some+place&ftid=0x1:0x2', true],
    ['https://maps.apple.com/place?coordinate=-34.9,-56.1', true],
    ['https://maps.apple/p/x', false],
    ['https://www.google.com/search?q=x', false],
    ['https://www.google.com/mapsearch', false],
    ['https://goo.gl/maps/x', false],
  ])('%s is a Maps URL: %s', (u, yes) => {
    expect(isMapsUrl(new URL(u))).toBe(yes)
  })
})

describe('expandShortLink', () => {
  it('returns the Maps URL of the first step and does not fetch it', async () => {
    const f = net({ [SHORT]: () => redirect(TARGET) })
    expect(await expandShortLink(SHORT, f)).toEqual({ ok: true, url: TARGET })
    expect(f).toHaveBeenCalledTimes(1)
    const init = f.mock.calls[0][1]
    expect(init.redirect).toBe('manual')
    expect(init.method).toBe('GET')
  })

  it('follows an old goo.gl link through maps.app.goo.gl', async () => {
    const old = 'https://goo.gl/maps/Old123'
    const f = net({ [old]: () => redirect('https://maps.app.goo.gl/New456', 301), 'https://maps.app.goo.gl/New456': () => redirect(TARGET) })
    expect(await expandShortLink(old, f)).toEqual({ ok: true, url: TARGET })
    expect(f).toHaveBeenCalledTimes(2)
  })

  it('#291: an Apple Maps short link: one step, and the full link is not fetched', async () => {
    const short = 'https://maps.apple/p/AbCdEf123456'
    const full = 'https://maps.apple.com/place?address=Montevideo&coordinate=-34.906400,-56.199900&name=Plaza%20Independencia&map=explore'
    const f = net({ [short]: () => redirect(full, 301) })
    expect(await expandShortLink(short, f)).toEqual({ ok: true, url: full })
    expect(f).toHaveBeenCalledTimes(1)
    const away = net({ [short]: () => redirect('https://www.apple.com/maps/', 301) })
    expect(await expandShortLink(short, away)).toEqual({ ok: false, error: 'unsupported' })
    expect(away).toHaveBeenCalledTimes(1)
  })

  it('refuses a step to a host outside the list (no fetch of it)', async () => {
    const f = net({ [SHORT]: () => redirect('https://consent.google.com/ml?continue=https://www.google.com/maps') })
    expect(await expandShortLink(SHORT, f)).toEqual({ ok: false, error: 'unsupported' })
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('refuses an http step and a private address', async () => {
    expect(await expandShortLink(SHORT, net({ [SHORT]: () => redirect('http://www.google.com/maps/x') }))).toEqual({
      ok: false,
      error: 'unsupported',
    })
    expect(await expandShortLink(SHORT, net({ [SHORT]: () => redirect('https://169.254.169.254/latest') }))).toEqual({
      ok: false,
      error: 'unsupported',
    })
  })

  it(`stops after ${MAX_STEPS} steps`, async () => {
    const f = vi.fn<FetchFn>((url) => Promise.resolve(redirect(`${url}x`)))
    expect(await expandShortLink(SHORT, f)).toEqual({ ok: false, error: 'not_found' })
    expect(f).toHaveBeenCalledTimes(MAX_STEPS)
  })

  it('a dead link (404, or 200 without a Location) is not_found', async () => {
    expect(await expandShortLink(SHORT, net({ [SHORT]: () => new Response('gone', { status: 404 }) }))).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(await expandShortLink(SHORT, net({ [SHORT]: () => new Response('<html>', { status: 200 }) }))).toEqual({
      ok: false,
      error: 'not_found',
    })
    expect(await expandShortLink(SHORT, net({}))).toEqual({ ok: false, error: 'not_found' })
  })

  it('cancels every body unread', async () => {
    const res = redirect(TARGET)
    const cancel = vi.spyOn(res.body!, 'cancel')
    await expandShortLink(SHORT, net({ [SHORT]: () => res }))
    expect(cancel).toHaveBeenCalled()
  })

  it('times out a slow step', async () => {
    const hang: FetchFn = (_u, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error))
      })
    expect(await expandShortLink(SHORT, hang, 30, 1000)).toEqual({ ok: false, error: 'timeout' })
  })

  it('times out on the total budget across steps', async () => {
    let n = 0
    const slow: FetchFn = (url, init) =>
      new Promise((resolve, reject) => {
        const t = setTimeout(() => resolve(redirect(`${url}${++n}`)), 25)
        init.signal?.addEventListener('abort', () => {
          clearTimeout(t)
          reject(init.signal?.reason as Error)
        })
      })
    expect(await expandShortLink(SHORT, slow, 1000, 40)).toEqual({ ok: false, error: 'timeout' })
  })
})

describe('handlePlaceLink', () => {
  function deps(routes: Record<string, () => Response> = { [SHORT]: () => redirect(TARGET) }) {
    const log = vi.fn<(s: PlaceLinkStatus) => void>()
    const userId = vi.fn<(jwt: string) => Promise<string | null>>((jwt) => Promise.resolve(jwt === 'good' ? USER : null))
    return { log, userId, fetch: net(routes) }
  }
  const post = (body: unknown, jwt = 'good', origin: string | null = SITE) =>
    new Request('https://x/functions/v1/place-link', {
      method: 'POST',
      headers: { authorization: `Bearer ${jwt}`, ...(origin ? { origin } : {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const json = async (r: Response) => (await r.json()) as Record<string, unknown>

  it('expands for a signed-in person on the site, and logs only the status word', async () => {
    const d = deps()
    const r = await handlePlaceLink(post({ url: SHORT }), d)
    expect(r.status).toBe(200)
    expect(await json(r)).toEqual({ ok: true, url: TARGET })
    expect(r.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(r.headers.get('cache-control')).toBe('no-store')
    expect(d.log.mock.calls).toEqual([['expanded']])
  })

  it('answers the outcome of a link it cannot expand with 200 and the word', async () => {
    const d = deps({})
    const r = await handlePlaceLink(post({ url: 'https://evil.example/x' }), d)
    expect(await json(r)).toEqual({ ok: false, error: 'unsupported' })
    expect(d.fetch).not.toHaveBeenCalled()
    expect(d.log.mock.calls).toEqual([['unsupported']])
  })

  it('refuses without a session (and with the anon key, which the Auth server does not know as a user)', async () => {
    const d = deps()
    expect((await handlePlaceLink(post({ url: SHORT }, 'anon-key'), d)).status).toBe(401)
    const noAuth = new Request('https://x', { method: 'POST', headers: { origin: SITE }, body: JSON.stringify({ url: SHORT }) })
    expect((await handlePlaceLink(noAuth, d)).status).toBe(401)
    expect(d.fetch).not.toHaveBeenCalled()
  })

  it('refuses another origin before anything else', async () => {
    const d = deps()
    const r = await handlePlaceLink(post({ url: SHORT }, 'good', 'https://evil.example'), d)
    expect(r.status).toBe(403)
    expect(r.headers.get('access-control-allow-origin')).toBeNull()
    expect(d.userId).not.toHaveBeenCalled()
    expect(d.fetch).not.toHaveBeenCalled()
  })

  it('answers the preflight for the site only', async () => {
    const d = deps()
    const pre = await handlePlaceLink(new Request('https://x', { method: 'OPTIONS', headers: { origin: SITE } }), d)
    expect(pre.status).toBe(204)
    expect(pre.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(pre.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
  })

  it.each([['not json'], [{}], [{ url: 3 }], [{ url: '' }], [{ url: `https://maps.app.goo.gl/${'a'.repeat(5000)}` }]])(
    'refuses a bad body %#',
    async (body) => {
      const d = deps()
      expect((await handlePlaceLink(post(body), d)).status).toBe(400)
      expect(d.fetch).not.toHaveBeenCalled()
    }
  )

  it('refuses GET', async () => {
    const r = await handlePlaceLink(new Request('https://x', { method: 'GET', headers: { origin: SITE } }), deps())
    expect(r.status).toBe(400)
    expect(r.headers.get('allow')).toBe('POST, OPTIONS')
  })

  it('never logs the link, the place or the user', async () => {
    const d = deps()
    const spy = vi.spyOn(console, 'log')
    const err = vi.spyOn(console, 'error')
    await handlePlaceLink(post({ url: SHORT }), d)
    await handlePlaceLink(post({ url: SHORT }, 'bad'), d)
    const logged = JSON.stringify([d.log.mock.calls, spy.mock.calls, err.mock.calls])
    expect(logged).not.toContain('goo.gl')
    expect(logged).not.toContain('-34.9')
    expect(logged).not.toContain(USER)
    for (const [s] of d.log.mock.calls) expect(['expanded', 'unsupported', 'not_found', 'timeout', 'bad_request', 'unauthorized']).toContain(s)
    spy.mockRestore()
    err.mockRestore()
  })
})
