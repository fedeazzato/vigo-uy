import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { Card, CardTitle, Alert, Skeleton } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { useAuth } from '../context/AuthContext'
import { FAMILY_PATH } from '../lib/hubSummary'
import { resetCarRoleCache } from '../lib/carRole'
import { HAND_OVER_FIRST } from '../lib/familyAdmin'
import {
  fetchInvitePreview,
  INVITE_NOT_VALID,
  joinFamily,
  readInviteCode,
  ROLE_PROMISE,
  type InvitePreview,
} from '../lib/familyInvite'
import styles from './FamilyInvite.module.css'

const STAYS =
  'Los viajes que ya registraste quedan como están; los próximos suman a esta familia.'

function leaving(p: InvitePreview | null): string {
  if (!p) return `Si ya usás WikiVigo, dejás tu Vigo de ahora. ${STAYS}`
  if (p.othersInMyFamily > 0) {
    const n = p.othersInMyFamily
    return `Dejás tu familia de ahora (la compartís con ${n} ${n === 1 ? 'persona' : 'personas'} más). ${STAYS}`
  }
  return `Dejás tu Vigo de ahora (estás solo vos). ${STAYS}`
}

// «Sumarte a una familia» (/mi-vigo/familia/unirse?c=CODE, issue #214, specs/family-invite-link.md): the page a family invite link opens.
// It says, before anything changes, who invites, what the invitee will see and do, that they leave their current Vigo and that their
// logged trips stay where they are. Public: signed out, «Sumarme» goes through sign-in or sign-up and comes back here with the code
// (LoginPage returns to `state.from`, as RequireAuth does for the car's link). Nothing is joined without the tap on «Sumarme».
export default function JoinFamilyPage() {
  const { status } = useAuth()
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const code = readInviteCode(params.get('c'))
  const signedIn = status === 'signedIn'

  const [loaded, setLoaded] = useState(false)
  const [preview, setPreview] = useState<InvitePreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [joined, setJoined] = useState(false)

  useEffect(() => {
    if (!signedIn || !code) return
    let cancelled = false
    void fetchInvitePreview(code).then((r) => {
      if (cancelled) return
      setPreview(r.preview)
      setError(r.error)
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [signedIn, code])

  async function join() {
    if (!code) return
    if (!signedIn) {
      void navigate('/login', { state: { from: location.pathname + location.search } })
      return
    }
    setBusy(true)
    setError(null)
    const r = await joinFamily(code)
    setBusy(false)
    if (r.error) {
      setError(r.error)
      return
    }
    resetCarRoleCache()
    setJoined(true)
  }

  const header = <AreaHeader title="Sumarte a una familia" icon="community" />
  const notNow = (
    <Link to="/mi-vigo" className={styles.secondary}>
      Ahora no
    </Link>
  )

  if (!code) {
    return (
      <div>
        {header}
        <Alert type="warning">
          Este enlace está incompleto. Pedile a quien te invitó que te lo mande de nuevo.
        </Alert>
      </div>
    )
  }

  if (status === 'loading' || (signedIn && !loaded)) {
    return (
      <div>
        {header}
        <Skeleton lines={4} />
      </div>
    )
  }

  if (joined) {
    return (
      <div>
        {header}
        <Card>
          <CardTitle icon="check">Ya sos parte de la familia</CardTitle>
          <div className={styles.stack}>
            <p className={styles.text}>Desde ahora ves el auto de esta familia en Mi Vigo.</p>
            <div className={styles.buttonRow}>
              <Link to={FAMILY_PATH} className={styles.primary}>
                Ver mi familia
              </Link>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  // Signed in, and the server answered: the link may not work, or there may be something in the way.
  if (signedIn && preview && !preview.ok) {
    return (
      <div>
        {header}
        <Alert type="warning">{INVITE_NOT_VALID}</Alert>
        <Link to="/mi-vigo" className={styles.secondary}>
          Ir a Mi Vigo
        </Link>
      </div>
    )
  }
  if (signedIn && preview?.alreadyMember) {
    return (
      <div>
        {header}
        <Alert type="info">Ya estás en esta familia.</Alert>
        <Link to={FAMILY_PATH} className={styles.secondary}>
          Ver mi familia
        </Link>
      </div>
    )
  }
  if (signedIn && preview?.mustHandOver) {
    return (
      <div>
        {header}
        <Card>
          <CardTitle icon="community">Primero, tu familia de ahora</CardTitle>
          <div className={styles.stack}>
            <p className={styles.text}>
              {HAND_OVER_FIRST} Cuando acepte, volvé a abrir este enlace. Sirve hasta que se use o venza.
            </p>
            <div className={styles.buttonRow}>
              <Link to={FAMILY_PATH} className={styles.primary}>
                Pasar la administración
              </Link>
            </div>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div>
      {header}
      <Card>
        <CardTitle icon="community">
          {preview ? `${preview.inviter} te invitó a su familia` : 'Te invitaron a una familia de WikiVigo'}
        </CardTitle>
        <div className={styles.stack}>
          <p className={styles.text}>
            {preview ? ROLE_PROMISE[preview.role] : 'Al sumarte vas a ver el auto de esa familia en tu teléfono.'}
          </p>
          <p className={`${styles.hint} ${styles.divider}`}>{leaving(signedIn ? preview : null)}</p>
          {error && <Alert type="danger">{error}</Alert>}
          <div className={styles.buttonRow}>
            <button type="button" className={styles.primary} onClick={() => void join()} disabled={busy}>
              Sumarme
            </button>
            {notNow}
          </div>
        </div>
      </Card>
      {!signedIn && (
        <Alert type="info">
          ¿No tenés cuenta? Al tocar «Sumarme» te pedimos tu e-mail y un código, y volvés acá.
        </Alert>
      )}
    </div>
  )
}
