import { FormEvent, useCallback, useEffect, useState } from 'react'
import { Card, CardTitle, Alert } from './UI'
import { supabase } from '../lib/supabaseClient'
import { toFriendlyError } from '../lib/errors'
import { useAuth } from '../context/AuthContext'
import { fetchAuthorNames } from '../lib/communityData'
import type { Vehicle } from '../types'
import { canControl, ROLE_LABELS, setMemberCarRole, type MemberCarRole } from '../lib/carRole'
import { useCarLink } from '../context/CarLinkContext'
import {
  createFamilyInvite,
  formatInviteCode,
  INVITE_TTL_HOURS,
  inviteShareText,
  type FamilyInvite,
} from '../lib/familyInvite'
import styles from './accountCards.module.css'
import formStyles from '../styles/formControls.module.css'
import { confirmDialog } from '../lib/confirmDialog'
import { InlineIcon } from './InlineIcon'
import FamilyPermissionsTable from './FamilyPermissionsTable'
import {
  ADMIN_LABEL,
  answerFamilyAdminOffer,
  cancelFamilyAdminOffer,
  fetchOpenHandover,
  formatOfferEnd,
  HAND_OVER_FIRST,
  MEMBER_ROLE_LINE,
  offerFamilyAdmin,
  type FamilyHandover,
} from '../lib/familyAdmin'

interface Member {
  id: string
  name: string
  /** E2 (0070); null before the migration is applied */
  role: MemberCarRole | null
}

type MemberRow = { user_id: string; car_role?: string | null }

// car_role exists only after migration 0070: fall back to user_id alone so the card keeps working before it is applied.
async function fetchMemberRows(): Promise<MemberRow[]> {
  if (!supabase) return []
  const withRole = await supabase.from('vehicle_members').select('user_id, car_role')
  if (!withRole.error) return withRole.data ?? []
  const plain = await supabase.from('vehicle_members').select('user_id')
  return plain.data ?? []
}

