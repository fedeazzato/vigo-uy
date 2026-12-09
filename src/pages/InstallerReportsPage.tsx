import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import AreaHeader from '../components/AreaHeader'
import { Card, CardTitle, Alert, Badge, Skeleton } from '../components/UI'
import { SCREEN_PATH } from '../lib/hubSummary'
import { useAuth } from '../context/AuthContext'
import { PAIRING_CODE_LENGTH, hasLookalikeCharacters } from '../lib/carLink'
import {
  ALLOW_WARNING,
  KEEP_DAYS,
  REPORTS_PER_DAY,
  SIGN_IN_DAYS,
  claimInstallerSignIn,
  deleteInstallerReport,
  disconnectInstaller,
  fetchConnectedInstallers,
  fetchInstallerReport,
  fetchInstallerReports,
  fetchOwnerNames,
  installerReportToText,
  isValidSignInCode,
  normalizeSignInCode,
  ownerLabel,
  reportCode,
  stepLabel,
  type ConnectedInstaller,
  type InstallerReport,
  type InstallerReportRow,
} from '../lib/installerReports'
import styles from './InstallerReportsPage.module.css'
import formStyles from '../styles/formControls.module.css'

// «Informes del instalador» (specs/installer-reports.md, issue #180). The Windows installer opens this address with `?c=CODE` from its
// «Tu cuenta» step: the signed-in owner presses «Permitir» if the installer on their own computer shows the same code. Below: the
// installers connected to the account (with «Desconectar») and the reports they sent (date, code, step, result, note; «Ver»,
// «Descargar .txt», «Borrar»). RLS lets the owner and the moderators read; the logs were redacted on the owner's computer. `?codigo=`
// (the link in the maintainer's issue) fills the search box. The path is part of the installer's contract.

function when(iso: string): string {
  return new Date(iso).toLocaleString('es-UY', { dateStyle: 'medium', timeStyle: 'short' })
}

function day(iso: string): string {
  return new Date(iso).toLocaleDateString('es-UY', { dateStyle: 'medium' })
}

