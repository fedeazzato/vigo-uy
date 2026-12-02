import type { LoginPasskey } from '../context/AuthContext'

/** What a login passkey is called in the list: the name the device gave it, or a plain one («Aparato N»: «llave» is the Bóveda's word). */
export function passkeyLabel(passkey: LoginPasskey, index: number): string {
  const name = passkey.friendly_name?.trim()
  return name ? name : `Aparato ${index + 1}`
}
