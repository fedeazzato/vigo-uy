// One reload-loop guard for every automatic reload of the page: a failed lazy chunk (ErrorBoundary,
// specs/chunk-load-auto-reload.md) and a new site version (specs/pwa-updates.md). They share the key on purpose: if one of
// them reloaded a moment ago and the problem is still there, the other one must not reload again.

export const RELOAD_ATTEMPT_KEY = 'vigo-chunk-reload-at'
export const RELOAD_COOLDOWN_MS = 10_000

function readStorage(): Storage | null {
  try {
    return sessionStorage
  } catch {
    return null
  }
}

/** True when no automatic reload happened in the last few seconds of this tab. */
export function shouldAutoReload(now: number = Date.now()): boolean {
  const last = Number(readStorage()?.getItem(RELOAD_ATTEMPT_KEY) ?? 0)
  return now - last > RELOAD_COOLDOWN_MS
}

/** Records an automatic reload, so a second one within the cooldown is refused. */
export function markAutoReload(now: number = Date.now()): void {
  try {
    readStorage()?.setItem(RELOAD_ATTEMPT_KEY, String(now))
  } catch {
    // storage blocked: the guard simply cannot remember, the reload still happens at most once per event
  }
}
