// The license of the car when it is unlinked or another account links it (specs/licenses.md "Linking and unlinking", issue #270, migration 0148).
// Everything here answers null while the server does not say that licenses are in use (`licenses: true`), also when the migration is not
// applied: no page may then mention a license. Nothing throws.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { trackBusy } from './pwaUpdate'

export const LICENSE_PATH = '/mi-vigo/licencia'
/** Where a license's notice leads. */
export const licensePath = (license: string | null | undefined) => (license ? `${LICENSE_PATH}?l=${encodeURIComponent(license)}` : LICENSE_PATH)

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const oneOf = <T extends string>(all: readonly T[], v: unknown): T | undefined => all.find((x) => x === v)

const CAR_STATES = ['on_car', 'suspended', 'taken', 'elsewhere', 'none'] as const
/** on_car: the family's car uses it (`mine`: the person is its holder) · suspended: the person's own, on the car · taken: it came back to the
 * person's account when the car disconnected · elsewhere: and it is on another car by now. */
export interface MyCarLicense {
  state: (typeof CAR_STATES)[number]
  mine: boolean
}

export function parseMyCarLicense(raw: unknown): MyCarLicense | null {
  const o = record(raw)
  if (o?.licenses !== true) return null
  return { state: oneOf(CAR_STATES, o.state) ?? 'none', mine: o.mine === true }
}

export async function fetchMyCarLicense(): Promise<MyCarLicense | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('my_car_license')
    return error ? null : parseMyCarLicense(data)
  } catch {
    return null
  }
}

const NOTICE_STATES = ['claim', 'returned', 'elsewhere', 'in_use', 'left', 'none'] as const
/** claim: another account linked the car, `until` when the question ends · returned: it may be left on the car · left: it stayed there. */
export interface LicenseNotice {
  state: (typeof NOTICE_STATES)[number]
  license: string | null
  until: string | null
}

export function parseLicenseNotice(raw: unknown): LicenseNotice | null {
  const o = record(raw)
  if (o?.licenses !== true) return null
  const license = typeof o.license === 'string' ? o.license : null
  const until = typeof o.until === 'string' && !Number.isNaN(Date.parse(o.until)) ? o.until : null
  const state = oneOf(NOTICE_STATES, o.state) ?? 'none'
  // what can be answered needs its license
  return { state: license === null && (state === 'claim' || state === 'returned') ? 'none' : state, license, until }
}

/** Of a license's notice, or of a screen that disconnected (its own notice says what happened to the license). */
export async function fetchLicenseNotice(of: { license: string } | { device: string }): Promise<LicenseNotice | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc('my_license_notice', 'license' in of ? { p_license: of.license } : { p_device: of.device })
    return error ? null : parseLicenseNotice(data)
  } catch {
    return null
  }
}

export type LicenseAnswer = { ok: true } | { ok: false; error: string; message: string }

export const LICENSE_MESSAGES = {
  in_use: 'Esta licencia ya está en otro auto.',
  car_taken: 'Ese auto ya tiene otra licencia.',
  suspended: 'Esta licencia está suspendida: no se puede dejar en el auto.',
  none: 'Esta licencia ya no está en tu cuenta.',
  no_claim: 'Esta pregunta ya está cerrada.',
  error: 'No se pudo guardar. Probá de nuevo.',
} as const

const failed = (error: string, message?: string): LicenseAnswer => {
  const known = oneOf(Object.keys(LICENSE_MESSAGES) as (keyof typeof LICENSE_MESSAGES)[], error) ?? 'error'
  return { ok: false, error: known, message: message ?? LICENSE_MESSAGES[known] }
}

export function parseLicenseAnswer(raw: unknown): LicenseAnswer {
  const o = record(raw)
  return o?.ok === true ? { ok: true } : failed(typeof o?.error === 'string' ? o.error : 'error')
}

export type ClaimAnswer = 'leave' | 'take' | 'not_me'

