// The account's own licenses: the card of «Mi cuenta» and what «Borrar mi cuenta» says of them (specs/licenses.md "The owner's view", issue
// #271, migration 0149). As in carLicense.ts, everything answers null while the server does not say that licenses are in use
// (`licenses: true`), also when the migration is not applied: no page may then mention a license. Nothing throws.
import { supabase } from './supabaseClient'
import { dateInWords, needsYear } from './installerActivation'

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const oneOf = <T extends string>(all: readonly T[], v: unknown): T | undefined => all.find((x) => x === v)

/** «12 de enero», with the year when it is far away. A date (YYYY-MM-DD). */
export function dayText(date: string, now: number = Date.now()): string {
  return dateInWords(date, needsYear(Math.abs(Date.parse(date) - now) / 86_400_000))
}

const STATES = ['in_use', 'leaving', 'free'] as const
const CARS = ['mine', 'unlinked', 'other'] as const
/** car, of one in use: the family's · installed, and nobody connected it yet · one of a family the person is not in. */
export interface MyLicense {
  state: (typeof STATES)[number]
  suspended: boolean
  car: (typeof CARS)[number] | null
  freesOn: string | null
}

export function parseMyLicenses(raw: unknown): MyLicense[] | null {
  const o = record(raw)
  if (o?.licenses !== true || !Array.isArray(o.items)) return null
  const out: MyLicense[] = []
  for (const item of o.items) {
    const r = record(item)
    const state = oneOf(STATES, r?.state)
    if (!r || !state) continue
    const freesOn = typeof r.frees_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.frees_on) ? r.frees_on : null
    out.push({ state, suspended: r.suspended === true, car: oneOf(CARS, r.car) ?? null, freesOn })
  }
  return out
}

async function read(fn: 'my_licenses' | 'my_licenses_on_delete'): Promise<unknown> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase.rpc(fn)
    return error ? null : (data)
  } catch {
    return null
  }
}

export const fetchMyLicenses = async (): Promise<MyLicense[] | null> => parseMyLicenses(await read('my_licenses'))

/** «Libre» · «En uso en {auto}» · «Se libera el {fecha}». Never anything about another account. */
export function licenseText(l: MyLicense, now?: number): string {
  if (l.state === 'free') return 'Libre'
  if (l.state === 'leaving') return l.freesOn ? `Se libera el ${dayText(l.freesOn, now)}` : 'Se está liberando'
  if (l.car === 'mine') return 'En uso en tu Vigo'
  if (l.car === 'unlinked') return 'En uso en un auto que todavía no conectaste'
  return 'En uso en un auto que no es de tu familia'
}

// ---- «Borrar mi cuenta» -----------------------------------------------------------------------------------------------------------------

const FATES = ['family', 'stays', 'ends', 'withdrawn', 'deleted'] as const
/** How many licenses pass to the administrator of the family · stay on their car · were being freed · are suspended on a car · go. */
export type LicenseFates = Record<(typeof FATES)[number], number>

export function parseLicenseFates(raw: unknown): LicenseFates | null {
  const o = record(raw)
  if (o?.licenses !== true) return null
  const n = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0)
  return Object.fromEntries(FATES.map((f) => [f, n(o[f])])) as LicenseFates
}

export const fetchLicenseFates = async (): Promise<LicenseFates | null> => parseLicenseFates(await read('my_licenses_on_delete'))

/** What goes with the account, for the list «Se borra para siempre». */
export function deletedLicenseLines(f: LicenseFates | null): string[] {
  if (!f) return []
  const lines: string[] = []
  if (f.deleted) lines.push(`Licencias libres: ${f.deleted}`)
  if (f.ends) lines.push(`Licencias que se están liberando: ${f.ends}`)
  if (f.withdrawn) lines.push(`Licencias suspendidas en un auto: ${f.withdrawn}`)
  return lines
}

const STOPS = 'las apps de la comunidad dejan de funcionar cuando se termina su último código. Lo de fábrica sigue igual.'

/** What happens in the cars, one sentence for each way. */
export function carLicenseLines(f: LicenseFates | null): string[] {
  if (!f) return []
  const lines: string[] = []
  if (f.family) lines.push(`${f.family === 1 ? 'La licencia del auto pasa' : `Las licencias de ${f.family} autos pasan`} a quien administra la familia, y el auto sigue igual.`)
  if (f.stays) {
    const where = f.stays === 1 ? 'La licencia queda en el auto' : `Las licencias quedan en sus ${f.stays} autos`
    lines.push(`${where}, para la próxima cuenta que lo conecte. Si nadie lo conecta, ${STOPS}`)
  }
  if (f.withdrawn) lines.push(`En el auto con la licencia suspendida, ${STOPS}`)
  return lines
}
