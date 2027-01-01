import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert } from './UI'
import { Icon } from './Icon'
import {
  cancelCarOrder,
  clampLimit,
  createCarOrder,
  fetchCarOrders,
  LIMIT_MAX,
  LIMIT_MIN,
  LIMIT_STEP,
  nextPollMs,
  orderKindLabel,
  orderMeta,
  orderPhase,
  orderStateView,
  type CarOrderKind,
  type CarOrdersData,
} from '../lib/carRemote'
import { canControl, VIEW_ONLY_NOTICE } from '../lib/carRole'
import { useCarLink } from '../context/CarLinkContext'
import styles from './CarRemoteCard.module.css'
import { confirmDialog } from '../lib/confirmDialog'
import { CAR_CLEAR_PIN_ENABLED } from '../lib/carClearPinFlag'

// "Control remoto" (specs/car-remote-e3.md R6): orders for the linked car (windows, ventilate, charge limit, stop charging)
// and the last orders with their result. Owner decision 2026-11-24 #2: buttons only, rendered inside the one "Tu auto ahora"
// card (CarStatusCard), with no card or title of its own. The car's status (battery, range, cable, time to full,
// limit) and whether it is online are shown only by "Tu auto ahora" (owner decision 2026-11-24 #2); this card reads it just to offer "Detener la carga" and to start the limit
// stepper at the car's limit (owner at the car 2026-11-22: no repeated status). Mounted only with
// VITE_CAR_REMOTE=1 (after migration 0052); hidden when the fetch fails or the vehicle has no linked car. The car, its status and
// the caller's role come from the shared car link (CarLinkContext); this card reads only the orders. It re-reads them every 3 s
// (and the shared status with them) while an order is on its way to the car or waiting for its result (every 10 s once a
// destination has waited 2 minutes), every 30 s otherwise, only while the page is visible (no Realtime).
const CONFIRM: Partial<Record<CarOrderKind, string>> = {
  windows_open_all: '¿Abrir las 4 ventanas?',
  ventilate: '¿Abrir las 4 ventanas para ventilar el auto?',
  clear_pin:
    '¿Quitar el PIN del auto? El auto lo quita solo si el PIN se eligió antes de conectarlo a tu familia, y enseguida pide uno nuevo.',
}
/** The confirm button says what it does (the dialog default is «Aceptar»). */
const CONFIRM_LABEL: Partial<Record<CarOrderKind, string>> = { clear_pin: 'Quitar el PIN' }

/**
 * "Ventilar" stays off on the web while the car cannot open the windows partly (owner 2026-11-22, option B: research offline,
 * vigo-hack voice_es/PROPERTIES.md 5b). The car would only answer "falta calibrar". Turn on when Copiloto gets a working ventilar.
 */
export const VENTILATE_ON_WEB = false

