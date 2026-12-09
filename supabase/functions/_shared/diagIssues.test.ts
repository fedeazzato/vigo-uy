// @vitest-environment node
// specs/car-diagnostics.md test plan: the issue's text (masked, inert), the GitHub App token, opening once, closing, and that nothing
// throws or runs without the secrets. A fake database and a fake GitHub; the key pair is generated here.
import { describe, it, expect, beforeAll } from 'vitest'
import {
  appJwt,
  carCodeFromHash,
  closeRemovedDiagIssues,
  codeBlock,
  diagIssueConfig,
  handleDiagIssues,
  issueText,
  maskNote,
  processDiagUpload,
  publishDiagIssue,
  type DiagIssueConfig,
  type DiagIssueDeps,
} from './diagIssues'

const UPLOAD = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const NOW = Date.UTC(2026, 10, 29, 12)
let pkcs1 = ''
let pkcs8 = ''
let publicKey: CryptoKey

const toBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const pem = (label: string, der: Uint8Array) =>
  [`-----BEGIN ${label}-----`, ...(toBase64(der).match(/.{1,64}/g) ?? []), `-----END ${label}-----`, ''].join('\n')

/** The contents of the DER element starting at `at`, and where the next one starts. */
function element(der: Uint8Array, at: number): { body: number; next: number } {
  let length = der[at + 1]
  let body = at + 2
  if (length & 0x80) {
    const n = length & 0x7f
    length = 0
    for (let i = 0; i < n; i++) length = (length << 8) | der[body + i]
    body += n
  }
  return { body, next: body + length }
}

beforeAll(async () => {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }
  const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])
  publicKey = pair.publicKey
  const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
  pkcs8 = pem('PRIVATE KEY', der)
  // PKCS#8 = SEQUENCE { version, algorithm, OCTET STRING { the PKCS#1 key } }: take the last one out
  const version = element(der, element(der, 0).body)
  const octets = element(der, element(der, version.next).next)
  pkcs1 = pem('RSA PRIVATE KEY', der.slice(octets.body, octets.next))
})

const config = (): DiagIssueConfig => ({ appId: '123', installationId: '456', privateKey: pkcs1, repo: 'owner/reports' })

interface Call {
  method: string
  url: string
  body: Record<string, unknown>
}

/** A database with one claimable report and a closure queue, and a GitHub that answers by method + path. */
function world(options: { claimable?: boolean; queue?: number[]; github?: (c: Call) => number | Error; noConfig?: boolean; carHash?: string | null } = {}) {
  const state = { claimed: false, number: 0, queue: [...(options.queue ?? [])], rpcs: [] as string[], calls: [] as Call[], logs: [] as string[] }
  const deps: DiagIssueDeps = {
    config: options.noConfig ? null : config(),
    now: () => NOW,
    log: (m) => state.logs.push(m),
    rpc: (fn, args) => {
      state.rpcs.push(fn)
      const ok = (data: unknown) => Promise.resolve({ data, error: null })
      if (fn === 'car_claim_diag_issue') {
        if (state.claimed || options.claimable === false) return ok({ claimed: false })
        state.claimed = true
        return ok({ claimed: true, note: 'Falla al cargar', apps: [{ app: 'com.vigo.carga', version: '0.4 (4)', state: 'ok', crashes: 1 }], car_hash: options.carHash ?? null })
      }
      if (fn === 'car_release_diag_issue') state.claimed = false
      if (fn === 'car_set_diag_issue') state.number = args.p_issue_number as number
      if (fn === 'car_take_diag_issue_closures') return ok({ issues: state.queue.splice(0, 10) })
      if (fn === 'car_requeue_diag_issue_closure') state.queue.push(args.p_issue_number as number)
      return ok({ ok: true })
    },
    fetch: (url, init) => {
      const call = { method: String(init.method), url, body: JSON.parse(init.body as string) as Record<string, unknown> }
      state.calls.push(call)
      const answer = options.github?.(call) ?? (call.method === 'PATCH' ? 200 : 201)
      if (answer instanceof Error) return Promise.reject(answer)
      return Promise.resolve(new Response(JSON.stringify(url.endsWith('/access_tokens') ? { token: 't' } : { number: 7 }), { status: answer }))
    },
  }
  const issues = () => state.calls.filter((c) => c.method === 'POST' && c.url.endsWith('/repos/owner/reports/issues'))
  return { state, deps, issues }
}

