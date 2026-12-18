import { Link } from 'react-router'
import { Alert, Card, CardTitle, Skeleton } from './UI'
import { Icon } from './Icon'
import { FAMILY_PATH } from '../lib/hubSummary'
import { LINK_PATH, SETUP_PATH, SETUP_STEPS, expiredText, type SetupStep } from '../lib/setupProgress'
import type { SetupProgress } from '../lib/useSetupProgress'
import styles from './SetupCard.module.css'

const TITLE = 'Empezar con tu Vigo'

interface SetupCardProps {
  progress: SetupProgress
  /** The page `/mi-vigo/empezar`: one more sentence per step, the skeleton while loading, and «Listo» at the end. */
  detailed?: boolean
  /** The hub: the card is certain to show (no screen), so it may draw its skeleton while the rest loads. */
  certain?: boolean
  /** «Sumar a tu familia» (optional, not counted): the family has one member and the caller may invite. */
  family?: boolean
}

// «Empezar con tu Vigo» (specs/setup-checklist.md, issue #217): five steps, each ticked from data; the next one in accent; the waiting and
// expired states of the consent given at activation; an error that never guesses. It cannot be dismissed; on the hub it is gone once all
// five are done.
export default function SetupCard({ progress, detailed = false, certain = false, family = false }: SetupCardProps) {
  const { view, loading, error, remembered, retry } = progress
  if (remembered) return null

  if (loading) {
    return detailed || certain ? (
      <Card>
        <CardTitle icon="flag">{TITLE}</CardTitle>
        <Skeleton lines={3} />
      </Card>
    ) : null
  }

  if (error) {
    return (
      <Card>
        <CardTitle icon="flag">{TITLE}</CardTitle>
        <Alert type="danger">No pudimos cargar tu progreso. Revisá la conexión de este teléfono.</Alert>
        <button type="button" className={styles.retry} onClick={retry}>
          Reintentar
        </button>
      </Card>
    )
  }

  if (!view || (view.complete && !detailed)) return null

  return (
    <>
      {view.expiredOn && (
        <Alert type="warning">
          <strong>La pantalla no se conectó sola.</strong> {expiredText(view.expiredOn)}
        </Alert>
      )}
      <Card>
        <CardTitle icon="flag">{TITLE}</CardTitle>
        <p className={styles.count}>
          {view.complete ? 'Listo: tu Vigo está preparado.' : `${view.doneCount} de ${SETUP_STEPS} pasos`}
        </p>
        <div className={styles.bar} aria-hidden="true">
          <span className={styles.fill} style={{ width: `${(view.doneCount / SETUP_STEPS) * 100}%` }} />
        </div>
        <ol className={styles.steps}>
          {view.steps.map((step) => (
            <li key={step.id} className={styles.step}>
              <StepRow step={step} detailed={detailed} />
            </li>
          ))}
        </ol>
        {view.waitingUntil && (
          <Link to={LINK_PATH} className={styles.textLink}>
            ¿No se conecta? Usar el código de la pantalla
          </Link>
        )}
        {!detailed && (
          <Link to={SETUP_PATH} className={styles.textLink}>
            Ver los pasos en detalle
          </Link>
        )}
      </Card>
      {family && !view.complete && (
        <Card>
          <CardTitle icon="community">Sumar a tu familia</CardTitle>
          <p className={styles.text}>Opcional. Cada persona con su cuenta ve el auto en su teléfono.</p>
          <Link to={FAMILY_PATH} className={styles.button}>
            Invitar a alguien
          </Link>
        </Card>
      )}
    </>
  )
}

function StepRow({ step, detailed }: { step: SetupStep; detailed: boolean }) {
  const marker = step.done ? (
    <span className={`${styles.marker} ${styles.done}`}>
      <Icon name="check" size={14} />
    </span>
  ) : (
    <span className={`${styles.marker} ${step.next ? styles.next : ''}`}>{step.n}</span>
  )
  const body = (
    <>
      <span className={styles.markerBox} aria-hidden="true">
        {marker}
      </span>
      <span className={styles.body}>
        <span className={styles.title}>
          {step.title}
          {/* the state in words for a screen reader: the marker is a picture */}
          <span className={styles.srOnly}>{step.done ? ' (hecho)' : step.next ? ' (siguiente paso)' : ' (pendiente)'}</span>
        </span>
        <span className={styles.detail}>{step.detail}</span>
        {detailed && step.more && <span className={styles.more}>{step.more}</span>}
      </span>
    </>
  )
  if (!step.to) return <div className={styles.row}>{body}</div>
  return (
    <Link to={step.to} className={`${styles.row} ${styles.action}`}>
      {body}
      <span className={styles.go} aria-hidden="true">
        <Icon name="chevron" size={18} />
      </span>
    </Link>
  )
}
