// The `icon` fields of the curated data are glyph names of iconGlyphs.tsx (SW-3a of the site UX audit, issue #114). That no data file
// holds an emoji is checked with every other source by `src/siteIcons.test.ts` (SW-3d).
import { describe, it, expect } from 'vitest'
import { ICON_NAMES } from '../components/iconGlyphs'

const FILES = import.meta.glob<unknown>('./*.json', { eager: true, import: 'default' })

function collect(value: unknown, path: string, out: { path: string; value: unknown }[]) {
  if (Array.isArray(value)) value.forEach((v, i) => collect(v, `${path}[${i}]`, out))
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'icon') out.push({ path: `${path}.icon`, value: v })
      collect(v, `${path}.${k}`, out)
    }
  }
}

describe('curated data icons', () => {
  it('reads every data file', () => {
    expect(Object.keys(FILES).length).toBeGreaterThanOrEqual(10)
  })

  it('every `icon` field is the name of a glyph', () => {
    const names = new Set<string>(ICON_NAMES)
    const bad: string[] = []
    let count = 0
    for (const [file, data] of Object.entries(FILES)) {
      const found: { path: string; value: unknown }[] = []
      collect(data, file, found)
      count += found.length
      for (const f of found)
        if (typeof f.value !== 'string' || !names.has(f.value)) bad.push(`${f.path}: ${String(f.value)}`)
    }
    expect(count).toBeGreaterThan(30)
    expect(bad).toEqual([])
  })

})
