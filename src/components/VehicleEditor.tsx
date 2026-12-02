import {
  useUserPrefs,
  MODELS,
  COLORS,
  COLOR_HEX,
  COLOR_DARK_TEXT,
  COLOR_BORDER,
} from '../context/UserPrefsContext'
import type { Model } from '../types'
import { Card, CardTitle, SourceChip } from './UI'
import { CarPreview } from './CarPreview'
import { compareModel, MODEL_INFO } from '../lib/vehicleFacts'
import styles from './VehicleEditor.module.css'

interface Props {
  /** The model the connected car reports, when it does (the site reads none today). The car's value is used only on request. */
  carModel?: Model | null
  /** A screen is linked: only then does «tu auto todavía no lo informa» make sense. */
  hasCar?: boolean
  /** The prefs are mirrored to the account (ProfilePrefsSync) only when signed in. */
  signedIn?: boolean
}

// The one editor of model and colour (UserPrefsContext, mirrored to the account by ProfilePrefsSync): it lives on «Tu Vigo»
// and nowhere else. Both are the owner's own choice, per account; the car's own model, if it ever reports one, wins only through
// the explicit «Usar el del auto» button (specs/my-vigo-ia.md 3.1 and decision 7.2). The battery of each model is not repeated
// here: «Tu Vigo» shows it once, as a fact.
export default function VehicleEditor({ carModel = null, hasCar = false, signedIn = false }: Props) {
  const { model, color, setModel, setColor, clear } = useUserPrefs()
  const cmp = compareModel(model, carModel)
  const modelSource = cmp.kind === 'agree' ? 'car' : 'user'

  return (
    <>
      <div className={styles.pickersRow}>
        <Card>
          <CardTitle icon="car">Modelo</CardTitle>
          <p className={styles.source}>
            <SourceChip source={modelSource} />
            {cmp.kind === 'agree' && <span>Coincide con lo que cargaste.</span>}
            {cmp.kind === 'user-only' && hasCar && <span>Tu auto todavía no lo informa.</span>}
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
                Tu auto dice <strong>{cmp.reported}</strong>.
              </span>
              <button type="button" className={styles.useCar} onClick={() => setModel(cmp.reported)}>
                Usar el del auto
              </button>
            </div>
          )}
        </Card>

        <Card>
          <CarPreview color={color} />
          <CardTitle icon="palette">Color</CardTitle>
          <p className={styles.source}>
            <SourceChip source="user" />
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
