// The two WebAuthn credentials an owner can create on WikiVigo are different things and must never share a name or an icon
// (specs/my-vigo-ia.md F-3, W4, issue #53). Every screen takes its name, icon and «no es lo mismo que…» line from here;
// credentials.test.ts keeps them apart. Icons are the line glyphs of `components/Icon.tsx` (W6, #54).

/** Signs in to the account (Supabase Auth passkey): Mi Vigo › Cuenta › «Entrar sin código» and the login page. */
export const LOGIN_PASSKEY = {
  /** The name of the credential (the card, the login button, the glossary). */
  name: 'Entrar sin código',
  /** The list of the account's devices that can do it. */
  devicesTitle: 'Aparatos que entran sin código',
  icon: 'fingerprint',
  /** The login page's button still starts with the emoji: only Mi Vigo changed to line glyphs (W6), the rest of the site did not. */
  emoji: '👆',
  /** The «no es lo mismo que…» line shown with it. */
  notTheSame: 'No es lo mismo que la llave de la Bóveda: esta solo sirve para entrar a tu cuenta y no abre tus secretos.',
} as const

/** Opens the Bóveda (WebAuthn PRF key derivation; it is not a login): the Bóveda page and its checklist. */
export const VAULT_KEY = {
  /** The name of one credential, as a step or in a sentence. */
  name: 'Llave de la Bóveda',
  /** The same name inside a sentence («una …», «la …»), for the vault's own messages. */
  nameInSentence: 'llave de la Bóveda',
  /** The card of the Bóveda page that lists them. */
  listTitle: 'Llaves de la Bóveda',
  icon: 'key',
  /** The «no es lo mismo que…» line shown with it. */
  notTheSame:
    'No es lo mismo que «Entrar sin código» (Mi Vigo › Cuenta): esa solo sirve para entrar a tu cuenta; esta solo abre la Bóveda. Tener una no activa la otra.',
} as const
