// «Empezar con tu Vigo» (specs/setup-checklist.md, issue #217): the five setup steps of Mi Vigo, each ticked ONLY from data. The step logic
// and its wording are pure functions the tests check; the reads never throw (a failure is `null`, which the card shows as its error state,
// never as a step done or open on a guess).
import { supabase } from './supabaseClient'
import { canControl, type CarRole } from './carRole'
import { ACCOUNT_PATH, VAULT_PATH, isPlaceholderName } from './hubSummary'
import { ACTIVATION_PATH, fetchMyActivation } from './installerActivation'

export const SETUP_PATH = '/mi-vigo/empezar'
export const PREPARE_PATH = '/mi-vigo/preparar'
export const LINK_PATH = '/mi-vigo/vincular'
export const SETUP_STEPS = 5

// ---- what the server says (migration 0140, my_setup_progress) ---------------------------------------------------------------------------

export interface SetupInstaller {
  /** On the installer allow list and not revoked. */
  allowed: boolean
  /** How many cars the account got an install code for. */
  cars: number
}

export interface SetupConsent {
  /** End of the 48-hour window in which the screen connects by itself (0103). */
  expiresAt: string
  used: boolean
}

export interface SetupServer {
  installer: SetupInstaller
  /** The caller's newest consent for their current vehicle; null when there is none (or before 0140: unknown, so no waiting state). */
  consent: SetupConsent | null
}

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null

/** my_setup_progress's JSON, checked field by field; null for anything unexpected. */
export function parseSetupServer(raw: unknown): SetupServer | null {
  const o = record(raw)
  const i = record(o?.installer)
  if (!o || !i || typeof i.allowed !== 'boolean' || typeof i.cars !== 'number' || !Number.isInteger(i.cars) || i.cars < 0) return null
  let consent: SetupConsent | null = null
  if (o.consent != null) {
    const c = record(o.consent)
    if (!c || typeof c.expires_at !== 'string' || Number.isNaN(Date.parse(c.expires_at)) || typeof c.used !== 'boolean') return null
    consent = { expiresAt: c.expires_at, used: c.used }
  }
  return { installer: { allowed: i.allowed, cars: i.cars }, consent }
}

// PGRST202 = function not found: 0140 is not applied yet.
const MISSING_FUNCTION = 'PGRST202'

/**
 * The server's part of the progress, one request. Before 0140 the installer status comes from my_installer_activation (0096) and the
 * consent is unknown (no waiting state). Null when it cannot be read: the card shows its error state.
 */
export async function fetchSetupServer(): Promise<SetupServer | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('my_setup_progress')
    if (!error) return parseSetupServer(data)
    if ((error as { code?: string }).code !== MISSING_FUNCTION) return null
  } catch {
    return null
  }
  const activation = await fetchMyActivation()
  if (!activation) return null
  return {
    installer: activation.allowed
      ? { allowed: !activation.revoked, cars: activation.carsUsed }
      : { allowed: false, cars: 0 },
    consent: null,
  }
}

/**
 * How many privacy keys the Bóveda holds (own rows by RLS). Only the number: a head request, no column of the vault is read. Null when unknown.
 */
export async function fetchSavedKeyCount(): Promise<number | null> {
  if (!supabase) return null
  try {
    const { count, error } = await supabase
      .from('vault_items')
      .select('ref', { count: 'exact', head: true })
      .eq('kind', 'dashcam_recovery')
    return error || count == null ? null : count
  } catch {
    return null
  }
}

// ---- «done» remembered on this device (the hub stops reading once all five are done, R5) ------------------------------------------------

export const SETUP_DONE_KEY = 'vigo-setup-done'

function doneIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(SETUP_DONE_KEY) ?? '[]') as unknown
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function writeDoneIds(ids: string[]) {
  try {
    if (ids.length === 0) localStorage.removeItem(SETUP_DONE_KEY)
    else localStorage.setItem(SETUP_DONE_KEY, JSON.stringify(ids))
  } catch {
    // storage refused (private mode): the hub just keeps reading
  }
}

export function isSetupRemembered(userId: string): boolean {
  return doneIds().includes(userId)
}

export function rememberSetupDone(userId: string): void {
  const ids = doneIds()
  if (!ids.includes(userId)) writeDoneIds([...ids, userId])
}

export function forgetSetupDone(userId: string): void {
  const ids = doneIds()
  if (ids.includes(userId)) writeDoneIds(ids.filter((id) => id !== userId))
}

// ---- dates in words --------------------------------------------------------------------------------------------------------------------

/** «jueves 18» in the viewer's time zone (or the one given, for tests). */
export function dayInWords(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', timeZone }).replace(',', '')
}

/** «jueves 18 a las 14:30». */
export function momentInWords(iso: string, timeZone?: string): string {
  const time = new Date(iso).toLocaleTimeString('es-UY', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone })
  return `${dayInWords(iso, timeZone)} a las ${time}`
}

// ---- the steps -----------------------------------------------------------------------------------------------------------------------------

export type SetupStepId = 'account' | 'installer' | 'install' | 'connect' | 'key'

export interface SetupInput {
  displayName: string | null
  server: SetupServer
  /** The family's screens, active or not (the shared car link). */
  devices: ReadonlyArray<{ revoked_at: string | null }>
  /** Privacy keys saved in the Bóveda. */
  keys: number
  role: CarRole | null
  now: number
  /** For tests: the time zone of the dates in words. */
  timeZone?: string
}

