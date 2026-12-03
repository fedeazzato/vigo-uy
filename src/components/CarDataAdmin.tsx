import { useEffect, useMemo, useState } from 'react'
import { Card, Badge } from './UI'
import {
  dataLive,
  dataWithdrawQuestion,
  fetchDataCounts,
  fetchDataManifests,
  parseDataManifest,
  publishDataManifest,
  withdrawDataManifest,
  type CarDataManifestRow,
} from '../lib/carDataManifests'
import { verifyManifestSignature } from '../lib/carReleases'
import { confirmDialog } from '../lib/confirmDialog'
import formStyles from '../styles/formControls.module.css'
import listStyles from '../styles/listPatterns.module.css'
import { InlineIcon } from './InlineIcon'

// Moderation › "Versiones del auto" › "Archivos de datos" (specs/car-data-manifests.md): publish a signed data manifest (text and
// signature pasted from the release tool), withdraw it, publish the kill manifest, and see how many cars understand data
// manifests. The page never signs anything; what a kit may change is decided by the car, not here.

function fmtDate(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString('es-UY', { dateStyle: 'short', timeStyle: 'short' }) : '—'
}

function PublishForm({ onDone }: { onDone: () => void }) {
  const [channel, setChannel] = useState<'stable' | 'beta'>('beta')
  const [manifest, setManifest] = useState('')
  const [signature, setSignature] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // A pasted textarea may drop the final newline: the signed bytes end with "end\n".
  const text = manifest.length > 0 && !manifest.endsWith('\n') ? manifest + '\n' : manifest
  const parsed = useMemo(() => (text ? parseDataManifest(text) : null), [text])
  const summary = parsed && 'summary' in parsed ? parsed.summary : null

  async function submit() {
    setMessage(null)
    if (!summary) return setMessage(parsed && 'error' in parsed ? parsed.error : 'Pegá el manifiesto.')
    setBusy(true)
    const ok = await verifyManifestSignature(text, signature)
    if (!ok) {
      setBusy(false)
      return setMessage('La firma no corresponde a este manifiesto con ninguna clave de confianza. No se publicó nada.')
    }
    const err = await publishDataManifest({ channel, manifest: text, signature, note })
    setBusy(false)
    if (err) return setMessage(err)
    setManifest('')
    setSignature('')
    setNote('')
    onDone()
  }

  return (
    <div className={formStyles.form}>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="data-channel">
          Canal del manifiesto de datos
        </label>
        <select
          id="data-channel"
          className={formStyles.input}
          value={channel}
          onChange={(e) => setChannel(e.target.value as 'stable' | 'beta')}
        >
          <option value="beta">Beta (autos de prueba)</option>
          <option value="stable">Estable (todos)</option>
        </select>
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="data-manifest">
          Manifiesto de datos firmado (texto exacto)
        </label>
        <textarea
          id="data-manifest"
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
            {summary.kill ? 'KILL SWITCH · ' : ''}Serial {summary.serial} · rollout {summary.rolloutPercent} % ·{' '}
            {summary.kits.map((k) => `${k.id} (${k.files} ${k.files === 1 ? 'archivo' : 'archivos'})`).join(', ')} ·
            vence {new Date(summary.expires * 1000).toLocaleDateString('es-UY')}
          </p>
        )}
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="data-sig">
          Firma del manifiesto de datos (base64)
        </label>
        <input
          id="data-sig"
          className={formStyles.input}
          value={signature}
          spellCheck={false}
          onChange={(e) => setSignature(e.target.value)}
        />
      </div>
      <div className={formStyles.field}>
        <label className={formStyles.label} htmlFor="data-note">
          Nota del manifiesto de datos (opcional)
        </label>
        <input
          id="data-note"
          className={formStyles.input}
          value={note}
          maxLength={300}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {message && (
        <p className={formStyles.hintWarning}>
          <InlineIcon name="warning" size={14} />
          {message}
        </p>
      )}
      <button
        type="button"
        className={formStyles.submitBtnCompact}
        disabled={busy || !summary}
        onClick={() => void submit()}
      >
        {summary?.kill ? 'Publicar kill switch de datos' : 'Verificar firma y publicar datos'}
      </button>
    </div>
  )
}

