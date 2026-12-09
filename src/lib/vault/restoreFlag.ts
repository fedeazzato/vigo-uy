// Bringing the saved Dashcam key back to a car screen (specs/vault-restore.md R5) stays hidden, and its table is never queried,
// until migration 0098 is applied, `car-device` is deployed and the site is built with VITE_VAULT_RESTORE=1. A module of its own
// so tests can switch it. It sits on top of the car way (VITE_VAULT_INBOX): both are on in the production build.
export const VAULT_RESTORE_ENABLED: boolean = import.meta.env.VITE_VAULT_RESTORE === '1'
