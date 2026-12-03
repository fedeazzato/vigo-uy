import { PageHeader, SectionDivider } from '../components/UI'
import { GuideLinks, GUIDE_GROUPS, GUIDE_LINKS, GuideLinkItem } from '../components/GuideLinks'
import { useAuth } from '../context/AuthContext'

const MODERATION_LINK: GuideLinkItem = {
  to: '/moderacion',
  label: 'Moderación',
  icon: 'shield',
  description: 'Revisar aportes y usuarios.',
}

// Licencias and the code are in the desktop sidebar's footer, which a phone does not have: the end of «Aprender» is the one place
// they are one tap away there (site UX audit SW-12, SF-15). Shown at every width.
const ABOUT_LINKS: GuideLinkItem[] = [
  {
    to: '/licencias',
    label: 'Licencias y código fuente',
    icon: 'document',
    description: 'El software de terceros que usamos, su licencia y su código fuente.',
  },
  {
    to: 'codigo-en-github',
    href: 'https://github.com/fedeazzato/vigo-uy',
    label: 'Código en GitHub',
    icon: 'code',
    description: 'El código de WikiVigo, para revisarlo o avisar de un error.',
  },
]

// "Aprender" (was "Guía", owner decision 2026-11-24 #6): the reference pages in three groups. Mi Vigo has its own tab now, so it
// is no longer listed here; Moderación is appended for moderators only.
export default function GuidePage() {
  const { profile } = useAuth()

  return (
    <div>
      <PageHeader
        icon="guide"
        title="Aprender"
        subtitle="Todo lo que querés saber de tu Vigo, en un solo lugar."
      />
      {GUIDE_GROUPS.map((g) => (
        <section key={g.id} aria-label={g.label}>
          <SectionDivider label={g.label} />
          <GuideLinks links={GUIDE_LINKS.filter((l) => l.group === g.id)} />
        </section>
      ))}
      <section aria-label="Sobre WikiVigo">
        <SectionDivider label="Sobre WikiVigo" />
        <GuideLinks links={ABOUT_LINKS} />
      </section>
      {profile?.is_moderator && (
        <section aria-label="Moderación">
          <SectionDivider label="Moderación" />
          <GuideLinks links={[MODERATION_LINK]} />
        </section>
      )}
    </div>
  )
}
