import { useCallback, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { buildAccountExport } from './accountExport'
import { downloadBlob } from './csvExport'
import { trackBusy } from './pwaUpdate'

export const EXPORT_ERROR = 'No pudimos preparar tus datos. Probá de nuevo en un rato.'

/**
 * «Descargar mis datos» (specs/account-data-export.md): one tap reads, builds and downloads the ZIP. Shared by the «Tus datos» card
 * and account deletion's «Descargar mis datos primero» (#216). The work is tracked so an update never reloads the page under it.
 */
export function useAccountExport() {
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedAs, setSavedAs] = useState<string | null>(null)

  const start = useCallback(async () => {
    if (!user || busy) return
    setBusy(true)
    setError(null)
    setSavedAs(null)
    try {
      const { fileName, blob } = await trackBusy(buildAccountExport({ id: user.id, email: user.email ?? null }))
      downloadBlob(fileName, blob)
      setSavedAs(fileName)
    } catch (failure) {
      console.error('[export] building the account export failed', failure)
      setError(EXPORT_ERROR)
    } finally {
      setBusy(false)
    }
  }, [user, busy])

  return { start, busy, error, savedAs }
}
