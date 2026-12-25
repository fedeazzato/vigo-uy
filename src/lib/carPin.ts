// «Confirmá con tu teléfono» (specs/car-pin-confirm.md, issue #272, migration 0150): the car asks to choose a new PIN and shows a QR code; a
// person with control of the car answers here. The site never sees a PIN. Nothing throws.
import { supabase } from './supabaseClient'
import { trackBusy } from './pwaUpdate'

/** The path is in the car's QR code (`?c=`): never change it. */
export const PIN_PATH = '/mi-vigo/pin'

/** open: to be answered · not_yours: this account may not answer (and is told nothing about the car) · gone: ended, answered or replaced ·
 * error: it could not be read, also while the migration is not applied. */
export type PinRequest =
  | { state: 'open'; name: string; facts: string | null }
  | { state: 'not_yours' }
  | { state: 'gone' }
  | { state: 'error' }

const record = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null
const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)

export function parsePinRequest(raw: unknown): PinRequest {
  const o = record(raw)
  if (o?.state === 'not_yours' || o?.state === 'gone') return { state: o.state }
  const name = text(o?.name)
  if (o?.state !== 'open' || !name) return { state: 'error' }
  // what the screen says of its car: it tells two cars with the same name apart
  return { state: 'open', name, facts: [text(o.model), text(o.color)].filter(Boolean).join(' · ') || null }
}

export async function fetchPinRequest(code: string): Promise<PinRequest> {
  if (!supabase) return { state: 'error' }
  try {
    const { data, error } = await supabase.rpc('my_pin_request', { p_code: code })
    return error ? { state: 'error' } : parsePinRequest(data)
  } catch {
    return { state: 'error' }
  }
}

/** «Aceptar» or «No fui yo». `error`: nothing was saved, or nobody knows whether it was: it may be tried again. */
export async function answerPinRequest(code: string, accept: boolean): Promise<'ok' | 'gone' | 'not_yours' | 'error'> {
  if (!supabase) return 'error'
  const client = supabase
  try {
    const { data, error } = await trackBusy(Promise.resolve(client.rpc('answer_pin_request', { p_code: code, p_accept: accept })))
    if (error) return 'error'
    const o = record(data)
    if (o?.ok === true) return 'ok'
    return o?.error === 'gone' || o?.error === 'not_yours' ? o.error : 'error'
  } catch {
    return 'error'
  }
}
