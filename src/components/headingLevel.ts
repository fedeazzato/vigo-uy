import { createContext, useContext } from 'react'

// Heading level of the card titles (CardTitle, UI.tsx). A page puts its cards under a section header (an h2) by wrapping them
// in <HeadingLevel level={3}> (or <SectionGroup>); elsewhere card titles are h2. The look is the same at every level.
export type HeadingNumber = 2 | 3

export const HeadingLevelContext = createContext<HeadingNumber>(2)

/** The heading tag of a card's own title. */
export function useCardHeading(): 'h2' | 'h3' {
  return useContext(HeadingLevelContext) === 2 ? 'h2' : 'h3'
}

/** The heading tag for the parts inside a card: one level below the card's own title. */
export function useSubHeading(): 'h3' | 'h4' {
  return useContext(HeadingLevelContext) === 2 ? 'h3' : 'h4'
}
