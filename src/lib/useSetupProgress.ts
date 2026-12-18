import { useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { useCarLink } from '../context/CarLinkContext'
import {
  buildSetup,
  fetchSavedKeyCount,
  fetchSetupServer,
  forgetSetupDone,
  isSetupRemembered,
  rememberSetupDone,
  type SetupServer,
  type SetupView,
} from './setupProgress'

export interface SetupProgress {
  /** The steps; null while loading, on error, when disabled or remembered as done. */
  view: SetupView | null
  loading: boolean
  error: boolean
  /** The hub remembers that this account finished on this device: nothing was read (specs/setup-checklist.md R5). */
  remembered: boolean
  retry: () => void
}

interface Options {
  enabled: boolean
  /** The page reads every time and keeps the hub's memory honest; the hub trusts it. */
  page?: boolean
  /**
   * The Bóveda's passkey count when the caller already read it (the hub's summary): 0 = no Bóveda, so no key can be saved and the key
   * count is not read. 'loading' waits for it. Left out (the page), the key count is always read.
   */
  vaultKeys?: number | null | 'loading'
}

/**
 * «Empezar con tu Vigo» (specs/setup-checklist.md): the five steps from the profile, the shared car link (screens and role), one server read
 * (my_setup_progress) and the Bóveda's key count. A source that failed is an error, never a guess.
 */
export function useSetupProgress({ enabled, page = false, vaultKeys }: Options): SetupProgress {
  const { user, profile } = useAuth()
  const uid = user?.id ?? null
  const link = useCarLink({ enabled })
  // A remembered «done» holds while the car link does not say the screen is gone (that costs nothing: the hub reads the link anyway).
  const remembered = enabled && !page && uid != null && isSetupRemembered(uid) && link.hasCar !== false
  const active = enabled && !remembered

  const [attempt, setAttempt] = useState(0)
  const [server, setServer] = useState<{ attempt: number; value: SetupServer | null } | null>(null)
  const [keys, setKeys] = useState<{ attempt: number; value: number | null } | null>(null)

  useEffect(() => {
    if (!active) return
    let alive = true
    void fetchSetupServer().then((value) => {
      if (alive) setServer({ attempt, value })
    })
    return () => {
      alive = false
    }
  }, [active, attempt])

  const waitForVault = vaultKeys === 'loading'
  const noVault = vaultKeys === 0
  useEffect(() => {
    if (!active || waitForVault) return
    if (noVault) {
      setKeys({ attempt, value: 0 })
      return
    }
    let alive = true
    void fetchSavedKeyCount().then((value) => {
      if (alive) setKeys({ attempt, value })
    })
    return () => {
      alive = false
    }
  }, [active, attempt, waitForVault, noVault])

  const serverNow = server?.attempt === attempt ? server : null
  const keysNow = keys?.attempt === attempt ? keys : null
  const loading =
    active && (!serverNow || !keysNow || link.devices === null || !link.roleLoaded || profile == null)
  const error = active && !loading && (serverNow!.value === null || keysNow!.value === null || link.devicesError != null)

  const view =
    active && !loading && !error
      ? buildSetup({
          displayName: profile!.display_name,
          server: serverNow!.value!,
          devices: link.devices!,
          keys: keysNow!.value!,
          role: link.role,
          now: link.readAt,
        })
      : null

  const complete = view?.complete ?? null
  useEffect(() => {
    if (!uid || complete === null) return
    if (complete) rememberSetupDone(uid)
    else forgetSetupDone(uid)
  }, [uid, complete])

  return {
    view,
    loading,
    error,
    remembered,
    retry: () => {
      setAttempt((a) => a + 1)
      void link.refresh()
    },
  }
}
