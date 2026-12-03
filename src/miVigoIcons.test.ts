// Mi Vigo wears line glyphs, not emoji (specs/my-vigo-ia.md F-11, W6, issue #54; lead decision 2026-12-02). The rest of the site
// keeps its emoji, so this reads exactly the Mi Vigo sources: every page under /mi-vigo and the components only they use.
import { describe, it, expect } from 'vitest'
import { ICON_NAMES } from './components/iconGlyphs'

const SOURCES = import.meta.glob<string>(
  [
    './pages/{MyVigoLayout,MyVigoHub,ControlesPage,DatosPage,PantallaPage,FamiliaPage,CuentaPage,VaultPage,VaultCarPage,VaultAddKeyPage,VaultAddKeyCarPage,VaultAddKeyWordsPage,LinkCarPage,VehiclePage,VehicleConfigPage,PrepareCarPage,GoogleFilesPage,InstallerFeaturesPage,CarDraftsPage,CarDiagnosticsPage,DashboardPage}.tsx',
    './components/{AreaHeader,AreaPage,BestTrips,CarBetaCard,CarChargeDrafts,CarDataCard,CarDevicesCard,CarDiagnosticsCard,CarDraftsCard,CarGuestCard,CarLocationCard,CarNowSummary,CarRemoteCard,CarStatusCard,CarUpdateInfo,HubGroups,HubTodo,LoginPasskeysCard,OwnFirmwareLine,PasskeyCard,PlateField,ProfileCard,RecoveryWordsForm,RecoveryWordsGrid,SendPlaceCard,ServiceReminderCard,VaultChecklist,VehicleCard,VehicleEditor,VehicleIdentityCard}.tsx',
    './pages/vault/*.{ts,tsx}',
    './lib/{carRemote,hubSummary,credentials}.ts',
  ],
  { query: '?raw', import: 'default', eager: true }
)

// Left on purpose, each with its reason (the file name is the key):
//  - credentials.ts: `LOGIN_PASSKEY.emoji`, read only by the login page, which is outside Mi Vigo and keeps its emoji.
//  - DashboardPage.tsx: the «★» of a purchase's rating and the «↗» of «Ver publicación ↗» are text characters (typography of a
//    rating and of an external link, the same as in TripCard and the community pages), not icons.
const ALLOWED: Record<string, RegExp> = {
  'credentials.ts': /👆/gu,
  'DashboardPage.tsx': /[★↗]/gu,
}

const PICTOGRAPH = /\p{Extended_Pictographic}/gu

describe('Mi Vigo has no emoji left (W6, #54)', () => {
  it('reads the Mi Vigo sources', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(40)
  })

  it('has no emoji in any Mi Vigo page or component, outside the justified allow-list', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      const file = path.split('/').pop() ?? path
      const allowed = ALLOWED[file]
      const left = (allowed ? text.replace(allowed, '') : text).match(PICTOGRAPH)
      if (left) offenders.push(`${file}: ${[...new Set(left)].join(' ')}`)
    }
    expect(offenders).toEqual([])
  })

  it('every glyph name the Mi Vigo sources pass to a title component exists', () => {
    const names = new Set<string>(ICON_NAMES)
    const unknown: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      for (const m of text.matchAll(/\b(?:icon|name)="([a-z][a-z-]*)"/g)) {
        if (!names.has(m[1])) unknown.push(`${path.split('/').pop()}: ${m[1]}`)
      }
    }
    expect(unknown).toEqual([])
  })
})
