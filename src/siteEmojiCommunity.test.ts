// SW-3c of the site UX audit (specs/site-ux-audit.md §3, §5; issue #113): the community, station, reaction and admin
// views wear line glyphs, not emoji. `SW-3d` widens this to every source file; until then this reads the files SW-3c converted.
import { describe, it, expect } from 'vitest'
import { ICON_NAMES } from './components/iconGlyphs'

const SOURCES = import.meta.glob<string>(
  [
    './components/{CommunityStations,StationPickerModal,ContentReactions,FollowButton,TripMap,PointDot,VehicleLeaderboard,CommunityCarData,PurchaseCommunitySection,FirmwareCard,LocationPicker,PhotoPlaceholder,SendToCarButton,SiteSearch,CarReleasesAdmin,ChargingNetworksAdmin,InsuranceAddonsAdmin,InsuranceProvidersAdmin}.tsx',
    './pages/{NotificationsPage,RoutePlannerPage}.tsx',
    './lib/notifications.ts',
  ],
  { query: '?raw', import: 'default', eager: true }
)

// Left on purpose, each with its reason (the file name is the key):
//  - InsuranceAddonsAdmin.tsx: the placeholder «🧊» of the moderators' icon field shows an example of what a person types
//    (the add-on's `icon` is typed content, audit §3.3 «OK to keep» (a)).
//  - PurchaseCommunitySection.tsx: the «↗» after an external link is typography, not an icon (audit §3.3 «OK to keep» (b)).
const ALLOWED: Record<string, RegExp> = {
  'InsuranceAddonsAdmin.tsx': /🧊/gu,
  'PurchaseCommunitySection.tsx': /↗/gu,
}

const PICTOGRAPH = /\p{Extended_Pictographic}|\p{Regional_Indicator}/gu

describe('community, station and reaction views have no emoji left (SW-3c, #113)', () => {
  it('reads the converted sources', () => {
    expect(Object.keys(SOURCES).length).toBe(21)
  })

  it('has no emoji outside the justified allow-list', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      const file = path.split('/').pop() ?? path
      const allowed = ALLOWED[file]
      const left = (allowed ? text.replace(allowed, '') : text).match(PICTOGRAPH)
      if (left) offenders.push(`${file}: ${[...new Set(left)].join(' ')}`)
    }
    expect(offenders).toEqual([])
  })

  it('every glyph name these sources pass exists in the icon set', () => {
    const names = new Set<string>(ICON_NAMES)
    const unknown: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      for (const m of text.matchAll(/\b(?:icon|name)="([a-z][a-zA-Z]*)"/g)) {
        if (!names.has(m[1])) unknown.push(`${path.split('/').pop()}: ${m[1]}`)
      }
    }
    expect(unknown).toEqual([])
  })
})
