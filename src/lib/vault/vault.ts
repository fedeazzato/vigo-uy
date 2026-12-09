// Vault flows (specs/secret-vault.md): enroll a passkey, save, reveal, remove.
// Each flow that needs the data key runs its own passkey assertion; the key
// is never cached. Results use the repo's `{ error: string | null }` shape
// with Spanish messages.
import {
  VaultCryptoError,
  decryptItem,
  deriveKek,
  encryptItem,
  generateDataKey,
  randomPrfSalt,
  unwrapDataKey,
  wrapDataKey,
  type VaultPlaintext,
  type VaultSource,
} from './envelope'
import {
  VaultAuthError,
  createVaultCredential,
  evaluatePrf,
  signalUnknownVaultCredential,
  vaultAuthErrorMessage,
} from './webauthn'
import {
  addDashcamKey,
  answerCarConfirm,
  answerCarRestore as sendCarRestoreAnswer,
  deleteInboxKey,
  deleteInboxRow,
  deleteVaultItem,
  deleteVaultKey,
  fetchDashcamKeys,
  insertVaultKey,
  publishInboxKey,
  saveVaultItem,
  setDashcamKeyRef,
  type SingleItemKind,
} from './vaultApi'
import { decryptInbox, generateInboxKeyPair, packInboxPrivate, unpackInboxPrivate } from './inbox'
import { confirmAnswerTag, publicKeyFromPrivate } from './carConfirm'
import {
  RestoreError,
  orderRestoreKeys,
  restoreErrorMessage,
  restoreTagMatches,
  sealRestoreAnswer,
  type JustSavedKeyWords,
  type SavedKeyWords,
} from './restore'
import { RecoveryCodeError, canonicalRecoveryCode, dashcamKeyRef, recoveryErrorMessage } from './recoveryCode'
import { base64ToBytes, bytesToBase64 } from './encoding'
import { VAULT_KEY } from '../credentials'
import type { VaultCarRestoreRow, VaultInboxKeyRow, VaultInboxRow, VaultItemRow, VaultKeyRow } from '../../types'

export const MAX_LABEL_LENGTH = 40

const NEEDS_KEY_MESSAGE = `Primero activá la Bóveda con una ${VAULT_KEY.nameInSentence}.`

export interface VaultUser {
  /** Supabase user id (the WebAuthn user handle and part of every AAD). */
  id: string
  /** Shown only in the owner's passkey manager (the account e-mail). */
  name: string
}

export function vaultErrorMessage(error: unknown): string {
  if (error instanceof VaultAuthError) return vaultAuthErrorMessage(error.code)
  if (error instanceof VaultCryptoError) {
    switch (error.code) {
      case 'unwrap_failed':
        return 'Esa llave no pudo abrir la Bóveda. Probá con otra de tus llaves.'
      case 'decrypt_failed':
        return 'Lo guardado no se pudo descifrar: está dañado o fue modificado. Volvé a guardarlo.'
      case 'too_large':
        return 'Es demasiado largo para guardarlo en la Bóveda.'
      case 'bad_format':
        return 'Lo guardado tiene un formato que esta versión de WikiVigo no entiende. Actualizá la página.'
    }
  }
  return 'Algo falló de nuestro lado. Revisá tu conexión y probá de nuevo.'
}

/** A default name for the passkey list, from the platform only. */
export function guessDeviceLabel(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent
): string {
  if (/iPhone/.test(userAgent)) return 'iPhone'
  if (/iPad/.test(userAgent)) return 'iPad'
  if (/Android/.test(userAgent)) return 'Teléfono Android'
  if (/CrOS/.test(userAgent)) return 'Chromebook'
  if (/Macintosh|Mac OS X/.test(userAgent)) return 'Mac'
  if (/Windows/.test(userAgent)) return 'Windows'
  if (/Linux/.test(userAgent)) return 'Linux'
  return 'Este dispositivo'
}

