import { useEffect, useMemo, useState } from 'react'
import { Alert, Card, Badge } from './UI'
import {
  betaRecord,
  chainWarning,
  compareForPromotion,
  CONFIRM_PREFIX,
  countPhases,
  cutBy,
  effectivePercent,
  fetchCarUpdates,
  fetchReleases,
  fetchRollbackNotices,
  GITHUB_DOWNLOAD_BASE,
  parseManifest,
  phaseLabel,
  publishRelease,
  releaseAfter,
  releaseChain,
  releaseFiles,
  setCarBeta,
  setReleaseCap,
  verifyManifestSignature,
  withdrawImpact,
  withdrawQuestion,
  withdrawRelease,
  type BetaRecord,
  type CarReleaseRow,
  type CarUpdateAdminRow,
  type RollbackNotice,
} from '../lib/carReleases'
import { decideBetaRequest, fetchBetaRequests, type BetaRequestAdminRow } from '../lib/carBeta'
import { confirmDialog } from '../lib/confirmDialog'
import formStyles from '../styles/formControls.module.css'
import listStyles from '../styles/listPatterns.module.css'
import { InlineIcon } from './InlineIcon'
import styles from './CarReleasesAdmin.module.css'

// Moderation › "Versiones del auto" (specs/car-updates.md R7): publish a signed release (manifest + signature pasted from
// SignManifest.java; files already on GitHub Releases), kill switch (a pre-signed kill manifest goes through the same
// form), server-side rollout cap / pause, beta cars and the per-car status. The page never signs anything.
// Steps (specs/car-updates-incremental.md): each release shows whether it is fully contained or comes after another, with
// its chain; the server checks the order rules at publish and may ask for a confirmation.
// "Retirar" (specs/car-release-withdraw.md): the release is offered to no car, after a confirmation.
// "Pasar a estable…" (specs/car-release-promote.md): a live beta row shows how it did on the beta cars and opens the promotion
// form, which checks the pasted manifest has the very files of the beta and starts at 10 %.

function fmtDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : '—'
}

/** What both forms check before asking the server: the folder, the signed source line, then the signature. */
async function checkPaste(text: string, downloadBase: string, signature: string): Promise<string | null> {
  if (!GITHUB_DOWNLOAD_BASE.test(downloadBase.trim()))
    return 'La carpeta de descarga debe ser https://github.com/fedeazzato/vigo-releases/releases/download/<tag>/ (con la barra final).'
  // the car downloads from the SIGNED "source" line (Mi Vigo 2.9, updater Manifest.blobUrl), not from this copy: they must agree
  const signedSource = /^source\s+(\S+)\s*$/m.exec(text)?.[1]
  if (signedSource !== downloadBase.trim())
    return 'El manifiesto firmado debe tener la línea "source <carpeta de descarga>" igual a la carpeta de arriba: el auto descarga desde esa línea firmada.'
  if (!(await verifyManifestSignature(text, signature)))
    return 'La firma no corresponde a este manifiesto con ninguna clave de confianza. No se publicó nada.'
  return null
}

function days(n: number): string {
  return `${n} día${n === 1 ? '' : 's'}`
}

/** A beta release's record on the beta cars (specs/car-release-promote.md P2). */
function BetaRecordView({ record }: { record: BetaRecord }) {
  return (
    <div className={listStyles.itemMeta}>
      <div>
        Publicada hace {days(record.ageDays)} ·{' '}
        {record.expiresInDays > 0 ? `vence en ${days(record.expiresInDays)}` : 'vencida'}
      </div>
      <div>
        {record.betaCars === 0
          ? 'Ningún auto beta conectado'
          : `${record.have} de ${record.betaCars} autos beta la tienen`}
        {' · '}
        {record.rollbacks === 1 ? '1 vuelta atrás' : `${record.rollbacks} vueltas atrás`}
        {record.notYet > 0 &&
          ` · ${record.notYet} todavía no la ${record.notYet === 1 ? 'tomó' : 'tomaron'}${
            record.notYetOldestCheck ? ` (última consulta ${fmtDate(record.notYetOldestCheck)})` : ''
          }`}
      </div>
    </div>
  )
}

