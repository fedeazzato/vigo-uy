// Running text stops at 65 characters on a wide desktop (issue #109, specs/site-ux-audit.md SF-7, lead default Q6): paragraphs,
// the text of prose list items and description values, so a 980 px reading column does not give 110-140 characters a line.
// Only text boxes are capped; the layout is not (a list item with a class is a row or a card, a table is a table).
import { describe, it, expect } from 'vitest'
import indexCss from './index.css?raw'

const css = indexCss.replace(/\/\*[\s\S]*?\*\//g, '')

describe('line length of running text on a wide desktop (#109)', () => {
  const m = /@media \(min-width: 1100px\)\s*\{\s*([^{}]+)\{([^{}]*)\}\s*\}/.exec(css)

  it('has the cap in the 1100 px media query', () => {
    expect(m).not.toBeNull()
    expect(m?.[2]).toMatch(/max-width:\s*65ch/)
  })

  it('caps paragraphs, class-less list items and description values', () => {
    const selectors = (m?.[1] ?? '').split(',').map((s) => s.trim())
    expect(selectors).toEqual(['main p', 'main li:not([class])', 'main dd'])
  })

  it('does not cap list items that have a class (rows and cards of components)', () => {
    expect(css).not.toMatch(/main li\s*[,{]/)
    expect(css).not.toMatch(/main td/)
  })
})