// Shared-vehicle management: members and the two
// code flows — sharing YOUR code (others join you) vs entering SOMEONE
// ELSE'S code (you join them).
export default function VehicleCard() {
  const { user } = useAuth()

  const [vehicle, setVehicle] = useState<Vehicle | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [joinCode, setJoinCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  // One-time invite (0082): never shown by default; each tap on "Sumar a tu familia" makes a new one.
  const [invite, setInvite] = useState<FamilyInvite | null>(null)
  const { role: myRole } = useCarLink()
  // «Pasar la administración» (0120, #213): unavailable before the migration, which hides the handover and keeps today's page.
  const [handover, setHandover] = useState<{ available: boolean; offer: FamilyHandover | null }>({
    available: false,
    offer: null,
  })
  const [handoverTo, setHandoverTo] = useState('')

  const loadVehicle = useCallback(async () => {
    if (!supabase || !user) return
    // RLS returns exactly the caller's vehicle and its member rows.
    const [vehicleRes, membersRes, handoverRes] = await Promise.all([
      supabase.from('vehicles').select('*').maybeSingle(),
      fetchMemberRows(),
      fetchOpenHandover(),
    ])
    setHandover(handoverRes)
    const v = (vehicleRes.data as Vehicle | null) ?? null
    setVehicle(v)
    const ids = membersRes.map((m) => m.user_id)
    const names = await fetchAuthorNames(ids)
    setMembers(
      membersRes.map((m) => ({
        id: m.user_id,
        name: names[m.user_id] ?? 'un usuario',
        role: m.car_role === 'control' || m.car_role === 'view' ? m.car_role : null,
      }))
    )
  }, [user])

  useEffect(() => {
    void loadVehicle()
  }, [loadVehicle])

  // PromiseLike, not Promise: supabase query builders are thenables.
  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, successMsg: string) {
    if (!supabase) return
    setBusy(true)
    setError(null)
    setMessage(null)
    const { error: actionError } = await action()
    setBusy(false)
    if (actionError) {
      setError(toFriendlyError(actionError))
      return
    }
    setMessage(successMsg)
    void loadVehicle()
  }

  async function newInvite() {
    setBusy(true)
    setError(null)
    setMessage(null)
    setCopied(false)
    const result = await createFamilyInvite()
    setBusy(false)
    if (result.error) setError(result.error)
    setInvite(result.invite)
  }

  async function copyInvite() {
    if (!invite) return
    await navigator.clipboard.writeText(invite.code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function shareInvite() {
    if (!invite) return
    const text = inviteShareText(invite.code)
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

  async function joinVehicle(e: FormEvent) {
    e.preventDefault()
    if (!joinCode.trim()) return
    if (!(await confirmDialog('Vas a dejar tu familia actual y sumarte a la de otra persona. ¿Continuar?')))
      return
    await run(async () => {
      const { data, error } = await supabase!.rpc('join_vehicle_by_code', { code: joinCode.trim() })
      if (error) return { error }
      // An invalid code returns null instead of raising, so the server can
      // record the failed attempt for rate limiting (migration 0021).
      if (!data) return { error: { message: 'Código no válido.' } }
      return { error: null }
    }, 'Listo, ya compartís el auto con tu familia.')
    setJoinCode('')
  }

  async function resetVehicle() {
    if (!(await confirmDialog('Vas a dejar la familia y volver a un Vigo propio. ¿Continuar?'))) return
    void run(() => supabase!.rpc('reset_my_vehicle'), 'Volviste a tu propio Vigo.')
  }

  async function removeMember(member: Member) {
    if (!(await confirmDialog(`¿Quitar a ${member.name} de la familia? Va a quedar con un Vigo propio.`)))
      return
    void run(
      () => supabase!.rpc('remove_vehicle_member', { target_user: member.id }),
      `${member.name} ya no integra tu familia.`
    )
  }

  async function offerAdmin() {
    const member = members.find((m) => m.id === handoverTo)
    if (!member) return
    const ok = await confirmDialog(
      `¿Proponerle a ${member.name} que administre la familia? Le llega un aviso y, cuando acepte, va a poder cambiar los ` +
        'permisos y quitar integrantes. Vos seguís en la familia, con control.'
    )
    if (!ok) return
    void run(async () => {
      const r = await offerFamilyAdmin(member.id)
      return { error: r.error ? { message: r.error } : null }
    }, `Le avisamos a ${member.name}. Hasta que acepte, seguís administrando la familia.`)
    setHandoverTo('')
  }

  function cancelOffer() {
    void run(async () => {
      const r = await cancelFamilyAdminOffer()
      return { error: r.error ? { message: r.error } : null }
    }, 'Cancelaste el pedido. Seguís administrando la familia.')
  }

  function answerOffer(offer: FamilyHandover, accept: boolean) {
    void run(
      async () => {
        const r = await answerFamilyAdminOffer(offer.id, accept)
        return { error: r.error ? { message: r.error } : null }
      },
      accept ? 'Listo, ahora administrás la familia.' : 'Listo, no cambia nada.'
    )
  }

  function changeRole(member: Member, role: MemberCarRole) {
    void run(async () => {
      const r = await setMemberCarRole(member.id, role)
      return { error: r.error ? { message: r.error } : null }
    }, `${member.name}: ${ROLE_LABELS[role].toLowerCase()}.`)
  }

  const isCreator = Boolean(user && vehicle && vehicle.created_by === user.id)
  const others = members.filter((m) => m.id !== user?.id)
  // The administrator of a family with other members cannot leave it before handing it over (0120).
  const mustHandOver = isCreator && others.length > 0
  const offer = handover.offer
  const incoming = offer && user && offer.toUser === user.id ? offer : null
  const outgoing = offer && user && offer.fromUser === user.id && !offer.byModerator ? offer : null
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.name ?? 'Alguien'

  function roleLine(m: Member): string | null {
    if (vehicle && m.id === vehicle.created_by) return ADMIN_LABEL
    return m.role ? MEMBER_ROLE_LINE[m.role] : null
  }

  const incomingCard = incoming && (
    <Card>
      <CardTitle icon="community">Te proponen administrar la familia</CardTitle>
      <div className={styles.stack}>
        <p className={styles.blockText}>
          {incoming.byModerator ? 'WikiVigo' : nameOf(incoming.fromUser)} te propone que administres la
          familia. Si aceptás, vas a poder cambiar los permisos, quitar integrantes y pasarle la
          administración a otra persona. Quien la administra ahora sigue en la familia, con control.
        </p>
        <p className={styles.blockText}>El pedido vence el {formatOfferEnd(incoming.expiresAt)}.</p>
        <div className={styles.buttonRow}>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => answerOffer(incoming, true)}
            disabled={busy}
          >
            Aceptar
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => answerOffer(incoming, false)}
            disabled={busy}
          >
            Ahora no
          </button>
        </div>
      </div>
    </Card>
  )

  const card = (
    <Card>
      <CardTitle icon="car">Mi familia</CardTitle>
      {error && <Alert type="danger">{error}</Alert>}
      {message && <Alert type="info">{message}</Alert>}
      {!vehicle ? (
        <p className={formStyles.hint}>Cargando datos de la familia…</p>
      ) : (
        <div className={formStyles.form}>
          <div className={formStyles.field}>
            <span className={formStyles.label}>Integrantes</span>
            <ul className={styles.memberList}>
              {members.map((m) => (
                <li key={m.id} className={styles.memberRow}>
                  <span className={styles.memberWho}>
                    <span>
                      {m.name}
                      {m.id === user?.id && <span className={styles.memberTag}> (vos)</span>}
                    </span>
                    {roleLine(m) && <span className={styles.memberTag}>{roleLine(m)}</span>}
                  </span>
                  {isCreator && m.id !== user?.id && (
                    <span className={styles.memberActions}>
                      {m.role && (
                        <select
                          aria-label={`Permiso de ${m.name}`}
                          className={formStyles.input}
                          value={m.role}
                          onChange={(e) => changeRole(m, e.target.value as MemberCarRole)}
                          disabled={busy}
                        >
                          <option value="view">{ROLE_LABELS.view}</option>
                          <option value="control">{ROLE_LABELS.control}</option>
                        </select>
                      )}
                      <button
                        type="button"
                        className={styles.removeLink}
                        onClick={() => removeMember(m)}
                        disabled={busy}
                      >
                        Quitar
                      </button>
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {mustHandOver && handover.available && (
            <div className={styles.block}>
              <span className={styles.blockTitle}>Pasar la administración</span>
              {outgoing ? (
                <>
                  <p className={styles.blockText} role="status">
                    Le pediste a {nameOf(outgoing.toUser)} que administre la familia. Hasta que acepte, seguís
                    administrándola. El pedido vence el {formatOfferEnd(outgoing.expiresAt)}.
                  </p>
                  <button type="button" className={styles.secondaryBtn} onClick={cancelOffer} disabled={busy}>
                    Cancelar el pedido
                  </button>
                </>
              ) : (
                <>
                  <p className={styles.blockText}>
                    Elegí a otra persona de la familia. Le llega un aviso y pasa a administrarla cuando
                    acepta; vos seguís en la familia, con control.
                  </p>
                  <div className={styles.wrapRow}>
                    <select
                      aria-label="Quién va a administrar la familia"
                      className={formStyles.input}
                      value={handoverTo}
                      onChange={(e) => setHandoverTo(e.target.value)}
                      disabled={busy}
                    >
                      <option value="">Elegí a alguien</option>
                      {others.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => void offerAdmin()}
                      disabled={busy || !handoverTo}
                    >
                      Pasar la administración
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={styles.block}>
            <span className={styles.blockTitle}>Sumar a tu familia</span>
            <p className={styles.blockText}>
              ¿Manejan el mismo auto en familia? Creá un código y pasáselo a una persona: al escribirlo se
              suma a esta familia y los kilómetros de todos cuentan juntos. Ve el estado del auto y los
              avisos; para mandarle órdenes, dale permiso de control en la lista de arriba.
            </p>
            {canControl(myRole) ? (
              <>
                {invite && (
                  <div className={styles.invite} role="status">
                    <code
                      className={styles.joinCode}
                      aria-label={`Código ${invite.code.split('').join(' ')}`}
                    >
                      {formatInviteCode(invite.code)}
                    </code>
                    <p className={styles.blockText}>
                      Vence en {INVITE_TTL_HOURS} h, sirve para una persona. Si creás otro, este deja de
                      servir.
                    </p>
                    <div className={styles.buttonRow}>
                      <button type="button" className={styles.secondaryBtn} onClick={() => void copyInvite()}>
                        {copied ? (
                          <>
                            <InlineIcon name="check" />
                            Copiado
                          </>
                        ) : (
                          'Copiar'
                        )}
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => void shareInvite()}
                      >
                        Compartir
                      </button>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => void newInvite()}
                  disabled={busy}
                >
                  {invite ? 'Crear otro código (el anterior deja de servir)' : 'Sumar a tu familia'}
                </button>
              </>
            ) : (
              <p className={formStyles.hint}>
                Pedile el código a quien administra la familia o a alguien con permiso de control.
              </p>
            )}
          </div>

          <form className={styles.block} onSubmit={joinVehicle}>
            <span className={styles.blockTitle}>¿Te pasaron un código?</span>
            <p className={styles.blockText}>
              Escribilo acá para sumarte a la familia de otra persona. Vas a dejar tu familia actual y tus
              próximos viajes van a sumar a la nueva familia.
            </p>
            {mustHandOver ? (
              <p className={formStyles.hint}>{HAND_OVER_FIRST}</p>
            ) : (
              <div className={styles.inlineRow}>
                <input
                  id="join-code"
                  type="text"
                  className={formStyles.input}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Código de 8 caracteres"
                  aria-label="Código para sumarte"
                  autoComplete="off"
                />
                <button type="submit" className={styles.secondaryBtn} disabled={busy || !joinCode.trim()}>
                  Sumarme
                </button>
              </div>
            )}
          </form>
        </div>
      )}
    </Card>
  )

  // «Dejar esta familia»: a labeled sub-section of its own at the foot of «Familia» (specs/my-vigo-ia.md W3c). The action, its
  // confirm dialog and the RPC are the old «Volver a mi propio Vigo» button, unchanged. The administrator of a family with other
  // members is told to hand it over first (0120); alone, there is nothing to leave.
  const canLeave = Boolean(user && vehicle && vehicle.created_by !== user.id)

  return (
    <>
      {incomingCard}
      {card}
      {vehicle && <FamilyPermissionsTable />}
      {mustHandOver && handover.available && (
        <Card>
          <CardTitle icon="exit">Dejar esta familia</CardTitle>
          <p className={styles.blockText}>
            {HAND_OVER_FIRST} Elegí a la persona en «Pasar la administración», arriba: cuando acepte, vas a
            poder irte.
          </p>
        </Card>
      )}
      {canLeave && (
        <Card>
          <CardTitle icon="exit">Dejar esta familia</CardTitle>
          <p className={styles.blockText}>
            Si la dejás, tus próximos viajes pasan a un Vigo propio y dejás de ver el estado del auto
            compartido. Podés volver a sumarte si quien la administra te pasa otro código.
          </p>
          <button type="button" className={styles.dangerBtn} onClick={resetVehicle} disabled={busy}>
            Volver a mi propio Vigo
          </button>
        </Card>
      )}
    </>
  )
}
