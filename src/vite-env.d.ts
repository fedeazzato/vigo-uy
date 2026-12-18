/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  /** "1" shows the Bóveda inbox (specs/vault-onboarding.md Phase C); only after migration 0049 is applied. */
  readonly VITE_VAULT_INBOX?: string
  /** "1" lets the Bóveda bring the saved Dashcam key back to a car screen (specs/vault-restore.md R5); only after migration 0098 is applied and `car-device` is deployed. */
  readonly VITE_VAULT_RESTORE?: string
  /** "1" shows "Control remoto" in Mi Vigo (specs/car-remote-e3.md R6); only after migration 0052 is applied. */
  readonly VITE_CAR_REMOTE?: string
  /** "1" shows «Quitar el PIN» in the remote controls (specs/car-clear-pin.md R3); only after migration 0112, `car-device` and the car release. */
  readonly VITE_CAR_CLEAR_PIN?: string
  /** "1" shows "Dónde está tu auto" in Mi Vigo (specs/car-location.md R5); only after migration 0083 is applied. */
  readonly VITE_CAR_LOCATION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
