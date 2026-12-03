// How the LOGIN passkey is listed in the phone's passkey manager (lead, 2026-12-02): the vault key says «Bóveda · <e-mail>» (src/lib/vault),
// so this one says «Login · <e-mail>» and the two cannot be mistaken for each other. Supabase builds the creation options on the server and
// auth-js calls `navigator.credentials.create` itself, without a hook for the account name, so for the one registration call we rename the
// user inside the options on their way to the browser, then put the original function back (always, even when the call throws).
// The key, the challenge and everything else in the options are passed through untouched.

export const LOGIN_PASSKEY_PREFIX = 'Login'

interface Creator {
  create: (options?: CredentialCreationOptions) => Promise<Credential | null>
}

/** The user name/display name the phone should show for a login passkey made for `original` (the account name the server chose). */
export function loginPasskeyLabels(original: string): { name: string; displayName: string } {
  const base = original.trim() || 'WikiVigo'
  return { name: `${LOGIN_PASSKEY_PREFIX} · ${base}`, displayName: `Entrar sin código WikiVigo (${base})` }
}

/** Runs `run` with `navigator.credentials.create` relabelling the passkey's user; restores it afterwards. */
export async function withLoginPasskeyName<T>(run: () => Promise<T>): Promise<T> {
  const container: Creator | undefined = typeof navigator !== 'undefined' ? navigator.credentials : undefined
  if (!container || typeof container.create !== 'function') return run()
  const original = container.create
  const patched = (options?: CredentialCreationOptions): Promise<Credential | null> => {
    const publicKey = options?.publicKey
    if (options && publicKey) {
      const { name, displayName } = loginPasskeyLabels(publicKey.user.name)
      // a copy: the options object belongs to auth-js
      return original.call(container, {
        ...options,
        publicKey: { ...publicKey, user: { ...publicKey.user, name, displayName } },
      })
    }
    return original.call(container, options)
  }
  container.create = patched
  try {
    return await run()
  } finally {
    // put the browser's function back unless something else replaced ours in the meantime
    if (container.create === patched) container.create = original
  }
}
