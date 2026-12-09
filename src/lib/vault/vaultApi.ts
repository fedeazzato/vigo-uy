// Supabase access for the vault (migration 0046). Every value sent here is
// already ciphertext, a wrapped key, a salt, a credential id or a label;
// RLS restricts every statement to the caller's own rows and user_id always
// comes from the column default (auth.uid()), never from the client.
import { supabase } from '../supabaseClient'
import { toFriendlyError } from '../errors'
import type {
  VaultCarConfirmRow,
  VaultCarRestoreRow,
  VaultInboxKeyRow,
  VaultInboxRow,
  VaultItemKind,
  VaultItemRow,
  VaultKeyRow,
} from '../../types'

const UNAVAILABLE_MESSAGE = 'La Bóveda no está disponible en este momento.'
export const VAULT_KEY_COLUMNS = 'credential_id, prf_salt, wrapped_dk, label, created_at'
export const VAULT_ITEM_COLUMNS = 'kind, ref, version, iv, ciphertext, updated_at'

export interface VaultSnapshot {
  keys: VaultKeyRow[]
  items: VaultItemRow[]
}

export async function fetchVault(): Promise<VaultSnapshot & { error: string | null }> {
  if (!supabase) return { keys: [], items: [], error: UNAVAILABLE_MESSAGE }
  const [keys, items] = await Promise.all([
    supabase.from('vault_keys').select(VAULT_KEY_COLUMNS).order('created_at', { ascending: true }),
    supabase.from('vault_items').select(VAULT_ITEM_COLUMNS),
  ])
  const error = keys.error ?? items.error
  if (error) return { keys: [], items: [], error: toFriendlyError(error) }
  return {
    keys: keys.data ?? [],
    items: (items.data ?? []) as VaultItemRow[],
    error: null,
  }
}

export interface NewVaultKey {
  credential_id: string
  prf_salt: string
  wrapped_dk: string
  label: string
}

export async function insertVaultKey(row: NewVaultKey): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.from('vault_keys').insert(row)
  return { error: error ? toFriendlyError(error) : null }
}

export async function deleteVaultKey(credentialId: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.from('vault_keys').delete().eq('credential_id', credentialId)
  return { error: error ? toFriendlyError(error) : null }
}

/** The kinds with one item per account: saving one again replaces it. Dashcam keys are only added (addDashcamKey). */
export type SingleItemKind = Exclude<VaultItemKind, 'dashcam_recovery'>

export interface EncryptedVaultItem {
  kind: SingleItemKind
  version: number
  iv: string
  ciphertext: string
}

/**
 * Update-then-insert (kind is not updatable, so a PostgREST upsert, which
 * sets every payload column, would be refused by the column grants).
 */
export async function saveVaultItem(item: EncryptedVaultItem): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { version, iv, ciphertext } = item
  const updated = await supabase
    .from('vault_items')
    .update({ version, iv, ciphertext })
    .eq('kind', item.kind)
    .select('kind')
  if (updated.error) return { error: toFriendlyError(updated.error) }
  if ((updated.data ?? []).length > 0) return { error: null }
  const inserted = await supabase.from('vault_items').insert({ kind: item.kind, version, iv, ciphertext })
  return { error: inserted.error ? toFriendlyError(inserted.error) : null }
}

/** Deletes every item of a kind: the backup passphrase, or everything when the vault is emptied. */
export async function deleteVaultItem(kind: VaultItemKind): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.from('vault_items').delete().eq('kind', kind)
  return { error: error ? toFriendlyError(error) : null }
}

// ── Dashcam keys (migration 0092, specs/vault-keys.md) ────────────────────────
// One row per key, added and deleted one at a time and never rewritten (the
// database refuses it). A row is addressed by its IV, which never changes;
// its `ref` can be filled in after the row was read.

export async function fetchDashcamKeys(): Promise<{ keys: VaultItemRow[]; error: string | null }> {
  if (!supabase) return { keys: [], error: UNAVAILABLE_MESSAGE }
  const { data, error } = await supabase
    .from('vault_items')
    .select(VAULT_ITEM_COLUMNS)
    .eq('kind', 'dashcam_recovery')
  if (error) return { keys: [], error: toFriendlyError(error) }
  return { keys: (data ?? []) as VaultItemRow[], error: null }
}

export const KEY_SAVED_ELSEWHERE_MESSAGE =
  'Esa clave se estaba guardando al mismo tiempo en otra pestaña o dispositivo. Probá de nuevo.'

