import { useEffect, useRef, useState, type ReactNode } from 'react'

interface DeferUntilNearProps {
  children: ReactNode
  /** How far from the viewport (CSS px, vertically) the children start to mount and fetch. */
  margin?: number
  /**
   * Height of the place held meanwhile (CSS px): about one card. Without it every marker sits near the top while the cards above
   * are still loading, and all of them would mount at once.
   */
  placeholder?: number
}

// Mounts its children (and so their data fetches) only when their place on the page is near the viewport. Mi Vigo is one long
// column with 24 blocks (specs/my-vigo-ia.md F-1, F-13): the cards far below the fold used to fetch at once, on every visit, for
// something nobody had scrolled to. Until then an empty block holds the place. Without IntersectionObserver (old browsers,
// tests) the children mount at once, as before. The hub of W3a makes this unnecessary: each area is its own page.
export default function DeferUntilNear({ children, margin = 300, placeholder = 300 }: DeferUntilNearProps) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const marker = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = marker.current
    if (near || !el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { rootMargin: `${margin}px 0px` }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [near, margin])

  if (near) return <>{children}</>
  return <div ref={marker} aria-hidden="true" style={{ minHeight: placeholder }} />
}
