// The project's own address, the one place where it is written. It is public: never a person's private address.
// Required by the routing server of FOSSGIS (specs/trip-map.md, «Contact address»). `npm run build`, and so `npm run deploy`, fails while it
// is empty (vite.config.ts).
export const CONTACT_EMAIL: string = 'dongfengvigouy@gmail.com'

/** Why the site cannot be published with this address, or null. */
export function contactProblem(email: string): string | null {
  if (!email) return 'CONTACT_EMAIL is empty (src/lib/contact.ts): the site must show an address (specs/trip-map.md, «Contact address»)'
  if (!/^[^\s@<>?&]+@[^\s@<>?&]+\.[a-z]{2,}$/i.test(email)) return `CONTACT_EMAIL is not an e-mail address: ${email}`
  return /[@.]example\.[a-z]+$/i.test(email) ? 'CONTACT_EMAIL is a sample address' : null
}