/** «¿Lo vendiste?» */
export async function answerLicenseClaim(license: string, answer: ClaimAnswer): Promise<LicenseAnswer> {
  if (!supabase) return failed('error')
  const client = supabase
  try {
    const { data, error } = await trackBusy(Promise.resolve(client.rpc('answer_license_claim', { p_license: license, p_answer: answer })))
    return error ? failed('error', toFriendlyError(error)) : parseLicenseAnswer(data)
  } catch {
    return failed('error')
  }
}

/** «Dejarla en el auto»: a license that came back goes to the next account that links that car. */
export async function leaveLicenseOnCar(license: string): Promise<LicenseAnswer> {
  if (!supabase) return failed('error')
  const client = supabase
  try {
    const { data, error } = await trackBusy(Promise.resolve(client.rpc('leave_license_on_car', { p_license: license })))
    return error ? failed('error', toFriendlyError(error)) : parseLicenseAnswer(data)
  } catch {
    return failed('error')
  }
}

/** «Liberar el auto» with a license: what the person chooses. */
export type LicenseChoice = 'take' | 'leave'

export interface LicenseOption {
  value: LicenseChoice
  title: string
  text: string
}

// The car's own text in «Desconectar» (vigo-hack#2105). Once the license was taken the car may have stopped, so that one does not say «siguen».
const LEAVE_TEXT = 'Las mejoras de Vigo siguen por un tiempo en este auto. Para que no se detengan, la próxima cuenta tiene que conectarse.'
export const LEAVE_TAKEN_TEXT = 'Para que las mejoras de Vigo funcionen en este auto, la próxima cuenta tiene que conectarse. La licencia deja de ser tuya.'
const TAKE = 'Me llevo la licencia'
const LEAVE = 'La dejo en el auto'

/** The two choices of «Liberar el auto», or null when there is nothing to choose. */
export function licenseOptions(l: MyCarLicense | null | undefined): LicenseOption[] | null {
  if (l?.state === 'taken') {
    return [
      { value: 'take', title: TAKE, text: 'Ya está en tu cuenta, para usarla en otro auto.' },
      { value: 'leave', title: LEAVE, text: LEAVE_TAKEN_TEXT },
    ]
  }
  if (l?.state !== 'on_car') return null
  const stops = 'En este auto, las mejoras de Vigo dejan de funcionar la próxima vez que se prenda. Lo de fábrica sigue igual.'
  return l.mine
    ? [
        { value: 'take', title: TAKE, text: `Vuelve a tu cuenta para usarla en otro auto. ${stops}` },
        { value: 'leave', title: LEAVE, text: `${LEAVE_TEXT} La licencia deja de ser tuya.` },
      ]
    : [
        { value: 'take', title: 'La licencia vuelve a su dueño', text: `Vuelve a la cuenta de tu familia que la tiene, y le avisamos. ${stops}` },
        { value: 'leave', title: LEAVE, text: `${LEAVE_TEXT} La licencia deja de ser de quien la tiene, y le avisamos.` },
      ]
}

/** What «Liberar el auto» says of a license that cannot be chosen about. */
export function licenseLine(l: MyCarLicense | null | undefined): string | null {
  if (l?.state === 'elsewhere') return LICENSE_MESSAGES.in_use
  if (l?.state === 'suspended') return 'La licencia de este auto está suspendida: vuelve a tu cuenta y no se puede dejar en el auto.'
  return null
}

const DONE = ['left', 'taken', 'returned', 'in_use', 'car_taken'] as const
export type LicenseDone = (typeof DONE)[number]
export const parseLicenseDone = (v: string | null): LicenseDone | null => oneOf(DONE, v) ?? null

/** The last step of «Liberar el auto»: what happened to the license. `returned`: to somebody else of the family. */
export const LICENSE_DONE_TEXT: Record<LicenseDone, string> = {
  left: 'La licencia quedó en el auto: pasa a la próxima cuenta que se conecte.',
  taken: 'La licencia vuelve a tu cuenta. La podés usar en otro auto cuando este se conecte a internet, o en 30 días como mucho.',
  returned: 'La licencia vuelve a la cuenta de su dueño, y ya le avisamos.',
  in_use: 'La licencia no quedó en este auto: ya está en otro.',
  car_taken: 'La licencia sigue en tu cuenta: ese auto ya tiene otra.',
}