function download(row: InstallerReportRow, report: InstallerReport) {
  const blob = new Blob([installerReportToText(report, row.id)], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `informe-instalador-${reportCode(row.id)}.txt`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export default function InstallerReportsPage() {
  const [params] = useSearchParams()
  const [code, setCode] = useState(() => normalizeSignInCode(params.get('c') ?? '').slice(0, PAIRING_CODE_LENGTH))
  const [busy, setBusy] = useState(false)
  const [claimError, setClaimError] = useState<string | null>(null)
  const [allowed, setAllowed] = useState(false)
  const [installers, setInstallers] = useState<ConnectedInstaller[] | null | undefined>(undefined)
  const [rows, setRows] = useState<InstallerReportRow[] | null | undefined>(undefined)
  const [open, setOpen] = useState<Record<string, InstallerReport | null | 'loading' | 'too_large'>>({})
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [names, setNames] = useState<Map<string, string>>(() => new Map())
  const [query, setQuery] = useState(() => params.get('codigo') ?? '')
  const { profile } = useAuth()

  useEffect(() => {
    let cancelled = false
    void fetchConnectedInstallers().then((i) => {
      if (!cancelled) setInstallers(i)
    })
    void fetchInstallerReports().then((r) => {
      if (!cancelled) setRows(r)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // A moderator reads every account's reports: each one says whose it is. Owners only ever see their own: no names.
  const showOwner = profile?.is_moderator === true
  const idsKey = useMemo(() => [...new Set((rows ?? []).map((r) => r.user_id))].sort().join(','), [rows])
  useEffect(() => {
    if (!showOwner || idsKey === '') return
    let cancelled = false
    void fetchOwnerNames(idsKey.split(',')).then((m) => {
      if (!cancelled) setNames(m)
    })
    return () => {
      cancelled = true
    }
  }, [showOwner, idsKey])

  const valid = isValidSignInCode(code)

  async function allow(e: FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    setClaimError(null)
    const result = await claimInstallerSignIn(code)
    setBusy(false)
    if (!result.ok) {
      setClaimError(result.message)
      return
    }
    setAllowed(true)
    setCode('')
    void fetchConnectedInstallers().then((i) => i && setInstallers(i))
  }

  async function disconnect(installer: ConnectedInstaller) {
    setError(null)
    if (await disconnectInstaller(installer.code)) setInstallers((prev) => (prev ?? []).filter((i) => i.code !== installer.code))
    else setError('No pudimos desconectar el instalador. Probá de nuevo.')
  }

  const q = query.trim().toLowerCase()
  const shown = (rows ?? []).filter(
    (r) => !q || reportCode(r.id).includes(q) || (showOwner && ownerLabel(r.user_id, names).toLowerCase().includes(q))
  )
  const searchLabel = showOwner ? 'Buscar por código o nombre' : 'Buscar por código'

  async function load(row: InstallerReportRow): Promise<InstallerReport | 'too_large' | null> {
    const have = open[row.id]
    if (have && have !== 'loading') return have
    setOpen((o) => ({ ...o, [row.id]: 'loading' }))
    const report = await fetchInstallerReport(row)
    setOpen((o) => ({ ...o, [row.id]: report }))
    return report
  }

  async function toggle(row: InstallerReportRow) {
    if (open[row.id] !== undefined && open[row.id] !== 'loading') {
      setOpen((o) => {
        const next = { ...o }
        delete next[row.id]
        return next
      })
      return
    }
    await load(row)
  }

  async function handleDownload(row: InstallerReportRow) {
    setError(null)
    const report = await load(row)
    if (report === 'too_large') setError('Informe demasiado grande: no lo abrimos.')
    else if (report) download(row, report)
    else setError('No pudimos leer ese informe.')
  }

  async function handleDelete(row: InstallerReportRow) {
    if (confirmDelete !== row.id) {
      setConfirmDelete(row.id)
      return
    }
    setError(null)
    const ok = await deleteInstallerReport(row.id)
    setConfirmDelete(null)
    if (ok) setRows((prev) => (prev ?? []).filter((r) => r.id !== row.id))
    else setError('No pudimos borrar el informe. Probá de nuevo.')
  }

  const asked = params.get('c') !== null || code !== '' || allowed

  return (
    <div>
      <AreaHeader
        backTo={SCREEN_PATH}
        backLabel="Pantalla y mejoras"
        icon="pulse"
        title="Informes del instalador"
        subtitle="Conectá el instalador de tu computadora con tu cuenta, y mirá los informes que mandaste cuando algo falló."
      />
      {error && <Alert type="danger">{error}</Alert>}

      {(asked || installers === null) && (
        <Card>
          <CardTitle icon="link">Permitir el instalador</CardTitle>
          {allowed ? (
            <Alert type="success">
              ¡Listo! Volvé al instalador de tu computadora: sigue solo. Podés desconectarlo cuando quieras más abajo.
            </Alert>
          ) : (
            <form className={formStyles.form} onSubmit={allow}>
              <p className={styles.text}>{ALLOW_WARNING}</p>
              {claimError && <Alert type="danger">{claimError}</Alert>}
              <div className={formStyles.field}>
                <label className={formStyles.label} htmlFor="installer-code">
                  Código del instalador
                </label>
                <input
                  id="installer-code"
                  type="text"
                  className={`${formStyles.input} ${styles.codeInput}`}
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeSignInCode(e.target.value).slice(0, PAIRING_CODE_LENGTH))
                    setClaimError(null)
                  }}
                  placeholder="K7Q2M9"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-describedby="installer-code-hint"
                />
                <span id="installer-code-hint" className={formStyles.hint}>
                  {hasLookalikeCharacters(code)
                    ? 'El código del instalador no usa las letras I, L ni O, ni los números 0 y 1. Revisalo en la pantalla de la computadora.'
                    : 'Mayúsculas o minúsculas, da igual. Vence a los 10 minutos.'}
                </span>
              </div>
              <button type="submit" className={styles.submitBtn} disabled={!valid || busy}>
                {busy ? 'Permitiendo…' : 'Permitir'}
              </button>
            </form>
          )}
        </Card>
      )}

      {installers && installers.length > 0 && (
        <Card>
          <CardTitle icon="link">Instaladores conectados</CardTitle>
          <ul className={styles.installers}>
            {installers.map((i) => (
              <li key={i.code}>
                <span>
                  Conectado el {day(i.claimedAt)} · vence el {day(i.expiresAt)}
                </span>
                <button type="button" className={formStyles.backBtn} onClick={() => void disconnect(i)}>
                  Desconectar
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {rows === undefined && <Skeleton lines={4} />}
      {rows !== undefined && (rows === null || rows.length === 0) && (
        <Card>
          <p className={styles.empty}>
            No hay informes. Si el instalador falla, en el instalador tocá «Enviar informe». Se mandan los registros de la
            instalación y lo que escribas, sin contraseñas, números de serie ni el nombre de tu usuario de Windows.
          </p>
        </Card>
      )}
      <p className={styles.shared}>
        Un informe lleva los registros de las últimas instalaciones, sin contraseñas, números de serie ni el nombre de tu
        usuario de Windows (se sacan en tu computadora antes de mandarlos) y la nota que escribas. Lo ven vos y quienes
        mantienen el proyecto. Se guardan {KEEP_DAYS} días y podés mandar hasta {REPORTS_PER_DAY} por día. También se copia
        a un registro privado en GitHub un resumen (paquete, paso, resultado, versión de Windows) y tu nota, sin los
        correos ni los números largos. Los registros no se copian.
      </p>
      {rows && (rows.length > 1 || query !== '') && (
        <input
          type="search"
          className={`${formStyles.input} ${styles.search}`}
          placeholder={searchLabel}
          aria-label={searchLabel}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      {rows && rows.length > 0 && shown.length === 0 && (
        <Card>
          <p className={styles.empty}>Ningún informe coincide con «{query.trim()}».</p>
        </Card>
      )}
      {shown.map((row) => {
        const state = open[row.id]
        return (
          <Card key={row.id}>
            <CardTitle icon="pulse">
              {when(row.created_at)} · código {reportCode(row.id)}
            </CardTitle>
            {showOwner && <p className={styles.owner}>{ownerLabel(row.user_id, names)}</p>}
            <div className={styles.badges}>
              {!row.complete && (
                <Badge color="gray">
                  Incompleto ({row.received} de {row.parts} partes)
                </Badge>
              )}
              <Badge color={row.ok ? 'green' : 'red'}>{row.ok ? 'Terminó bien' : 'Con problemas'}</Badge>
            </div>
            <p className={styles.meta}>
              Último paso: {stepLabel(row.step)}
              {row.bundle ? ` · paquete ${row.bundle}` : ''}
              {row.windows ? ` · Windows ${row.windows}` : ''}
            </p>
            <p className={styles.note}>{row.note ? `«${row.note}»` : 'Sin nota.'}</p>
            {state === 'loading' && <Skeleton lines={2} />}
            {state === null && (
              <Alert type="warning">No pudimos abrir este informe: llegó incompleto. Mandalo de nuevo desde el instalador.</Alert>
            )}
            {state === 'too_large' && <Alert type="warning">Informe demasiado grande: no lo abrimos.</Alert>}
            {state && state !== 'loading' && state !== 'too_large' && (
              <div className={styles.report}>
                {state.message && <p className={styles.meta}>Resultado: {state.message}</p>}
                {state.parts.length > 0 && (
                  <ul className={styles.parts}>
                    {state.parts.map((p) => (
                      <li key={p.id}>
                        <strong>{p.id}</strong>: {p.state}
                        {p.why ? ` · ${p.why}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
                {state.files.map((f) => (
                  <details key={f.name} className={styles.file}>
                    <summary>{f.name}</summary>
                    <pre className={styles.log}>{f.text}</pre>
                  </details>
                ))}
              </div>
            )}
            {confirmDelete === row.id && <Alert type="warning">Tocá «Borrar» otra vez para borrarlo para siempre.</Alert>}
            <div className={styles.actions}>
              <button
                type="button"
                className={formStyles.submitBtnCompact}
                disabled={!row.complete || state === 'loading'}
                onClick={() => void toggle(row)}
              >
                {state && state !== 'loading' ? 'Ocultar registros' : 'Ver registros'}
              </button>
              <button
                type="button"
                className={formStyles.backBtn}
                disabled={!row.complete || state === 'loading'}
                onClick={() => void handleDownload(row)}
              >
                Descargar .txt
              </button>
              <button type="button" className={formStyles.backBtn} onClick={() => void handleDelete(row)}>
                Borrar
              </button>
            </div>
          </Card>
        )
      })}
      <p className={styles.shared}>
        Un sign-in permitido dura {SIGN_IN_DAYS} días; después el instalador te pide permitirlo de nuevo.
      </p>
    </div>
  )
}
