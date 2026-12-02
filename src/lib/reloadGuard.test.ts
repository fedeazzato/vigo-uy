import { beforeEach, describe, expect, it } from 'vitest'
import { RELOAD_ATTEMPT_KEY, RELOAD_COOLDOWN_MS, markAutoReload, shouldAutoReload } from './reloadGuard'

describe('reloadGuard', () => {
  beforeEach(() => sessionStorage.clear())

  it('allows the first reload', () => {
    expect(shouldAutoReload(1_000_000)).toBe(true)
  })

  it('refuses another reload within the cooldown and allows it after', () => {
    markAutoReload(1_000_000)
    expect(sessionStorage.getItem(RELOAD_ATTEMPT_KEY)).toBe('1000000')
    expect(shouldAutoReload(1_000_000 + RELOAD_COOLDOWN_MS)).toBe(false)
    expect(shouldAutoReload(1_000_000 + RELOAD_COOLDOWN_MS + 1)).toBe(true)
  })
})