export function cleanLabel(label: string): string {
  const cleaned = label
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, MAX_LABEL_LENGTH)
    .trim()
  return cleaned || guessDeviceLabel()
}

/** One passkey assertion → the data key (non-extractable unless re-wrapping). */
async function unlockDataKey(user: VaultUser, keys: VaultKeyRow[], extractable: boolean): Promise<CryptoKey> {
  const { credentialId, prfOutput } = await evaluatePrf(
    keys.map((k) => ({ credentialId: k.credential_id, prfSalt: base64ToBytes(k.prf_salt) }))
  )
  const row = keys.find((k) => k.credential_id === credentialId)
  if (!row) throw new VaultAuthError('unknown_credential')
  try {
    const kek = await deriveKek(prfOutput, user.id, credentialId)
    return await unwrapDataKey(row.wrapped_dk, kek, user.id, credentialId, extractable)
  } finally {
    new Uint8Array(prfOutput).fill(0)
  }
}

/**
 * Enrolls a passkey. With no passkey yet, a new data key is created; otherwise
 * an existing passkey unlocks the data key first (so a failed unlock creates
 * nothing), then the new passkey wraps the same key.
 */
export async function enrolPasskey(
  user: VaultUser,
  label: string,
  keys: VaultKeyRow[]
): Promise<{ error: string | null }> {
  let createdId: string | null = null
  try {
    const dataKey = keys.length === 0 ? await generateDataKey() : await unlockDataKey(user, keys, true)
    const salt = randomPrfSalt()
    const { credentialId, prfOutput } = await createVaultCredential({
      userId: user.id,
      userName: user.name,
      prfSalt: salt,
      excludeCredentialIds: keys.map((k) => k.credential_id),
    })
    createdId = credentialId
    let wrapped: string
    try {
      const kek = await deriveKek(prfOutput, user.id, credentialId)
      wrapped = await wrapDataKey(dataKey, kek, user.id, credentialId)
      // Prove the new wrap opens before storing it.
      await unwrapDataKey(wrapped, kek, user.id, credentialId)
    } finally {
      new Uint8Array(prfOutput).fill(0)
    }
    const result = await insertVaultKey({
      credential_id: credentialId,
      prf_salt: bytesToBase64(salt),
      wrapped_dk: wrapped,
      label: cleanLabel(label),
    })
    if (result.error) {
      await signalUnknownVaultCredential(credentialId)
      return result
    }
    return { error: null }
  } catch (error) {
    if (createdId) await signalUnknownVaultCredential(createdId)
    return { error: vaultErrorMessage(error) }
  }
}

/** For the kinds with one item per account. Dashcam keys go through saveDashcamKey, which never replaces one. */
export async function saveSecret(
  user: VaultUser,
  keys: VaultKeyRow[],
  kind: SingleItemKind,
  value: string,
  source: VaultSource,
  now: Date = new Date()
): Promise<{ error: string | null }> {
  if (keys.length === 0) return { error: NEEDS_KEY_MESSAGE }
  try {
    const dataKey = await unlockDataKey(user, keys, false)
    const encrypted = await encryptItem(dataKey, user.id, kind, {
      v: 1,
      value,
      source,
      savedAt: now.toISOString(),
    })
    return await saveVaultItem({ kind, ...encrypted })
  } catch (error) {
    return { error: vaultErrorMessage(error) }
  }
}

export async function revealSecret(
  user: VaultUser,
  keys: VaultKeyRow[],
  item: VaultItemRow
): Promise<{ plaintext: VaultPlaintext | null; error: string | null }> {
  if (keys.length === 0) return { plaintext: null, error: 'No hay ninguna llave que pueda abrir la Bóveda.' }
  try {
    const dataKey = await unlockDataKey(user, keys, false)
    const plaintext = await decryptItem(dataKey, user.id, item.kind, item)
    if (item.kind === 'dashcam_recovery' && item.ref === '') await fillKeyRef(item, plaintext.value)
    return { plaintext, error: null }
  } catch (error) {
    return { plaintext: null, error: vaultErrorMessage(error) }
  }
}

