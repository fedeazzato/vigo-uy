import { useCallback, useEffect, useState } from 'react'
import { fetchInbox, type InboxSnapshot } from '../../lib/vault/vaultApi'
import { itemOf, type Shared } from './shared'

/**
 * The car's inbox as the Bóveda sees it (moved from InboxCard, #95): the published key and the waiting sendings, read on mount and
 * again when the number of passkeys changes. No polling. `setError` is the owner's feedback setter (a stable useState setter).
 */
export function useCarInbox(shared: Shared, setError: (error: string | null) => void) {
  const [inbox, setInbox] = useState<InboxSnapshot | null>(null)
  const privateItem = itemOf(shared.items, 'vault_inbox_private_key')
  /** Sendings made to the current inbox key: the ones the server counts. */
  const waiting = inbox?.rows.filter((r) => r.key_id === inbox.key?.key_id).length ?? 0
  /** Of those, the ones a new inbox key would close; with the private half gone they cannot be opened anyway. */
  const openable = privateItem ? waiting : 0

  const load = useCallback(async () => {
    const r = await fetchInbox()
    if (r.error) setError(r.error)
    setInbox({ key: r.key, rows: r.rows })
  }, [setError])

  // Also when the passkeys change: removing the last one withdraws the key (#39), and the card must say so.
  const passkeyCount = shared.keys.length
  useEffect(() => {
    void load()
  }, [load, passkeyCount])

  /** A key left published with no passkey to open the vault (before #39, or removed from another tab): stop the car sending to it. */
  const stranded = inbox?.key != null && shared.keys.length === 0

  return { inbox, load, privateItem, waiting, openable, stranded }
}

/** Whether the card has something to say: a key that waits, or a key published that nobody can open. */
export function hasPendingKeys(carInbox: ReturnType<typeof useCarInbox>): boolean {
  return (carInbox.inbox?.rows.length ?? 0) > 0 || carInbox.stranded
}
