import {
  useUserPrefs,
  MODELS,
  COLORS,
  COLOR_HEX,
  COLOR_DARK_TEXT,
  COLOR_BORDER,
} from '../context/UserPrefsContext'
import type { Color, Model } from '../types'
import { Card, CardTitle, SourceChip } from './UI'
import { CarPreview } from './CarPreview'
import { compareColor, compareModel, MODEL_INFO, whenLabel, type ReportedCar } from '../lib/vehicleFacts'
import styles from './VehicleEditor.module.css'

// The paint indexes the site can name without a color of its own (only blue is named).
const UNKNOWN_COLOR_NAMES: Record<number, string> = { 4: 'azul' }

interface Props {
  /** The model the connected car reports, when it does. Past the one-time rule of ProfilePrefsSync it is used only on request. */
  carModel?: Model | null
  /** The color the connected car reports, when it does and the site has a name for it. Used only on request too. */
  carColor?: Color | null
  /** The whole report (trim, paint number, when, whether the screens disagree), for the lines that explain it. */
  reported?: ReportedCar | null
  /** The time the facts were read, which the «hace N min» of the chips ages against. */
  now?: Date
  /** A screen is linked: only then does «tu auto todavía no lo informa» make sense. */
  hasCar?: boolean
  /** The prefs are mirrored to the account (ProfilePrefsSync) only when signed in. */
  signedIn?: boolean
}

// The one editor of model and colour (UserPrefsContext, mirrored to the account by ProfilePrefsSync): it lives on «Tu Vigo»
// and nowhere else. Both are the owner's own choice, per account; the car's own model, if it ever reports one, wins only through
// the explicit «Usar el del auto» button (specs/my-vigo-ia.md 3.1 and decision 7.2). The battery of each model is not repeated
// here: «Tu Vigo» shows it once, as a fact.
export default function VehicleEditor({
  carModel = null,
  carColor = null,
  reported = null,
  now,
  hasCar = false,
  signedIn = false,
}: Props) {
  const { model, color, setModel, setColor, clear } = useUserPrefs()
  const cmp = compareModel(model, carModel ?? reported?.model ?? null)
  const colorCmp = compareColor(color, carColor ?? reported?.color ?? null)
  const modelSource = cmp.kind === 'agree' ? 'car' : 'user'
  const colorSource = colorCmp.kind === 'agree' ? 'car' : 'user'
  const modelWhen = whenLabel(reported?.modelAt, now)
  const colorWhen = whenLabel(reported?.colorAt, now)
  // A trim or a paint the car reports and the site has no name for: said, never applied, and no number shown to the owner.
  const unknownModel = reported != null && reported.trim != null && reported.model == null
  const unknownColor = reported != null && reported.colorIndex != null && reported.color == null
  const unknownColorName = unknownColor ? UNKNOWN_COLOR_NAMES[reported.colorIndex ?? -1] : undefined

  return (
    <>
      <div className={styles.pickersRow}>
        <Card>
          <CardTitle icon="car">Modelo</CardTitle>
          <p className={styles.source}>
            <SourceChip source={modelSource} when={modelSource === 'car' ? modelWhen : undefined} />
            {cmp.kind === 'agree' && <span>Coincide con lo que cargaste.</span>}
            {cmp.kind === 'user-only' && hasCar && !unknownModel && <span>Tu auto todavía no lo informa.</span>}
          </p>
          <div className={styles.modelGrid}>
            {MODELS.map((m) => (
              <button
                key={m}
                type="button"
                className={`${styles.modelCard} ${model === m ? styles.selected : ''}`}
                onClick={() => setModel(m)}
                aria-pressed={model === m}
              >
                <div className={styles.modelName}>{m}</div>
                <div className={styles.modelExtra}>{MODEL_INFO[m].extra}</div>
              </button>
            ))}
          </div>
          {(cmp.kind === 'differs' || cmp.kind === 'car-only') && (
            <div className={styles.carSays} role="status">
              <span>
                {cmp.kind === 'differs' && <>Cargaste {cmp.chosen}. </>}
                Tu auto dice <strong>{cmp.reported}</strong>
                {modelWhen ? <> ({modelWhen})</> : null}.
                {reported?.modelConflict && ' Tus pantallas no coinciden: mostramos lo último que informó una.'}
              </span>
              <button type="button" className={styles.useCar} onClick={() => setModel(cmp.reported)}>
                Usar el del auto
              </button>
            </div>
          )}
          {unknownModel && (
            <p className={styles.hint} role="status">
              Tu auto informa un modelo que el sitio no conoce todavía.
            </p>
          )}
        </Card>

        <Card>
          <CarPreview color={color} />
          <CardTitle icon="palette">Color</CardTitle>
          <p className={styles.source}>
            <SourceChip source={colorSource} when={colorSource === 'car' ? colorWhen : undefined} />
            {colorCmp.kind === 'agree' && <span>Coincide con lo que cargaste.</span>}
            {colorCmp.kind === 'user-only' && hasCar && !unknownColor && <span>Tu auto todavía no lo informa.</span>}
          </p>
          <div className={styles.colorGrid}>
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={`${styles.swatchBtn} ${color === c ? styles.selected : ''}`}
                onClick={() => setColor(c)}
                aria-pressed={color === c}
              >
                <span
                  className={styles.swatch}
                  aria-hidden="true"
                  style={{
                    background: COLOR_HEX[c],
                    borderColor: COLOR_BORDER[c] ?? 'transparent',
                    color: COLOR_DARK_TEXT[c] ? '#1a1a18' : '#fff',
                  }}
                />
                <span className={styles.colorLabel}>{c}</span>
              </button>
            ))}
          </div>
          {(colorCmp.kind === 'differs' || colorCmp.kind === 'car-only') && (
            <div className={styles.carSays} role="status">
              <span>
                {colorCmp.kind === 'differs' && <>Cargaste {colorCmp.chosen}. </>}
                Tu auto dice <strong>{colorCmp.reported}</strong>
                {colorWhen ? <> ({colorWhen})</> : null}.
                {reported?.colorIndex === 1 && ' Si no lo cambiaste en el auto, puede ser el color de fábrica.'}
                {reported?.colorConflict && ' Tus pantallas no coinciden: mostramos lo último que informó una.'}
              </span>
              <button type="button" className={styles.useCar} onClick={() => setColor(colorCmp.reported)}>
                Usar el del auto
              </button>
            </div>
          )}
          {unknownColor && (
            <p className={styles.hint} role="status">
              {unknownColorName
                ? `Tu auto informa un color que el sitio no tiene (${unknownColorName}).`
                : 'Tu auto informa un color que no conocemos.'}
            </p>
          )}
        </Card>
      </div>
      <Card>
        <p className={styles.hint}>
          Lo usamos para mostrarte la Ficha técnica, Carga y Costos de tu modelo.
          {signedIn && ' Se guarda en tu cuenta: cada integrante de tu Vigo elige el suyo.'}
        </p>
        {(model || color) && (
          <button type="button" className={styles.clearBtn} onClick={clear} aria-label="Limpiar modelo y color">
            Limpiar
          </button>
        )}
      </Card>
    </>
  )
}
