// Keyboard path: Tab from the top of each page (1280 x 800, signed in, dark). Records how many stops come before the first
// control inside <main> (the shared header and sidebar), then 14 content stops: backward jumps in the visual order,
// stops without a focus outline, positive tabindex.
//   node focus.mjs [--routes <spec>] [--out out]
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { launch, newContext, goto } from './lib/browser.mjs'
import { loadRoutes, selectRoutes } from './lib/routes.mjs'

const { values: a } = parseArgs({ options: { routes: { type: 'string', default: 'kind:public,kind:redirect,kind:auth,kind:notfound' }, out: { type: 'string', default: 'out' } } })
const routes = selectRoutes(loadRoutes(), a.routes)
fs.mkdirSync(a.out, { recursive: true })
const browser = await launch()
const ctx = await newContext(browser, { scenario: 'in', width: 1280, theme: 'dark' })
const page = await ctx.newPage()
const out = []
for (const r of routes) {
  await goto(page, r.path, 1600)
  await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0) })
  const seq = []
  let firstMain = -1
  for (let k = 0; k < 60; k++) {
    await page.keyboard.press('Tab')
    const f = await page.evaluate(() => {
      const el = document.activeElement
      if (!el || el === document.body) return null
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
      return { inMain: !!el.closest('main'), tag: el.tagName.toLowerCase(), type: el.type || '', text: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 28), x: Math.round(r.left), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), outline: cs.outlineStyle + ' ' + cs.outlineWidth, tabindex: el.getAttribute('tabindex') }
    })
    if (!f) { seq.push(null); continue }
    seq.push(f)
    if (f.inMain && firstMain < 0) firstMain = k
    if (firstMain >= 0 && k >= firstMain + 14) break
  }
  const content = seq.slice(Math.max(firstMain, 0)).filter(Boolean)
  let back = 0
  for (let i = 1; i < content.length; i++) if (content[i].y + 12 < content[i - 1].y) back++
  out.push({
    route: r.path, id: r.id, stopsBeforeMain: firstMain, contentStops: content.length, backwardJumps: back,
    noOutline: content.filter((c) => /none|0px/.test(c.outline)).map((c) => `${c.tag}:${c.text}`),
    posTabindex: content.filter((c) => Number(c.tabindex) > 0).length,
    first: content.slice(0, 4).map((c) => `${c.tag}:${c.text}`),
  })
}
fs.writeFileSync(`${a.out}/focus.json`, JSON.stringify(out, null, 1))
await browser.close()
console.log('focus done', out.length, 'routes')
