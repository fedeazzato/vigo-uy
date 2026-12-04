// The action row of a community card («Me sirvió», «Comentarios», «Seguir»): on a phone the three do not fit one line, and the
// row squeezed the buttons until their labels broke inside them (issue #143). jsdom has no layout, so this reads the style sheet:
// the buttons keep their text on one line and the row wraps instead.
import { describe, it, expect } from 'vitest'
import css from './ContentReactions.module.css?raw'

const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '')
const rule = (name: string) => new RegExp(String.raw`(?:^|[}\s])\.${name}\s*\{([^}]*)\}`).exec(stripComments(css))?.[1] ?? ''

describe('the reaction and follow buttons on a narrow card (#143)', () => {
  it('the row wraps', () => {
    expect(rule('actionsRow')).toMatch(/flex-wrap:\s*wrap/)
  })

  it('the buttons keep their label on one line and do not shrink', () => {
    expect(rule('likeBtn')).toMatch(/white-space:\s*nowrap/)
    expect(rule('likeBtn')).toMatch(/flex-shrink:\s*0/)
  })

  it('the buttons stay 44 px high', () => {
    expect(Number(/min-height:\s*(\d+)px/.exec(rule('likeBtn'))?.[1])).toBeGreaterThanOrEqual(44)
  })
})
