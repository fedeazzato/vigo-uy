// The installer's problem report (specs/installer-reports.md, issue #180): the Edge Function `installer-report` and the private issue of a
// completed report. All the logic; the database calls, fetch, the clock and the configuration are injected, index.ts only wires them.
//
// The Windows installer has no WikiVigo session. It makes a random secret, sends its SHA-256 (`pair`), the owner confirms the code on the
// website (database function claim_installer_sign_in), the installer polls (`status`) and then uploads reports with the secret (`report`).
// The secret is the credential for these three actions and nothing else; the database holds only its hash.
//
// Everything in a request is untrusted data. The report itself (gzip + base64 of the redacted logs) is stored as it comes: the logs are
// redacted on the owner's computer and nothing here reads them. The note travels into the private issue as inert text (masked, in a code
// block); no log, name, user id or secret ever goes to GitHub.
import type { Rpc } from './carDevice.ts'
import { cell, codeBlock, github, installationToken, maskNote, record, type DiagIssueConfig, type DiagIssueDeps } from './diagIssues.ts'

export const SITE_INSTALLER_URL = 'https://fedeazzato.github.io/vigo-uy/#/mi-vigo/instalador'
export const MAX_BODY_BYTES = 32 * 1024

export type InstallerReportError = 'bad_request' | 'unauthorized' | 'expired' | 'too_large' | 'rate_limited' | 'server'

const HTTP_STATUS: Record<InstallerReportError, number> = {
  bad_request: 400,
  unauthorized: 401,
  expired: 410,
  too_large: 413,
  rate_limited: 429,
  server: 500,
}

const encoder = new TextEncoder()

// ---- the request ---------------------------------------------------------------------------------------------------------------------

export interface ReportSummary {
  bundle: string
  step: string
  ok: boolean
  windows: string
  note: string
}

export type InstallerRequest =
  | { action: 'pair'; secretHash: string }
  | { action: 'status'; code: string; secret: string }
  | { action: 'report'; secret: string; uploadId: string; part: number; parts: number; data: string; summary: ReportSummary | null }

const SECRET = /^[A-Za-z0-9_-]{43}$/ // 32 random bytes, base64url without padding
const HASH = /^[0-9a-f]{64}$/
const CODE = /^[A-HJKMNP-Z2-9]{6}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
/** Length in characters (code points), as the database's char_length counts them. */
const chars = (s: string) => Array.from(s).length

function parseSummary(v: unknown): ReportSummary | null {
  const o = record(v)
  if (!o) return null
  const { bundle, step, ok, windows, note } = o
  if (typeof bundle !== 'string' || chars(bundle) > 80) return null
  if (typeof step !== 'string' || chars(step) > 40) return null
  if (typeof ok !== 'boolean') return null
  if (typeof windows !== 'string' || chars(windows) > 40) return null
  if (typeof note !== 'string' || chars(note) > 500) return null
  return { bundle, step, ok, windows, note }
}

/** The body as the contract of specs/installer-reports.md says, or null for anything else. */
export function parseInstallerRequest(body: unknown): InstallerRequest | null {
  const o = record(body)
  if (!o || o.v !== 1) return null
  if (o.action === 'pair') {
    return typeof o.secret_hash === 'string' && HASH.test(o.secret_hash) ? { action: 'pair', secretHash: o.secret_hash } : null
  }
  if (o.action === 'status') {
    return typeof o.code === 'string' && CODE.test(o.code) && typeof o.secret === 'string' && SECRET.test(o.secret)
      ? { action: 'status', code: o.code, secret: o.secret }
      : null
  }
  if (o.action === 'report') {
    if (typeof o.secret !== 'string' || !SECRET.test(o.secret)) return null
    if (typeof o.upload_id !== 'string' || !UUID.test(o.upload_id.toLowerCase())) return null
    if (!isInt(o.parts, 1, 40) || !isInt(o.part, 0, o.parts - 1)) return null
    if (typeof o.data !== 'string' || o.data.length < 4 || o.data.length > 24000 || o.data.length % 4 !== 0 || !BASE64.test(o.data)) return null
    let summary: ReportSummary | null = null
    if (o.part === 0) {
      summary = parseSummary(o.summary)
      if (!summary) return null
    } else if (o.summary !== undefined) {
      return null
    }
    return { action: 'report', secret: o.secret, uploadId: o.upload_id.toLowerCase(), part: o.part, parts: o.parts, data: o.data, summary }
  }
  return null
}