// ── Dashcam keys (specs/vault-keys.md) ───────────────────────────────────────
// The vault keeps every key: saving adds a row or finds that the key is there
// already. Nothing is replaced (the database refuses it, 0092).

export interface DashcamKeyResult {
  error: string | null
  /** The key was in the vault already: nothing was added. */
  alreadySaved: boolean
  /** The vault holds other keys too; they were kept. */
  hasOthers: boolean
}

export const UNOPENABLE_KEY_MESSAGE =
  'Esa clave figura en la Bóveda, pero lo guardado no se puede abrir. Borrala y volvé a guardarla.'

function keyFailure(error: string): DashcamKeyResult {
  return { error, alreadySaved: false, hasOthers: false }
}

/** Best effort: the reference only helps to recognize the key later, so a failure here changes nothing else. */
async function fillKeyRef(item: VaultItemRow, words: string): Promise<void> {
  try {
    await setDashcamKeyRef(item.iv, await dashcamKeyRef(await canonicalRecoveryCode(words)))
  } catch {
    // Not a recovery code (nothing this page ever stored): it keeps no reference.
  }
}

/** The words of a saved key, or null when this data key cannot open it. */
async function openKey(dataKey: CryptoKey, userId: string, item: VaultItemRow): Promise<string | null> {
  try {
    const { value } = await decryptItem(dataKey, userId, 'dashcam_recovery', item)
    return await canonicalRecoveryCode(value).catch(() => value)
  } catch {
    return null
  }
}

/**
 * Adds a key unless it is saved already. A key counts as saved only after its
 * stored copy was opened and compared, never because of its reference alone
 * (the caller may then discard the only other copy).
 */
async function addKey(
  dataKey: CryptoKey,
  user: VaultUser,
  canonical: string,
  source: VaultSource,
  now: Date
): Promise<DashcamKeyResult> {
  // Read after the passkey prompt: another tab or device may have saved meanwhile.
  const saved = await fetchDashcamKeys()
  if (saved.error) return keyFailure(saved.error)
  const ref = await dashcamKeyRef(canonical)
  let found = false
  for (const item of saved.keys) {
    // A key with another reference is another key: no need to open it.
    if (item.ref !== '' && item.ref !== ref) continue
    const words = await openKey(dataKey, user.id, item)
    if (words !== null && item.ref === '') await fillKeyRef(item, words)
    if (words === canonical) found = true
    // The reference is taken by something that is not this key, so it cannot be added next to it.
    else if (item.ref === ref) return keyFailure(UNOPENABLE_KEY_MESSAGE)
  }
  if (found) return { error: null, alreadySaved: true, hasOthers: saved.keys.length > 1 }

  const encrypted = await encryptItem(dataKey, user.id, 'dashcam_recovery', {
    v: 1,
    value: canonical,
    source,
    savedAt: now.toISOString(),
  })
  const added = await addDashcamKey({ ref, ...encrypted })
  if (added.error) return keyFailure(added.error)
  return { error: null, alreadySaved: false, hasOthers: saved.keys.length > 0 }
}

/** Saves the 24 words (typed, in any layout) as one more key. One passkey prompt. */
export async function saveDashcamKey(
  user: VaultUser,
  keys: VaultKeyRow[],
  words: string,
  source: VaultSource,
  now: Date = new Date()
): Promise<DashcamKeyResult> {
  if (keys.length === 0) return keyFailure(NEEDS_KEY_MESSAGE)
  try {
    const canonical = await canonicalRecoveryCode(words)
    const dataKey = await unlockDataKey(user, keys, false)
    return await addKey(dataKey, user, canonical, source, now)
  } catch (error) {
    if (error instanceof RecoveryCodeError) return keyFailure(recoveryErrorMessage(error))
    return keyFailure(vaultErrorMessage(error))
  }
}

