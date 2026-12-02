import { useEffect, useRef, useState, type ReactNode } from 'react'

interface DeferUntilNearProps {
  children: ReactNode
  /** How far from the viewport (CSS px, vertically) the children start to mount and fetch. */
  margin?: number
  /**
   * Height of the place held meanwhile (CSS px): about one card, so the places below do not pile up at the top of the page.
   */
  placeholder?: number
  /**
   * How long the page gets to lay itself out before «near» is judged (ms). The cards above load their data first and push these
   * places down; judged at once, every place would still look close to the top and mount.
   */
  settleMs?: number
}

// Mounts its children (and so their data fetches) only when their place on the page is near the viewport. Mi Vigo is one long
// column with 24 blocks (specs/my-vigo-ia.md F-1, F-13): the cards far below the fold used to fetch at once, on every visit, for
// something nobody had scrolled to. Until then an empty block holds the place. Without IntersectionObserver (old browsers,
// tests) the children mount at once, as before. The hub of W3a makes this unnecessary: each area is its own page.
export default function DeferUntilNear({
  children,
  margin = 300,
  placeholder = 300,
  settleMs = 1200,
}: DeferUntilNearProps) {
  const [near, setNear] = useState(() => typeof IntersectionObserver === 'undefined')
  const marker = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = marker.current
    if (near || !el) return
    let observer: IntersectionObserver | null = null
    const timer = setTimeout(() => {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) setNear(true)
        },
        { rootMargin: `${margin}px 0px` }
      )
      observer.observe(el)
    }, settleMs)
    return () => {
      clearTimeout(timer)
      observer?.disconnect()
    }
  }, [near, margin, settleMs])

  if (near) return <>{children}</>
  return <div ref={marker} aria-hidden="true" style={{ minHeight: placeholder }} />
}