type Start = 10 | 25 | 50 | 'all'
const STARTS: Start[] = [10, 25, 50, 'all']

/**
 * «Pasar la versión N a estable» (specs/car-release-promote.md): the manifest made by `release.ps1 -Promote rN`, checked
 * against the beta's files (size and sha256), published on stable with a 10 % start by default.
 */
function PromoteForm({
  beta,
  rows,
  record,
  onCancel,
  onDone,
}: {
  beta: CarReleaseRow
  rows: CarReleaseRow[]
  record: BetaRecord
  onCancel: () => void
  onDone: () => void
}) {
  const [manifest, setManifest] = useState('')
  const [signature, setSignature] = useState('')
  const [downloadBase, setDownloadBase] = useState('')
  const [note, setNote] = useState('')
  const [start, setStart] = useState<Start | null>(null)
  const [rollbackOk, setRollbackOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [asked, setAsked] = useState<{ manifest: string; reason: string } | null>(null)
  const [confirmed, setConfirmed] = useState(false)

  const text = manifest.length > 0 && !manifest.endsWith('\n') ? manifest + '\n' : manifest
  const parsed = useMemo(() => (text ? parseManifest(text) : null), [text])
  const summary = parsed && 'summary' in parsed ? parsed.summary : null
  const check = useMemo(() => {
    if (!summary) return null
    const files = releaseFiles(rows, beta.serial)
    const c = compareForPromotion({ serial: beta.serial, ...files }, summary)
    if (files.missing === null) return c
    return {
      ...c,
      promotion: false,
      differences: [
        `No se encontró la versión ${files.missing} de la cadena de la beta: no se puede comparar.`,
        ...c.differences,
      ],
    }
  }, [summary, rows, beta.serial])
  const signed = summary?.rolloutPercent ?? 100
  const allowed = (s: Start) => s === 'all' || s <= signed
  const chosen: Start = start !== null && allowed(start) ? start : signed >= 10 ? 10 : 'all'
  const question = asked && asked.manifest === text ? asked.reason : null
  const ready =
    !busy && !!check?.promotion && (!record.recentRollback || rollbackOk) && (question === null || confirmed)

  async function submit() {
    setMessage(null)
    if (!summary || !check?.promotion) return
    setBusy(true)
    const err0 = await checkPaste(text, downloadBase, signature)
    if (err0) {
      setBusy(false)
      return setMessage(err0)
    }
    const err = await publishRelease({
      channel: 'stable',
      manifest: text,
      signature,
      downloadBase,
      note,
      cap: chosen === 'all' ? null : chosen,
      confirm: question !== null && confirmed,
    })
    setBusy(false)
    if (err?.startsWith(CONFIRM_PREFIX)) {
      setAsked({ manifest: text, reason: err.slice(CONFIRM_PREFIX.length).trim() })
      setConfirmed(false)
      return
    }
    if (err) return setMessage(err)
    onDone()
  }

  return (
    <div className={formStyles.form}>
      <BetaRecordView record={record} />
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="promo-manifest">
          Manifiesto firmado (de release.ps1 -Promote r{beta.serial})
        </label>
        <textarea
          id="promo-manifest"
          className={`${formStyles.input} ${formStyles.textarea}`}
          rows={6}
          spellCheck={false}
          value={manifest}
          onChange={(e) => setManifest(e.target.value)}
        />
        {parsed && 'error' in parsed && (
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            {parsed.error}
          </p>
        )}
      </div>
      {summary && check?.promotion && (
        <Alert type="success">
          <strong>Son los mismos archivos que la beta {beta.serial}</strong>: {check.files} de {check.files}{' '}
          con el mismo tamaño y la misma huella (sha256). Cambian el número de versión ({summary.serial}), el
          vencimiento y la firma.
        </Alert>
      )}
      {summary && check && !check.promotion && (
        <Alert type="warning">
          <strong>No es una promoción</strong>: el manifiesto no trae los mismos archivos que la beta{' '}
          {beta.serial}. Para publicar otra cosa, usá «Publicar una versión».
          <ul className={styles.differences}>
            {check.differences.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </Alert>
      )}
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="promo-sig">
          Firma (base64, salida de SignManifest sign)
        </label>
        <input
          id="promo-sig"
          className={formStyles.input}
          value={signature}
          spellCheck={false}
          onChange={(e) => setSignature(e.target.value)}
        />
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="promo-base">
          Carpeta de descarga en GitHub Releases
        </label>
        <input
          id="promo-base"
          className={formStyles.input}
          value={downloadBase}
          placeholder="https://github.com/fedeazzato/vigo-releases/releases/download/r42/"
          onChange={(e) => setDownloadBase(e.target.value)}
        />
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="promo-note">
          Nota (opcional)
        </label>
        <input
          id="promo-note"
          className={formStyles.input}
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <fieldset className={`${formStyles.field} ${styles.choices}`}>
        <legend className={formStyles.label}>¿A cuántos autos primero?</legend>
        <div className={styles.choiceRow}>
          {STARTS.map((s) => (
            <label key={s} className={styles.choice}>
              <input
                type="radio"
                name="promo-start"
                checked={chosen === s}
                disabled={!allowed(s)}
                onChange={() => setStart(s)}
              />
              {s === 'all' ? 'Todos' : `${s} %`}
            </label>
          ))}
        </div>
        <p className={formStyles.hint}>
          Subís el porcentaje en la lista cuando veas que anda bien, sin firmar de nuevo. Los autos beta la
          reciben siempre.
        </p>
        {summary && signed < 100 && (
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            El manifiesto firma {signed} %: nunca va a llegar a más autos que eso. Para llegar a todos,
            firmalo con rollout 100.
          </p>
        )}
      </fieldset>
      {record.recentRollback && (
        <Alert type="danger">
          Hubo una vuelta atrás de la beta {beta.serial} en los últimos días. Revisá qué pasó antes de pasarla
          a estable.
          <label className={styles.confirm}>
            <input type="checkbox" checked={rollbackOk} onChange={(e) => setRollbackOk(e.target.checked)} />
            Lo revisé: publicarla igual
          </label>
        </Alert>
      )}
      {question && (
        <div className={formStyles.field}>
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            Falta confirmar: {question}
          </p>
          <label className={formStyles.hint}>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Es
            lo que declaré al preparar la versión: publicarla igual
          </label>
        </div>
      )}
      {message && (
        <p className={formStyles.hintWarning}>
          <InlineIcon name="warning" size={14} />
          {message}
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="button"
          className={formStyles.submitBtnCompact}
          disabled={!ready}
          onClick={() => void submit()}
        >
          Publicar como estable
        </button>
        <button type="button" className={styles.cancel} disabled={busy} onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

function PublishForm({ onDone }: { onDone: () => void }) {
  const [channel, setChannel] = useState<'stable' | 'beta'>('beta')
  const [manifest, setManifest] = useState('')
  const [signature, setSignature] = useState('')
  const [downloadBase, setDownloadBase] = useState('')
  const [note, setNote] = useState('')
  const [limit, setLimit] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // what the server asked to confirm, and for which manifest (another paste asks again)
  const [asked, setAsked] = useState<{ manifest: string; channel: string; reason: string } | null>(null)
  const [confirmed, setConfirmed] = useState(false)

  // A pasted textarea may drop the final newline: the signed bytes end with "end\n".
  const text = manifest.length > 0 && !manifest.endsWith('\n') ? manifest + '\n' : manifest
  const parsed = useMemo(() => (text ? parseManifest(text) : null), [text])
  const summary = parsed && 'summary' in parsed ? parsed.summary : null
  const question = asked && asked.manifest === text && asked.channel === channel ? asked.reason : null

  async function submit() {
    setMessage(null)
    if (!summary) return setMessage(parsed && 'error' in parsed ? parsed.error : 'Pegá el manifiesto.')
    // a kill switch reaches every car: no limit
    const cap = summary.kill || limit.trim() === '' ? null : Number(limit)
    if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 100))
      return setMessage('El límite debe ser un número entero de 0 a 100, o quedar vacío.')
    setBusy(true)
    const bad = await checkPaste(text, downloadBase, signature)
    if (bad) {
      setBusy(false)
      return setMessage(bad)
    }
    const err = await publishRelease({
      channel,
      manifest: text,
      signature,
      downloadBase,
      note,
      cap,
      after: summary.after,
      confirm: question !== null && confirmed,
    })
    setBusy(false)
    if (err?.startsWith(CONFIRM_PREFIX)) {
      setAsked({ manifest: text, channel, reason: err.slice(CONFIRM_PREFIX.length).trim() })
      setConfirmed(false)
      return
    }
    if (err) return setMessage(err)
    setAsked(null)
    setConfirmed(false)
    setManifest('')
    setSignature('')
    setNote('')
    setLimit('')
    setMessage(null)
    onDone()
  }

  return (
    <div className={formStyles.form}>
      <div className={formStyles.row}>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="rel-channel">
            Canal
          </label>
          <select
            id="rel-channel"
            className={formStyles.input}
            value={channel}
            onChange={(e) => setChannel(e.target.value as 'stable' | 'beta')}
          >
            <option value="beta">Beta (autos de prueba)</option>
            <option value="stable">Estable (todos)</option>
          </select>
        </div>
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="rel-base">
            Carpeta de descarga en GitHub Releases
          </label>
          <input
            id="rel-base"
            className={formStyles.input}
            value={downloadBase}
            placeholder="https://github.com/fedeazzato/vigo-releases/releases/download/r42/"
            onChange={(e) => setDownloadBase(e.target.value)}
          />
        </div>
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="rel-manifest">
          Manifiesto firmado (texto exacto)
        </label>
        <textarea
          id="rel-manifest"
          className={`${formStyles.input} ${formStyles.textarea}`}
          rows={8}
          spellCheck={false}
          value={manifest}
          onChange={(e) => setManifest(e.target.value)}
        />
        {parsed && 'error' in parsed && (
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            {parsed.error}
          </p>
        )}
        {summary && (
          <p className={formStyles.hint}>
            {summary.kill ? 'KILL SWITCH · ' : ''}Serial {summary.serial} · rollout {summary.rolloutPercent} %
            · {summary.apps.map((a) => `${a.pkg} ${a.versionName}`).join(', ') || 'sin apps'}
            {summary.notices.length > 0 && ` · avisos: ${summary.notices.map((n) => n.label).join(', ')}`} ·
            vence {new Date(summary.expires * 1000).toLocaleDateString('es-UY')}
          </p>
        )}
        {summary && !summary.kill && (
          <p className={formStyles.hint}>
            {summary.after === undefined
              ? 'Versión completa: la puede recibir cualquier auto.'
              : `Paso: se instala solo en autos que ya aplicaron la versión ${summary.after}. Los autos que no admiten pasos siguen con la última completa.`}
          </p>
        )}
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="rel-sig">
          Firma (base64, salida de SignManifest sign)
        </label>
        <input
          id="rel-sig"
          className={formStyles.input}
          value={signature}
          spellCheck={false}
          onChange={(e) => setSignature(e.target.value)}
        />
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="rel-note">
          Nota (opcional)
        </label>
        <input
          id="rel-note"
          className={formStyles.input}
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {!summary?.kill && (
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="rel-limit">
            Limitar a (% de los autos)
          </label>
          <input
            id="rel-limit"
            className={formStyles.input}
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            value={limit}
            placeholder="Sin límite"
            onChange={(e) => setLimit(e.target.value)}
          />
          <p className={formStyles.hint}>
            Vacío = sin límite (según la firma). 0 = publicada pero pausada. Los autos beta la reciben
            siempre. Después se puede cambiar en la lista, nunca por encima del porcentaje firmado.
          </p>
        </div>
      )}
      {question && (
        <div className={formStyles.field}>
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            Falta confirmar: {question}
          </p>
          <label className={formStyles.hint}>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> Es
            lo que declaré al preparar la versión: publicarla igual
          </label>
        </div>
      )}
      {message && (
        <p className={formStyles.hintWarning}>
          <InlineIcon name="warning" size={14} />
          {message}
        </p>
      )}
      <button
        type="button"
        className={formStyles.submitBtnCompact}
        disabled={busy || !summary || (question !== null && !confirmed)}
        onClick={() => void submit()}
      >
        {summary?.kill ? 'Publicar kill switch' : 'Verificar firma y publicar'}
      </button>
    </div>
  )
}

/** A step's chain, and a warning when a release it still needs is about to expire. */
function StepInfo({ rows, row }: { rows: CarReleaseRow[]; row: CarReleaseRow }) {
  if (releaseAfter(row.manifest) === null) return null
  const warning = chainWarning(rows, row)
  return (
    <>
      <div className={listStyles.itemMeta}>Cadena: {releaseChain(rows, row.serial).serials.join(' → ')}</div>
      {warning && (
        <p className={formStyles.hintWarning}>
          <InlineIcon name="warning" size={14} />
          {warning}
        </p>
      )}
    </>
  )
}

export default function CarReleasesAdmin() {
  const [releases, setReleases] = useState<CarReleaseRow[] | null>(null)
  const [cars, setCars] = useState<CarUpdateAdminRow[]>([])
  const [requests, setRequests] = useState<BetaRequestAdminRow[]>([])
  const [notices, setNotices] = useState<RollbackNotice[]>([])
  const [promoting, setPromoting] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const [r, c, q, n] = await Promise.all([
      fetchReleases(),
      fetchCarUpdates(),
      fetchBetaRequests(),
      fetchRollbackNotices(),
    ])
    setReleases(r.rows)
    setCars(c.rows)
    setRequests(q.rows)
    setNotices(n)
    setError(r.error ?? c.error ?? q.error)
  }

  useEffect(() => {
    void load()
  }, [])

  async function act(p: Promise<string | null>) {
    setBusy(true)
    const err = await p
    setBusy(false)
    if (err) setError(err)
    else await load()
  }

  async function withdraw(row: CarReleaseRow) {
    setBusy(true)
    // the whole history, not only the rows listed: what a release brought first is told from all the earlier ones
    const all = await fetchReleases(1000)
    setBusy(false)
    if (all.error) return setError(all.error)
    const question = withdrawQuestion(row.serial, withdrawImpact(all.rows, row))
    if (!(await confirmDialog(question, { confirmLabel: 'Retirar', danger: true }))) return
    await act(withdrawRelease(row.id))
  }

  // the newest one cars can be offered: not withdrawn, and not a step that depends on a withdrawn release
  const newest = (channel: string) =>
    releases?.find((r) => r.channel === channel && !r.withdrawn_at && cutBy(releases, r) === null) ?? null
  const newestFull = (channel: string) =>
    releases?.find(
      (r) => r.channel === channel && !r.is_kill && !r.withdrawn_at && releaseAfter(r.manifest) === null
    ) ?? null
  const phases = countPhases(cars)
  // a beta that can be promoted: live, not a kill switch, not expired
  const promotable = (r: CarReleaseRow) =>
    r.channel === 'beta' && !r.is_kill && !r.withdrawn_at && Date.parse(r.expires_at) > Date.now()
  const promoted = releases?.find((r) => r.id === promoting && promotable(r)) ?? null

  return (
    <>
      <Card>
        <h2 className={listStyles.sectionTitle}>
          <InlineIcon name="package" size={18} />
          Versiones del auto
        </h2>
        <p className={formStyles.hint}>
          Los archivos van en GitHub Releases; acá solo se publica el manifiesto firmado. El auto verifica la
          firma y cada archivo. Para el kill switch, pegá el manifiesto de kill pre-firmado. Subir el
          porcentaje requiere firmar de nuevo; bajarlo o pausar se hace acá.
        </p>
        {error && (
          <p className={formStyles.hintWarning}>
            <InlineIcon name="warning" size={14} />
            {error}
          </p>
        )}
        {releases === null ? (
          <p className={listStyles.empty}>Cargando…</p>
        ) : (
          <>
            <div className={listStyles.itemMeta}>
              {(['beta', 'stable'] as const).map((ch) => {
                const r = newest(ch)
                const after = r ? releaseAfter(r.manifest) : null
                // cars from before steps get the newest fully contained release
                const full = after === null ? null : newestFull(ch)
                return (
                  <div key={ch}>
                    {ch === 'beta' ? 'Beta' : 'Estable'}:{' '}
                    {r
                      ? `serial ${r.serial}${r.is_kill ? ' (kill)' : ''}${after === null ? '' : ` (paso después de ${after})`} · ${effectivePercent(r)} %`
                      : 'sin versiones'}
                    {full && ` · completa más nueva: ${full.serial}`}
                  </div>
                )
              })}
              <div>
                Autos:{' '}
                {Object.entries(phases)
                  .map(([k, n]) => `${k} ${n}`)
                  .join(' · ') || 'ninguno conectado'}
              </div>
            </div>
            <ul className={listStyles.list}>
              {releases.map((r) => (
                <li key={r.id} className={listStyles.item}>
                  <div className={listStyles.itemTitle}>
                    Serial {r.serial} <Badge>{r.channel === 'beta' ? 'Beta' : 'Estable'}</Badge>
                    {r.is_kill && <Badge>Kill switch</Badge>}
                    {releaseAfter(r.manifest) !== null && (
                      <Badge>{`Paso después de ${releaseAfter(r.manifest)}`}</Badge>
                    )}
                    {r.withdrawn_at && <Badge>Retirada</Badge>}
                  </div>
                  <StepInfo rows={releases} row={r} />
                  {promotable(r) && <BetaRecordView record={betaRecord(r, cars, notices)} />}
                  <div className={listStyles.itemMeta}>
                    Rollout firmado {r.rollout_percent} %
                    {r.rollout_cap != null &&
                      ` · limitado a ${r.rollout_cap} %${r.rollout_cap === 0 ? ' (pausado)' : ''}`}
                    {' · '}publicado {fmtDate(r.created_at)} · vence {fmtDate(r.expires_at)}
                    {r.withdrawn_at && ` · retirada ${fmtDate(r.withdrawn_at)}`}
                    {r.note && ` · ${r.note}`}
                  </div>
                  {!r.is_kill && !r.withdrawn_at && (
                    <div className={listStyles.itemActions}>
                      {promotable(r) && (
                        <button
                          className={listStyles.actionLink}
                          disabled={busy}
                          onClick={() => setPromoting(r.id)}
                        >
                          Pasar a estable…
                        </button>
                      )}
                      <button
                        className={listStyles.actionLink}
                        disabled={busy}
                        onClick={() => void act(setReleaseCap(r.id, r.rollout_cap === 0 ? null : 0))}
                      >
                        {r.rollout_cap === 0 ? 'Reanudar' : 'Pausar'}
                      </button>
                      {[10, 25, 50].map((p) =>
                        p < r.rollout_percent && p !== r.rollout_cap ? (
                          <button
                            key={p}
                            className={listStyles.actionLink}
                            disabled={busy}
                            onClick={() => void act(setReleaseCap(r.id, p))}
                          >
                            {/* raising the cap needs no signature, up to the signed percent */}
                            {r.rollout_cap != null && r.rollout_cap > 0 && p > r.rollout_cap
                              ? `Subir a ${p} %`
                              : `Limitar a ${p} %`}
                          </button>
                        ) : null
                      )}
                      {r.rollout_cap != null && r.rollout_cap !== 0 && (
                        <button
                          className={listStyles.actionLink}
                          disabled={busy}
                          onClick={() => void act(setReleaseCap(r.id, null))}
                        >
                          Sin límite
                        </button>
                      )}
                      {/* only on a database that can withdraw: migration 0088 adds the column */}
                      {'withdrawn_at' in r && (
                        <button
                          className={listStyles.actionLink}
                          disabled={busy}
                          onClick={() => void withdraw(r)}
                        >
                          Retirar
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {promoted && releases ? (
        <Card>
          <h2 className={listStyles.sectionTitle}>
            <InlineIcon name="upload" size={18} />
            Pasar la versión {promoted.serial} a estable
          </h2>
          <PromoteForm
            key={promoted.id}
            beta={promoted}
            rows={releases}
            record={betaRecord(promoted, cars, notices)}
            onCancel={() => setPromoting(null)}
            onDone={() => {
              setPromoting(null)
              void load()
            }}
          />
        </Card>
      ) : (
        <Card>
          <h2 className={listStyles.sectionTitle}>Publicar una versión</h2>
          <PublishForm onDone={() => void load()} />
        </Card>
      )}

      {/* Owners ask from Mi Vigo › "Probar versiones beta" (migration 0084); Aprobar = "Marcar como beta". Shown only when
          there is something to decide. */}
      {requests.length > 0 && (
        <Card>
          <h2 className={listStyles.sectionTitle}>
            <InlineIcon name="flask" size={18} />
            Pedidos para probar beta
          </h2>
          <ul className={listStyles.list} aria-label="Pedidos para probar beta">
            {requests.map((q) => (
              <li key={q.id} className={listStyles.item}>
                <div className={listStyles.itemTitle}>
                  {q.members || 'Auto sin miembros'} {q.beta && <Badge>Ya es beta</Badge>}
                </div>
                <div className={listStyles.itemMeta}>
                  Pedido por {q.requested_by_name || 'alguien que ya no está'} · {fmtDate(q.created_at)}
                  {!q.linked && ' · sin pantalla conectada'}
                </div>
                <div className={listStyles.itemActions}>
                  <button
                    className={listStyles.actionLink}
                    disabled={busy}
                    onClick={() => void act(decideBetaRequest(q.id, true))}
                  >
                    Aprobar
                  </button>
                  <button
                    className={listStyles.actionLink}
                    disabled={busy}
                    onClick={() => void act(decideBetaRequest(q.id, false))}
                  >
                    Rechazar
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className={listStyles.sectionTitle}>
          <InlineIcon name="car" size={18} />
          Autos conectados
        </h2>
        {cars.length === 0 ? (
          <p className={listStyles.empty}>Ningún auto conectado todavía.</p>
        ) : (
          <ul className={listStyles.list}>
            {cars.map((c) => (
              <li key={c.vehicle_id} className={listStyles.item}>
                <div className={listStyles.itemTitle}>
                  {c.members || 'Auto sin miembros'} {c.beta && <Badge>Beta</Badge>}
                </div>
                <div className={listStyles.itemMeta}>
                  {phaseLabel(c.phase)} · serial {c.serial ?? '—'}
                  {c.accepts_after && ` · admite pasos, aplicada ${c.applied ?? '—'}`}
                  {c.offered_serial != null &&
                    c.offered_serial !== c.serial &&
                    ` (ofrecido ${c.offered_serial})`}{' '}
                  · última consulta {fmtDate(c.checked_at)}
                  {c.firmware && ` · ${c.firmware}`}
                  {c.last_line && <div>{c.last_line}</div>}
                </div>
                <div className={listStyles.itemActions}>
                  <button
                    className={listStyles.actionLink}
                    disabled={busy}
                    onClick={() => void act(setCarBeta(c.vehicle_id, !c.beta))}
                  >
                    {c.beta ? 'Quitar de beta' : 'Marcar como beta'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  )
}
