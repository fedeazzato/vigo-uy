import { useCallback, useEffect, useState } from 'react'
import type { DashcamKeyResult, VaultUser } from '../../lib/vault/vault'
import type { VaultPlaintext } from '../../lib/vault/envelope'
import type { VaultItemKind, VaultItemRow, VaultKeyRow } from '../../types'

// Pieces shared by the cards of the Bóveda (moved from VaultPage.tsx, #95): the page's state as the cards see it, the
// reveal and feedback hooks and the small helpers. Plaintext lives only in a card's state, only while needed.

const REVEAL_MS = 2 * 60 * 1000

export const COPY_WARNING =
  'Copiado. Lo copiado queda en el portapapeles: otras apps pueden leerlo. Pegalo donde lo necesites y después copiá otra cosa.'

export interface Shared {
  user: VaultUser
  keys: VaultKeyRow[]
  items: VaultItemRow[]
  /** False when the browser cannot do PRF: nothing that needs a passkey is offered. */
  prfUsable: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  reload: () => Promise<void>
  markUnsupported: () => void
}

/** A revealed secret that clears itself after REVEAL_MS and when the page is hidden. */
export function useRevealed() {
  const [value, setValue] = useState<VaultPlaintext | null>(null)
  const clear = useCallback(() => setValue(null), [])
  useEffect(() => {
    if (value === null) return
    const timer = setTimeout(clear, REVEAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') clear()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', clear)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', clear)
    }
  }, [value, clear])
  return [value, setValue, clear] as const
}

export function useFeedback() {
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const reset = useCallback(() => {
    setError(null)
    setMessage(null)
  }, [])
  return { error, message, setError, setMessage, reset }
}

export async function copySecret(value: string): Promise<string | null> {
  try {
    await navigator.clipboard.writeText(value)
    return null
  } catch {
    return 'No se pudo copiar. Seleccioná el texto y copialo a mano.'
  }
}

export function itemOf(items: VaultItemRow[], kind: VaultItemKind): VaultItemRow | undefined {
  return items.find((i) => i.kind === kind)
}

export function timeOfDay(timestamp: string): string {
  const d = new Date(timestamp)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function savedKeyMessage(result: DashcamKeyResult): string {
  if (result.alreadySaved) return 'Esa clave ya estaba guardada.'
  return result.hasOthers ? 'Clave guardada. Las anteriores se conservaron.' : 'Clave guardada cifrada en la Bóveda.'
}

/** «1 clave guardada.» / «N claves guardadas.» (moved from DashcamCard, #97: the typing and car screens say it too). */
export function savedCountText(count: number): string {
  return count === 1 ? '1 clave guardada.' : `${count} claves guardadas.`
}

/** The saved privacy keys, newest first. */
export function savedKeysOf(items: VaultItemRow[]): VaultItemRow[] {
  return items
    .filter((i) => i.kind === 'dashcam_recovery')
    .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
}

/** What the owner reads after the saved keys were sent to the screen (specs/vault-restore.md R5). */
export function restoreOutcomeText(result: { savedNow: number }): string {
  const saved =
    result.savedNow === 0
      ? ''
      : result.savedNow === 1
        ? ' Se guardó 1 clave más en tu Bóveda.'
        : ` Se guardaron ${result.savedNow} claves más en tu Bóveda.`
  return `Enviada. Mirá la pantalla del auto.${saved}`
}