/**
 * Removes a passkey (its wrap). Removing the LAST one also deletes the items:
 * without any wrap nobody can open them again.
 */
export async function removePasskey(
  key: VaultKeyRow,
  keys: VaultKeyRow[],
  items: VaultItemRow[]
): Promise<{ error: string | null }> {
  const isLast = keys.length === 1 && keys[0].credential_id === key.credential_id
  if (isLast) {
    const wiped = await deleteStoredItems(items)
    if (wiped.error) return wiped
  }
  const result = await deleteVaultKey(key.credential_id)
  if (!result.error) await signalUnknownVaultCredential(key.credential_id)
  return result
}

/**
 * Deletes everything the vault holds (the last passkey went, or the owner is emptying an orphaned vault). The inbox public key
 * is withdrawn FIRST: its private half is one of these items, and a key left published with nothing able to open it would
 * have the car send keys nobody can read (#39). If the withdrawal fails nothing else is deleted. Publishing a new one again
 * stays the owner's step («Permitir que el auto envíe la clave»).
 */
export async function deleteStoredItems(items: VaultItemRow[]): Promise<{ error: string | null }> {
  const withdrawn = await deleteInboxKey()
  if (withdrawn.error) return withdrawn
  for (const kind of new Set(items.map((i) => i.kind))) {
    const result = await deleteVaultItem(kind)
    if (result.error) return result
  }
  return { error: null }
}

// ── Inbox (specs/vault-onboarding.md Phase C) ────────────────────────────────

/**
 * Lets the linked car send the dashcam words: a new inbox key pair, its
 * private half stored as a vault item (encrypted with the data key), its
 * public half published. One passkey prompt. Re-running rotates the key
 * (anything the car sent to the old one can no longer be opened).
 */
export async function enableInbox(
  user: VaultUser,
  keys: VaultKeyRow[],
  now: Date = new Date()
): Promise<{ error: string | null }> {
  if (keys.length === 0) return { error: NEEDS_KEY_MESSAGE }
  try {
    const dataKey = await unlockDataKey(user, keys, false)
    const pair = await generateInboxKeyPair()
    const published = await publishInboxKey(pair.publicKey)
    if (published.error || !published.keyId)
      return { error: published.error ?? 'No se pudo activar el envío desde el auto.' }
    const encrypted = await encryptItem(dataKey, user.id, 'vault_inbox_private_key', {
      v: 1,
      value: packInboxPrivate(published.keyId, pair.privateKey),
      source: 'generated',
      savedAt: now.toISOString(),
    })
    const saved = await saveVaultItem({ kind: 'vault_inbox_private_key', ...encrypted })
    if (saved.error) {
      // A published key without its private half would swallow what the car sends.
      await deleteInboxKey()
      return saved
    }
    return { error: null }
  } catch (error) {
    return { error: vaultErrorMessage(error) }
  }
}

/**
 * Moves what the car sent into the vault: decrypts the inbox row with the
 * private key item, checks the words, adds the key unless it is saved already
 * and deletes the row, with any other waiting row of the same key (cars send
 * nothing that identifies a key, so sending it again waits again). One passkey
 * prompt. A row whose key could not be saved stays.
 */