export async function addDashcamKey(
  item: Omit<EncryptedVaultItem, 'kind'> & { ref: string }
): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { ref, version, iv, ciphertext } = item
  const { error } = await supabase
    .from('vault_items')
    .insert({ kind: 'dashcam_recovery', ref, version, iv, ciphertext })
  if (error?.code === '23505') return { error: KEY_SAVED_ELSEWHERE_MESSAGE }
  return { error: error ? toFriendlyError(error) : null }
}

/** Adds the reference a key saved before 0092 does not have yet. */
export async function setDashcamKeyRef(iv: string, ref: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase
    .from('vault_items')
    .update({ ref })
    .eq('kind', 'dashcam_recovery')
    .eq('iv', iv)
  return { error: error ? toFriendlyError(error) : null }
}

export const KEY_ALREADY_GONE_MESSAGE = 'Esa clave ya no estaba en la Bóveda.'

export async function deleteDashcamKey(iv: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { data, error } = await supabase
    .from('vault_items')
    .delete()
    .eq('kind', 'dashcam_recovery')
    .eq('iv', iv)
    .select('iv')
  if (error) return { error: toFriendlyError(error) }
  return { error: (data ?? []).length > 0 ? null : KEY_ALREADY_GONE_MESSAGE }
}

// ── Inbox (migration 0049, specs/vault-onboarding.md Phase C) ─────────────────
// Only called when VAULT_INBOX_ENABLED (the tables do not exist before 0049).

export interface InboxSnapshot {
  key: VaultInboxKeyRow | null
  rows: VaultInboxRow[]
}

export async function fetchInbox(): Promise<InboxSnapshot & { error: string | null }> {
  if (!supabase) return { key: null, rows: [], error: UNAVAILABLE_MESSAGE }
  const [key, rows] = await Promise.all([
    supabase.from('vault_inbox_keys').select('key_id, public_key, created_at').maybeSingle(),
    supabase
      .from('vault_inbox')
      .select('id, kind, key_id, epk, iv, ciphertext, created_at, car_devices(name)')
      .order('created_at', { ascending: false }),
  ])
  const error = key.error ?? rows.error
  if (error) return { key: null, rows: [], error: toFriendlyError(error) }
  return { key: key.data ?? null, rows: rows.data ?? [], error: null }
}

const INBOX_FALLBACK =
  'Mientras tanto podés guardarla igual: en la tarjeta «Claves de privacidad» de esta página, escribí las 24 palabras (en el auto: Dashcam › Ajustes › Clave de privacidad › «Ver las palabras»).'

/** Shown when the server refuses the inbox key (42501): not the user's session, so "cerrá sesión" would not help. */
export const INBOX_KEY_REFUSED_MESSAGE =
  'El servidor de WikiVigo rechazó el permiso para que el auto envíe la clave. No es tu cuenta ni tu auto: falta un ajuste del lado de WikiVigo y cerrar sesión no lo arregla. Avisanos y probá de nuevo en unos días. ' +
  INBOX_FALLBACK

/** Shown when the inbox tables are not on the server yet (migration 0049 not applied). */
export const INBOX_NOT_AVAILABLE_MESSAGE =
  'Recibir la clave desde el auto todavía no está habilitado en el servidor de WikiVigo. ' + INBOX_FALLBACK

/**
 * Errors of «Permitir que el auto envíe la clave». The generic 42501 text
 * ("No tenés permiso… cerrá sesión") misled the owner on 2026-11-26: the
 * cause was server-side (0086), nothing the user could fix.
 */
export function inboxKeyErrorMessage(error: unknown): string {
  const code = typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined
  if (code === '42501') return INBOX_KEY_REFUSED_MESSAGE
  if (code === '42P01' || code === 'PGRST205') return INBOX_NOT_AVAILABLE_MESSAGE
  return toFriendlyError(error)
}

/** Publishes the inbox public key (replacing an older one) and returns its new key_id. */
export async function publishInboxKey(publicKey: string): Promise<{ keyId: string | null; error: string | null }> {
  if (!supabase) return { keyId: null, error: UNAVAILABLE_MESSAGE }
  const removed = await supabase.from('vault_inbox_keys').delete().not('key_id', 'is', null)
  if (removed.error) return { keyId: null, error: inboxKeyErrorMessage(removed.error) }
  const { data, error } = await supabase.from('vault_inbox_keys').insert({ public_key: publicKey }).select('key_id').single()
  if (error) return { keyId: null, error: inboxKeyErrorMessage(error) }
  return { keyId: data.key_id, error: null }
}

