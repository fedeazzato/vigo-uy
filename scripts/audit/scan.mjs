// Capture and measure routes: one browser, one context per width x theme, every selected route rendered and scanned.
//   node scan.mjs --pass main --out out            (a pass of matrix.json; matrix.mjs runs them all in parallel)
//   node scan.mjs --scenario in --widths 390,1280 --themes dark --routes mi-vigo,kind:public --out out [--shots] [--deep]
// Writes <out>/scan_<name>_<width>_<theme>.json (one object per route, see lib/pagescan.mjs) and, with --shots, <out>/<id>_<width>_<theme>_<scenario>.png.
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { launch, newContext, goto } from './lib/browser.mjs'
import { loadRoutes, loadMatrix, selectRoutes } from './lib/routes.mjs'
import { pageScan } from './lib/pagescan.mjs'
import { hoverScan } from './lib/hoverscan.mjs'

const { values: a } = parseArgs({
  options: {
    pass: { type: 'string' }, scenario: { type: 'string' }, widths: { type: 'string' }, themes: { type: 'string' }, routes: { type: 'string' },
    out: { type: 'string', default: 'out' }, shots: { type: 'boolean' }, deep: { type: 'boolean' }, name: { type: 'string' },
  },
})
const pass = a.pass ? loadMatrix().passes.find((p) => p.name === a.pass) : {}
if (a.pass && !pass) throw new Error(`no pass «${a.pass}» in matrix.json`)
const scenario = a.scenario ?? pass.scenario ?? 'in'
const widths = (a.widths ? a.widths.split(',').map(Number) : pass.widths) ?? [390, 1280]
const themes = (a.themes ? a.themes.split(',') : pass.themes) ?? ['dark']
const SHOTS = a.shots ?? pass.shots ?? false
const DEEP = a.deep ?? pass.deep ?? false
const name = a.name ?? a.pass ?? scenario
const routes = selectRoutes(loadRoutes(), a.routes ?? pass.routes ?? 'all')
if (!routes.length) throw new Error('no routes selected')
fs.mkdirSync(a.out, { recursive: true })

const browser = await launch()
for (const theme of themes) {
  for (const width of widths) {
    const ctx = await newContext(browser, { scenario, width, theme })
    const page = await ctx.newPage()
    const consoleErrs = []
    page.on('console', (m) => { if (m.type() === 'error') consoleErrs.push(m.text().slice(0, 160)) })
    page.on('pageerror', (e) => consoleErrs.push('PAGEERROR ' + String(e).slice(0, 160)))
    const results = []
    for (const r of routes) {
      consoleErrs.length = 0
      const t0 = Date.now()
      try { await goto(page, r.path, r.wait) } catch (e) { results.push({ route: r.path, id: r.id, width, theme, scenario, error: String(e).slice(0, 200) }); continue }
      const scan = await page.evaluate(pageScan)
      Object.assign(scan, { route: r.path, id: r.id, kind: r.kind, expectErrors: !!r.expectErrors, width, theme, scenario, finalHash: scan.hash, consoleErrs: consoleErrs.slice(0, 5) })
      if (r.interact) { try { await page.evaluate(r.interact) } catch { /* the interaction is optional */ } }
      if (DEEP && width >= 700) {
        await page.mouse.move(0, 0)
        scan.hover = await hoverScan(page)
        await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0) })
      }
      if (SHOTS) await page.screenshot({ path: `${a.out}/${r.id}_${width}_${theme}_${scenario}.png`, fullPage: width < 700 || r.full === true, type: 'png' }).catch(() => {})
      scan.ms = Date.now() - t0
      results.push(scan)
    }
    fs.writeFileSync(`${a.out}/scan_${name}_${width}_${theme}.json`, JSON.stringify(results))
    await ctx.close()
    console.log('done', name, scenario, width, theme, results.length, 'routes', results.filter((x) => x.error).length, 'errors')
  }
}
await browser.close()
