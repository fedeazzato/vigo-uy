// The site's 44 px touch rule (index.css header comment) for the Mi Vigo controls the UX audit found below it
// (specs/my-vigo-ia.md F-12, W1). jsdom has no layout, so this reads the style sheets as text: each listed class must either
// set min-height >= 44px itself or compose a class that does (the car's buttons, or the touch helpers).
import { describe, it, expect } from 'vitest'
import ts from 'typescript'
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
import activate from './pages/ActivateInstallerPage.module.css?raw'
import touch from './styles/touch.module.css?raw'
import buttons from './styles/buttons.module.css?raw'
import textLink from './styles/textLink.module.css?raw'
import layout from './components/Layout.module.css?raw'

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
  ['ActivateInstallerPage.module.css', activate, ['secondaryBtn', 'changeAccount']],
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

// ── Every button and link of the site (#107, specs/site-ux-audit.md SF-8) ──
// The list above is the Mi Vigo controls the first audit fixed by hand. This group does not need a list: it reads every `.tsx`
// under `src/` with the TypeScript parser, finds each `<button>`, `<a>`, `<Link>` and `<NavLink>` that takes a class from a CSS
// module, and requires the element's classes to reach 44 px (`min-height` or `height`, own or composed). A control that is
// deliberately smaller is named in EXEMPT with the reason; a new control that is not 44 px and not named fails CI.
const CSS_FILES = import.meta.glob<string>('./**/*.module.css', { query: '?raw', import: 'default', eager: true })
const TSX_FILES = import.meta.glob<string>('./**/*.tsx', { query: '?raw', import: 'default', eager: true })

/** `./components/X.tsx` + `../styles/touch.module.css` -> `./styles/touch.module.css`. */
function resolvePath(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1)
  for (const seg of spec.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

/** Effective height of `.name` in a style sheet: its own `min-height` / `height`, or the largest of the classes it composes. */
function effectiveHeight(file: string, name: string, seen = new Set<string>()): number {
  const key = `${file}:${name}`
  const css = CSS_FILES[file]
  if (seen.has(key) || css === undefined) return 0
  seen.add(key)
  const body = rule(css, name)
  if (body === null) return 0
  let h = minHeight(body)
  const own = /(?:^|[;\s])height:\s*(\d+(?:\.\d+)?)px/.exec(body)
  if (own) h = Math.max(h, Number(own[1]))
  for (const [, cls, from] of body.matchAll(/composes:\s*([\w\s]+?)(?:\s+from\s+'([^']+)')?\s*;/g)) {
    const target = from ? resolvePath(file, from) : file
    for (const c of cls.trim().split(/\s+/)) h = Math.max(h, effectiveHeight(target, c, seen))
  }
  return h
}

interface Control {
  source: string
  tag: string
  /** `file:class` of every module class on the element. */
  classes: string[]
}

const CONTROL_TAGS = new Set(['button', 'a', 'Link', 'NavLink'])

function controls(): Control[] {
  const out: Control[] = []
  for (const [path, text] of Object.entries(TSX_FILES)) {
    if (/\.test\.tsx?$/.test(path)) continue
    const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const sheets = new Map<string, string>()
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) && st.importClause?.name && ts.isStringLiteral(st.moduleSpecifier)) {
        const spec = st.moduleSpecifier.text
        if (spec.endsWith('.module.css')) sheets.set(st.importClause.name.text, resolvePath(path, spec))
      }
    }
    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf)
        if (CONTROL_TAGS.has(tag)) {
          const classes: string[] = []
          for (const attr of node.attributes.properties) {
            if (ts.isJsxAttribute(attr) && attr.name.getText(sf) === 'className' && attr.initializer) {
              const walk = (n: ts.Node) => {
                if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && sheets.has(n.expression.text)) {
                  classes.push(`${sheets.get(n.expression.text)}:${n.name.text}`)
                }
                ts.forEachChild(n, walk)
              }
              walk(attr.initializer)
            }
          }
          if (classes.length > 0) out.push({ source: path, tag, classes })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return out
}

// `file:class`, each with the reason it may stay under 44 px.
const EXEMPT: Record<string, string> = {
  'components/Layout.module.css:footerLink': 'the sidebar footer: 44 px under (pointer: coarse) from 901 px (the group at the end of this file reads that block); a mouse keeps the compact rail; hidden on the car screen',
  'components/ShotViewer.module.css:thumb': 'a picture to zoom (hundreds of px high), not a text control',
  'components/ShotViewer.module.css:big': 'the zoomed picture itself',
  'styles/textLink.module.css:inline': 'by definition a link inside a sentence (the class exists for that): inline links are exempt from the 44 px rule (WCAG 2.5.8); a link on its own line takes touch.module.css .link instead',
  'pages/VehiclePage.module.css:inlineLink': 'a link at the end of a sentence in a note: inline links are exempt (WCAG 2.5.8)',
}

describe('every button and link takes the 44 px touch size (#107)', () => {
  it('finds the controls of the site', () => {
    expect(controls().length).toBeGreaterThan(150)
  })

  it('has none under 44 px outside the exemptions', () => {
    const offenders = new Set<string>()
    for (const c of controls()) {
      const reach = Math.max(...c.classes.map((k) => effectiveHeight(k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1))))
      if (reach >= 44 || c.classes.some((k) => k.replace('./', '') in EXEMPT)) continue
      offenders.add(`${c.classes.join(' + ').split('./').join('')}  (<${c.tag}> in ${c.source.replace('./', '')})`)
    }
    expect([...offenders].sort()).toEqual([])
  })

  it('has no stale exemption', () => {
    const used = new Set(controls().flatMap((c) => c.classes.map((k) => k.replace('./', ''))))
    expect(Object.keys(EXEMPT).filter((k) => !used.has(k))).toEqual([])
  })
})

// ── The sidebar on a touch tablet (#138, specs/site-ux-audit.md SF-8) ──
// The sidebar shows from 901 px, chosen by width, so a tablet in landscape gets it. Its guide links (42 px) and footer links
// (27-36 px) are 44 px under `(pointer: coarse)`; a mouse keeps the compact rail, and the car screen (>= 1900 px, coarse) is its
// own layout that this block must not reach.
describe('the sidebar controls are 44 px on a touch tablet (#138)', () => {
  const layoutCss = stripComments(layout).replace(/\r\n/g, '\n')
  const coarse =
    /@media\s*\(min-width:\s*901px\)\s*and\s*\(max-width:\s*1899px\)\s*and\s*\(pointer:\s*coarse\)\s*\{([\s\S]*?)\n\}/.exec(layoutCss)

  it('has the coarse-pointer block for 901-1899 px, below the car screen mode', () => {
    expect(coarse).not.toBeNull()
  })

  for (const name of ['navLinkGuide', 'footerLink']) {
    it(`.${name} is at least 44 px high inside it`, () => {
      const body = new RegExp(String.raw`\.${name}\s*\{([^}]*)\}`).exec(coarse?.[1] ?? '')
      expect(body, `.${name} in the coarse block`).not.toBeNull()
      expect(minHeight(body?.[1] ?? '')).toBeGreaterThanOrEqual(44)
    })
  }

  it('keeps the footer links on one line («Cerrar sesión» beside the e-mail)', () => {
    expect(rule(layout, 'footerLink') ?? '').toMatch(/white-space:\s*nowrap/)
  })
})