export async function importInbox(
  user: VaultUser,
  keys: VaultKeyRow[],
  privateItem: VaultItemRow,
  row: VaultInboxRow,
  waiting: VaultInboxRow[] = [],
  now: Date = new Date()
): Promise<DashcamKeyResult> {
  if (keys.length === 0) return keyFailure('No hay ninguna llave que pueda abrir la Bóveda.')
  if (row.kind !== 'dashcam_recovery') return keyFailure('Envío desconocido.')
  try {
    const dataKey = await unlockDataKey(user, keys, false)
    const stored = await decryptItem(dataKey, user.id, 'vault_inbox_private_key', privateItem)
    const priv = unpackInboxPrivate(stored.value)
    if (!priv || priv.keyId !== row.key_id.toLowerCase()) {
      return keyFailure('Este envío se cifró con una llave anterior. Pedile al auto que lo envíe de nuevo.')
    }
    const open = async (r: VaultInboxRow) =>
      canonicalRecoveryCode(await decryptInbox(priv.pkcs8, user.id, 'dashcam_recovery', r.key_id, r))
    const canonical = await open(row)
    const result = await addKey(dataKey, user, canonical, 'car', now)
    if (result.error) return result
    const removed = await deleteInboxRow(row.id)
    if (removed.error) return { ...result, error: removed.error }
    for (const other of waiting) {
      if (other.id === row.id || other.key_id.toLowerCase() !== priv.keyId) continue
      // Only a sending that opens to the key just saved goes; anything else waits for the owner.
      const same = await open(other).then(
        (words) => words === canonical,
        () => false
      )
      if (same) await deleteInboxRow(other.id)
    }
    return result
  } catch (error) {
    if (error instanceof RecoveryCodeError) return keyFailure(recoveryErrorMessage(error))
    return keyFailure(vaultErrorMessage(error))
  }
}

// ── Confirming the inbox key for a car screen (specs/vault-find-key.md R3) ──

export const INBOX_KEY_OLD_MESSAGE =
  'El permiso para que el auto envíe la clave quedó a medias. En la Bóveda, tocá «Renovar el permiso» y pedí otro código en el auto.'
export const INBOX_KEY_MISMATCH_MESSAGE =
  'El permiso publicado en tu cuenta no es el de tu Bóveda, así que no se confirmó nada. En la Bóveda, tocá «Renovar el permiso» y pedí otro código en el auto.'

/**
 * Answers a screen's request: proves, under the code it shows, which inbox public key is the owner's. The key is derived from
 * the private half in the vault (one passkey prompt); what the server publishes only has to agree with it.
 */
export async function confirmCarInbox(
  user: VaultUser,
  keys: VaultKeyRow[],
  privateItem: VaultItemRow,
  published: Pick<VaultInboxKeyRow, 'key_id' | 'public_key'>,
  requestId: string,
  code: string
): Promise<{ error: string | null }> {
  if (keys.length === 0) return { error: 'No hay ninguna llave que pueda abrir la Bóveda.' }
  try {
    const dataKey = await unlockDataKey(user, keys, false)
    const stored = await decryptItem(dataKey, user.id, 'vault_inbox_private_key', privateItem)
    const priv = unpackInboxPrivate(stored.value)
    if (!priv || priv.keyId !== published.key_id.toLowerCase()) return { error: INBOX_KEY_OLD_MESSAGE }
    const derived = await publicKeyFromPrivate(priv.pkcs8)
    if (derived !== published.public_key) return { error: INBOX_KEY_MISMATCH_MESSAGE }
    const tag = await confirmAnswerTag(code, requestId, user.id, priv.keyId, derived)
    return await answerCarConfirm(requestId, priv.keyId, tag)
  } catch (error) {
    return { error: vaultErrorMessage(error) }
  }
}

// ── Bringing the saved keys back to a car screen (specs/vault-restore.md R3) ──

export const NO_KEYS_TO_SEND_MESSAGE =
  'No hay ninguna clave guardada que se pueda enviar. Guardá una en la Bóveda y pedila de nuevo en el auto.'

/** A waiting sending the owner ticked on the page. */
export interface TickedSending {
  row: VaultInboxRow
  /** The sending came from the screen that is asking (it goes last in the answer). */
  fromRequestingScreen: boolean
}

export interface RestoreResult {
  error: string | null
  /** How many waiting sendings were saved into the Bóveda on the way. */
  savedNow: number
  /** How many keys went to the screen. */
  sent: number
}

function restoreFailure(error: string, savedNow = 0): RestoreResult {
  return { error, savedNow, sent: 0 }
}

