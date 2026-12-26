import { useCallback, useEffect, useState } from 'react'
import { Badge, Card } from './UI'
import { InlineIcon } from './InlineIcon'
import LicensesAdmin from './LicensesAdmin'
import {
  addActivationAccount,
  agoInWords,
  carStatusLabel,
  releasedLabel,
  dateInWords,
  fetchActivationAccounts,
  fetchActivationFlags,
  fetchActivationIssues,
  FLAG_EXPLANATION,
  FLAG_TITLE,
  removeActivationCar,
  setActivationFlagReviewed,
  setActivationLimits,
  setActivationRevoked,
  shortHash,
  type ActivationAccount,
  type ActivationFlag,
  type ActivationIssue,
  type IssueFilters,
} from '../lib/installerActivation'
import { fetchLicenseAdmin, grantLicense, grantQuestion, type LicenseAdmin } from '../lib/licenseAdmin'
import { confirmDialog } from '../lib/confirmDialog'
import formStyles from '../styles/formControls.module.css'
import listStyles from '../styles/listPatterns.module.css'
import styles from './InstallerActivationAdmin.module.css'

// Moderación › Instalador (specs/installer-activation.md, #154): who may ask for install codes, how many different cars each account
// may ask for, the days a code lasts, the daily limit, and the codes issued. A leaked code is traced from its code_ref or its tag.
// Every action is a moderator-only database function (migration 0096); nothing here signs anything.
// While licenses are in use (specs/licenses.md, migration 0149) the list gives them, suspends them and restores them, the limits that a license
// replaces are not shown, and LicensesAdmin has its own card. Without them the section is the one of before.

const when = (iso: string): string => (iso ? new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const who = (a: { email: string | null; displayName?: string | null }): string => a.email ?? a.displayName ?? 'Cuenta borrada'

function FlagRow({ flag, onChange, onError }: { flag: ActivationFlag; onChange: () => void; onError: (m: string) => void }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const reviewed = flag.reviewedAt !== null
  const owner = flag.ownerEmail ?? flag.ownerName ?? 'Cuenta borrada'

  async function review(next: boolean) {
    setBusy(true)
    const err = await setActivationFlagReviewed(flag.id, next, note)
    setBusy(false)
    if (err) onError(err)
    else onChange()
  }

  return (
    <li className={styles.row}>
      <div className={listStyles.itemTitle}>
        {FLAG_TITLE[flag.kind]} {reviewed ? <Badge>Revisada</Badge> : <Badge color="amber">Para revisar</Badge>}{' '}
        {!flag.appliesNow && <Badge>Ya no aplica</Badge>}
      </div>
      <div className={listStyles.itemMeta}>
        {FLAG_EXPLANATION[flag.kind]} Auto{' '}
        <span className={styles.hash} title={flag.carHash}>
          {shortHash(flag.carHash)}
        </span>
        {flag.prevHash && (
          <>
            {' '}(antes{' '}
            <span className={styles.hash} title={flag.prevHash}>
              {shortHash(flag.prevHash)}
            </span>
            )
          </>
        )}
        . Cuenta del auto: {owner} · pantalla {flag.linked ? 'vinculada' : 'desvinculada'}
        {flag.lastSeenAt && `, vista ${agoInWords(flag.lastSeenAt)}`} · marcada {when(flag.firstFlaggedAt)}, vista de nuevo {when(flag.lastFlaggedAt)}
        {flag.peers.length > 0 && ` · lo informa también: ${flag.peers.map((p) => p.email ?? p.name ?? 'cuenta borrada').join(', ')}`}
        {flag.reviewNote && ` · nota: ${flag.reviewNote}`}
      </div>
      <div className={styles.limits}>
        {!reviewed && (
          <div className={styles.flagNote}>
            <label className={formStyles.label} htmlFor={`flag-note-${flag.id}`}>
              Nota (opcional)
            </label>
            <input
              id={`flag-note-${flag.id}`}
              className={formStyles.input}
              value={note}
              maxLength={300}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        )}
        <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void review(!reviewed)}>
          {reviewed ? 'Reabrir' : 'Marcar como revisada'}
        </button>
      </div>
    </li>
  )
}