describe('diagIssueConfig', () => {
  const env = (o: Record<string, string>) => (n: string) => o[n]
  const full = () => ({ DIAG_GITHUB_APP_ID: '123', DIAG_GITHUB_INSTALLATION_ID: '456', DIAG_GITHUB_PRIVATE_KEY: pkcs1, DIAG_GITHUB_REPO: 'owner/reports' })

  it('needs every secret', () => {
    expect(diagIssueConfig(env(full()))).toMatchObject({ appId: '123', repo: 'owner/reports' })
    for (const k of Object.keys(full())) expect(diagIssueConfig(env({ ...full(), [k]: '' }))).toBeNull()
    expect(diagIssueConfig(env({ ...full(), DIAG_GITHUB_REPO: 'reports' }))).toBeNull()
    expect(diagIssueConfig(env({ ...full(), DIAG_GITHUB_INSTALLATION_ID: 'abc' }))).toBeNull()
  })

  it('takes a key pasted on one line', () => {
    const c = diagIssueConfig(env({ ...full(), DIAG_GITHUB_PRIVATE_KEY: pkcs1.trim().replace(/\n/g, '\\n') }))
    expect(c?.privateKey).toBe(pkcs1.trim())
  })
})

describe('appJwt', () => {
  it('signs with both PEM forms', async () => {
    for (const privateKey of [pkcs1, pkcs8]) {
      const jwt = await appJwt({ ...config(), privateKey }, NOW)
      const [head, claims, signature] = jwt.split('.')
      const signed = new TextEncoder().encode(`${head}.${claims}`)
      expect(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, fromBase64Url(signature), signed)).toBe(true)
      expect(JSON.parse(new TextDecoder().decode(fromBase64Url(claims)))).toEqual({ iat: NOW / 1000 - 60, exp: NOW / 1000 + 540, iss: '123' })
    }
  })
})

describe('the issue text', () => {
  it('masks e-mail addresses and long numbers, keeps short ones', () => {
    expect(maskNote('Escribime a ana.p+auto@example.com.uy o al 099 123 456')).toBe('Escribime a [correo] o al [número]')
    expect(maskNote('+598 (99) 123-456 y 12345678901234567')).toBe('[número] y [número]')
    expect(maskNote('Falló a las 14:30 con 80 % y 12345 km')).toBe('Falló a las 14:30 con 80 % y 12345 km')
    const [override, nul] = [0x202e, 0].map((c) => String.fromCharCode(c)) // a text-direction override and a NUL
    expect(maskNote(`a${override}b${nul}c`)).toBe('a b c')
  })

  it('cannot leave the code block', () => {
    const block = codeBlock('``` @someone ````` # title')
    expect(block.startsWith('``````text\n')).toBe(true)
    expect(block.endsWith('\n``````')).toBe(true)
  })

  it('holds only the report code, the link, the app summary and the note', () => {
    const { title, body } = issueText(
      UPLOAD,
      'Ver @alguien <img src=x> 099123456',
      [{ app: 'com.vigo.carga', version: '0.4 (4)', state: 'ok', crashes: 2, log: 'secret log', vehicle_id: 'v' }, { app: '@evil|`x`', version: '<b>', state: 'ok', crashes: -1 }, 'odd']
    )
    expect(title).toBe('Car report 0b9d6a7e')
    expect(body).toContain('(https://fedeazzato.github.io/vigo-uy/#/mi-vigo/diagnosticos?codigo=0b9d6a7e)')
    expect(body).toContain('| `com.vigo.carga` | `0.4 (4)` | `ok` | 2 |')
    expect(body).toContain('| `evilx` | `b` | `ok` | 0 |')
    expect(body).toContain('```text\nVer @alguien <img src=x> [número]\n```')
    expect(body).not.toContain('secret log')
    expect(body).not.toContain(UPLOAD)
    expect(body.replace(/```text[\s\S]*```/, '')).not.toContain('@')
    expect(issueText(UPLOAD, '', null).body).toContain('(no note)')
  })
})

