import { CONTACT_EMAIL } from '../lib/contact'

/** «Contacto: <address>», the whole address visible. Layout shows it in the sidebar, and under every page on a phone. */
export default function ContactLink({ className }: { className?: string }) {
  if (!CONTACT_EMAIL) return null
  return (
    <p className={className}>
      Contacto: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
    </p>
  )
}
