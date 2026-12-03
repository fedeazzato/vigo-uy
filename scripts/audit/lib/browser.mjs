// One place that builds a browser context the same way for every capture script.
import { chromium } from 'playwright'
import { session, STORAGE_KEY } from './session.mjs'

export const SITE_PORT = Number(process.env.AUDIT_SITE_PORT || 4273)
export const API_PORT = Number(process.env.AUDIT_API_PORT || 54421)
export const SITE = process.env.AUDIT_SITE || `http://localhost:${SITE_PORT}/vigo-uy/`
export const API = `http://localhost:${API_PORT}`

export const heightFor = (w) => (w >= 1900 ? 1080 : w >= 1200 ? 800 : w >= 700 ? 1024 : 844)

export const launch = () => chromium.launch()

/**
 * A context for one scenario / width / theme. The scenario travels as a request header to the mock, so scans of different
 * scenarios can run at the same time against one server. Below 700 px it emulates a touch phone.
 */
export async function newContext(browser, { scenario, width, height, theme = 'dark' }) {
  const mobile = width < 700
  const ctx = await browser.newContext({
    viewport: { width, height: height ?? heightFor(width) },
    colorScheme: theme, // the site follows the system until the owner picks a theme
    serviceWorkers: 'block',
    hasTouch: mobile,
    isMobile: mobile,
    deviceScaleFactor: 1,
    locale: 'es-UY',
  })
  await ctx.route(`${API}/**`, (route) => route.continue({ headers: { ...route.request().headers(), 'x-audit-scenario': scenario } }))
  if (scenario !== 'out') {
    await ctx.addInitScript(([key, s]) => { try { localStorage.setItem(key, JSON.stringify(s)) } catch { /* private mode */ } }, [STORAGE_KEY, session])
  }
  await ctx.addInitScript(() => { try { localStorage.removeItem('vigo-prefs') } catch { /* private mode */ } })
  return ctx
}

// The site uses HashRouter: a route is `#/path`.
export const urlFor = (path) => `${SITE}#${path}`

export async function goto(page, path, wait = 1800) {
  await page.goto('about:blank')
  await page.goto(urlFor(path), { waitUntil: 'load' })
  await page.waitForTimeout(wait)
}