/**
 * Answers a screen's request for the saved keys. Order of work: the request's tag is checked under the code FIRST (nothing is
 * saved or sealed for a request that is not the screen's); then one passkey prompt; the ticked sendings are saved (a sending that
 * cannot be saved stops everything and nothing is sent); every saved key is opened; the keys are sealed for this request and
 * stored for the screen. The words and the code never leave the browser except sealed. `privateItem` is only needed when
 * something is ticked.
 */
export async function answerCarRestore(
  user: VaultUser,
  keys: VaultKeyRow[],
  privateItem: VaultItemRow | null,
  request: VaultCarRestoreRow,
  code: string,
  ticked: TickedSending[] = [],
  now: Date = new Date()
): Promise<RestoreResult> {
  if (keys.length === 0) return restoreFailure('No hay ninguna llave que pueda abrir la Bóveda.')
  const context = { code, requestId: request.id, userId: user.id, carEpk: request.car_epk, tag: request.tag }
  // Counted outside the try: a failure half way still tells the owner what was saved before it.
  let savedNow = 0
  try {
    if (!(await restoreTagMatches(code, { id: request.id, car_epk: request.car_epk, tag: request.tag })))
      throw new RestoreError('bad_tag')
    const dataKey = await unlockDataKey(user, keys, false)

    // What the vault holds before this answer, opened.
    const before = await fetchDashcamKeys()
    if (before.error) return restoreFailure(before.error)
    const saved: SavedKeyWords[] = []
    for (const item of before.keys) {
      try {
        const plain = await decryptItem(dataKey, user.id, 'dashcam_recovery', item)
        saved.push({ words: await canonicalRecoveryCode(plain.value), savedAt: plain.savedAt })
      } catch {
        // Not openable or not a recovery code: it cannot be sent, and it stays where it is.
      }
    }

    // The ticked sendings, saved one by one and removed from the waiting list.
    const justSaved: JustSavedKeyWords[] = []
    if (ticked.length > 0) {
      if (!privateItem) return restoreFailure('Falta el permiso para que el auto envíe la clave.')
      const stored = await decryptItem(dataKey, user.id, 'vault_inbox_private_key', privateItem)
      const priv = unpackInboxPrivate(stored.value)
      for (const { row, fromRequestingScreen } of ticked) {
        if (row.kind !== 'dashcam_recovery') return restoreFailure('Envío desconocido.', savedNow)
        if (!priv || priv.keyId !== row.key_id.toLowerCase())
          return restoreFailure(
            'Este envío se cifró con una llave anterior. Pedile al auto que lo envíe de nuevo.',
            savedNow
          )
        const words = await canonicalRecoveryCode(await decryptInbox(priv.pkcs8, user.id, 'dashcam_recovery', row.key_id, row))
        const result = await addKey(dataKey, user, words, 'car', now)
        if (result.error) return restoreFailure(result.error, savedNow)
        if (!result.alreadySaved) savedNow++
        const removed = await deleteInboxRow(row.id)
        if (removed.error) return restoreFailure(removed.error, savedNow)
        justSaved.push({ words, fromRequestingScreen })
      }
    }

    const ordered = orderRestoreKeys(saved, justSaved)
    if (ordered.length === 0) return restoreFailure(NO_KEYS_TO_SEND_MESSAGE, savedNow)
    const sealed = await sealRestoreAnswer(context, ordered)
    const sent = await sendCarRestoreAnswer(request.id, sealed.epk, sealed.iv, sealed.ciphertext)
    if (sent.error) return restoreFailure(sent.error, savedNow)
    return { error: null, savedNow, sent: ordered.length }
  } catch (error) {
    if (error instanceof RestoreError) return restoreFailure(restoreErrorMessage(error), savedNow)
    if (error instanceof RecoveryCodeError) return restoreFailure(recoveryErrorMessage(error), savedNow)
    return restoreFailure(vaultErrorMessage(error), savedNow)
  }
}
