// What the Mi Vigo hub (/mi-vigo, specs/my-vigo-ia.md W3a) shows besides the car: the «Para hacer» list and the one-line state of
// each area. The hub is read-only and cheap, so it reads COUNTS (one head request each, no rows) and works out the wording here,
// as pure functions the tests check. Everything that comes from a table can be missing (before its migration, no session):
// a missing answer is «unknown» and the item simply does not show.
import { supabase } from './supabaseClient'
import type { CarRole } from './carRole'
import type { ReminderState } from './serviceReminder'

export const VAULT_PATH = '/mi-vigo/boveda'
export const DRAFTS_PATH = '/mi-vigo/borradores'
export const CONTROLS_PATH = '/mi-vigo/controles'
export const DATA_PATH = '/mi-vigo/datos'
export const SCREEN_PATH = '/mi-vigo/pantalla'
export const FAMILY_PATH = '/mi-vigo/familia'
export const ACCOUNT_PATH = '/mi-vigo/cuenta'

// Default display names assigned by handle_new_user (migration 0018) look like «Miembro 1234».
const PLACEHOLDER_NAME = /^Miembro \d{4}$/
export function isPlaceholderName(displayName: string | null | undefined): boolean {
  return displayName != null && PLACEHOLDER_NAME.test(displayName)
}

type CountResult = PromiseLike<{ count: number | null; error: unknown }>

async function count(run: () => CountResult): Promise<number | null> {
  if (!supabase) return null
  try {
    const { count: n, error } = await run()
    return error || n == null ? null : n
  } catch {
    return null
  }
}

/** Trips and charges that the car shared and that wait for the owner's review; null when unknown. */
export async function fetchPendingDraftCount(): Promise<number | null> {
  const [trips, charges] = await Promise.all([
    count(() => supabase!.from('car_trip_drafts').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
    count(() => supabase!.from('car_charge_drafts').select('id', { count: 'exact', head: true }).eq('status', 'pending')),
  ])
  if (trips == null && charges == null) return null
  return (trips ?? 0) + (charges ?? 0)
}

/** How many people share the caller's vehicle (RLS returns exactly its member rows); null when unknown. Only the number. */
export async function fetchMemberCount(): Promise<number | null> {
  return count(() => supabase!.from('vehicle_members').select('user_id', { count: 'exact', head: true }))
}

/**
 * How many passkeys unlock the account's vault (0 = not activated); null when unknown. Only the number: no column of the
 * vault is read (the ciphertext, the salts and the wrapped keys stay on the Bóveda page).
 */
export async function fetchVaultKeyCount(): Promise<number | null> {
  return count(() => supabase!.from('vault_keys').select('credential_id', { count: 'exact', head: true }))
}

export interface HubTodoItem {
  id: string
  text: string
  /** The route where it is done. */
  to: string
}

export interface HubTodoInput {
  drafts: number | null
  /** Service state of the car's next service; null when the car has no odometer or the entries are unknown. */
  service: ReminderState | null
  vaultKeys: number | null
  /** The signed-in profile still carries the name assigned at sign-up. */
  placeholderName: boolean
  /** «Empezar con tu Vigo» is on the hub: its steps 1 and 5 already say «choose a name» and «save the key», so those two items go. */
  setupShown?: boolean
}

export function draftsText(count: number): string {
  return count === 1 ? 'Hay 1 borrador del auto esperando tu revisión.' : `Hay ${count} borradores del auto esperando tu revisión.`
}

/** The to-do list: only what the data supports, most useful first. Missing data adds nothing. */
export function buildTodo({ drafts, service, vaultKeys, placeholderName, setupShown = false }: HubTodoInput): HubTodoItem[] {
  const items: HubTodoItem[] = []
  if (drafts != null && drafts > 0) items.push({ id: 'drafts', text: draftsText(drafts), to: DRAFTS_PATH })
  if (service === 'due') items.push({ id: 'service', text: 'Te toca el próximo service.', to: DATA_PATH })
  else if (service === 'soon') items.push({ id: 'service', text: 'Se acerca el próximo service.', to: DATA_PATH })
  if (placeholderName && !setupShown)
    items.push({ id: 'name', text: 'Elegí cómo querés aparecer en la comunidad.', to: ACCOUNT_PATH })
  if (vaultKeys === 0 && !setupShown) items.push({ id: 'vault', text: 'Activá la Bóveda para guardar tu clave de privacidad.', to: VAULT_PATH })
  else if (vaultKeys === 1)
    items.push({ id: 'vault-one', text: 'Tenés una sola llave en la Bóveda: sumá otra por si perdés este aparato.', to: VAULT_PATH })
  return items
}

// ----------------------------------------------------------------------------------------------- one-line states

export interface ControlsStateInput {
  hasCar: boolean | null
  role: CarRole | null
  remoteOn: boolean | null
}

export function controlsState({ hasCar, role, remoteOn }: ControlsStateInput): string {
  if (hasCar === false) return 'Primero conectá la pantalla de tu auto'
  if (role === 'view') return 'Solo podés mirar el estado y los avisos'
  if (remoteOn === true) return 'Comandos remotos activados'
  if (remoteOn === false) return 'Comandos remotos apagados en el auto'
  return 'Ventanas, límite de carga, invitado y ubicación'
}

export function screenState(hasCar: boolean | null, software: string | null): string {
  if (hasCar === false) return 'Sin pantalla conectada'
  return software ?? 'Pantalla, mejoras y service'
}

const FAMILY_ROLE_WORDS: Record<CarRole, string> = {
  owner: 'administrás la familia',
  control: 'con control',
  view: 'solo ver',
}

/** «2 integrantes · vos: administrás la familia»; without the count (not read yet, or the read failed) only what the role allows. */
export function familyState(role: CarRole | null, members: number | null = null): string {
  if (members != null && members > 0 && role) {
    return `${members} ${members === 1 ? 'integrante' : 'integrantes'} · vos: ${FAMILY_ROLE_WORDS[role]}`
  }
  switch (role) {
    case 'owner':
      return 'Vos administrás la familia'
    case 'control':
      return 'Podés ver y controlar el auto'
    case 'view':
      return 'Solo podés ver el auto'
    default:
      return 'Integrantes, permisos e invitaciones'
  }
}

export function vaultState(keys: number | null): string {
  if (keys == null) return 'Claves de privacidad y de respaldo'
  if (keys === 0) return 'Sin activar'
  return keys === 1 ? 'Activada · 1 llave' : `Activada · ${keys} llaves`
}

export function accountState(displayName: string | null | undefined, city: string | null | undefined): string {
  const parts = [displayName, city].filter((p): p is string => Boolean(p))
  return parts.length > 0 ? parts.join(' · ') : 'Perfil, entrar sin código y sesión'
}
