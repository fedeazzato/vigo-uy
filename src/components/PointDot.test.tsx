// The route legend and the map popups say the kind of point in WORDS next to a CSS dot (site-ux-audit §3.2 #5, SW-3c).
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PointDot from './PointDot'
import { POINT_COLOR, POINT_WORD } from '../lib/pointKinds'
import type { PointKind } from '../lib/pointKinds'

const KINDS: PointKind[] = ['origin', 'charge', 'destination']

describe('PointDot', () => {
  it.each(KINDS)('shows the word for %s, never an emoji', (kind) => {
    const { container } = render(<PointDot kind={kind} />)
    expect(screen.getByText(POINT_WORD[kind])).toBeTruthy()
    expect(container.textContent).toBe(POINT_WORD[kind])
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
  })

  it('draws the dot in the design token of its kind, hidden from screen readers', () => {
    const { container } = render(<PointDot kind="charge" />)
    const dot = container.querySelector<HTMLElement>('[aria-hidden="true"]')
    expect(dot?.getAttribute('style')).toContain('var(--accent)')
  })

  it('uses three different words and three different colors', () => {
    expect(new Set(Object.values(POINT_WORD)).size).toBe(3)
    expect(new Set(Object.values(POINT_COLOR)).size).toBe(3)
  })
})
