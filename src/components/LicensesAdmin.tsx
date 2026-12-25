import { useState } from 'react'
import { Badge, Card } from './UI'
import { InlineIcon } from './InlineIcon'
import {
  deactivateLicense,
  deactivateQuestion,
  eventText,
  giveLicense,
  giveQuestion,
  grantCarQuestion,
  grantLicense,
  liftQuestion,
  moveBackQuestion,
  moveLicenseBack,
  personText,
  returnLicense,
  returnQuestion,
  reviewText,
  stateText,
  suspendLicense,
  suspendQuestion,
  type AdminLicense,
  type CarWithoutLicense,
  type LicenseAdmin,
} from '../lib/licenseAdmin'
import { shortHash } from '../lib/installerActivation'
import { dayText } from '../lib/myLicenses'
import { confirmDialog } from '../lib/confirmDialog'
import formStyles from '../styles/formControls.module.css'
import listStyles from '../styles/listPatterns.module.css'
import styles from './InstallerActivationAdmin.module.css'

// Moderación › Instalador › Licencias (specs/licenses.md "Moderation", issue #271). Shown only while licenses are in use. Three lists: the linked
// cars without a license (what to look at right after the switch), the licenses somebody should look at, and all of them. Each action
// asks first, says what it causes in the car, and is written down by the database with the moderator's account.

type Act = (question: string, confirmLabel: string, danger: boolean, action: () => Promise<string | null>) => void

/** One action at a time in a row, and why it was refused, next to it. */
function useAction(onChange: () => void): { busy: boolean; error: string | null; act: Act } {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function act(...[question, confirmLabel, danger, action]: Parameters<Act>) {
    if (!(await confirmDialog(question, { confirmLabel, danger }))) return
    setBusy(true)
    setError(null)
    const err = await action()
    setBusy(false)
    if (err) setError(err)
    else onChange()
  }
  return { busy, error, act: (...args) => void act(...args) }
}

function RowError({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p className={formStyles.hintWarning} role="alert">
      <InlineIcon name="warning" size={14} />
      {text}
    </p>
  )
}

function CarHash({ hash }: { hash: string }) {
  return (
    <span className={styles.hash} title={hash}>
      {shortHash(hash)}
    </span>
  )
}

/** Why this car cannot be given a license here; null when it can. */
function carObstacle({ account, hasFree }: CarWithoutLicense): string | null {
  if (!account || hasFree) return null
  if (account.revoked) return 'La cuenta está suspendida.'
  return account.listed ? null : 'No está en la lista: agregala en «Cuentas» y recibe su licencia.'
}

function CarRow({ car, onChange }: { car: CarWithoutLicense; onChange: () => void }) {
  const { busy, error, act } = useAction(onChange)
  const { account } = car
  const obstacle = carObstacle(car)
  return (
    <li className={styles.row}>
      <div>
        <div className={listStyles.itemTitle}>
          Auto <CarHash hash={car.carHash} />
        </div>
        <div className={listStyles.itemMeta}>
          Conectado por {personText(account)}. {obstacle}
        </div>
        <RowError text={error} />
        {account && !obstacle && (
          <button
            type="button"
            className={listStyles.actionLink}
            disabled={busy}
            onClick={() => act(grantCarQuestion(car), 'Dar la licencia', false, () => grantLicense(account.userId, car.carHash))}
          >
            Darle una licencia
          </button>
        )}
      </div>
    </li>
  )
}