export default function CarRemoteCard() {
  const { hasCar, status, role, refresh } = useCarLink({ live: true })
  const [data, setData] = useState<CarOrdersData | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [limit, setLimit] = useState<number | null>(null)
  const [now, setNow] = useState(() => new Date())
  // "Últimas órdenes" is folded (owner decision 2026-11-24 #6); it opens by itself after sending, to follow the result.
  const [ordersOpen, setOrdersOpen] = useState(false)

  const restart = useRef<() => void>(() => undefined)

  const load = useCallback(async () => {
    const result = await fetchCarOrders()
    setData(result)
    setNow(new Date())
    return result
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let chain = 0 // a restart or a visibility change starts a new chain; a load still in flight from the old one does not reschedule
    const stop = () => {
      chain++
      if (timer) clearTimeout(timer)
      timer = null
    }
    const tick = () => {
      const mine = chain
      void load().then((result) => {
        if (cancelled || mine !== chain || document.visibilityState !== 'visible') return
        const onItsWay = (result?.orders ?? []).some((o) => {
          const phase = orderPhase(o)
          return phase === 'queued' || phase === 'taken'
        })
        // While an order is on its way the status follows it at the same pace (the stop-charging button, the online dot).
        if (onItsWay) void refresh()
        timer = setTimeout(tick, nextPollMs(result?.orders ?? []))
      })
    }
    const restartChain = () => {
      stop()
      if (document.visibilityState === 'visible') tick()
    }
    restart.current = restartChain
    tick()
    document.addEventListener('visibilitychange', restartChain)
    return () => {
      cancelled = true
      stop()
      document.removeEventListener('visibilitychange', restartChain)
    }
  }, [load, refresh])

  if (!data || !hasCar) return null

  const charging = status?.charging === true
  const shownLimit = limit ?? clampLimit(status?.limit_pct ?? 80)

  async function send(kind: CarOrderKind, pct?: number) {
    const question = CONFIRM[kind]
    const confirmLabel = CONFIRM_LABEL[kind]
    if (question && !(await confirmDialog(question, confirmLabel ? { confirmLabel } : {}))) return
    setBusy(kind)
    setError(null)
    const result = await createCarOrder(kind, pct)
    setBusy(null)
    if (result.error) setError(result.error)
    else setOrdersOpen(true)
    restart.current()
  }

  async function cancel(id: string) {
    setBusy(id)
    setError(null)
    const result = await cancelCarOrder(id)
    setBusy(null)
    if (result.error) setError(result.error)
    restart.current()
  }

  // E2: a member with the view role sees the car and its orders but gets no buttons (the server refuses them too, 0070).
  const control = canControl(role)

  return (
    <section className={styles.remote} aria-label="Control remoto">
      {error && <Alert type="danger">{error}</Alert>}
      {!control && <Alert type="info">{VIEW_ONLY_NOTICE}</Alert>}

      {control && (
        <>
          <div className={styles.actions}>
            {VENTILATE_ON_WEB && (
              <button
                type="button"
                className={styles.action}
                disabled={busy !== null}
                onClick={() => void send('ventilate')}
              >
                Ventilar
              </button>
            )}
            <button
              type="button"
              className={styles.action}
              disabled={busy !== null}
              onClick={() => void send('windows_open_all')}
            >
              Abrir todas las ventanas
            </button>
            <button
              type="button"
              className={styles.action}
              disabled={busy !== null}
              onClick={() => void send('windows_close_all')}
            >
              Cerrar todas las ventanas
            </button>
            {charging && (
              <button
                type="button"
                className={styles.actionDanger}
                disabled={busy !== null}
                onClick={() => void send('charge_stop')}
              >
                Detener la carga
              </button>
            )}
          </div>

          <div className={styles.limitRow}>
            <span className={styles.limitLabel}>Límite de carga</span>
            <div className={styles.stepper}>
              <button
                type="button"
                className={styles.stepBtn}
                aria-label="Bajar el límite"
                disabled={shownLimit <= LIMIT_MIN}
                onClick={() => setLimit(clampLimit(shownLimit - LIMIT_STEP))}
              >
                −
              </button>
              <span className={styles.limitValue} aria-live="polite">
                {shownLimit} %
              </span>
              <button
                type="button"
                className={styles.stepBtn}
                aria-label="Subir el límite"
                disabled={shownLimit >= LIMIT_MAX}
                onClick={() => setLimit(clampLimit(shownLimit + LIMIT_STEP))}
              >
                +
              </button>
            </div>
            <button
              type="button"
              className={styles.apply}
              disabled={busy !== null}
              onClick={() => void send('charge_limit', shownLimit)}
            >
              Aplicar
            </button>
          </div>

          {/* «Quitar el PIN» (specs/car-clear-pin.md R3, #220): no time limit on the site; the car is the judge (R2). */}
          {CAR_CLEAR_PIN_ENABLED && (
            <div className={styles.pinRow}>
              <p className={styles.pinText}>
                <span className={styles.limitLabel}>PIN del auto</span>
                <span className={styles.pinNote}>
                  Si el auto quedó con el PIN de quien lo tenía antes, quitalo desde acá. El auto enseguida te
                  pide uno nuevo.
                </span>
              </p>
              <button
                type="button"
                className={styles.pinButton}
                disabled={busy !== null}
                onClick={() => void send('clear_pin')}
              >
                Quitar el PIN
              </button>
            </div>
          )}
        </>
      )}

      <p className={styles.note}>
        El auto solo recibe órdenes mientras está encendido y con internet; si no la recibe en 2 minutos, se
        cancela. Un destino lo espera hasta 15 minutos.
      </p>

      {data.orders.length > 0 && (
        <details
          className={styles.orders}
          open={ordersOpen}
          onToggle={(e) => setOrdersOpen(e.currentTarget.open)}
        >
          <summary className={styles.listTitle}>Ver últimas órdenes</summary>
          <ul className={styles.list}>
            {data.orders.map((o) => {
              const view = orderStateView(o, now)
              return (
                <li key={o.id} className={styles.row}>
                  <span className={styles.icon} aria-hidden="true">
                    <Icon name={view.icon} size={18} />
                  </span>
                  <span className={styles.info}>
                    <span className={styles.kind}>{orderKindLabel(o)}</span>
                    <span className={styles.meta}>
                      {view.label}
                      {view.detail && `: ${view.detail}`}
                    </span>
                    {o.result_text && <span className={styles.meta}>{o.result_text}</span>}
                    <span className={styles.meta}>{orderMeta(o, data.names, now)}</span>
                  </span>
                  {control && orderPhase(o, now) === 'queued' && (
                    <button
                      type="button"
                      className={styles.cancel}
                      disabled={busy !== null}
                      onClick={() => void cancel(o.id)}
                    >
                      Cancelar
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </details>
      )}
    </section>
  )
}