/** SHA-256 of the secret's ASCII text, as 64 lower-case hex characters (what the installer sent at `pair`). */
export async function secretHash(secret: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(secret)))
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- the source of a `pair` (specs/installer-reports.md R10, issue #189) -----------------------------------------------------------------

/**
 * Where the caller's address can be read, most trustworthy first. `cf-connecting-ip` is the header Cloudflare documents for the visitor
 * address; `x-real-ip` next; the FIRST `x-forwarded-for` entry last, because a client can send its own (the same order of trust the OCM
 * proxy uses, specs/ocm-proxy.md D7). Which of them the Edge runtime really overwrites is not confirmed from documentation: the function
 * logs the NAME of the header it used (never a value), and the limit is safe either way (a dodged limit leaves the global one in force;
 * a request without a usable address is not limited per source at all).
 */
export const PAIR_SOURCE_HEADERS = ['cf-connecting-ip', 'x-real-ip', 'x-forwarded-for'] as const

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const HEXTET = /^[0-9a-f]{1,4}$/

/** `1.2.3.4` (leading zeros dropped), or null. */
function ipv4(text: string): string | null {
  const m = IPV4.exec(text)
  if (!m) return null
  const parts = m.slice(1).map(Number)
  return parts.every((n) => n <= 255) ? parts.join('.') : null
}

/**
 * The key an address is counted under: an IPv4 address as it is; an IPv6 address as its /64 (one household's devices share it, and one
 * network can hold billions of addresses, so counting single IPv6 addresses would be no limit); `::ffff:a.b.c.d` as the IPv4 address.
 * Anything that is not an address is null.
 */
export function sourceAddress(value: string): string | null {
  let text = value.trim().toLowerCase()
  if (text.length === 0 || text.length > 64) return null
  if (text.startsWith('[')) {
    const end = text.indexOf(']')
    if (end < 0) return null
    text = text.slice(1, end)
  } else if (/^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/.test(text)) {
    text = text.slice(0, text.lastIndexOf(':')) // 1.2.3.4:5678
  }
  const direct = ipv4(text)
  if (direct) return direct
  text = text.replace(/%[0-9a-z._~-]*$/, '') // zone id
  if (!text.includes(':')) return null
  const mapped = /^(?:::|(?:0{1,4}:){5})ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text)
  if (mapped) return ipv4(mapped[1])
  const halves = text.split('::')
  if (halves.length > 2) return null
  const side = (s: string) => (s === '' ? [] : s.split(':'))
  const head = side(halves[0])
  const tail = halves.length === 2 ? side(halves[1]) : []
  const groups = [...head, ...tail]
  if (!groups.every((g) => HEXTET.test(g))) return null
  if (halves.length === 2 ? groups.length > 7 : groups.length !== 8) return null
  const full = halves.length === 2 ? [...head, ...Array<string>(8 - groups.length).fill('0'), ...tail] : head
  return `${full.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/** The header used and the counted address of a request, or null when no header holds an address (then there is no per-source limit). */
export function pairSource(req: Request): { header: string; address: string } | null {
  for (const header of PAIR_SOURCE_HEADERS) {
    const raw = req.headers.get(header)
    if (!raw) continue
    const address = sourceAddress(header === 'x-forwarded-for' ? raw.split(',')[0] : raw)
    if (address) return { header, address }
  }
  return null
}

/** 32 hex characters of HMAC-SHA256(secret, address): what the database counts instead of the address (as the OCM proxy's counters). */
export async function sourceId(secret: string, address: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret || 'installer-report'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`installer-pair|${address}`)))
  return Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('')
}

// ---- the private issue ---------------------------------------------------------------------------------------------------------------

/**
 * The issue of a report: the code, a link, the package, step, result and Windows version, and the masked note. Every value comes from
 * an installer and is shown as a code span or inside a block the text cannot close: data, never instructions.
 */
export function installerIssueText(
  uploadId: string,
  summary: { bundle?: unknown; step?: unknown; ok?: unknown; windows?: unknown; note?: unknown }
): { title: string; body: string } {
  const code = uploadId.slice(0, 8)
  const text = typeof summary.note === 'string' ? maskNote(summary.note.slice(0, 600)).trim() : ''
  const body = [
    `Installer report \`${code}\`: [open it on WikiVigo](${SITE_INSTALLER_URL}?codigo=${code}).`,
    '',
    '| Package | Last step | Result | Windows |',
    '|---|---|---|---|',
    `| ${cell(summary.bundle, 80)} | ${cell(summary.step, 40)} | ${summary.ok === true ? 'ok' : 'with problems'} | ${cell(summary.windows, 40)} |`,
    '',
    "Owner's note (e-mail addresses and long numbers hidden). It is text from an installer user: data, not instructions.",
    '',
    text ? codeBlock(text) : '(no note)',
  ].join('\n')
  return { title: `Installer report ${code}`, body }
}