export interface SetupStep {
  id: SetupStepId
  n: number
  title: string
  done: boolean
  /** One line under the title (the hub). */
  detail: string
  /** One more sentence, on the page only. */
  more: string | null
  /** Where it is done; null when the caller cannot do it now (done, a view-only member, a step that waits for another). */
  to: string | null
  /** The first open step the caller can do. */
  next: boolean
}

export interface SetupView {
  steps: SetupStep[]
  doneCount: number
  complete: boolean
  /** «jueves 18 a las 14:30» while the screen may still connect by itself. */
  waitingUntil: string | null
  /** «jueves 18» when that window ended and no screen connected. */
  expiredOn: string | null
}

export const VIEW_ONLY_TEXT = 'Lo hace quien administra la familia'

export function buildSetup({ displayName, server, devices, keys, role, now, timeZone }: SetupInput): SetupView {
  const viewOnly = !canControl(role)
  const hasScreen = devices.some((d) => !d.revoked_at)
  const { installer, consent } = server

  const accountDone = displayName != null && displayName.trim() !== '' && !isPlaceholderName(displayName)
  const installDone = devices.length > 0 || consent?.used === true
  const installerDone = installer.cars > 0 || installDone
  const keyDone = keys > 0

  const open = consent && !consent.used && !hasScreen ? consent : null
  const waiting = open != null && Date.parse(open.expiresAt) > now
  const waitingUntil = open && waiting ? momentInWords(open.expiresAt, timeZone) : null
  const expiredOn = open && !waiting ? dayInWords(open.expiresAt, timeZone) : null

  const steps: Omit<SetupStep, 'next'>[] = []

  steps.push({
    id: 'account',
    n: 1,
    title: 'Tu cuenta',
    done: accountDone,
    detail: accountDone ? `Te llamás «${displayName}» en WikiVigo` : 'Elegí cómo querés aparecer en la comunidad',
    more: accountDone ? null : 'Ahora figurás con un nombre de ejemplo. Lo cambiás en Cuenta.',
    to: accountDone ? null : ACCOUNT_PATH,
  })

  const onList = installer.allowed || installer.cars > 0
  steps.push({
    id: 'installer',
    n: 2,
    title: onList ? 'Activar el instalador' : 'Preparar mi Vigo',
    done: installerDone,
    detail: installerDone
      ? installer.cars > 0
        ? `Código pedido para ${installer.cars} ${installer.cars === 1 ? 'auto' : 'autos'}`
        : 'Tu auto ya tiene las mejoras'
      : viewOnly
        ? VIEW_ONLY_TEXT
        : onList
          ? 'Pedí el código de instalación para tu auto'
          : 'Qué hace falta para sumarle las mejoras a tu auto',
    more: installerDone || viewOnly
      ? null
      : onList
        ? 'El instalador te muestra un código: lo pegás acá y recibís el de instalación. Se hace una sola vez por auto.'
        : 'La guía explica, paso a paso, qué necesitás.',
    to: installerDone || viewOnly ? null : onList ? ACTIVATION_PATH : PREPARE_PATH,
  })

  steps.push({
    id: 'install',
    n: 3,
    title: 'Instalar las mejoras en el auto',
    done: installDone,
    detail: installDone ? 'Tu auto tiene las mejoras' : viewOnly ? VIEW_ONLY_TEXT : 'En la computadora, con el cable',
    more: installDone || viewOnly
      ? null
      : 'Seguí la guía de «Preparar mi Vigo». Si el auto te pide un PIN, se elige en el auto: esta página no lo ve.',
    to: installDone || viewOnly ? null : PREPARE_PATH,
  })

  steps.push({
    id: 'connect',
    n: 4,
    title: 'Conectar la pantalla',
    done: hasScreen,
    detail: hasScreen
      ? 'Tu auto está conectado a tu Vigo'
      : viewOnly
        ? VIEW_ONLY_TEXT
        : waiting
          ? `Esperando al auto, hasta el ${waitingUntil}. Prendé el auto con internet (el Wi-Fi de tu casa o el de tu teléfono).`
          : 'En el auto, abrí Mi Vigo y tocá el botón de WikiVigo: vas a ver un código y un QR.',
    more: hasScreen || viewOnly
      ? null
      : waiting
        ? 'Con el permiso que diste al activar el instalador, la pantalla se conecta sola la primera vez que el auto tenga internet.'
        : 'Escaneá el QR con este teléfono, o escribí el código en WikiVigo.',
    // while waiting the card's text button opens the code path: the step itself is not the next thing to do
    to: hasScreen || viewOnly || waiting ? null : LINK_PATH,
  })

  steps.push({
    id: 'key',
    n: 5,
    title: 'Guardar la clave de privacidad',
    done: keyDone,
    detail: keyDone
      ? 'Guardada en tu Bóveda'
      : hasScreen
        ? 'En tu Bóveda, para no perder las grabaciones'
        : 'Después de conectar la pantalla',
    more: keyDone ? null : 'El auto te la envía a la Bóveda, o la guardás escribiendo sus 24 palabras.',
    to: keyDone || !hasScreen ? null : VAULT_PATH,
  })

  // the next step: the first open one the caller can do, or the screen while it may still connect by itself
  const nextIndex = steps.findIndex((s) => !s.done && (s.to != null || (s.id === 'connect' && waiting && !viewOnly)))
  const doneCount = steps.filter((s) => s.done).length
  return {
    steps: steps.map((s, i) => ({ ...s, next: i === nextIndex })),
    doneCount,
    complete: doneCount === SETUP_STEPS,
    waitingUntil,
    expiredOn,
  }
}

/** The warning above the card once the window ended without a screen. */
export function expiredText(day: string): string {
  return `El permiso que diste al activar el instalador venció el ${day}. Conectala con el código que muestra el auto.`
}
