import { describe, expect, it } from 'vitest'
import { BUILD_TIME, formatBuildTime } from './buildInfo'

describe('buildInfo', () => {
  it('has no stamp under the test runner and prints nothing for it', () => {
    expect(BUILD_TIME).toBeNull()
    expect(formatBuildTime()).toBeNull()
  })

  it('prints a date and time in Spanish for a stamp, and nothing for a broken one', () => {
    const text = formatBuildTime('2026-12-02T23:15:00.000Z')
    expect(text).toMatch(/2026/)
    expect(text).toMatch(/dic/i)
    expect(formatBuildTime('not a date')).toBeNull()
  })
})