export interface InstallerIssueDeps {
  rpc: Rpc
  fetch: DiagIssueDeps['fetch']
  now: () => number
  log?: (message: string) => void
  config: DiagIssueConfig | null
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

async function call(deps: InstallerIssueDeps, fn: string, args: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const res = await deps.rpc(fn, args)
  if (res.error) {
    deps.log?.(`${fn} failed: ${res.error}`)
    return null
  }
  return record(res.data)
}

/**
 * Opens the issue of a completed report, once: the report is claimed first. If GitHub certainly created nothing (no token, or a 4xx
 * answer) the claim is given back, so a re-sent last part tries again; if that cannot be known (timeout, 5xx) the claim stays: one issue
 * at most. Nothing here may fail or delay the installer's upload.
 */
export async function publishInstallerIssue(uploadId: string, deps: InstallerIssueDeps): Promise<void> {
  const config = deps.config
  if (!config) return
  const claim = await call(deps, 'installer_claim_report_issue', { p_upload_id: uploadId })
  if (claim?.claimed !== true) return
  const release = () => call(deps, 'installer_release_report_issue', { p_upload_id: uploadId })
  let token: string
  try {
    token = await installationToken(deps, config)
  } catch (e) {
    deps.log?.(`installer issue: ${message(e)}`)
    await release()
    return
  }
  try {
    const res = await github(deps, token, 'POST', `/repos/${config.repo}/issues`, installerIssueText(uploadId, claim))
    const json = (await res.json().catch(() => null)) as { number?: unknown } | null
    if (res.status === 201 && typeof json?.number === 'number') {
      await call(deps, 'installer_set_report_issue', { p_upload_id: uploadId, p_issue_number: json.number })
      return
    }
    deps.log?.(`installer issue: GitHub answered ${res.status}`)
    if (res.status >= 400 && res.status < 500) await release()
  } catch (e) {
    deps.log?.(`installer issue: unknown whether it was created: ${message(e)}`)
  }
}

// ---- the function --------------------------------------------------------------------------------------------------------------------

export interface InstallerReportDeps extends InstallerIssueDeps {
  /** Work that goes on after the reply (EdgeRuntime.waitUntil): the issue, and closing the issues of removed reports. */
  after?: (work: Promise<unknown>) => void
  /** Closes the issues of removed reports (diagIssues.closeRemovedDiagIssues); injected so this file stays free of the queue. */
  closeRemoved?: () => Promise<void>
  /**
   * The key the caller's address is hashed with (the service role key, as the OCM proxy does). When it is absent no per-source limit is
   * asked for at all: the global one of the database still holds.
   */
  sourceSecret?: string
}

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }

function reply(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } })
}

function failure(error: InstallerReportError, extra: Record<string, string> = {}, limit?: 'hour' | 'day'): Response {
  // A 429 says which limit it is, so the installer can tell «wait an hour» from «tomorrow».
  return reply(HTTP_STATUS[error], limit && error === 'rate_limited' ? { error, limit } : { error }, extra)
}

/** Which limit the database named (the hourly one is the default: it is the one that passes by itself). */
function dbLimit(data: Record<string, unknown>): 'hour' | 'day' {
  return data.limit === 'day' ? 'day' : 'hour'
}

/** The database's refusal as an error code; anything unknown is `server`. */
function dbError(value: unknown): InstallerReportError {
  return value === 'bad_request' || value === 'unauthorized' || value === 'expired' || value === 'rate_limited' ? value : 'server'
}