export default function CarDataAdmin() {
  const [rows, setRows] = useState<CarDataManifestRow[] | null>(null)
  const [missing, setMissing] = useState(false)
  const [counts, setCounts] = useState<{ cars: number; withData: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function load() {
    const [r, c] = await Promise.all([fetchDataManifests(), fetchDataCounts()])
    setRows(r.rows)
    setMissing(r.missing)
    setCounts(c)
    setError(r.error)
  }

  useEffect(() => {
    void load()
  }, [])

  async function withdraw(row: CarDataManifestRow) {
    if (!rows) return
    const question = dataWithdrawQuestion(row, rows)
    if (!(await confirmDialog(question, { confirmLabel: 'Retirar', danger: true }))) return
    setBusy(true)
    const err = await withdrawDataManifest(row.id)
    setBusy(false)
    if (err) setError(err)
    else await load()
  }

  // before migration 0095 the table does not exist: the section stays away, the rest of the page works as before
  if (missing) return null

  const newest = (channel: string) => rows?.find((r) => r.channel === channel && dataLive(r)) ?? null

  return (
    <Card>
      <h2 className={listStyles.sectionTitle}>
        <InlineIcon name="package" size={18} />
        Archivos de datos del auto
      </h2>
      <p className={formStyles.hint}>
        Un manifiesto de datos es un texto firmado, aparte de las versiones de las apps. Solo lo piden los autos que
        entienden el formato «data»; los demás siguen recibiendo las versiones igual que antes. Acá solo se publica el
        texto firmado: el auto lo verifica y decide qué puede cambiar. Para el kill switch, pegá el manifiesto de kill
        pre-firmado.
      </p>
      {error && (
        <p className={formStyles.hintWarning}>
          <InlineIcon name="warning" size={14} />
          {error}
        </p>
      )}
      {rows === null ? (
        <p className={listStyles.empty}>Cargando…</p>
      ) : (
        <>
          <div className={listStyles.itemMeta}>
            {counts && (
              <div>
                Autos que admiten datos: {counts.withData} de {counts.cars} (sin datos: {counts.cars - counts.withData})
              </div>
            )}
            {(['beta', 'stable'] as const).map((ch) => {
              const r = newest(ch)
              return (
                <div key={ch}>
                  {ch === 'beta' ? 'Beta' : 'Estable'}:{' '}
                  {r ? `serial ${r.serial}${r.is_kill ? ' (kill)' : ''} · ${r.rollout_percent} %` : 'sin manifiestos de datos'}
                </div>
              )
            })}
          </div>
          {rows.length === 0 ? (
            <p className={listStyles.empty}>Todavía no se publicó ningún manifiesto de datos.</p>
          ) : (
            <ul className={listStyles.list} aria-label="Manifiestos de datos">
              {rows.map((r) => {
                const p = parseDataManifest(r.manifest)
                const kits = 'summary' in p ? p.summary.kits.map((k) => k.id).join(', ') : null
                return (
                  <li key={r.id} className={listStyles.item}>
                    <div className={listStyles.itemTitle}>
                      Datos, serial {r.serial} <Badge>{r.channel === 'beta' ? 'Beta' : 'Estable'}</Badge>
                      {r.is_kill && <Badge>Kill switch</Badge>}
                      {r.withdrawn_at && <Badge>Retirado</Badge>}
                    </div>
                    <div className={listStyles.itemMeta}>
                      {kits && `${kits} · `}Rollout firmado {r.rollout_percent} % · publicado {fmtDate(r.created_at)} ·
                      vence {fmtDate(r.expires_at)}
                      {r.withdrawn_at && ` · retirado ${fmtDate(r.withdrawn_at)}`}
                      {r.note && ` · ${r.note}`}
                    </div>
                    {!r.is_kill && !r.withdrawn_at && (
                      <div className={listStyles.itemActions}>
                        <button className={listStyles.actionLink} disabled={busy} onClick={() => void withdraw(r)}>
                          Retirar
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          <h3 className={listStyles.sectionTitle}>Publicar un manifiesto de datos</h3>
          <PublishForm onDone={() => void load()} />
        </>
      )}
    </Card>
  )
}
