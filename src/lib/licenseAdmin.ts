// Moderación › Instalador › Licencias (specs/licenses.md "Moderation", issue #271, migration 0149): what the moderators read and do. Every rule is
// in the database, which checks the moderator and writes down each action. `null` data = licenses are not in use (the switch, or a
// database without the migration): the page is then the one of before. Nothing throws.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { trackBusy } from './pwaUpdate'
import { dayInWords, shortHash } from './installerActivation'
import { dayText } from './myLicenses'

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export interface LicensePerson {
  userId: string
  email: string | null
  name: string | null
  /** On the allow list, and suspended there. */
  listed: boolean
  revoked: boolean
}

const STATES = ['free', 'in_use', 'leaving', 'waiting'] as const
const REVIEWS = ['claim', 'unanswered', 'refused', 'conflict', 'other_account', 'holder_left', 'not_reported', 'not_renewed', 'many_moves'] as const
export type LicenseReview = (typeof REVIEWS)[number]

export interface LicenseEvent {
  kind: string
  by: string
  email: string | null
  day: string
}

export interface AdminLicense {
  id: string
  state: (typeof STATES)[number]
  holder: LicensePerson | null
  carHash: string | null
  /** A family's screen uses it: there is somebody to tell. */
  linked: boolean
  expires: string | null
  suspended: boolean
  deactivated: boolean
  claimUntil: string | null
  other: LicensePerson | null
  canGive: boolean
  canReturn: boolean
  canMoveBack: boolean
  review: LicenseReview[]
  events: LicenseEvent[]
}

export interface CarWithoutLicense {
  carHash: string
  account: LicensePerson | null
  hasFree: boolean
}

export interface LicenseAdmin {
  /** Cars renew by themselves (the second switch). */
  calls: boolean
  carsLinked: number
  carsLicensed: number
  screensUnknown: number
  carsWithout: CarWithoutLicense[]
  items: AdminLicense[]
}

function parsePerson(v: unknown): LicensePerson | null {
  const o = record(v)
  if (typeof o?.user_id !== 'string') return null
  return { userId: o.user_id, email: str(o.email), name: str(o.name), listed: o.listed === true, revoked: o.revoked === true }
}

function parseEvents(v: unknown): LicenseEvent[] {
  const out: LicenseEvent[] = []
  for (const e of list(v)) {
    const r = record(e)
    if (typeof r?.kind === 'string' && typeof r.day === 'string') out.push({ kind: r.kind, by: str(r.by) ?? '', email: str(r.email), day: r.day })
  }
  return out
}

export function parseLicenseAdmin(raw: unknown): LicenseAdmin | null {
  const o = record(raw)
  if (o?.licenses !== true) return null
  const items: AdminLicense[] = []
  for (const item of list(o.items)) {
    const r = record(item)
    const state = STATES.find((s) => s === r?.state)
    if (typeof r?.id !== 'string' || !state) continue
    items.push({
      id: r.id,
      state,
      holder: parsePerson(r.holder),
      carHash: str(r.car_hash),
      linked: r.linked === true,
      expires: str(r.expires),
      suspended: r.suspended === true,
      deactivated: r.deactivated === true,
      claimUntil: str(r.claim_until),
      other: parsePerson(r.other),
      canGive: r.can_give === true,
      canReturn: r.can_return === true,
      canMoveBack: r.can_move_back === true,
      review: REVIEWS.filter((k) => list(r.review).includes(k)),
      events: parseEvents(r.events),
    })
  }
  const carsWithout: CarWithoutLicense[] = []
  for (const c of list(o.cars_without)) {
    const r = record(c)
    if (typeof r?.car_hash === 'string') carsWithout.push({ carHash: r.car_hash, account: parsePerson(r.account), hasFree: r.has_free === true })
  }
  return { calls: o.calls === true, carsLinked: count(o.cars_linked), carsLicensed: count(o.cars_licensed), screensUnknown: count(o.screens_unknown), carsWithout, items }
}

