// Maps raw Supabase/network errors to friendly Latin American Spanish
// messages. Two rules:
//  1. Errors raised by our own triggers/RPCs (`raise exception` in the
//     migrations, PostgREST code P0001) already carry deliberate Spanish
//     user-facing text — pass those through untouched.
//  2. Everything else (English auth/network/PostgREST strings) gets mapped
//     to a known Spanish message, falling back to a generic one.

// Spanish messages raised on purpose by the migrations' triggers/RPCs, in
// case a caller hands us a plain Error where the P0001 code got lost.
const KNOWN_TRIGGER_MESSAGES = [
  'Tu cuenta está suspendida',
  'Límite diario',
  'Código no válido',
  'No autorizado',
  'Para salir del vehículo',
  'Solo quien creó el vehículo',
  'Ese usuario no es integrante',
  // Family roles (0070)
  'Tu permiso en este vehículo es solo ver',
  'Quien creó el vehículo siempre tiene control',
  'Rol no válido',
  // Family invites (0082)
  'Creaste muchos códigos',
  // Car link (0045)
  'Demasiados intentos',
  'Tu vehículo ya tiene',
  'Ese dispositivo no está vinculado',
  // Bóveda (0046); its daily limit starts with 'Límite diario' too
  'Ya tenés 10 llaves',
  // Bóveda dashcam keys (0092)
  'Las claves de la dashcam no se reemplazan',
  'Tu bóveda ya tiene',
]

// Older server messages that still use retired words ("vincular", owner decision 2026-11-24 #3). Rewritten here so no
// migration is needed just for wording.
const SERVER_WORDING: Record<string, string> = {
  'Ese dispositivo no está vinculado a tu vehículo.': 'Esa pantalla no está conectada a tu Vigo.',
  'Para salir del vehículo usá "Volver a mi propio vehículo".': 'Para salir de la familia usá "Volver a mi propio Vigo".',
  'Primero creá tu vehículo o unite a uno en Mi Vigo.': 'Primero creá tu Vigo o unite a una familia en Mi Vigo.',
  // Bóveda keys (0092): the database says «claves de la dashcam»; the owner's name for them is «clave de privacidad».
  'Las claves de la dashcam no se reemplazan. Actualizá la página y guardala de nuevo.':
    'Las claves de privacidad no se reemplazan. Actualizá la página y guardala de nuevo.',
}
// The other server sentences that say «vehículo» (family roles 0070, invites 0082): the shared group is «la familia» (specs/my-vigo-ia.md
// §7, site UX audit SW-11), so the words are replaced here, phrase by phrase, instead of in a migration. `serverWording.test.ts` reads the
// migrations and fails when a message reaches the screen with the old word.
const VEHICLE_WORDING: [RegExp, string][] = [
  [/Tu permiso en este vehículo/g, 'Tu permiso en esta familia'],
  [/quien creó el vehículo/g, 'quien administra la familia'],
  [/Quien creó el vehículo/g, 'Quien administra la familia'],
  [/integrante de tu vehículo/g, 'integrante de tu familia'],
]
// claim_car_pairing's device cap (0045) carries the number, so it can't be an exact key.
const DEVICE_CAP = /^Tu vehículo ya tiene (\d+) dispositivos vinculados\./
// The same cap in 0102's own words (shown as it is). Both mean «the list of screens is full»: isScreenCapMessage.
const SCREEN_CAP = /^Tu Vigo ya tiene (\d+) pantallas conectadas\./

// The cap of connected cars per family (0144).
const CARS_CAP = /^Tu familia ya tiene (\d+) autos conectados\./

/** True for claim_car_pairing's caps (screens: 0045's sentence or 0102's, raw or reworded; cars: 0144): the page links to the list. */
export function isScreenCapMessage(message: string | null | undefined): boolean {
  return typeof message === 'string' && (DEVICE_CAP.test(message) || SCREEN_CAP.test(message) || CARS_CAP.test(message))
}

/** `choose_car` of an order or a guest mode request (0144): the family has several cars connected and the call named none. */
export const CHOOSE_CAR_MESSAGE =
  'Tu familia tiene más de un auto conectado y todavía no se puede elegir a cuál. No se mandó nada. Si ya no usás uno de los autos, desconectá su pantalla en «Pantalla y mejoras».'

// save_dashcam_key's cap (0092) carries the number too.
const KEYS_CAP = /^Tu bóveda ya tiene (\d+) claves de la dashcam\. Borrá una antes de guardar otra\./

function rewordServerMessage(message: string): string {
  const exact = SERVER_WORDING[message]
  if (exact) return exact
  const family = VEHICLE_WORDING.reduce((m, [from, to]) => m.replace(from, to), message)
  if (family !== message) return family
  const cap = DEVICE_CAP.exec(message)
  if (cap) return `Tu Vigo ya tiene ${cap[1]} pantallas conectadas. Desconectá una antes de conectar otra.`
  const keys = KEYS_CAP.exec(message)
  if (keys) return `Tu Bóveda ya tiene ${keys[1]} claves de privacidad. Borrá una antes de guardar otra.`
  return message
}

export function toFriendlyError(error: unknown): string {
  const err = (typeof error === 'object' && error !== null ? error : {}) as {
    message?: unknown
    code?: unknown
    status?: unknown
  }
  const message = typeof err.message === 'string' ? err.message : typeof error === 'string' ? error : ''
  const code = typeof err.code === 'string' ? err.code : ''
  const status = typeof err.status === 'number' ? err.status : null

  // Our own `raise exception` messages are already user-facing Spanish.
  if (message && (code === 'P0001' || KNOWN_TRIGGER_MESSAGES.some((m) => message.startsWith(m)))) {
    return rewordServerMessage(message)
  }

  if (/failed to fetch|networkerror|load failed/i.test(message)) {
    return 'Sin conexión. Revisá tu internet e intentá de nuevo.'
  }
  if (code === 'over_email_send_rate_limit' || status === 429 || /rate limit/i.test(message)) {
    return 'Demasiados intentos. Esperá un momento e intentá de nuevo.'
  }
  if (code === 'otp_expired' || /token has expired|otp.*expired/i.test(message)) {
    return 'El código no es válido o venció. Pedí uno nuevo.'
  }
  if (/captcha/i.test(message) || /captcha/i.test(code)) {
    return 'Falló la verificación de seguridad. Recargá la página e intentá de nuevo.'
  }
  if (code === '42501' || /row-level security/i.test(message)) {
    return 'No tenés permiso para hacer eso. Si te parece un error, cerrá sesión y volvé a entrar.'
  }
  if (code === '23514') {
    return 'Hay un dato que no cierra. Revisá el formulario y probá de nuevo.'
  }

  // Keep the original error debuggable from the console.
  console.error('Unmapped error:', error)
  return 'Algo falló de nuestro lado. Revisá tu conexión y probá de nuevo.'
}
