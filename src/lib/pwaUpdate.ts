// Prompt update detection and a safe way to apply a new site version (specs/pwa-updates.md, issue #75).
//
// The service worker is registered through `virtual:pwa-register` in `autoUpdate` mode (skipWaiting + clientsClaim): a new
// worker takes control by itself. What this file adds is (1) asking the browser for a new `sw.js` when it matters, and (2) deciding
// when the page may reload onto the new version without costing the owner anything.

import { markAutoReload, shouldAutoReload } from './reloadGuard'

// ---------------------------------------------------------------------------------------------------------------------------
// 1. When to look for a new version

/** Never ask more often than this, whatever the trigger. */
export const CHECK_THROTTLE_MS = 60_000
/** While the app is visible, ask this often. */
export const CHECK_INTERVAL_MS = 30 * 60_000

export interface SchedulerEnv {
  /** `registration.update()`: fetches `sw.js` and installs it when its bytes changed. */
  update: () => Promise<unknown> | void
  isOnline: () => boolean
  isVisible: () => boolean
  now: () => number
}

export interface UpdateScheduler {
  /** Asks for an update now if allowed (online, not asked in the last minute, none in flight). True when it asked. */
  check: () => boolean
  /** The app came back to the foreground. */
  onVisible: () => void
  /** The window got focus. */
  onFocus: () => void
  /** The browser reconnected. */
  onOnline: () => void
  /** The 30-minute timer fired: asks only while the app is visible. */
  onTick: () => void
}

export function createUpdateScheduler(env: SchedulerEnv): UpdateScheduler {
  let last = Number.NEGATIVE_INFINITY
  let inFlight = false

  function check(): boolean {
    if (inFlight || !env.isOnline()) return false
    const now = env.now()
    if (now - last < CHECK_THROTTLE_MS) return false
    last = now
    inFlight = true
    // A failed check (network error, worker script gone) is not an error for the owner; the next trigger tries again.
    let result: Promise<unknown> | void
    try {
      result = env.update()
    } catch {
      result = undefined
    }
    void Promise.resolve(result)
      .catch(() => {})
      .finally(() => {
        inFlight = false
      })
    return true
  }

  return {
    check,
    onVisible: () => {
      if (env.isVisible()) check()
    },
    onFocus: () => {
      check()
    },
    onOnline: () => {
      check()
    },
    onTick: () => {
      if (env.isVisible()) check()
    },
  }
}

/** Wires the scheduler to the browser's events. Returns the function that removes them. */
export function attachUpdateChecks(
  registration: { update: () => Promise<unknown> | void },
  win: Window = window,
  doc: Document = document,
  nav: Pick<Navigator, 'onLine'> = navigator,
): () => void {
  const scheduler = createUpdateScheduler({
    update: () => registration.update(),
    isOnline: () => nav.onLine,
    isVisible: () => doc.visibilityState === 'visible',
    now: () => Date.now(),
  })
  const onVisibility = () => scheduler.onVisible()
  const timer = win.setInterval(scheduler.onTick, CHECK_INTERVAL_MS)
  doc.addEventListener('visibilitychange', onVisibility)
  win.addEventListener('focus', scheduler.onFocus)
  win.addEventListener('online', scheduler.onOnline)
  return () => {
    win.clearInterval(timer)
    doc.removeEventListener('visibilitychange', onVisibility)
    win.removeEventListener('focus', scheduler.onFocus)
    win.removeEventListener('online', scheduler.onOnline)
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// 2. When the page may reload

let busy = 0

/** Marks a piece of work that must not be cut by a reload (a save, a file read) until the promise settles. */
export function trackBusy<T>(work: Promise<T>): Promise<T> {
  busy += 1
  const done = () => {
    busy = Math.max(0, busy - 1)
  }
  work.then(done, done)
  return work
}

export function busyCount(): number {
  return busy
}

// Fields the owner has typed into since the page loaded. A WeakSet: a field that leaves the page (another route) is forgotten.
const typedFields = new WeakSet<Element>()
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'range', 'color', 'image', 'hidden'])

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement) return true
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type)
}

