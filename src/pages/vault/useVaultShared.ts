import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { fetchVault, type VaultSnapshot } from '../../lib/vault/vaultApi'
import { detectPrfSupport, type PrfSupport } from '../../lib/vault/webauthn'
import type { VaultUser } from '../../lib/vault/vault'
import type { Shared } from './shared'

/**
 * What every Bóveda screen needs (moved from VaultPage, #97): the signed-in user, the vault read on mount, whether the browser can
 * do PRF and the busy flag. Each screen reads the vault by itself on mount; nothing is cached between screens.
 */
export function useVaultShared() {
  const { user } = useAuth()
  const [support, setSupport] = useState<PrfSupport>('unknown')
  const [snapshot, setSnapshot] = useState<VaultSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const reload = useCallback(async () => {
    const result = await fetchVault()
    setSnapshot({ keys: result.keys, items: result.items })
    setLoadError(result.error)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    let cancelled = false
    void detectPrfSupport().then((s) => {
      if (!cancelled) setSupport(s)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const vaultUser = useMemo<VaultUser | null>(
    () => (user ? { id: user.id, name: user.email ?? 'WikiVigo' } : null),
    [user]
  )
  const markUnsupported = useCallback(() => setSupport('unsupported'), [])

  const shared: Shared | null =
    vaultUser && snapshot
      ? {
          user: vaultUser,
          keys: snapshot.keys,
          items: snapshot.items,
          prfUsable: support !== 'unsupported',
          busy,
          setBusy,
          reload,
          markUnsupported,
        }
      : null

  return { shared, support, loadError }
}
