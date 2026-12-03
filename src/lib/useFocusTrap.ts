import { useEffect, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * A modal's keyboard behavior (site UX audit SF-14, SW-13), for the Registrar sheet and the search dialog:
 *  - while `active`, Tab and Shift+Tab stay inside `containerRef` (they wrap at its two ends, and a focus that is somewhere else is
 *    pulled back in);
 *  - when it opens, the first focusable control takes the focus, unless something inside already has it;
 *  - when it closes, the focus goes back to the control that was focused when it opened (the button that opened it).
 * Escape is the caller's (`useEscapeToClose`). Call it before any effect of yours that focuses a field of the dialog, so the opener is
 * read first.
 */
export function useFocusTrap(active: boolean, containerRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!active) return
    const container = containerRef.current
    if (!container) return

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const items = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE))

    if (!container.contains(document.activeElement)) (items()[0] ?? container).focus()

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab') return
      const list = items()
      if (list.length === 0) {
        e.preventDefault()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const current = document.activeElement
      if (!container!.contains(current)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && current === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && current === last) {
        e.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [active, containerRef])
}
