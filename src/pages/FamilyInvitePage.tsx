import { useEffect, useState } from 'react'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import QrCode from '../components/QrCode'
import { InlineIcon } from '../components/InlineIcon'
import { FAMILY_PATH } from '../lib/hubSummary'
import { fetchMyCarRole, ROLE_LABELS, type CarRole, type MemberCarRole } from '../lib/carRole'
import {
  createFamilyInvite,
  INVITE_TTL_HOURS,
  inviteLink,
  inviteShareText,
  type FamilyInvite,
} from '../lib/familyInvite'
import styles from './FamilyInvite.module.css'

const SEGMENT_LABEL: Record<MemberCarRole, string> = { view: 'Solo ver', control: 'Ver y controlar' }

// «Invitar a tu familia» (/mi-vigo/familia/invitar, issue #214, specs/family-invite-link.md): the permission first, then a single-use
// link and its QR (24 hours; a new one voids the old). Only the administrator invites with «Ver y controlar»; a member with control
// invites with «Solo ver» (lead, 2026-12-18); a member who may only view cannot invite (the server says so too, 0121).
export default function FamilyInvitePage() {
  const [role, setRole] = useState<CarRole | null | undefined>(undefined) // undefined while it loads
  const [choice, setChoice] = useState<MemberCarRole>('view')
  const [invite, setInvite] = useState<FamilyInvite | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchMyCarRole().then((r) => {
      if (!cancelled) setRole(r)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const isAdmin = role === 'owner'
  // Unknown role (old backend): let the server decide, as the rest of the site does.
  const mayInvite = role !== 'view' && role !== undefined
  const link = invite ? inviteLink(invite.code) : null

  function choose(next: MemberCarRole) {
    if (next === choice) return
    setChoice(next)
    setInvite(null) // the link carries the permission: a new choice needs a new link
    setCopied(false)
  }

  async function make() {
    setBusy(true)
    setError(null)
    setCopied(false)
    const r = await createFamilyInvite(isAdmin ? choice : 'view')
    setBusy(false)
    setError(r.error)
    setInvite(r.invite)
  }

  async function share() {
    if (!link) return
    const text = inviteShareText(link)
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text })
      } catch {
        // canceled by the user
      }
      return
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
  }

  async function copy() {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('No pudimos copiar el enlace. Usá «Compartir el enlace».')
    }
  }

  return (
    <div>
      <AreaHeader title="Invitar a tu familia" icon="community" backTo={FAMILY_PATH} backLabel="Familia" />
      <Card>
        <div className={styles.stack}>
          {role === undefined ? (
            <p className={styles.hint}>Cargando…</p>
          ) : !mayInvite ? (
            <p className={styles.text}>
              Tu permiso en esta familia es solo ver. Pedile a quien administra la familia que invite a la persona.
            </p>
          ) : (
            <>
              <p className={styles.question}>¿Qué va a poder hacer?</p>
              {isAdmin ? (
                <>
                  <div className={styles.segments} role="radiogroup" aria-label="Qué va a poder hacer">
                    {(['view', 'control'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        role="radio"
                        aria-checked={choice === r}
                        className={choice === r ? styles.segmentOn : styles.segment}
                        onClick={() => choose(r)}
                      >
                        {SEGMENT_LABEL[r]}
                      </button>
                    ))}
                  </div>
                  <p className={styles.hint}>Lo podés cambiar después, en la lista de la familia.</p>
                </>
              ) : (
                <p className={styles.text}>
                  {ROLE_LABELS.view}: el estado, los avisos y los datos. Solo quien administra la familia invita con
                  permiso de control.
                </p>
              )}

              {error && <Alert type="danger">{error}</Alert>}

              {invite && link ? (
                <>
                  <div className={styles.qrBox}>
                    <QrCode value={link} label="Código QR del enlace para sumarse a tu familia" />
                    <p className={styles.hint}>Que lo escanee con su teléfono, o mandale el enlace.</p>
                  </div>
                  <button type="button" className={styles.wide} onClick={() => void share()}>
                    <InlineIcon name="upload" />
                    Compartir el enlace
                  </button>
                  <button type="button" className={styles.wide} onClick={() => void copy()}>
                    {copied ? (
                      <>
                        <InlineIcon name="check" />
                        Copiado
                      </>
                    ) : (
                      'Copiar el enlace'
                    )}
                  </button>
                  <p className={styles.hint} role="status">
                    {invite.role === 'control' ? 'Va a poder ver y controlar el auto. ' : 'Va a poder ver el auto. '}
                    Sirve para una persona y vence en {INVITE_TTL_HOURS} horas. Si hacés otro, este deja de servir.
                  </p>
                  <button type="button" className={styles.secondary} onClick={() => void make()} disabled={busy}>
                    Hacer otro enlace
                  </button>
                </>
              ) : (
                <button type="button" className={styles.primary} onClick={() => void make()} disabled={busy}>
                  Crear el enlace
                </button>
              )}
            </>
          )}
        </div>
      </Card>
      <Card>
        <CardTitle icon="info">Cada persona con su cuenta</CardTitle>
        <p className={styles.hint}>
          El enlace es para una persona. Quien lo abre entra con su propio e-mail; si no tiene cuenta, la crea en el
          camino.
        </p>
      </Card>
    </div>
  )
}
