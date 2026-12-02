import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHECK_INTERVAL_MS,
  CHECK_THROTTLE_MS,
  applyPendingIfSafe,
  applyUpdate,
  attachUpdateChecks,
  busyCount,
  type RegisterOptions,
  createUpdateScheduler,
  isSafeToReload,
  isUpdatePending,
  onNewVersion,
  resetUpdateState,
  startPwaUpdates,
  subscribeUpdatePending,
  trackBusy,
  trackTypedFields,
} from './pwaUpdate'
import { RELOAD_ATTEMPT_KEY } from './reloadGuard'

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
}

afterEach(() => {
  delete (document as unknown as Record<string, unknown>).visibilityState
  document.body.innerHTML = ''
})

describe('update scheduler', () => {
  function make(over: Partial<{ online: boolean; visible: boolean; update: () => Promise<unknown> }> = {}) {
    const state = { now: 1_000_000, online: over.online ?? true, visible: over.visible ?? true }
    const update = vi.fn(over.update ?? (() => Promise.resolve()))
    const scheduler = createUpdateScheduler({
      update,
      isOnline: () => state.online,
      isVisible: () => state.visible,
      now: () => state.now,
    })
    return { state, update, scheduler }
  }
  const settle = () => new Promise((r) => setTimeout(r, 0))

  it('asks for an update on the first trigger', () => {
    const { scheduler, update } = make()
    expect(scheduler.check()).toBe(true)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('never asks twice within a minute, whatever the trigger', async () => {
    const { scheduler, update, state } = make()
    scheduler.onFocus()
    await settle()
    state.now += CHECK_THROTTLE_MS - 1
    scheduler.onVisible()
    scheduler.onOnline()
    scheduler.onTick()
    scheduler.onFocus()
    expect(update).toHaveBeenCalledTimes(1)
    state.now += 1
    scheduler.onFocus()
    expect(update).toHaveBeenCalledTimes(2)
  })

  it('never asks while offline, and asks again once online and a minute later', () => {
    const { scheduler, update, state } = make({ online: false })
    scheduler.onVisible()
    scheduler.onFocus()
    scheduler.onOnline()
    scheduler.onTick()
    expect(update).not.toHaveBeenCalled()
    state.online = true
    scheduler.onOnline()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('does not count an offline attempt against the throttle', () => {
    const { scheduler, update, state } = make({ online: false })
    scheduler.check()
    state.online = true
    expect(scheduler.check()).toBe(true)
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('asks on becoming visible, but not while hidden; the timer asks only while visible', () => {
    const { scheduler, update, state } = make({ visible: false })
    scheduler.onVisible()
    scheduler.onTick()
    expect(update).not.toHaveBeenCalled()
    state.visible = true
    scheduler.onTick()
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('does not start a second update while one is running', async () => {
    let finish: () => void = () => {}
    const { scheduler, update, state } = make({ update: () => new Promise<void>((r) => (finish = r)) })
    scheduler.check()
    state.now += CHECK_THROTTLE_MS * 5
    expect(scheduler.check()).toBe(false)
    finish()
    await settle()
    expect(scheduler.check()).toBe(true)
    expect(update).toHaveBeenCalledTimes(2)
  })

  it('survives an update that fails or throws', async () => {
    const { scheduler, state } = make({ update: () => Promise.reject(new Error('network')) })
    expect(scheduler.check()).toBe(true)
    await settle()
    state.now += CHECK_THROTTLE_MS
    expect(scheduler.check()).toBe(true)
    const sync = make({
      update: () => {
        throw new Error('boom')
      },
    })
    expect(sync.scheduler.check()).toBe(true)
    await settle()
    sync.state.now += CHECK_THROTTLE_MS
    expect(sync.scheduler.check()).toBe(true)
  })
})

describe('attachUpdateChecks', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('wires visibility, focus, online and the 30-minute timer, and detaches', async () => {
    const update = vi.fn(() => Promise.resolve())
    const nav = { onLine: true }
    const detach = attachUpdateChecks({ update }, window, document, nav)
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))

    window.dispatchEvent(new Event('focus'))
    expect(update).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(CHECK_THROTTLE_MS)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(CHECK_THROTTLE_MS)
    nav.onLine = false
    window.dispatchEvent(new Event('online'))
    expect(update).toHaveBeenCalledTimes(2)
    nav.onLine = true
    window.dispatchEvent(new Event('online'))
    expect(update).toHaveBeenCalledTimes(3)

    // the timer: it asks while visible, once per 30 minutes
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS)
    expect(update.mock.calls.length).toBeGreaterThanOrEqual(4)
    const afterTimer = update.mock.calls.length

    detach()
    await vi.advanceTimersByTimeAsync(CHECK_INTERVAL_MS * 2)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update.mock.calls.length).toBe(afterTimer)
  })

  it('does not ask on a visibilitychange to hidden', () => {
    const update = vi.fn(() => Promise.resolve())
    const detach = attachUpdateChecks({ update }, window, document, { onLine: true })
    setVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).not.toHaveBeenCalled()
    detach()
  })
})

describe('isSafeToReload', () => {
  let stop: () => void
  beforeEach(() => {
    resetUpdateState()
    stop = trackTypedFields()
  })
  afterEach(() => {
    stop()
    resetUpdateState()
  })

  const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  it('is safe on a quiet page', () => {
    document.body.innerHTML = '<main><p>hola</p><input id="a" /></main>'
    expect(isSafeToReload()).toBe(true)
  })

  it('is not safe while a text field has focus, but a button or checkbox focus is fine', () => {
    document.body.innerHTML = '<input id="a" /><textarea id="t"></textarea><input id="c" type="checkbox" /><button id="b">x</button>'
    ;(document.getElementById('a') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(false)
    ;(document.getElementById('t') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(false)
    ;(document.getElementById('c') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(true)
    ;(document.getElementById('b') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(true)
  })

  it('is not safe while a contenteditable has focus', () => {
    document.body.innerHTML = '<div id="e" contenteditable="true" tabindex="0"></div>'
    ;(document.getElementById('e') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(false)
  })

  it('is not safe with a dialog, an alert dialog, a modal or an open <dialog> on the page', () => {
    for (const html of [
      '<div role="dialog"></div>',
      '<div role="alertdialog"></div>',
      '<div aria-modal="true"></div>',
      '<dialog open></dialog>',
    ]) {
      document.body.innerHTML = html
      expect(isSafeToReload()).toBe(false)
    }
    document.body.innerHTML = '<div role="status">Hay una versión nueva</div>'
    expect(isSafeToReload()).toBe(true)
  })

  it('is not safe while a field holds text the owner typed, even without focus', () => {
    document.body.innerHTML = '<input id="a" /><button id="b">x</button>'
    type(document.getElementById('a') as HTMLInputElement, 'Mi viaje')
    ;(document.getElementById('b') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(false)
  })

  it('is safe again when the typed text is erased or the field left the page', () => {
    document.body.innerHTML = '<input id="a" />'
    const input = document.getElementById('a') as HTMLInputElement
    type(input, 'abc')
    expect(isSafeToReload()).toBe(false)
    type(input, '   ')
    expect(isSafeToReload()).toBe(true)
    type(input, 'abc')
    expect(isSafeToReload()).toBe(false)
    input.remove()
    expect(isSafeToReload()).toBe(true)
  })

  it('does not count a value the page itself filled in', () => {
    document.body.innerHTML = '<input id="a" value="precargado" />'
    expect(isSafeToReload()).toBe(true)
  })

  it('counts typed contenteditable text', () => {
    document.body.innerHTML = '<div id="e" contenteditable="true">algo</div>'
    const e = document.getElementById('e') as HTMLElement
    e.dispatchEvent(new Event('input', { bubbles: true }))
    expect(isSafeToReload()).toBe(false)
  })

  it('is not safe while work is running, even when hidden, and safe when it ends', async () => {
    setVisibility('hidden')
    let done: () => void = () => {}
    const work = trackBusy(new Promise<void>((r) => (done = r)))
    expect(busyCount()).toBe(1)
    expect(isSafeToReload()).toBe(false)
    done()
    await work
    expect(busyCount()).toBe(0)
    expect(isSafeToReload()).toBe(true)
  })

  it('stops counting work that failed', async () => {
    const work = trackBusy(Promise.reject(new Error('x')))
    await expect(work).rejects.toThrow('x')
    await Promise.resolve()
    expect(busyCount()).toBe(0)
  })

  it('is safe when hidden even with a focused field or a dialog open, unless text was typed', () => {
    document.body.innerHTML = '<input id="a" /><div role="dialog"></div>'
    ;(document.getElementById('a') as HTMLElement).focus()
    expect(isSafeToReload()).toBe(false)
    setVisibility('hidden')
    expect(isSafeToReload()).toBe(true)
    type(document.getElementById('a') as HTMLInputElement, 'x')
    expect(isSafeToReload()).toBe(false)
  })
})

describe('applying an update', () => {
  const reload = vi.fn()
  const env = () => ({ reload, doc: document })
  let stop: () => void

  beforeEach(() => {
    resetUpdateState()
    sessionStorage.clear()
    reload.mockClear()
    stop = trackTypedFields()
  })
  afterEach(() => {
    stop()
    resetUpdateState()
  })

  it('reloads at once when nothing could be lost', () => {
    document.body.innerHTML = '<p>quieto</p>'
    onNewVersion(env())
    expect(reload).toHaveBeenCalledTimes(1)
    expect(isUpdatePending()).toBe(false)
    expect(sessionStorage.getItem(RELOAD_ATTEMPT_KEY)).not.toBeNull()
  })

  it('keeps the update waiting and tells the listeners when something could be lost', () => {
    document.body.innerHTML = '<div role="dialog"></div>'
    const seen = vi.fn()
    const off = subscribeUpdatePending(seen)
    onNewVersion(env())
    expect(reload).not.toHaveBeenCalled()
    expect(isUpdatePending()).toBe(true)
    expect(seen).toHaveBeenCalledTimes(1)
    onNewVersion(env())
    expect(seen).toHaveBeenCalledTimes(1)
    off()
  })

  it('does not reload in a loop: a second automatic reload within the cooldown becomes the card', () => {
    document.body.innerHTML = '<p>quieto</p>'
    onNewVersion(env())
    onNewVersion(env())
    expect(reload).toHaveBeenCalledTimes(1)
    expect(isUpdatePending()).toBe(true)
  })

  it('applies a waiting update on the next navigation only when it is safe then', () => {
    document.body.innerHTML = '<div role="dialog"></div>'
    onNewVersion(env())
    expect(applyPendingIfSafe(env())).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    document.body.innerHTML = '<p>otra página</p>'
    expect(applyPendingIfSafe(env())).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does nothing on navigation when no update is waiting', () => {
    document.body.innerHTML = '<p>quieto</p>'
    expect(applyPendingIfSafe(env())).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('applies a waiting update when the app goes to the background', () => {
    document.body.innerHTML = '<div role="dialog"></div>'
    onNewVersion(env())
    setVisibility('hidden')
    expect(applyPendingIfSafe(env())).toBe(true)
  })

  it('a click on «Actualizar» ignores the cooldown', () => {
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, String(Date.now()))
    expect(applyUpdate(false, env())).toBe(false)
    expect(applyUpdate(true, env())).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)
  })
})

describe('startPwaUpdates', () => {
  beforeEach(() => {
    resetUpdateState()
    sessionStorage.clear()
  })

  it('registers immediately, hands the reload decision to the site and attaches the checks once registered', () => {
    const seen: RegisterOptions[] = []
    startPwaUpdates((o) => seen.push(o))
    const options = seen[0]
    expect(options.immediate).toBe(true)
    expect(typeof options.onNeedReload).toBe('function')
    const onRegistered = options.onRegisteredSW
    if (!onRegistered) throw new Error('onRegisteredSW missing')
    // no registration (registration failed): nothing to attach, no error
    expect(() => onRegistered('/sw.js', undefined)).not.toThrow()
    const update = vi.fn(() => Promise.resolve())
    onRegistered('/sw.js', { update })
    window.dispatchEvent(new Event('focus'))
    expect(update).toHaveBeenCalledTimes(1)
  })
})