describe('publishDiagIssue', () => {
  it('opens one issue with a token limited to the repository, also when the last part is sent again', async () => {
    const { state, deps, issues } = world()
    await publishDiagIssue(UPLOAD, deps)
    await publishDiagIssue(UPLOAD, deps)
    expect(issues()).toHaveLength(1)
    expect(state.calls[0].url).toBe('https://api.github.com/app/installations/456/access_tokens')
    expect(state.calls[0].body).toEqual({ repositories: ['reports'], permissions: { issues: 'write' } })
    expect(issues()[0].body.title).toBe('Car report 0b9d6a7e')
    expect(state.number).toBe(7)
  })

  it('does nothing without the secrets: not even a claim', async () => {
    const { state, deps } = world({ noConfig: true, queue: [3] })
    await processDiagUpload(UPLOAD, true, deps)
    expect(state.rpcs).toEqual([])
    expect(state.calls).toEqual([])
  })

  it('gives the claim back when GitHub certainly created nothing', async () => {
    for (const github of [
      (c: Call) => (c.url.endsWith('/access_tokens') ? 401 : 201),
      (c: Call) => (c.url.endsWith('/issues') ? 422 : 201),
      (c: Call) => (c.url.endsWith('/access_tokens') ? new Error('offline') : 201),
    ]) {
      const { state, deps } = world({ github })
      await publishDiagIssue(UPLOAD, deps)
      expect(state.claimed).toBe(false)
      expect(state.logs.length).toBeGreaterThan(0)
    }
  })

  it('keeps the claim when the issue may exist', async () => {
    for (const github of [
      (c: Call) => (c.url.endsWith('/issues') ? new Error('timeout') : 201),
      (c: Call) => (c.url.endsWith('/issues') ? 502 : 201),
    ]) {
      const { state, deps } = world({ github })
      await publishDiagIssue(UPLOAD, deps)
      expect(state.claimed).toBe(true)
      expect(state.number).toBe(0)
    }
  })

  it('never throws when the database fails', async () => {
    const { deps } = world()
    deps.rpc = () => Promise.reject(new Error('database'))
    await expect(processDiagUpload(UPLOAD, true, deps)).resolves.toBeUndefined()
  })
})

describe('closeRemovedDiagIssues', () => {
  it('closes each queued issue, then comments', async () => {
    const { state, deps } = world({ queue: [3, 4] })
    await closeRemovedDiagIssues(deps)
    expect(state.calls.slice(1).map((c) => `${c.method} ${c.url.split('/reports/')[1]}`)).toEqual([
      'PATCH issues/3',
      'POST issues/3/comments',
      'PATCH issues/4',
      'POST issues/4/comments',
    ])
    expect(state.calls[1].body).toEqual({ state: 'closed', state_reason: 'completed', body: expect.stringContaining('Report deleted on WikiVigo') as string })
    expect(JSON.stringify(state.calls[1].body)).not.toMatch(/note|apps/i)
    expect(state.queue).toEqual([])
  })

  it('puts back what it could not close, drops what is gone, and does not repeat for a failed comment', async () => {
    const { state, deps } = world({
      queue: [3, 4, 5],
      github: (c) => {
        if (c.method === 'PATCH' && c.url.endsWith('/3')) return 500
        if (c.method === 'PATCH' && c.url.endsWith('/4')) return 404
        if (c.url.endsWith('/5/comments')) return new Error('offline')
        return c.method === 'PATCH' ? 200 : 201
      },
    })
    await closeRemovedDiagIssues(deps)
    expect(state.queue).toEqual([3])
  })

  it('puts everything back without a token', async () => {
    const { state, deps } = world({ queue: [3, 4], github: () => 401 })
    await closeRemovedDiagIssues(deps)
    expect(state.queue).toEqual([3, 4])
  })

  it('asks for no token when nothing is queued', async () => {
    const { state, deps } = world()
    await closeRemovedDiagIssues(deps)
    expect(state.calls).toEqual([])
  })
})

