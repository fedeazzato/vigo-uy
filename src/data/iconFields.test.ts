// The `icon` fields of the curated data are glyph names of Icon.tsx, never emoji (SW-3a of the site UX audit, issue #114).
import { describe, it, expect } from 'vitest'
import { ICON_NAMES } from '../components/iconGlyphs'

const FILES = import.meta.glob<unknown>('./*.json', { eager: true, import: 'default' })

// ©, ® and ™ are letters of the legal text, not pictures.
const PICTOGRAPH = /(?![©®™])\p{Extended_Pictographic}|\p{Regional_Indicator}/u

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
    expect(Object.keys(FILES).length).toBeGreaterThan(10)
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

  it('has no emoji anywhere in the curated data', () => {
    const offenders = Object.entries(FILES)
      .filter(([, data]) => PICTOGRAPH.test(JSON.stringify(data)))
      .map(([file]) => file)
    expect(offenders).toEqual([])
  })
})
