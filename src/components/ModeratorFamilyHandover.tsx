import { FormEvent, useState } from 'react'
import { offerFamilyAdmin } from '../lib/familyAdmin'
import { confirmDialog } from '../lib/confirmDialog'
import listStyles from '../styles/listPatterns.module.css'
import formStyles from '../styles/formControls.module.css'
import styles from './ModeratorFamilyHandover.module.css'

interface Props {
  userId: string
  name: string
}

// A moderator hands a family's administration over when its administrator is gone and someone asks (issue #213, lead's decision
// 2026-12-18): the same offer_family_admin() as the family's own, behind assert_moderator(), with the reason kept in the log
// (family_admin_handovers). The chosen member still accepts on their Familia page.
export default function ModeratorFamilyHandover({ userId, name }: Props) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!reason.trim()) return
    const ok = await confirmDialog(
      `¿Proponerle a ${name} que administre su familia? Le llega un aviso de WikiVigo y pasa a administrarla cuando acepta.`
    )
    if (!ok) return
    setBusy(true)
    const r = await offerFamilyAdmin(userId, reason.trim())
    setBusy(false)
    if (r.error) {
      setResult({ ok: false, text: r.error })
      return
    }
    setResult({ ok: true, text: `Le avisamos a ${name}. Pasa a administrar la familia cuando acepte.` })
    setOpen(false)
    setReason('')
  }

  return (
    <div className={styles.wrap}>
      {!open && (
        <button type="button" className={listStyles.actionLink} onClick={() => setOpen(true)}>
          Pasar la administración de su familia
        </button>
      )}
      {open && (
        <form className={styles.form} onSubmit={(e) => void submit(e)}>
          <input
            type="text"
            className={formStyles.input}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={300}
            placeholder="Quién lo pidió y por qué"
            aria-label={`Por qué pasás la administración de la familia de ${name}`}
          />
          <div className={styles.row}>
            <button type="submit" className={listStyles.actionLink} disabled={busy || !reason.trim()}>
              Proponer
            </button>
            <button type="button" className={listStyles.actionLink} onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {result && (
        <p className={result.ok ? styles.ok : styles.error} role="status">
          {result.text}
        </p>
      )}
    </div>
  )
}
