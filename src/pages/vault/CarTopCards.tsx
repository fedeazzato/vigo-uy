import { useState } from 'react'
import { Link } from 'react-router'
import { Alert } from '../../components/UI'
import { VAULT_PATH } from '../../lib/hubSummary'
import styles from '../VaultPage.module.css'
import { CarRequestsCard } from './CarRequestsCard'
import { CarRestoreCard } from './CarRestoreCard'
import { Feedback } from './Feedback'
import { PendingKeysCard } from './PendingKeysCard'
import { savedCountText, savedKeysOf, useFeedback, type Shared } from './shared'
import { hasPendingKeys, useCarInbox } from './useCarInbox'

type CarInbox = ReturnType<typeof useCarInbox>

/**
 * The cards that sit on top of the Bóveda and of the car way, from the one `useCarInbox` of the screen: a screen that waits for the
 * owner's confirmation or for the saved key, and what the car sent (specs/vault-add-key-flow.md 3.3). The feedback of the sending actions is kept here,
 * so a «Clave guardada» message stays when the last sending is saved and its card closes. On the car way (`keysLink`) a saved key
 * also offers «Ir a las claves». Only rendered with the car way switched on: it reads the inbox.
 */
export function CarTopCards({
  shared,
  carInbox,
  readError,
  keysLink = false,
}: {
  shared: Shared
  carInbox: CarInbox
  readError: string | null
  keysLink?: boolean
}) {
  const fb = useFeedback()
  const [justSaved, setJustSaved] = useState(false)
  const pending = hasPendingKeys(carInbox)
  return (
    <>
      <CarRequestsCard />
      <CarRestoreCard />
      {readError && <Alert type="danger">{readError}</Alert>}
      <PendingKeysCard shared={shared} carInbox={carInbox} fb={fb} onSaved={() => setJustSaved(true)} />
      {!pending && <Feedback error={fb.error} message={fb.message} />}
      {keysLink && justSaved && !pending && fb.message && !fb.error && (
        <>
          <p className={styles.status}>{savedCountText(savedKeysOf(shared.items).length)}</p>
          <div className={styles.actions}>
            <Link to={VAULT_PATH} replace className={styles.primaryLink}>
              Ir a las claves
            </Link>
          </div>
        </>
      )}
    </>
  )
}

/** The Bóveda page's part of it: reads the inbox once for the page. */
export function VaultInboxTop({ shared }: { shared: Shared }) {
  const [readError, setReadError] = useState<string | null>(null)
  const carInbox = useCarInbox(shared, setReadError)
  return <CarTopCards shared={shared} carInbox={carInbox} readError={readError} />
}
