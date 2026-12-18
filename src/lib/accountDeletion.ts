// «Borrar mi cuenta» (issue #216, specs/account-deletion.md): the counts the page shows (account_deletion_summary, migration 0130) and
// the call to the Edge Function `account-delete`. Before 0130 is applied or the function is deployed the page says the deletion is
// not available yet; the export (#215) works regardless.
import { supabase } from './supabaseClient'

/** The word the person types to confirm; the function asks for the same one (supabase/functions/_shared/accountDelete.ts). */
export const CONFIRM_WORD = 'BORRAR'

export interface DeletionSummary {
  entries: Record<string, number>
  vault: { keys: number; items: number }
  family: { others: number; admin: boolean }
  /** Only when the person is alone in the family: the family and the car's data go with the account. */
  car: { screens: number; trips: number; charges: number; other: number } | null
  blocked: 'admin_with_members' | null
}

export type SummaryResult = { state: 'ready'; summary: DeletionSummary } | { state: 'not_ready' } | { state: 'error' }

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

export function parseSummary(data: unknown): DeletionSummary | null {
  if (typeof data !== 'object' || data === null) return null
  const d = data as Record<string, unknown>
  const obj = (v: unknown) => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null)
  const entries = obj(d.entries)
  const family = obj(d.family)
  if (!entries || !family) return null
  const car = obj(d.car)
  return {
    entries: Object.fromEntries(Object.entries(entries).map(([k, v]) => [k, count(v)])),
    vault: { keys: 0, items: 0 },
    family: { others: count(family.others), admin: family.admin === true },
    car: car ? { screens: count(car.screens), trips: count(car.trips), charges: count(car.charges), other: count(car.other) } : null,
    blocked: d.blocked === 'admin_with_members' ? 'admin_with_members' : null,
  }
}

// PGRST202 / 42883: the function does not exist yet (0130 not applied).
const MISSING_FUNCTION = new Set(['PGRST202', '42883'])

export async function fetchDeletionSummary(): Promise<SummaryResult> {
  const client = supabase
  if (!client) return { state: 'not_ready' }
  // The Bóveda is counted here, through RLS (own rows; head requests, nothing of it is read): no database function may name a
  // vault table beyond the lead's list (src/vaultAccess.test.ts).
  const vaultCount = async (table: 'vault_keys' | 'vault_items') => {
    const { count: n, error } = await client.from(table).select('user_id', { count: 'exact', head: true })
    return error ? null : (n ?? 0)
  }
  const [answer, keys, items] = await Promise.all([client.rpc('account_deletion_summary'), vaultCount('vault_keys'), vaultCount('vault_items')])
  const { data, error } = answer
  if (error) return MISSING_FUNCTION.has((error as { code?: string }).code ?? '') ? { state: 'not_ready' } : { state: 'error' }
  const summary = parseSummary(data)
  if (!summary || keys === null || items === null) return { state: 'error' }
  return { state: 'ready', summary: { ...summary, vault: { keys, items } } }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const ENTRY_LABELS: [string, string][] = [
  ['service_entries', 'Services'],
  ['trip_logs', 'Viajes'],
  ['part_purchases', 'Repuestos y accesorios'],
  ['insurance_quotes', 'Cotizaciones de seguro'],
  ['charging_stations', 'Cargadores que agregaste'],
  ['station_reports', 'Avisos sobre cargadores'],
  ['content_comments', 'Comentarios'],
  ['content_reactions', 'Reacciones'],
  ['route_plans', 'Rutas guardadas'],
]

/** What goes, one line per kind with its count (kinds with nothing are left out; the profile is always there). */
export function deletionLines(s: DeletionSummary): string[] {
  const lines = ['Tu perfil: tu nombre, tu ciudad y tu e-mail']
  for (const [key, label] of ENTRY_LABELS) if (s.entries[key]) lines.push(`${label}: ${s.entries[key]}`)
  if (s.vault.keys || s.vault.items) {
    lines.push(
      `Tu Bóveda: ${plural(s.vault.keys, 'Llave de la Bóveda', 'Llaves de la Bóveda')} y ${plural(s.vault.items, 'clave guardada', 'claves guardadas')}`
    )
  }
  if (s.car) {
    const parts = [plural(s.car.trips, 'viaje', 'viajes'), plural(s.car.charges, 'carga', 'cargas')]
    lines.push(`Lo que mandó tu Vigo: ${parts.join(' y ')}${s.car.other ? `, y ${s.car.other} datos más` : ''}`)
    if (s.car.screens) lines.push(`Se desconecta${s.car.screens === 1 ? ' la pantalla' : `n las ${s.car.screens} pantallas`} del auto`)
  }
  return lines
}

export type DeleteResult = { ok: true } | { ok: false; error: 'admin_with_members' | 'not_ready' | 'failed' }

export async function deleteMyAccount(): Promise<DeleteResult> {
  if (!supabase) return { ok: false, error: 'not_ready' }
  try {
    const result = await supabase.functions.invoke('account-delete', { method: 'POST', body: { v: 1, confirm: CONFIRM_WORD } })
    if (!result.error) return (result.data as { ok?: unknown } | null)?.ok === true ? { ok: true } : { ok: false, error: 'failed' }
    // A refusal arrives as an error whose `context` is the Response.
    const context = (result.error as { context?: unknown }).context
    if (context instanceof Response) {
      if (context.status === 404) return { ok: false, error: 'not_ready' } // the function is not deployed yet
      const body = (await context.json().catch(() => null)) as { error?: unknown } | null
      if (body?.error === 'admin_with_members') return { ok: false, error: 'admin_with_members' }
    }
    return { ok: false, error: 'failed' }
  } catch {
    return { ok: false, error: 'failed' }
  }
}
