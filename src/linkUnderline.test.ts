// Only a link INSIDE running text is ever underlined (lead, 2026-12-03, issue #106, specs/site-ux-audit.md section 2).
// jsdom cannot hover, so the style sheets are the thing to test: this reads every `.css` under `src/` as text and fails on
//  - a global `a:hover` that sets a text decoration (it is more specific than any class that says `none`, and made every
//    link styled as a row, tab, chip or button underline under the pointer),
//  - any rule that underlines outside the two allow-listed places (the running-text rule of index.css and the shared
//    `.inline` class of styles/textLink.module.css),
//  - any `:hover` rule that sets an underline.
import { describe, it, expect } from 'vitest'

const SHEETS = import.meta.glob<string>('./**/*.css', { query: '?raw', import: 'default', eager: true })
const SOURCES = import.meta.glob<string>('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

interface Rule {
  file: string
  selector: string
  body: string
}

function rules(): Rule[] {
  const out: Rule[] = []
  for (const [path, css] of Object.entries(SHEETS)) {
    const file = path.replace(/^\.\//, '')
    for (const m of stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      out.push({ file, selector: m[1].replace(/\s+/g, ' ').trim(), body: m[2] })
    }
  }
  return out
}

/** Splits a selector list at the top-level commas (the ones inside `:where(...)` stay). */
function split(selector: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < selector.length; i++) {
    if (selector[i] === '(') depth++
    else if (selector[i] === ')') depth--
    else if (selector[i] === ',' && depth === 0) {
      parts.push(selector.slice(from, i).trim())
      from = i + 1
    }
  }
  parts.push(selector.slice(from).trim())
  return parts
}

const UNDERLINES = /text-decoration(?:-line)?\s*:[^;}]*underline/
const RUNNING_TEXT = ':where(p, li, dd, td, figcaption, span) a:not([class])'

// The only places that may underline, with the selectors that may do it.
const ALLOWED: Record<string, string[]> = {
  'index.css': [RUNNING_TEXT],
  'styles/textLink.module.css': ['.inline'],
}

describe('only a link in running text is underlined (#106)', () => {
  it('reads the style sheets', () => {
    expect(Object.keys(SHEETS).length).toBeGreaterThan(40)
    expect(rules().length).toBeGreaterThan(500)
  })

  it('has no global `a:hover` that sets a text decoration', () => {
    const offenders = rules().filter(
      (r) => split(r.selector).some((s) => /(^|[\s>+~])a:hover\b/.test(s)) && /text-decoration/.test(r.body)
    )
    expect(offenders.map((r) => `${r.file}: ${r.selector}`)).toEqual([])
  })

  it('underlines nothing outside the allow-list', () => {
    const offenders = rules()
      .filter((r) => UNDERLINES.test(r.body))
      .filter((r) => {
        const ok = ALLOWED[r.file] ?? []
        return !split(r.selector).every((s) => ok.includes(s))
      })
    expect(offenders.map((r) => `${r.file}: ${r.selector}`)).toEqual([])
  })

  it('has no `:hover` rule that sets an underline, even in the allow-list', () => {
    const offenders = rules().filter((r) => /:hover/.test(r.selector) && UNDERLINES.test(r.body))
    expect(offenders.map((r) => `${r.file}: ${r.selector}`)).toEqual([])
  })

  it('keeps the running-text rule: a thin line at rest, a thicker one under the pointer', () => {
    const all = rules()
    const rest = all.find((r) => r.file === 'index.css' && r.selector === RUNNING_TEXT)
    const hover = all.find((r) => r.file === 'index.css' && r.selector === `${RUNNING_TEXT}:hover`)
    expect(rest?.body).toMatch(/text-decoration:\s*underline/)
    expect(rest?.body).toMatch(/text-decoration-thickness:\s*1px/)
    expect(hover?.body).toMatch(/text-decoration-thickness:\s*2px/)
    // The plain `a` rule never underlines.
    const base = all.find((r) => r.file === 'index.css' && r.selector === 'a')
    expect(base?.body).toMatch(/text-decoration:\s*none/)
  })

  it('keeps the shared class for a link in a sentence that has a class', () => {
    const inline = rules().find((r) => r.file === 'styles/textLink.module.css' && r.selector === '.inline')
    expect(inline?.body).toMatch(/text-decoration:\s*underline/)
  })

  it('draws no underline from a component (inline style)', () => {
    const offenders = Object.entries(SOURCES)
      .filter(([path]) => !/\.test\.tsx?$/.test(path))
      .filter(([, text]) => /textDecoration\s*:\s*['"`][^'"`]*underline/.test(text))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })
})