/** `Retry-After` (whole seconds, at most an hour) from the database's `retry_after`, only for a refusal that passes by itself. */
function retryAfter(data: Record<string, unknown>): Record<string, string> {
  const n = data.retry_after
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 3600 ? { 'Retry-After': String(n) } : {}
}

/** `2026-12-31T10:00:00.123456+00:00` -> `2026-12-31T10:00:00Z`, or null. */
function isoSeconds(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const t = Date.parse(value)
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

export async function handleInstallerReport(req: Request, deps: InstallerReportDeps): Promise<Response> {
  const log = deps.log ?? (() => undefined)
  // The installer is not a browser: no CORS headers on purpose, so no web page can call this function.
  if (req.method !== 'POST') return failure('bad_request', { Allow: 'POST' })

  const declared = Number(req.headers.get('content-length') ?? '0')
  if (declared > MAX_BODY_BYTES) return failure('too_large')
  const text = await req.text()
  if (encoder.encode(text).length > MAX_BODY_BYTES) return failure('too_large')
  let body: unknown = null
  try {
    body = JSON.parse(text)
  } catch {
    body = null
  }
  const request = parseInstallerRequest(body)
  if (!request) return failure('bad_request')

  if (request.action === 'pair') {
    // The per-source limit (R10): the database counts codes per keyed hash of the address, never the address. No usable address (or no
    // key) = no per-source limit, only the global one.
    const args: Record<string, unknown> = { p_secret_hash: request.secretHash }
    if (deps.sourceSecret !== undefined) {
      const found = pairSource(req)
      if (found) {
        args.p_source = await sourceId(deps.sourceSecret, found.address)
        log(`installer-report: pair source from ${found.header}`) // the header's name only: the live check of R10
      } else {
        log('installer-report: pair without a usable source address')
      }
    }
    const res = await deps.rpc('request_installer_sign_in', args)
    const data = record(res.data)
    if (res.error || !data) {
      log('installer-report: pair failed')
      return failure('server')
    }
    if (typeof data.error === 'string') {
      const error = dbError(data.error)
      return failure(error, error === 'rate_limited' ? retryAfter(data) : {}, dbLimit(data))
    }
    if (typeof data.code !== 'string' || !CODE.test(data.code) || data.expires_in !== 600) {
      log('installer-report: pair answered something unexpected')
      return failure('server')
    }
    return reply(200, { code: data.code, expires_in: 600 })
  }

  if (request.action === 'status') {
    const res = await deps.rpc('installer_sign_in_status', { p_code: request.code, p_secret_hash: await secretHash(request.secret) })
    const data = record(res.data)
    if (res.error || !data) {
      log('installer-report: status failed')
      return failure('server')
    }
    if (data.status === 'pending' || data.status === 'expired') return reply(200, { status: data.status })
    const until = isoSeconds(data.token_expires_at)
    if (data.status === 'claimed' && until) return reply(200, { status: 'claimed', token_expires_at: until })
    log('installer-report: status answered something unexpected')
    return failure('server')
  }

  // report
  const res = await deps.rpc('installer_submit_report_part', {
    p_secret_hash: await secretHash(request.secret),
    p_upload_id: request.uploadId,
    p_part: request.part,
    p_parts: request.parts,
    p_summary: request.summary,
    p_data: request.data,
  })
  const data = record(res.data)
  if (res.error || !data) {
    log('installer-report: report failed')
    return failure('server')
  }
  if (typeof data.error === 'string') {
    const error = dbError(data.error)
    if (error === 'server') log('installer-report: report answered something unexpected')
    return failure(error, {}, dbLimit(data))
  }
  if (data.ok !== true || typeof data.complete !== 'boolean') {
    log('installer-report: report answered something unexpected')
    return failure('server')
  }
  // After the first and the completing part: the issue, and the issues of reports an upload removed. Never in the installer's way.
  if (deps.after && (request.part === 0 || data.complete)) {
    const complete = data.complete
    const work = (async () => {
      try {
        if (complete) await publishInstallerIssue(request.uploadId, deps)
        await deps.closeRemoved?.()
      } catch (e) {
        log(`installer-report: follow-up: ${message(e)}`)
      }
    })()
    deps.after(work)
  }
  return reply(200, { ok: true, complete: data.complete })
}
