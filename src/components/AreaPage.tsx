import type { ReactNode } from 'react'
import AreaHeader, { HUB_PATH } from './AreaHeader'
import { HeadingLevel } from './UI'

export { HUB_PATH }

interface AreaPageProps {
  title: string
  subtitle?: ReactNode
  children: ReactNode
}

// The shell of an area page of Mi Vigo (specs/my-vigo-ia.md 3.2, W3a), under the Mi Vigo title (MyVigoLayout, which also keeps the
// shared car link): the shared `AreaHeader` (a «‹ Mi Vigo» link on a phone, the row of area buttons from 900 px, the area's title
// as h2), then its cards, whose titles go one level below. Every link is a plain push navigation, so Back returns to the hub.
export default function AreaPage({ title, subtitle, children }: AreaPageProps) {
  return (
    <div>
      <AreaHeader title={title} subtitle={subtitle} as="h2" areas />
      <HeadingLevel level={3}>{children}</HeadingLevel>
    </div>
  )
}