describe('handleDiagIssues', () => {
  it('answers the browser and works the queue on POST only', async () => {
    const { state, deps } = world({ queue: [3] })
    expect((await handleDiagIssues(new Request('https://x/diag-issues', { method: 'OPTIONS' }), deps)).status).toBe(204)
    expect((await handleDiagIssues(new Request('https://x/diag-issues'), deps)).status).toBe(405)
    expect(state.rpcs).toEqual([])
    const res = await handleDiagIssues(new Request('https://x/diag-issues', { method: 'POST' }), deps)
    expect(await res.json()).toEqual({ ok: true })
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(state.queue).toEqual([])
  })
})

// The car's request code (specs/installer-activation.md, issue #159): one line in the header block of the private issue, nowhere else.
describe("the car's request code in the issue", () => {
  const HASH = '0e2b29c59811810e9611' // the made-up car TESTCAR0001
  const CODE = 'BYVS-TRMY-CGAQ-5FQR-AH6A'

  it('turns the stored hash into the code, and refuses anything else', async () => {
    expect(await carCodeFromHash(HASH)).toBe(CODE)
    for (const bad of [null, undefined, '', 'zz', HASH.toUpperCase(), HASH + '00', 5, {}]) expect(await carCodeFromHash(bad), JSON.stringify(bad)).toBeNull()
  })

  it('is one line in the header block, before the note, in a code span', () => {
    const { body } = issueText(UPLOAD, 'una nota', [], CODE)
    const lines = body.split('\n')
    const at = lines.findIndex((l) => l.startsWith('Car: '))
    expect(at).toBeGreaterThan(0)
    expect(lines[at]).toContain('`' + CODE + '`')
    expect(body.indexOf('Car: ')).toBeLessThan(body.indexOf('| App |'))
    expect(body.indexOf('Car: ')).toBeLessThan(body.indexOf('una nota'))
    expect(body.split(CODE)).toHaveLength(2) // once
  })

  it('never in the title', () => {
    const { title } = issueText(UPLOAD, '', [], CODE)
    expect(title).toBe('Car report 0b9d6a7e')
    expect(title).not.toContain('BYVS')
  })

  it('without a code (or with one of another shape) the text is exactly what it was', () => {
    const before = issueText(UPLOAD, 'n', []).body
    expect(issueText(UPLOAD, 'n', [], null).body).toBe(before)
    for (const bad of ['', 'nope', CODE.toLowerCase(), CODE + '-AAAA', 'TESTCAR0001', '@alguien']) expect(issueText(UPLOAD, 'n', [], bad).body, bad).toBe(before)
    expect(before).not.toContain('Car: ')
  })

  it('goes into the issue that is opened, and only there', async () => {
    const { state, deps, issues } = world({ carHash: HASH })
    await publishDiagIssue(UPLOAD, deps)
    expect(issues()).toHaveLength(1)
    const sent = issues()[0].body as { title: string; body: string }
    expect(sent.body).toContain('Car: `' + CODE + '`')
    expect(sent.title).not.toContain('BYVS')
    expect(JSON.stringify(state.logs)).not.toContain(CODE)
    const plain = world()
    await publishDiagIssue(UPLOAD, plain.deps)
    expect((plain.issues()[0].body as { body: string }).body).not.toContain('Car: ')
  })

  it('a stored hash that is not valid is not written', async () => {
    const { deps, issues } = world({ carHash: 'not-a-hash' })
    await publishDiagIssue(UPLOAD, deps)
    expect((issues()[0].body as { body: string }).body).not.toContain('Car: ')
  })
})
