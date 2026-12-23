// «Tu auto se desconectó» (specs/car-disconnected-notice.md, issue #209): the notice's pages, what they read and «Avisarle al equipo».
// Nothing here knows, or says, whether the car was connected to another account afterwards.
import { useEffect, useState } from 'react'
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { fetchCarDevices } from './carLink'
import { trackBusy } from './pwaUpdate'
import type { CarDevice } from '../types'

export const DISCONNECTED_PATH = '/mi-vigo/desconexion'
export const NOT_ME_PATH = '/mi-vigo/desconexion/no-fui-yo'

const withScreen = (path: string, deviceId: string | null | undefined) =>
  deviceId ? `${path}?pantalla=${encodeURIComponent(deviceId)}` : path

export const disconnectedPath = (deviceId: string | null | undefined) => withScreen(DISCONNECTED_PATH, deviceId)
export const notMePath = (deviceId: string | null | undefined) => withScreen(NOT_ME_PATH, deviceId)

export type DisconnectState =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  /** Not a screen of the person's family (they moved to another one), or not one disconnected from the car. */
  | { kind: 'missing' }
  /** `connected`: the family has a screen connected now, so there is nothing to release. */
  | { kind: 'found'; name: string; at: string; connected: boolean }

/** The notice's screen among the family's own (RLS gives no other). A screen disconnected on the site has `revoked_by`. */
export function findDisconnect(devices: CarDevice[], deviceId: string | null): DisconnectState {
  const d = devices.find((x) => x.id === deviceId)
  if (!d?.revoked_at || d.revoked_by) return { kind: 'missing' }
  return { kind: 'found', name: d.name, at: d.revoked_at, connected: devices.some((x) => !x.revoked_at) }
}

export function useDisconnect(deviceId: string | null): DisconnectState {
  const [state, setState] = useState<DisconnectState>({ kind: 'loading' })
  useEffect(() => {
    let cancelled = false
    void fetchCarDevices().then(({ devices, error }) => {
      if (!cancelled) setState(error ? { kind: 'error', message: error } : findDisconnect(devices, deviceId))
    })
    return () => {
      cancelled = true
    }
  }, [deviceId])
  return state
}

/** "lunes 15 de diciembre a las 10:40", in the viewer's local time. */
export function formatMoment(iso: string): string {
  const d = new Date(iso)
  const day = d.toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
  return `${day} a las ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
}

export const REPORT_MESSAGES = {
  not_found: 'Ya no se puede avisar sobre esta desconexión.',
  not_ready: 'Este aviso todavía no está disponible. Probá más tarde.',
  error: 'No se pudo avisar. Probá de nuevo.',
} as const

export type ReportResult = { ok: true } | { ok: false; message: string }

/** «Avisarle al equipo de WikiVigo»: one notice to the moderators per disconnect; asking again answers ok. Never throws. */
export async function reportDisconnect(deviceId: string): Promise<ReportResult> {
  if (!supabase) return { ok: false, message: REPORT_MESSAGES.not_ready }
  const client = supabase
  try {
    const { data, error } = await trackBusy(Promise.resolve(client.rpc('report_car_disconnect', { p_device_id: deviceId })))
    if (error) {
      // the migration is not applied yet
      if (error.code === 'PGRST202' || error.code === '42883') return { ok: false, message: REPORT_MESSAGES.not_ready }
      return { ok: false, message: toFriendlyError(error) }
    }
    const o = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : null
    if (o?.ok === true) return { ok: true }
    return { ok: false, message: o?.reason === 'not_found' ? REPORT_MESSAGES.not_found : REPORT_MESSAGES.error }
  } catch {
    return { ok: false, message: REPORT_MESSAGES.error }
  }
}
