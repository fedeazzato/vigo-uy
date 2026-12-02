// A short, non-identifying code so a failure can be told apart without opening the console (issue #43): the error's own
// `code` (Supabase Auth), else its `name` (e.g. NotAllowedError, InvalidStateError), else "desconocido".
export function errorCode(error: Error): string {
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string' && code) return code.slice(0, 60)
  return error.name && error.name !== 'Error' ? error.name.slice(0, 60) : 'desconocido'
}

// The browser refuses to create a second passkey when this device already holds one for the account: Chrome reports
// ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED (an InvalidStateError). That is not a failure for the owner (issue #43).
export function isAlreadyRegistered(error: Error): boolean {
  const text = `${errorCode(error)} ${error.name} ${error.message}`.toUpperCase()
  return text.includes('PREVIOUSLY_REGISTERED') || text.includes('INVALIDSTATEERROR')
}
