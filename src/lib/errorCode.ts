// A short, non-identifying code so a failure can be told apart without opening the console (issue #43): the error's own
// `code` (Supabase Auth), else its `name` (e.g. NotAllowedError, InvalidStateError), else "desconocido".
export function errorCode(error: Error): string {
  const code = (error as { code?: unknown }).code
  if (typeof code === 'string' && code) return code.slice(0, 60)
  return error.name && error.name !== 'Error' ? error.name.slice(0, 60) : 'desconocido'
}