export async function fetchLicenseAdmin(): Promise<{ data: LicenseAdmin | null; error: string | null }> {
  if (!supabase) return { data: null, error: null }
  try {
    const { data, error } = await supabase.rpc('admin_license_list')
    if (!error) return { data: parseLicenseAdmin(data), error: null }
    // PGRST202 = function not found: migration 0149 is not applied yet
    return { data: null, error: (error as { code?: string }).code === 'PGRST202' ? null : toFriendlyError(error) }
  } catch (e) {
    return { data: null, error: toFriendlyError(e) }
  }
}

// ---- actions: null, or why not ----------------------------------------------------------------------------------------------------------

type Client = NonNullable<typeof supabase>
async function run(call: (c: Client) => PromiseLike<{ error: unknown }>): Promise<string | null> {
  if (!supabase) return 'Sin conexión con el servidor.'
  try {
    const { error } = await trackBusy(Promise.resolve(call(supabase)))
    return error ? toFriendlyError(error) : null
  } catch (e) {
    return toFriendlyError(e)
  }
}

/** One more license for an account of the list; with a car, for that car (a free one of the account when it has one). */
export const grantLicense = (user: string, car?: string) => run((c) => c.rpc('admin_license_grant', car ? { p_user: user, p_car: car } : { p_user: user }))
export const suspendLicense = (license: string, on: boolean) => run((c) => c.rpc('admin_license_suspend', { p_license: license, p_on: on }))
export const deactivateLicense = (license: string) => run((c) => c.rpc('admin_license_deactivate', { p_license: license }))
export const returnLicense = (license: string) => run((c) => c.rpc('admin_license_return', { p_license: license }))
export const giveLicense = (license: string, account: string) => run((c) => c.rpc('admin_license_give', { p_license: license, p_account: account }))
export const moveLicenseBack = (license: string) => run((c) => c.rpc('admin_license_move_back', { p_license: license }))

// ---- what the moderators read -----------------------------------------------------------------------------------------------------------

export const personText = (p: Pick<LicensePerson, 'email' | 'name'> | null): string => p?.email ?? p?.name ?? 'Cuenta borrada'

export function stateText(l: AdminLicense): string {
  if (l.state === 'free') return 'Libre'
  if (l.state === 'waiting') return 'Esperando en el auto'
  if (l.state === 'in_use') return l.linked ? 'En uso' : 'En uso, sin conectar'
  if (!l.expires) return 'Se está liberando'
  return `Se libera el ${dayText(new Date(Date.parse(l.expires) + 86_400_000).toISOString().slice(0, 10))}`
}

export function reviewText(l: AdminLicense, why: LicenseReview): string {
  const other = personText(l.other)
  switch (why) {
    case 'claim':
      return `${other} conectó este auto. El dueño de la licencia todavía no contestó${l.claimUntil ? `: puede hasta el ${dayInWords(l.claimUntil)}` : ''}.`
    case 'unanswered':
      return `${other} conectó este auto, y el dueño de la licencia no contestó en 7 días.`
    case 'refused':
      return `El dueño de la licencia contestó «No fui yo» cuando ${other} conectó este auto.`
    case 'conflict':
      return 'La pantalla anterior volvió a conectarse después de los 7 días, y el auto ya usa la licencia de otra cuenta.'
    case 'other_account':
      return `${other} tiene este auto conectado, pero la licencia es de otra cuenta.`
    case 'holder_left':
      return 'El dueño de la licencia no está en la familia que tiene el auto.'
    case 'not_reported':
      return 'Ninguna pantalla de la familia informa que está en este auto.'
    case 'not_renewed':
      return 'El auto no renovó esta licencia.'
    case 'many_moves':
      return 'Cambió de auto más de 4 veces en 30 días.'
  }
}

