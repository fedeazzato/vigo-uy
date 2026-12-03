import { useEffect, useState } from 'react'

// Live media-query hook. Drives the responsive variants that CSS alone can't
// express (e.g. the trip form renders as a 3-step wizard on phones but as a
// single page on desktop).
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)

  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = () => setMatches(mql.matches)
    mql.addEventListener('change', onChange)
    setMatches(mql.matches)
    return () => mql.removeEventListener('change', onChange)
  }, [query])

  return matches
}

// The trip form's own phone breakpoint (the 3-step wizard). It is NOT the layout's: the sidebar gives way to the phone header and tab
// bar at 900 px (@media (max-width: 900px) in Layout.module.css, SW-5 of specs/site-ux-audit.md); the wizard stays on phone widths.
export const MOBILE_QUERY = '(max-width: 700px)'
