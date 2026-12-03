// The site's 44 px touch rule (index.css header comment) for the Mi Vigo controls the UX audit found below it
// (specs/my-vigo-ia.md F-12, W1). jsdom has no layout, so this reads the style sheets as text: each listed class must either
// set min-height >= 44px itself or compose a class that does (the car's buttons, or the touch helpers).
import { describe, it, expect } from 'vitest'
import cuentaPage from './pages/CuentaPage.module.css?raw'
import pantalla from './pages/PantallaPage.module.css?raw'
import hubTodo from './components/HubTodo.module.css?raw'
import areaHeader from './components/AreaHeader.module.css?raw'
import ui from './components/UI.module.css?raw'
import carStatus from './components/CarStatusCard.module.css?raw'
import addKey from './pages/VaultAddKey.module.css?raw'
import vehiclePage from './pages/VehiclePage.module.css?raw'
import editor from './components/VehicleEditor.module.css?raw'
import identity from './components/VehicleIdentityCard.module.css?raw'
import account from './components/accountCards.module.css?raw'
import carData from './components/CarDataCard.module.css?raw'
import drafts from './components/CarDraftsCard.module.css?raw'
import location from './components/CarLocationCard.module.css?raw'
import devices from './components/CarDevicesCard.module.css?raw'
import remote from './components/CarRemoteCard.module.css?raw'
import forms from './styles/formControls.module.css?raw'
import touch from './styles/touch.module.css?raw'
import buttons from './styles/buttons.module.css?raw'
import textLink from './styles/textLink.module.css?raw'

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** The declarations of `.name { ... }` (the plain rule, not hover or media variants), or null. */
function rule(css: string, name: string): string | null {
  const m = new RegExp(`(?:^|[}\\s])\\.${name}\\s*\\{([^}]*)\\}`).exec(stripComments(css))
  return m ? m[1] : null
}

function minHeight(body: string): number {
  const m = /min-height:\s*(\d+(?:\.\d+)?)px/.exec(body)
  return m ? Number(m[1]) : 0
}

const FILES: Record<string, string> = { buttons, touch, textLink }

/** Effective minimum height of a class: its own, or the largest of the classes it composes. */
function height(css: string, name: string): number {
  const body = rule(css, name)
  if (body === null) throw new Error(`.${name} not found`)
  let h = minHeight(body)
  for (const [, cls, file] of body.matchAll(/composes:\s*(\w+)(?:\s+from\s+'[^']*?(\w+)\.module\.css')?/g)) {
    h = Math.max(h, height(file ? FILES[file] : css, cls))
  }
  return h
}

const CASES: [string, string, string[]][] = [
  ['CuentaPage.module.css', cuentaPage, ['link', 'signOutBtn']],
  ['PantallaPage.module.css', pantalla, ['link']],
  ['HubTodo.module.css', hubTodo, ['action', 'all']],
  ['AreaHeader.module.css', areaHeader, ['back', 'area']],
  ['UI.module.css', ui, ['areaRow']],
  ['CarStatusCard.module.css', carStatus, ['controlsLink']],
  ['VehicleEditor.module.css', editor, ['clearBtn', 'useCar']],
  ['VehicleIdentityCard.module.css', identity, ['edit']],
  ['VehiclePage.module.css', vehiclePage, ['button']],
  ['accountCards.module.css', account, ['removeLink', 'touchLink']],
  ['CarDataCard.module.css', carData, ['deleteBtn']],
  ['CarDraftsCard.module.css', drafts, ['link']],
  ['CarLocationCard.module.css', location, ['link', 'spotsTitle']],
  ['CarRemoteCard.module.css', remote, ['listTitle']],
  ['CarDevicesCard.module.css', devices, ['touchLink', 'linkBtn', 'revokeBtn']],
  ['VaultAddKey.module.css', addKey, ['option']],
  ['formControls.module.css', forms, ['input']],
  ['touch.module.css', touch, ['link', 'textButton']],
]

describe('touch targets of at least 44 px (Mi Vigo, W1)', () => {
  for (const [file, css, names] of CASES) {
    for (const name of names) {
      it(`${file} .${name}`, () => {
        expect(height(css, name)).toBeGreaterThanOrEqual(44)
      })
    }
  }

  it('the text-style buttons are also 44 px wide', () => {
    expect(/min-width:\s*44px/.test(rule(touch, 'textButton') ?? '')).toBe(true)
  })

  it("the delete buttons use the car's destructive style", () => {
    expect(rule(carData, 'deleteBtn')).toMatch(/composes:\s*danger from/)
  })
})
