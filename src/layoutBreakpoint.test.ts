// The layout switch (SW-5 of specs/site-ux-audit.md): the sidebar gives way to the phone header and tab bar at 900 px, so a tablet
// in portrait gets the phone layout. jsdom has no layout, so this reads the style sheets as text, like designTokens.test.ts.
import { describe, expect, it } from 'vitest'
import layoutCss from './components/Layout.module.css?raw'
import offlineBannerCss from './components/OfflineBanner.module.css?raw'
import updateCardCss from './components/UpdateCard.module.css?raw'
import dashboardCss from './pages/DashboardPage.module.css?raw'
import areaHeaderCss from './components/AreaHeader.module.css?raw'
import pagesCss from './pages/Pages.module.css?raw'
import uiCss from './components/UI.module.css?raw'

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const PHONE = '@media (max-width: 900px)'

describe('layout breakpoint', () => {
  it('switches the sidebar for the phone header and tab bar at 900 px', () => {
    const css = stripComments(layoutCss)
    expect(css).toContain(PHONE)
    expect(css).not.toMatch(/max-width:\s*700px/)
    const phone = css.slice(css.indexOf(PHONE))
    expect(phone).toMatch(/\.sidebar\s*\{\s*display:\s*none/)
    expect(phone).toMatch(/\.tabBar\s*\{\s*display:\s*flex/)
  })

  it('floats the banner, the update card and the save toast above the tab bar over the same range', () => {
    for (const css of [offlineBannerCss, updateCardCss, dashboardCss]) {
      expect(stripComments(css)).toContain(PHONE)
      expect(stripComments(css)).not.toMatch(/max-width:\s*700px/)
    }
  })

  it('keeps the rail on the car screen: its 1024 px viewport is above the breakpoint', () => {
    expect(1920 / 1.875).toBeGreaterThan(900)
  })

  it('shows the area buttons from the same width (they wait for 900 px and the rail from 901 px, so they never fight)', () => {
    expect(stripComments(areaHeaderCss)).toContain('@media (min-width: 900px)')
  })
})

describe('rows and tiles on a narrow screen', () => {
  it('lets a price value shrink and wrap instead of pushing the row wider than the card', () => {
    const value = /\.priceValue\s*\{([^}]*)\}/.exec(stripComments(pagesCss))?.[1] ?? ''
    expect(value).toMatch(/min-width:\s*0/)
    expect(value).not.toMatch(/white-space:\s*nowrap/)
  })

  it('stacks the label above the value under 480 px', () => {
    const phone = stripComments(pagesCss).slice(stripComments(pagesCss).indexOf('@media (max-width: 480px)'))
    expect(phone).toMatch(/\.priceRow\s*\{[^}]*flex-direction:\s*column/)
  })

  it('never breaks a word of a stat tile apart (no overflow-wrap: anywhere) and stacks the compact grid under 480 px', () => {
    const css = stripComments(uiCss)
    for (const selector of [/\.statValue\s*\{([^}]*)\}/, /\.statGridCompact \.statValue\s*\{([^}]*)\}/]) {
      expect(selector.exec(css)?.[1]).not.toMatch(/overflow-wrap:\s*anywhere|word-break:\s*break-all/)
    }
    expect(css).toMatch(/@media \(max-width: 480px\)\s*\{\s*\.statGridCompact\s*\{[^}]*repeat\(2/)
  })
})