// Flag only (the lead, 2026-12-11): a record to look at by hand. Nothing is refused and an owner sees nothing; marking one reviewed
// only marks the record.
function Flags({ onError }: { onError: (m: string) => void }) {
  const [state, setState] = useState<{ rows: ActivationFlag[]; error: string | null; missing: boolean } | null>(null)

  const load = useCallback(async () => {
    setState(await fetchActivationFlags())
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (state === null) return null
  if (state.missing) {
    return (
      <>
        <h3 className={listStyles.sectionTitle}>Autos marcados</h3>
        <p className={listStyles.empty}>Todavía no está disponible: falta aplicar la migración 0101.</p>
      </>
    )
  }
  const open = state.rows.filter((f) => f.reviewedAt === null).length
  return (
    <>
      <h3 className={listStyles.sectionTitle}>Autos marcados ({open} para revisar)</h3>
      <p className={formStyles.hint}>
        Autos cuyo código de pedido no se emitió, aparece en dos pantallas o cambió de pantalla. Es solo un registro para mirar a mano: no se
        rechaza nada, el dueño no ve nada y revisar una marca no toca ninguna cuenta ni auto.
      </p>
      {state.error && (
        <p className={formStyles.hintWarning} role="alert">
          <InlineIcon name="warning" size={14} />
          {state.error}
        </p>
      )}
      {state.rows.length === 0 ? (
        <p className={listStyles.empty}>No hay autos marcados.</p>
      ) : (
        <ul className={listStyles.list} aria-label="Autos marcados">
          {state.rows.map((f) => (
            <FlagRow key={f.id} flag={f} onChange={() => void load()} onError={onError} />
          ))}
        </ul>
      )}
    </>
  )
}

function AddForm({ licenses, onDone }: { licenses: boolean; onDone: () => void }) {
  const [email, setEmail] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setMessage(null)
    if (!email.trim()) return setMessage('Escribí el correo de la cuenta.')
    setBusy(true)
    const err = await addActivationAccount(email.trim(), note)
    setBusy(false)
    if (err) return setMessage(err)
    setEmail('')
    setNote('')
    onDone()
  }

  return (
    <form className={formStyles.form} onSubmit={(e) => void submit(e)} noValidate>
      <div className={styles.addRow}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="activation-email">
            Correo de la cuenta
          </label>
          <input
            id="activation-email"
            type="email"
            className={formStyles.input}
            value={email}
            autoComplete="off"
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="activation-note">
            Nota (solo la ves vos)
          </label>
          <input
            id="activation-note"
            className={formStyles.input}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {message && (
        <p className={formStyles.hintWarning} role="alert">
          <InlineIcon name="warning" size={14} />
          {message}
        </p>
      )}
      {licenses && <p className={formStyles.hint}>Al entrar en la lista, la cuenta recibe una licencia.</p>}
      <button type="submit" className={formStyles.submitBtnCompact} disabled={busy}>
        Agregar a la lista
      </button>
    </form>
  )
}

/** How many licenses the account holds; null while licenses are not in use. */
type LicenseCount = number | null

function suspendAccountQuestion(name: string, licenses: LicenseCount): string {
  if (licenses === null) return `¿Suspender a ${name}? No va a poder pedir códigos nuevos. Los que ya tiene siguen funcionando hasta que venzan.`
  const what = licenses === 0 ? 'No puede pedir códigos.' : `${licenses === 1 ? 'Se suspende su licencia' : `Se suspenden sus ${licenses} licencias`} y no puede pedir códigos.`
  return `¿Suspender a ${name}? ${what} Sus autos no renuevan más: las apps de la comunidad siguen funcionando hasta que se termina el último código de cada uno. Lo de fábrica sigue igual. Para cortarlas antes, cada licencia tiene «Desactivar ahora».`
}

function AccountRow({ account, licenses, onChange, onError }: { account: ActivationAccount; licenses: LicenseCount; onChange: () => void; onError: (m: string) => void }) {
  const [maxCars, setMaxCars] = useState(String(account.maxCars))
  const [days, setDays] = useState(String(account.validityDays))
  const [daily, setDaily] = useState(String(account.dailyLimit))
  const [busy, setBusy] = useState(false)
  const id = account.userId

  async function run(action: () => Promise<string | null>) {
    setBusy(true)
    const err = await action()
    setBusy(false)
    if (err) onError(err)
    else onChange()
  }

  async function saveLimits(e: React.FormEvent) {
    e.preventDefault()
    const m = Number(maxCars)
    const d = Number(days)
    const q = Number(daily)
    if (!Number.isInteger(m) || m < 1 || m > 50) return onError('El máximo de autos va de 1 a 50.')
    if (!Number.isInteger(d) || d < 1 || d > 60) return onError('La validez va de 1 a 60 días.')
    if (!Number.isInteger(q) || q < 1 || q > 200) return onError('El límite diario va de 1 a 200.')
    // with licenses the maximum is the database's own: what this page loaded is sent back, and gives nothing
    const kept = { maxCars: account.maxCars, validityDays: account.validityDays }
    await run(() => setActivationLimits(id, { ...(licenses === null ? { maxCars: m, validityDays: d } : kept), dailyLimit: q }))
  }

  async function toggleRevoked() {
    const revoke = account.revokedAt === null
    const back = licenses === null ? 'Va a poder pedir códigos de nuevo.' : 'Vuelven las licencias que se suspendieron con la cuenta, y puede pedir códigos de nuevo.'
    const question = revoke ? suspendAccountQuestion(who(account), licenses) : `¿Restablecer a ${who(account)}? ${back}`
    if (!(await confirmDialog(question, { confirmLabel: revoke ? 'Suspender' : 'Restablecer', danger: revoke }))) return
    await run(() => setActivationRevoked(id, revoke))
  }

  async function addLicense() {
    if (!(await confirmDialog(grantQuestion({ email: account.email, name: account.displayName }), { confirmLabel: 'Dar una licencia' }))) return
    await run(() => grantLicense(id))
  }

  async function removeCar(hash: string) {
    const question = `¿Quitar el auto ${shortHash(hash)} de ${who(account)}? Deja de contar en su límite. Los códigos ya emitidos para ese auto siguen funcionando hasta que venzan.`
    if (!(await confirmDialog(question, { confirmLabel: 'Quitar', danger: true }))) return
    await run(() => removeActivationCar(id, hash))
  }

  return (
    <li className={styles.row}>
      <div>
        <div className={listStyles.itemTitle}>
          {who(account)} {account.revokedAt && <Badge color="red">Suspendida</Badge>}
        </div>
        <div className={listStyles.itemMeta}>
          Etiqueta {account.accountTag} ·{' '}
          {licenses === null
            ? `autos ${account.cars.filter((c) => !c.freed).length} de ${account.maxCars} · códigos duran ${account.validityDays} días`
            : licenses === 1
              ? '1 licencia'
              : `${licenses} licencias`}{' '}
          · pedidos en 24 h: {account.requests24h} de {account.dailyLimit} · agregada {when(account.createdAt)}
          {account.note && ` · ${account.note}`}
        </div>
        {account.cars.length > 0 && (
          <ul className={styles.cars} aria-label={`Autos de ${who(account)}`}>
            {account.cars.map((c) => (
              <li key={c.carHash} className={styles.car}>
                <span className={styles.hash} title={c.carHash}>
                  {shortHash(c.carHash)}
                </span>
                <span>
                  {c.issueCount === 1 ? '1 código' : `${c.issueCount} códigos`} · último {when(c.lastIssuedAt)}
                </span>
                {c.shared && <Badge color="amber">También en otra cuenta</Badge>}
                {licenses === null && releasedLabel(c) && <Badge color="gray">{releasedLabel(c)}</Badge>}
                <Badge color={c.status === 'linked' ? 'green' : c.status === 'other_account' ? 'amber' : 'gray'}>{carStatusLabel(c)}</Badge>
                {licenses === null && (
                  <button
                    type="button"
                    className={listStyles.actionLink}
                    disabled={busy}
                    onClick={() => void removeCar(c.carHash)}
                    aria-label={`Quitar el auto ${shortHash(c.carHash)} de ${who(account)}`}
                  >
                    Quitar
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <form className={styles.limits} onSubmit={(e) => void saveLimits(e)} noValidate>
          {licenses === null && (
            <>
              <div className={styles.limitField}>
                <label className={formStyles.label} htmlFor={`max-${id}`}>
                  Máximo de autos
                </label>
                <input id={`max-${id}`} type="number" inputMode="numeric" min={1} max={50} className={formStyles.input} value={maxCars} onChange={(e) => setMaxCars(e.target.value)} />
              </div>
              <div className={styles.limitField}>
                <label className={formStyles.label} htmlFor={`days-${id}`}>
                  Días de validez
                </label>
                <input id={`days-${id}`} type="number" inputMode="numeric" min={1} max={60} className={formStyles.input} value={days} onChange={(e) => setDays(e.target.value)} />
              </div>
            </>
          )}
          <div className={styles.limitField}>
            <label className={formStyles.label} htmlFor={`daily-${id}`}>
              Pedidos por día
            </label>
            <input id={`daily-${id}`} type="number" inputMode="numeric" min={1} max={200} className={formStyles.input} value={daily} onChange={(e) => setDaily(e.target.value)} />
          </div>
          <button type="submit" className={styles.secondaryBtn} disabled={busy}>
            {licenses === null ? 'Guardar límites' : 'Guardar límite'}
          </button>
          {licenses !== null && !account.revokedAt && (
            <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void addLicense()}>
              Dar una licencia
            </button>
          )}
          <button type="button" className={styles.secondaryBtn} disabled={busy} onClick={() => void toggleRevoked()}>
            {account.revokedAt ? 'Restablecer' : 'Suspender'}
          </button>
        </form>
      </div>
    </li>
  )
}

function Issues({ accounts }: { accounts: ActivationAccount[] }) {
  const [rows, setRows] = useState<ActivationIssue[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [ref, setRef] = useState('')
  const [car, setCar] = useState('')
  const [tag, setTag] = useState('')
  const [user, setUser] = useState('')

  const search = useCallback(async (f: IssueFilters) => {
    const r = await fetchActivationIssues(f)
    setRows(r.rows)
    setError(r.error)
  }, [])

  useEffect(() => {
    void search({})
  }, [search])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const n = tag.trim() === '' ? undefined : Number(tag)
    if (n !== undefined && (!Number.isInteger(n) || n < 0)) return setError('La etiqueta es un número.')
    void search({ user: user || undefined, codeRef: ref.trim() || undefined, carHash: car.trim() || undefined, accountTag: n })
  }

  return (
    <>
      <h3 className={listStyles.sectionTitle}>Códigos emitidos</h3>
      <form className={styles.filters} onSubmit={submit} noValidate>
        <div className={styles.limitField}>
          <label className={formStyles.label} htmlFor="issues-ref">
            Referencia (8 letras)
          </label>
          <input id="issues-ref" className={formStyles.input} value={ref} spellCheck={false} onChange={(e) => setRef(e.target.value)} />
        </div>
        <div className={styles.limitField}>
          <label className={formStyles.label} htmlFor="issues-tag">
            Etiqueta
          </label>
          <input id="issues-tag" className={formStyles.input} inputMode="numeric" value={tag} onChange={(e) => setTag(e.target.value)} />
        </div>
        <div className={styles.limitField}>
          <label className={formStyles.label} htmlFor="issues-car">
            Auto (inicio)
          </label>
          <input id="issues-car" className={formStyles.input} value={car} spellCheck={false} onChange={(e) => setCar(e.target.value)} />
        </div>
        <div className={styles.limitField}>
          <label className={formStyles.label} htmlFor="issues-user">
            Cuenta
          </label>
          <select id="issues-user" className={formStyles.input} value={user} onChange={(e) => setUser(e.target.value)}>
            <option value="">Todas</option>
            {accounts.map((a) => (
              <option key={a.userId} value={a.userId}>
                {who(a)}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={styles.secondaryBtn}>
          Buscar
        </button>
      </form>
      {error && (
        <p className={formStyles.hintWarning} role="alert">
          <InlineIcon name="warning" size={14} />
          {error}
        </p>
      )}
      {rows === null ? (
        <p className={listStyles.empty}>Cargando…</p>
      ) : rows.length === 0 ? (
        <p className={listStyles.empty}>No hay códigos emitidos con esos filtros.</p>
      ) : (
        <ul className={listStyles.list} aria-label="Códigos emitidos">
          {rows.map((r) => (
            <li key={r.id} className={styles.row}>
              <div className={listStyles.itemTitle}>
                {r.codeRef} {r.active ? <Badge color="green">Vigente</Badge> : <Badge>Vencido</Badge>}
              </div>
              <div className={listStyles.itemMeta}>
                {r.email ?? 'Cuenta borrada'} · etiqueta {r.accountTag} · auto <span className={styles.hash} title={r.carHash}>{shortHash(r.carHash)}</span> ·
                clave {r.keyId} · emitido {r.issued ? dateInWords(r.issued) : '—'}, vence {r.expires ? dateInWords(r.expires) : '—'} · {when(r.createdAt)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

export default function InstallerActivationAdmin() {
  const [accounts, setAccounts] = useState<ActivationAccount[] | null>(null)
  const [licenses, setLicenses] = useState<LicenseAdmin | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // together: the accounts are never shown as if licenses were not in use
  const load = useCallback(async () => {
    const [r, l] = await Promise.all([fetchActivationAccounts(), fetchLicenseAdmin()])
    setAccounts(r.rows)
    setLicenses(l.data)
    setMissing(r.missing)
    setError(r.error ?? l.error)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // before migration 0096 the functions do not exist: the section says so instead of failing
  if (missing) {
    return (
      <Card>
        <h2 className={listStyles.sectionTitle}>
          <InlineIcon name="maintenance" size={18} />
          Activación del instalador
        </h2>
        <p className={listStyles.empty}>Todavía no está disponible: falta aplicar la migración 0096.</p>
      </Card>
    )
  }

  const held = (user: string): LicenseCount => licenses && licenses.items.filter((l) => l.holder?.userId === user).length
  const activation = (
    <Card>
      <h2 className={listStyles.sectionTitle}>
        <InlineIcon name="maintenance" size={18} />
        Activación del instalador
      </h2>
      <p className={formStyles.hint}>
        {licenses ? (
          <>
            Las cuentas de esta lista reciben licencias, y con ellas piden códigos de instalación. Suspender una cuenta suspende sus licencias;
            restablecerla las devuelve.
          </>
        ) : (
          <>
            Solo las cuentas de esta lista pueden pedir códigos de instalación. Cada cuenta puede pedirlos para un máximo de autos distintos
            (por defecto 1). Quien ya tiene un código sigue pudiendo usarlo hasta que venza, aunque se lo suspenda: el instalador lo
            verifica sin conexión.
          </>
        )}
      </p>
      {error && (
        <p className={formStyles.hintWarning} role="alert">
          <InlineIcon name="warning" size={14} />
          {error}
        </p>
      )}
      <Flags onError={setError} />
      <h3 className={listStyles.sectionTitle}>Cuentas</h3>
      <AddForm licenses={licenses !== null} onDone={() => void load()} />
      {accounts === null ? (
        <p className={listStyles.empty}>Cargando…</p>
      ) : accounts.length === 0 ? (
        <p className={listStyles.empty}>Todavía no hay cuentas en la lista.</p>
      ) : (
        <ul className={listStyles.list} aria-label="Cuentas habilitadas">
          {accounts.map((a) => (
            <AccountRow key={a.userId} account={a} licenses={held(a.userId)} onChange={() => void load()} onError={setError} />
          ))}
        </ul>
      )}
      <Issues accounts={accounts ?? []} />
    </Card>
  )
  if (!licenses) return activation
  return (
    <>
      <LicensesAdmin data={licenses} onChange={() => void load()} />
      {activation}
    </>
  )
}