const EVENTS: Record<string, string> = {
  activated: 'Código de instalación pedido',
  linked: 'Auto conectado',
  received: 'Recibida con el auto',
  returned: 'De vuelta en el mismo auto',
  taken: 'Sacada del auto',
  left: 'Dejada en el auto',
  confirmed: 'El auto confirmó que la soltó',
  freed: 'Liberada por fecha',
  claim_opened: 'Otra cuenta conectó el auto',
  claim_ended: 'Se cerró la pregunta al dueño',
  claim_lapsed: 'Nadie contestó en 7 días',
  claim_left: 'Pasada a la otra cuenta',
  claim_taken: 'Devuelta a su dueño',
  claim_refused: 'El dueño contestó «No fui yo»',
  claim_undone: 'La pantalla anterior la recuperó',
  claim_conflict: 'La pantalla anterior volvió tarde',
  suspended: 'Suspendida',
  restored: 'Suspensión levantada',
  deactivated: 'Desactivada',
  account_deleted: 'Su dueño borró la cuenta',
  granted: 'Licencia nueva',
  moved_back: 'Vuelta a dejar en el auto',
}
const BY: Record<string, string> = { car: 'el auto', server: 'automático', moderator: 'moderación', account: 'una cuenta' }

/** «24 de diciembre · Suspendida · moderación (persona@example.com)» */
export function eventText(e: LicenseEvent): string {
  const by = BY[e.by] ?? e.by
  return `${dayText(e.day)} · ${EVENTS[e.kind] ?? e.kind} · ${e.by === 'moderator' && e.email ? `${by} (${e.email})` : (e.email ?? by)}`
}

// ---- the questions before an action: what it causes, also in the car -----------------------------------------------------------------------

const holderText = (l: AdminLicense): string => (l.holder ? `la licencia de ${personText(l.holder)}` : 'esta licencia')
const leaves = (l: AdminLicense): string => (l.holder ? `Deja de ser de ${personText(l.holder)}, y le avisamos.` : '')
const FACTORY = 'Lo de fábrica sigue igual.'
const NEXT_START = `Cuando el auto se conecte a internet recibe el aviso y, la próxima vez que se prenda, las apps de la comunidad dejan de funcionar ahí. No pasa mientras alguien maneja. ${FACTORY}`
const LATER = ' Por ahora los autos no renuevan solos: el aviso les llega recién cuando se active la renovación.'

export const suspendQuestion = (l: AdminLicense): string =>
  l.carHash
    ? `¿Suspender ${holderText(l)}? El auto no la puede renovar: las apps de la comunidad siguen funcionando hasta que se termina su último código${l.expires ? `, el ${dayText(l.expires)}` : ''}. ${FACTORY} Podés levantar la suspensión cuando quieras.`
    : `¿Suspender ${holderText(l)}? No se puede usar en ningún auto hasta que levantes la suspensión.`
export const liftQuestion = (l: AdminLicense): string => `¿Levantar la suspensión de ${holderText(l)}? Vuelve a funcionar como antes.`
export const deactivateQuestion = (l: AdminLicense, calls: boolean): string => `¿Desactivar ahora ${holderText(l)}? ${NEXT_START}${calls ? '' : LATER}`
export const returnQuestion = (l: AdminLicense, calls: boolean): string =>
  `¿Devolver la licencia a ${personText(l.holder)}? Deja este auto. ${NEXT_START}${calls ? '' : LATER} ${l.suspended ? 'La licencia sigue suspendida.' : 'Le avisamos a su dueño.'}`
export const giveQuestion = (l: AdminLicense): string =>
  `¿Dejarle la licencia a ${personText(l.other)}? ${leaves(l)}${l.suspended ? ' La suspensión no pasa a la otra cuenta.' : ''} En el auto, las apps de la comunidad siguen con la otra cuenta.`
export const moveBackQuestion = (l: AdminLicense): string =>
  `¿Volver a dejar la licencia en el auto? ${leaves(l)} Queda para la próxima cuenta que conecte ese auto. Si nadie lo conecta, las apps de la comunidad dejan de funcionar ahí cuando se termina su último código. ${FACTORY}`
export const grantQuestion = (p: Pick<LicensePerson, 'email' | 'name'>): string => `¿Darle una licencia más a ${personText(p)}? La puede usar en un auto más.`
export const grantCarQuestion = (c: CarWithoutLicense): string =>
  `¿Darle una licencia al auto ${shortHash(c.carHash)}, de ${personText(c.account)}? ${c.hasFree ? 'Usa la que esa cuenta tiene libre.' : 'Es una licencia nueva para esa cuenta.'}`
