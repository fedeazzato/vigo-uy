import { VAULT_PATH } from '../../lib/hubSummary'
import { VAULT_INBOX_ENABLED } from '../../lib/vault/inboxFlag'

// The addresses of the «Agregar una clave a la Bóveda» flow (specs/vault-add-key-flow.md 3.2, #97). No query, no state: nothing
// secret ever goes into an address. `/mi-vigo/boveda/auto?k=` (the car's QR) is another route and is not touched.
export const ADD_KEY_PATH = `${VAULT_PATH}/agregar`
export const ADD_KEY_CAR_PATH = `${ADD_KEY_PATH}/auto`
export const ADD_KEY_WORDS_PATH = `${ADD_KEY_PATH}/palabras`

/** Where «Agregar una clave a la Bóveda» leads: the choice, or straight to typing while receiving from the car is switched off. */
export function addKeyEntryPath(): string {
  return VAULT_INBOX_ENABLED ? ADD_KEY_PATH : ADD_KEY_WORDS_PATH
}
