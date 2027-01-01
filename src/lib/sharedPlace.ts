// The share target (specs/car-navigate-b2.md R6, issue #256): the installed app appears in Android's share sheet (manifest
// `share_target`, vite.config.ts) and a share opens `/vigo-uy/?compartido_titulo=…&compartido_texto=…&compartido_url=…`. The routes
// live in the hash (HashRouter), so main.tsx calls `captureShare` before the router renders: the fields go to sessionStorage (they
// wait there across a sign-in) and the address becomes `/vigo-uy/#/enviar` at once, so the link leaves the address bar and history.
import type { SharedFields } from './placeLink'

/** The manifest's param names: our own, so they cannot collide with anything else in a URL. */
export const SHARE_PARAMS = { title: 'compartido_titulo', text: 'compartido_texto', url: 'compartido_url' } as const
export const SHARED_PATH = '/enviar'
/** The #/enviar page's own texts (es-419; research on #256). */
export const SHARED_PLACE_TEXTS = {
  resolving: 'Buscando el lugar…',
  signedOut: 'Iniciá sesión para enviar este lugar a tu auto.',
  noCar: 'Para enviar lugares, primero vinculá tu auto.',
  notRecognized: 'No pude reconocer el lugar.',
  notRecognizedHint: 'Probá abrir el lugar en Google Maps, Waze o Apple Maps y copiar el enlace desde ahí, o buscá la dirección:',
  choose: 'Elegí el lugar:',
  empty: 'Buscá un lugar o una dirección, o pegá un enlace de Google Maps, Waze o Apple Maps.',
} as const

const STORAGE_KEY = 'vigo-shared-place'
const MAX_FIELD = 2000

function cut(v: string | null): string {
  return (v ?? '').slice(0, MAX_FIELD)
}

/**
 * If the page was opened by a share: stores the fields, rewrites the address to `#/enviar` and returns true. Otherwise changes
 * nothing. Never throws (a blocked storage still rewrites the address; the page then offers the search).
 */
export function captureShare(loc: Pick<Location, 'search' | 'pathname'>, history: Pick<History, 'replaceState'>, storage: Storage | null): boolean {
  const q = new URLSearchParams(loc.search)
  if (!Object.values(SHARE_PARAMS).some((k) => q.has(k))) return false
  const fields: SharedFields = {
    title: cut(q.get(SHARE_PARAMS.title)),
    text: cut(q.get(SHARE_PARAMS.text)),
    url: cut(q.get(SHARE_PARAMS.url)),
  }
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(fields))
  } catch {
    // private mode or blocked storage: the page shows the search instead
  }
  try {
    history.replaceState(null, '', `${loc.pathname}#${SHARED_PATH}`)
  } catch {
    // keep going; the router still renders the page it finds
  }
  return true
}

/** The last share, or null. */
export function readShared(storage: Storage | null = safeSession()): SharedFields | null {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as unknown
    if (typeof v !== 'object' || v === null) return null
    const o = v as Record<string, unknown>
    const s = (x: unknown) => (typeof x === 'string' ? x : '')
    return { title: s(o.title), text: s(o.text), url: s(o.url) }
  } catch {
    return null
  }
}

/** Forgets the share (after it was sent). */
export function clearShared(storage: Storage | null = safeSession()): void {
  try {
    storage?.removeItem(STORAGE_KEY)
  } catch {
    // nothing to do
  }
}

export function safeSession(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}
