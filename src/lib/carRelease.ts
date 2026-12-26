// Selling or handing over the car (specs/selling-a-car.md R3, issue #212): the pages' paths, the release call (release_my_car, migration
// 0110) and sharing the buyer's guide. Every failure is an answer the page can show; nothing throws.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { trackBusy } from './pwaUpdate'
import type { IconName } from '../components/iconGlyphs'
import type { LicenseChoice } from './carLicense'

export const SELL_PATH = '/mi-vigo/vender'
export const SELL_REVIEW_PATH = '/mi-vigo/vender/antes'
export const SELL_DONE_PATH = '/mi-vigo/vender/listo'
export const USED_CAR_GUIDE_PATH = '/aprender/auto-usado'

export interface ReleaseFact {
  icon: IconName
  title: string
  text: string
}

// What happens to each thing at «Liberar el auto» (specs/selling-a-car.md S3-S5, S9; the study's table, §3.5).
export const RELEASE_FACTS: ReleaseFact[] = [
  {
    icon: 'screen',
    title: 'Pantalla',
    text: 'Se desconecta: deja de mandarte datos y de recibir órdenes de tu familia.',
  },
  {
    icon: 'pin',
    title: 'Ubicación',
    text: 'Dejás de ver dónde está. Los lugares guardados se borran.',
  },
  {
    icon: 'maintenance',
    title: 'Instalador',
    text: 'Si lo activaste vos, el auto deja de contar en tu cuenta a los 30 días: después podés activar otro.',
  },
  {
    icon: 'chart',
    title: 'Tu historial',
    text: 'Viajes, cargas y datos quedan en tu cuenta.',
  },
  {
    icon: 'privacyKey',
    title: 'Tus claves de privacidad',
    text: 'Quedan en tu Bóveda: abren las grabaciones que hiciste vos.',
  },
  {
    icon: 'community',
    title: 'Tu familia',
    text: 'Sigue igual. Les avisamos que el auto ya no está.',
  },
]

// What the seller does on the car before handing it over (the site cannot see the car, so the seller ticks them; nothing is stored).
export const SELLER_CAR_STEPS = [
  'Borrar las grabaciones de la dashcam',
  'Quitar tu PIN de desbloqueo (Mi Vigo › Mi cuenta)',
  'Cerrar tu cuenta de Google en el auto',
  'Olvidar tus teléfonos en Bluetooth',
  'Cambiar tus fotos del fondo de pantalla',
]

// What a buyer does to make a used car fully theirs (ticked by the buyer; nothing is stored).
export const BUYER_CAR_STEPS = [
  '¿Pide un PIN que no sabés? Quitalo desde Mi Vigo › Controles y elegí el tuyo en el auto.',
  'Hacé una clave de privacidad nueva y guardala en tu Bóveda.',
  'Revisá los teléfonos de Bluetooth y el fondo de pantalla.',
]

/** With licenses in use the 30 days of «Instalador» no longer exist, and the page asks about the license instead (specs/licenses.md). */
export const releaseFacts = (licenses: boolean): ReleaseFact[] => (licenses ? RELEASE_FACTS.filter((f) => f.title !== 'Instalador') : RELEASE_FACTS)

/** How the handover goes: with the buyer next to the car, or the seller no longer has it. */
export type Handover = 'con' | 'sin'

export function parseHandover(v: string | null): Handover {
  return v === 'sin' ? 'sin' : 'con'
}

export type ReleaseResult =
  | { ok: true; screens: number; dataDeleted: boolean; license?: string }
  | { ok: false; reason: 'view_only' | 'no_vehicle' | 'not_ready' | 'error'; message: string }

export const RELEASE_MESSAGES = {
  view_only: 'Tu permiso en esta familia es solo ver. Liberar el auto lo puede hacer quien administra la familia o tiene control.',
  no_vehicle: 'Tu cuenta todavía no tiene un Vigo.',
  not_ready: 'Liberar el auto todavía no está disponible. Probá más tarde.',
  error: 'No se pudo liberar el auto. Probá de nuevo.',
} as const

/** The function's JSON, checked field by field. */
export function parseReleaseAnswer(raw: unknown): ReleaseResult {
  const o = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null
  if (o?.ok === true && typeof o.screens === 'number' && Number.isInteger(o.screens) && o.screens >= 0) {
    return { ok: true, screens: o.screens, dataDeleted: o.data_deleted === true, ...(typeof o.license === 'string' ? { license: o.license } : {}) }
  }
  if (o?.ok === false && (o.reason === 'view_only' || o.reason === 'no_vehicle')) {
    return { ok: false, reason: o.reason, message: RELEASE_MESSAGES[o.reason] }
  }
  return { ok: false, reason: 'error', message: RELEASE_MESSAGES.error }
}

/** True when PostgREST says the function does not exist yet (the migration is not applied). */
function isMissingFunction(error: { code?: string; message?: string }): boolean {
  return error.code === 'PGRST202' || error.code === '42883' || /could not find the function/i.test(error.message ?? '')
}

/** «Liberar el auto»: one call (release_my_car, or the one that also moves the license when there is one to choose about). A reload never cuts
 * it (trackBusy). */
export async function releaseMyCar(deleteData: boolean, license?: LicenseChoice): Promise<ReleaseResult> {
  if (!supabase) return { ok: false, reason: 'not_ready', message: RELEASE_MESSAGES.not_ready }
  const client = supabase
  try {
    const { data, error } = await trackBusy(
      Promise.resolve(
        license
          ? client.rpc('release_my_car_with_license', { p_delete_data: deleteData, p_license: license })
          : client.rpc('release_my_car', { p_delete_data: deleteData })
      )
    )
    if (error) {
      if (isMissingFunction(error)) return { ok: false, reason: 'not_ready', message: RELEASE_MESSAGES.not_ready }
      return { ok: false, reason: 'error', message: toFriendlyError(error) }
    }
    return parseReleaseAnswer(data)
  } catch {
    return { ok: false, reason: 'error', message: RELEASE_MESSAGES.error }
  }
}

/** The guide's address, shareable: the site's own origin and base, the route in the hash (HashRouter). */
export function usedCarGuideUrl(loc: Pick<Location, 'origin' | 'pathname'> = window.location): string {
  return `${loc.origin}${loc.pathname}#${USED_CAR_GUIDE_PATH}`
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed'

/** «Compartir la guía»: the phone's share sheet when there is one, otherwise the address copied. */
export async function shareUsedCarGuide(url: string = usedCarGuideUrl()): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Compré un Vigo usado', text: 'La guía de WikiVigo para hacer tuyo un Vigo usado:', url })
      return 'shared'
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return 'cancelled'
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return 'failed'
  }
}
