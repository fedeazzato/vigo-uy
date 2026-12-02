import { useEffect, useRef, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router'
import { applyPendingIfSafe, applyUpdate, isUpdatePending, subscribeUpdatePending } from '../lib/pwaUpdate'
import styles from './UpdateCard.module.css'

// «Hay una versión nueva» (specs/pwa-updates.md): shown only when a new site version took control while the owner was in the middle
// of something (a dialog open, a field with typed text), so the page did not reload by itself. A small card at the bottom: it does
// not take focus and does not cover the page. The next page the owner opens applies the update on its own.
// The status region is always on the page, so a screen reader announces the card when it appears.
export default function UpdateCard() {
  const pending = useSyncExternalStore(subscribeUpdatePending, isUpdatePending, isUpdatePending)
  const { pathname, search } = useLocation()
  const first = useRef(true)

  useEffect(() => {
    // not on the first render: only a real move to another page
    if (first.current) {
      first.current = false
      return
    }
    applyPendingIfSafe()
  }, [pathname, search])

  return (
    <div className={styles.region} role="status">
      {pending && (
        <div className={styles.card}>
          <span className={styles.text}>Hay una versión nueva</span>
          <button type="button" className={styles.button} onClick={() => applyUpdate(true)}>
            Actualizar
          </button>
        </div>
      )}
    </div>
  )
}