/**
 * Withdraws the published inbox public key: from then on the car is told «no inbox» (0049: `car_vault_inbox_key` and
 * `car_vault_inbox_put`) and sends nothing. Nothing published is not an error, and neither are tables the server does not
 * have yet (nothing could have been published). Waiting sendings and saved keys are not touched
 * (`specs/vault-withdraw-inbox.md`).
 */
export async function deleteInboxKey(): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.from('vault_inbox_keys').delete().not('key_id', 'is', null)
  if (error?.code === '42P01' || error?.code === 'PGRST205') return { error: null }
  return { error: error ? toFriendlyError(error) : null }
}

export async function deleteInboxRow(id: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.from('vault_inbox').delete().eq('id', id)
  return { error: error ? toFriendlyError(error) : null }
}

// ── Confirming the inbox key for a car screen (migration 0093, specs/vault-find-key.md) ───────────────────────────────

export const CONFIRM_NOT_AVAILABLE_MESSAGE =
  'Confirmar desde el auto todavía no está habilitado en el servidor de WikiVigo. Avisanos y probá de nuevo en unos días.'

/** The screens waiting for the owner now. An answered, rejected or expired request is not listed. */
export async function fetchCarConfirms(
  now: Date = new Date()
): Promise<{ requests: VaultCarConfirmRow[]; error: string | null }> {
  if (!supabase) return { requests: [], error: UNAVAILABLE_MESSAGE }
  const { data, error } = await supabase
    .from('vault_inbox_confirms')
    .select('id, car_tag, created_at, expires_at, car_devices(name)')
    .eq('state', 'pending')
    .gt('expires_at', now.toISOString())
    .order('created_at', { ascending: false })
  // The table is not there before 0093 is applied.
  if (error?.code === '42P01' || error?.code === 'PGRST205')
    return { requests: [], error: CONFIRM_NOT_AVAILABLE_MESSAGE }
  if (error) return { requests: [], error: toFriendlyError(error) }
  return { requests: data ?? [], error: null }
}

export async function answerCarConfirm(
  requestId: string,
  keyId: string,
  tag: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.rpc('answer_car_vault_confirm', {
    p_request_id: requestId,
    p_key_id: keyId,
    p_tag: tag,
  })
  return { error: error ? toFriendlyError(error) : null }
}

export async function rejectCarConfirm(requestId: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.rpc('reject_car_vault_confirm', { p_request_id: requestId })
  return { error: error ? toFriendlyError(error) : null }
}

// ── Bringing the saved keys back to a car screen (migration 0098, specs/vault-restore.md R3) ──────────────────────────

export const RESTORE_NOT_AVAILABLE_MESSAGE =
  'Traer la clave al auto todavía no está habilitado en el servidor de WikiVigo. Avisanos y probá de nuevo en unos días.'

function restoreMissing(error: { code?: string } | null): boolean {
  // The table or the functions are not there before 0098 is applied.
  return error?.code === '42P01' || error?.code === 'PGRST205' || error?.code === '42883' || error?.code === 'PGRST202'
}

/** The screens asking for the key now. An answered, rejected, cancelled or expired request is not listed. */
export async function fetchCarRestores(
  now: Date = new Date()
): Promise<{ requests: VaultCarRestoreRow[]; error: string | null }> {
  if (!supabase) return { requests: [], error: UNAVAILABLE_MESSAGE }
  const { data, error } = await supabase
    .from('vault_restore_requests')
    .select('id, car_epk, tag, created_at, expires_at, car_devices(name)')
    .eq('state', 'pending')
    .gt('expires_at', now.toISOString())
    .order('created_at', { ascending: false })
  if (restoreMissing(error)) return { requests: [], error: RESTORE_NOT_AVAILABLE_MESSAGE }
  if (error) return { requests: [], error: toFriendlyError(error) }
  return { requests: data ?? [], error: null }
}

/** Stores the sealed keys for the screen to fetch (only the account that connected the screen may; one answer per request). */
export async function answerCarRestore(
  requestId: string,
  epk: string,
  iv: string,
  ciphertext: string
): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.rpc('answer_car_vault_restore', {
    p_request_id: requestId,
    p_epk: epk,
    p_iv: iv,
    p_ciphertext: ciphertext,
  })
  if (restoreMissing(error)) return { error: RESTORE_NOT_AVAILABLE_MESSAGE }
  return { error: error ? toFriendlyError(error) : null }
}

export async function rejectCarRestore(requestId: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE_MESSAGE }
  const { error } = await supabase.rpc('reject_car_vault_restore', { p_request_id: requestId })
  if (restoreMissing(error)) return { error: RESTORE_NOT_AVAILABLE_MESSAGE }
  return { error: error ? toFriendlyError(error) : null }
}
