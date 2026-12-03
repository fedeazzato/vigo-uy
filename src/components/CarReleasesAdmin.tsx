import { useEffect, useMemo, useState } from 'react'
import { Card, Badge } from './UI'
import {
  chainWarning,
  CONFIRM_PREFIX,
  countPhases,
  cutBy,
  effectivePercent,
  fetchCarUpdates,
  fetchReleases,
  GITHUB_DOWNLOAD_BASE,
  parseManifest,
  phaseLabel,
  publishRelease,
  releaseAfter,
  releaseChain,
  setCarBeta,
  setReleaseCap,
  verifyManifestSignature,
  withdrawImpact,
  withdrawQuestion,
  withdrawRelease,
  type CarReleaseRow,
  type CarUpdateAdminRow,
} from '../lib/carReleases'
import { decideBetaRequest, fetchBetaRequests, type BetaRequestAdminRow } from '../lib/carBeta'
import { confirmDialog } from '../lib/confirmDialog'
import formStyles from '../styles/formControls.module.css'
import listStyles from '../styles/listPatterns.module.css'
import { Icon } from './Icon'

// Moderation › "Versiones del auto" (specs/car-updates.md R7): publish a signed release (manifest + signature pasted from
// SignManifest.java; files already on GitHub Releases), kill switch (a pre-signed kill manifest goes through the same
// form), server-side rollout cap / pause, beta cars and the per-car status. The page never signs anything.
// Steps (specs/car-updates-incremental.md): each release shows whether it is fully contained or comes after another, with
// its chain; the server checks the order rules at publish and may ask for a confirmation.
// "Retirar" (specs/car-release-withdraw.md): the release is offered to no car, after a confirmation.

function fmtDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : '—'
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
    if (!GITHUB_DOWNLOAD_BASE.test(downloadBase.trim()))
      return setMessage(
        'La carpeta de descarga debe ser https://github.com/fedeazzato/vigo-releases/releases/download/<tag>/ (con la barra final).'
      )
    // the car downloads from the SIGNED "source" line (Mi Vigo 2.9, updater Manifest.blobUrl), not from this copy: they must agree
    const signedSource = /^source\s+(\S+)\s*$/m.exec(text)?.[1]
    if (signedSource !== downloadBase.trim())
      return setMessage(
        'El manifiesto firmado debe tener la línea "source <carpeta de descarga>" igual a la carpeta de arriba: el auto descarga desde esa línea firmada.'
      )
    // a kill switch reaches every car: no limit
    const cap = summary.kill || limit.trim() === '' ? null : Number(limit)
    if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 100))
      return setMessage('El límite debe ser un número entero de 0 a 100, o quedar vacío.')
    setBusy(true)
    const ok = await verifyManifestSignature(text, signature)
    if (!ok) {
      setBusy(false)
      return setMessage(
        'La firma no corresponde a este manifiesto con ninguna clave de confianza. No se publicó nada.'
      )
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
            <Icon name="warning" size={14} className={formStyles.labelGlyph} />
            {parsed.error}
          </p>
        )}
        {summary && (
          <p className={formStyles.hint}>
            {summary.kill ? 'KILL SWITCH · ' : ''}Serial {summary.serial} · rollout{' '}
            {summary.rolloutPercent} % ·{' '}
            {summary.apps.map((a) => `${a.pkg} ${a.versionName}`).join(', ') || 'sin apps'}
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
            <Icon name="warning" size={14} className={formStyles.labelGlyph} />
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
          <Icon name="warning" size={14} className={formStyles.labelGlyph} />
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
          <Icon name="warning" size={14} className={formStyles.labelGlyph} />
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
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const [r, c, q] = await Promise.all([fetchReleases(), fetchCarUpdates(), fetchBetaRequests()])
    setReleases(r.rows)
    setCars(c.rows)
    setRequests(q.rows)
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

  return (
    <>
      <Card>
        <h2 className={listStyles.sectionTitle}>
          <Icon name="package" size={18} className={listStyles.titleGlyph} />
          Versiones del auto
        </h2>
        <p className={formStyles.hint}>
          Los archivos van en GitHub Releases; acá solo se publica el manifiesto firmado. El auto verifica la
          firma y cada archivo. Para el kill switch, pegá el manifiesto de kill pre-firmado. Subir el
          porcentaje requiere firmar de nuevo; bajarlo o pausar se hace acá.
        </p>
        {error && (
          <p className={formStyles.hintWarning}>
            <Icon name="warning" size={14} className={formStyles.labelGlyph} />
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
                      <button
                        className={listStyles.actionLink}
                        disabled={busy}
                        onClick={() => void act(setReleaseCap(r.id, r.rollout_cap === 0 ? null : 0))}
                      >
                        {r.rollout_cap === 0 ? 'Reanudar' : 'Pausar'}
                      </button>
                      {[10, 25, 50].map((p) =>
                        p < r.rollout_percent ? (
                          <button
                            key={p}
                            className={listStyles.actionLink}
                            disabled={busy}
                            onClick={() => void act(setReleaseCap(r.id, p))}
                          >
                            Limitar a {p} %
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

      <Card>
        <h2 className={listStyles.sectionTitle}>Publicar una versión</h2>
        <PublishForm onDone={() => void load()} />
      </Card>

      {/* Owners ask from Mi Vigo › "Probar versiones beta" (migration 0084); Aprobar = "Marcar como beta". Shown only when
          there is something to decide. */}
      {requests.length > 0 && (
        <Card>
          <h2 className={listStyles.sectionTitle}>
            <Icon name="flask" size={18} className={listStyles.titleGlyph} />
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
          <Icon name="car" size={18} className={listStyles.titleGlyph} />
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