function LicenseRow({ license: l, calls, onChange }: { license: AdminLicense; calls: boolean; onChange: () => void }) {
  const { busy, error, act } = useAction(onChange)
  const { other } = l
  const button = (label: string, onClick: () => void) => (
    <button type="button" className={listStyles.actionLink} disabled={busy} onClick={onClick}>
      {label}
    </button>
  )
  return (
    <li className={styles.row}>
      <div>
        <div className={`${listStyles.itemTitle} ${styles.person}`}>
          {l.holder ? personText(l.holder) : 'Sin dueño'} <Badge color={l.state === 'in_use' ? 'green' : 'gray'}>{stateText(l)}</Badge>{' '}
          {l.suspended && <Badge color="red">{l.deactivated ? 'Desactivada' : 'Suspendida'}</Badge>}
        </div>
        {l.carHash && (
          <div className={listStyles.itemMeta}>
            Auto <CarHash hash={l.carHash} />
            {l.expires && ` · último código hasta el ${dayText(l.expires)}`}
          </div>
        )}
        {l.review.map((why) => (
          <p key={why} className={styles.why}>
            {reviewText(l, why)}
          </p>
        ))}
        <RowError text={error} />
        <div className={listStyles.itemActions}>
          {l.canGive && other && button('Dejarla a la otra cuenta', () => act(giveQuestion(l), 'Dejarla a la otra cuenta', true, () => giveLicense(l.id, other.userId)))}
          {l.canReturn && button('Devolver a su cuenta', () => act(returnQuestion(l, calls), 'Devolver', true, () => returnLicense(l.id)))}
          {l.canMoveBack && button('Volver a dejarla en el auto', () => act(moveBackQuestion(l), 'Dejarla en el auto', true, () => moveLicenseBack(l.id)))}
          {!l.suspended && button('Suspender', () => act(suspendQuestion(l), 'Suspender', true, () => suspendLicense(l.id, true)))}
          {l.suspended && !l.holder?.revoked && button('Levantar la suspensión', () => act(liftQuestion(l), 'Levantar', false, () => suspendLicense(l.id, false)))}
          {l.suspended &&
            !l.deactivated &&
            l.linked &&
            l.state !== 'free' &&
            button('Desactivar ahora', () => act(deactivateQuestion(l, calls), 'Desactivar ahora', true, () => deactivateLicense(l.id)))}
        </div>
        {l.events.length > 0 && (
          <details className={styles.history}>
            <summary>Historial</summary>
            <ul>
              {l.events.map((e, i) => (
                <li key={i}>{eventText(e)}</li>
              ))}
            </ul>
          </details>
        )}
      </div>
    </li>
  )
}

function Licenses({ label, rows, calls, onChange }: { label: string; rows: AdminLicense[]; calls: boolean; onChange: () => void }) {
  return (
    <ul className={listStyles.list} aria-label={label}>
      {rows.map((l) => (
        <LicenseRow key={l.id} license={l} calls={calls} onChange={onChange} />
      ))}
    </ul>
  )
}

const unknownText = (n: number): string => (n === 1 ? ' 1 pantalla todavía no informó en qué auto está.' : ` ${n} pantallas todavía no informaron en qué auto están.`)

export default function LicensesAdmin({ data, onChange }: { data: LicenseAdmin; onChange: () => void }) {
  const [filter, setFilter] = useState('')
  const review = data.items.filter((l) => l.review.length > 0)
  const wanted = filter.trim().toLowerCase()
  const matches = (l: AdminLicense) => Boolean(l.carHash?.startsWith(wanted) || [l.holder?.email, l.holder?.name].some((t) => t?.toLowerCase().includes(wanted)))
  const shown = wanted ? data.items.filter(matches) : data.items
  return (
    <Card>
      <h2 className={listStyles.sectionTitle}>
        <InlineIcon name="license" size={18} />
        Licencias
      </h2>
      <p className={formStyles.hint}>
        Cada licencia es para un auto. Lo que hagas acá queda registrado con tu cuenta.
        {!data.calls && ' Los autos todavía no renuevan solos: se enteran de los cambios cuando se active la renovación.'}
      </p>

      <h3 className={listStyles.sectionTitle}>Autos conectados sin licencia ({data.carsWithout.length})</h3>
      <p className={formStyles.hint}>
        {data.carsLinked === 1 ? '1 auto conectado' : `${data.carsLinked} autos conectados`}, {data.carsLicensed} con licencia.
        {data.screensUnknown > 0 && unknownText(data.screensUnknown)}
      </p>
      {data.carsWithout.length > 0 && (
        <ul className={listStyles.list} aria-label="Autos conectados sin licencia">
          {data.carsWithout.map((c) => (
            <CarRow key={c.carHash} car={c} onChange={onChange} />
          ))}
        </ul>
      )}

      <h3 className={listStyles.sectionTitle}>Licencias para revisar ({review.length})</h3>
      {review.length === 0 ? (
        <p className={listStyles.empty}>No hay licencias para revisar.</p>
      ) : (
        <Licenses label="Licencias para revisar" rows={review} calls={data.calls} onChange={onChange} />
      )}

      <h3 className={listStyles.sectionTitle}>Todas las licencias ({data.items.length})</h3>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="license-filter">
          Buscar por cuenta o auto
        </label>
        <input id="license-filter" className={formStyles.input} value={filter} spellCheck={false} autoComplete="off" onChange={(e) => setFilter(e.target.value)} />
      </div>
      {shown.length === 0 ? (
        <p className={listStyles.empty}>{wanted ? 'No hay licencias con esa búsqueda.' : 'Todavía no hay licencias.'}</p>
      ) : (
        <Licenses label="Todas las licencias" rows={shown} calls={data.calls} onChange={onChange} />
      )}
    </Card>
  )
}