// jsdom has no `isContentEditable`, so the attribute is read too.
function isContentEditable(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false
  const attr = el.getAttribute('contenteditable')
  return el.isContentEditable === true || (attr !== null && attr !== 'false')
}

function isEditable(el: Element | null): boolean {
  if (!el) return false
  if (isTextField(el)) return !el.readOnly && !el.disabled
  return isContentEditable(el)
}

/** Starts remembering which fields the owner typed into. Returns the function that stops it. */
export function trackTypedFields(doc: Document = document): () => void {
  const onInput = (e: Event) => {
    const el = e.target
    if (el instanceof Element && (isTextField(el) || isContentEditable(el))) typedFields.add(el)
  }
  doc.addEventListener('input', onInput, true)
  return () => doc.removeEventListener('input', onInput, true)
}

function hasTypedContent(doc: Document): boolean {
  for (const el of doc.querySelectorAll('input, textarea, [contenteditable]')) {
    if (!typedFields.has(el) || !el.isConnected) continue
    const text = isTextField(el) ? el.value : (el.textContent ?? '')
    if (text.trim() !== '') return true
  }
  return false
}

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'

/**
 * True when reloading onto a new version cannot lose anything the owner is doing.
 * Never while work is running or a field holds text the owner typed. Then yes if the page is hidden (the owner is elsewhere);
 * otherwise only with no editable field focused and no dialog open.
 */
export function isSafeToReload(doc: Document = document): boolean {
  if (busy > 0) return false
  if (hasTypedContent(doc)) return false
  if (doc.visibilityState === 'hidden') return true
  if (isEditable(doc.activeElement)) return false
  if (doc.querySelector(DIALOG_SELECTOR)) return false
  return true
}

// ---------------------------------------------------------------------------------------------------------------------------
// 3. The update that is waiting

let pending = false
const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((fn) => fn())
}

/** True when a new version has taken control but the page still runs the old one. */
export function isUpdatePending(): boolean {
  return pending
}

export function subscribeUpdatePending(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export interface ReloadEnv {
  reload: () => void
  doc: Document
}

function defaultEnv(): ReloadEnv {
  return { reload: () => location.reload(), doc: document }
}

/** Reloads onto the new version. `manual` (the owner pressed «Actualizar») ignores the cooldown: a click cannot loop. */
export function applyUpdate(manual: boolean, env: ReloadEnv = defaultEnv()): boolean {
  if (!manual && !shouldAutoReload()) return false
  markAutoReload()
  env.reload()
  return true
}

/** A new version took control. Reloads now if nothing can be lost; otherwise keeps it waiting and tells the owner. */
export function onNewVersion(env: ReloadEnv = defaultEnv()): void {
  if (isSafeToReload(env.doc) && applyUpdate(false, env)) return
  if (!pending) {
    pending = true
    emit()
  }
}

/** The owner moved to another page, or the app went to the background: a waiting update is applied if it is safe now. */
export function applyPendingIfSafe(env: ReloadEnv = defaultEnv()): boolean {
  if (!pending || !isSafeToReload(env.doc)) return false
  return applyUpdate(false, env)
}

/** For tests. */
export function resetUpdateState(): void {
  pending = false
  busy = 0
  listeners.clear()
}

// ---------------------------------------------------------------------------------------------------------------------------
// 4. Start-up

/**
 * Registers the service worker and starts the checks. `register` is `registerSW` of `virtual:pwa-register` (passed in so this file
 * stays testable). The plugin's own reload on a new worker is replaced by `onNewVersion`.
 */
export interface RegisterOptions {
  immediate?: boolean
  onNeedReload?: () => void
  onRegisteredSW?: (url: string, registration: { update: () => Promise<unknown> | void } | undefined) => void
}

export function startPwaUpdates(register: (options: RegisterOptions) => unknown): void {
  trackTypedFields()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') applyPendingIfSafe()
  })
  register({
    immediate: true,
    onNeedReload: () => onNewVersion(),
    onRegisteredSW: (_url, registration) => {
      if (registration) attachUpdateChecks(registration)
    },
  })
}
