// The family invite's QR (issue #214): one path of unit squares, the smallest version that fits, error correction M.
import { describe, it, expect } from 'vitest'
import { qrPath } from './qrPath'

describe('qrPath', () => {
  it('draws a link of the invite\'s length in a small version, deterministically', () => {
    const link = 'https://fedeazzato.github.io/vigo-uy/#/mi-vigo/familia/unirse?c=ABCD2345'
    const a = qrPath(link)
    expect(a.size).toBeGreaterThanOrEqual(21)
    expect(a.size).toBeLessThanOrEqual(41) // version 6 at most
    expect((a.size - 17) % 4).toBe(0) // 17 + 4 × version
    expect(a.d).toMatch(/^(M\d+ \d+h1v1h-1z)+$/)
    expect(qrPath(link)).toEqual(a)
    // the three finder patterns: the top-left corner module is dark
    expect(a.d.startsWith('M0 0h1v1h-1z')).toBe(true)
  })
})
