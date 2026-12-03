// Read <out>/scan_*.json (+ focus.json, seen.json) and print what the audit measures, worst first.
//   node summary.mjs [--out out] [--strict]     --strict: exit 1 on a hard failure (overflow, missing h1 / main, skipped heading, render error)
import fs from 'node:fs'
import { parseArgs } from 'node:util'

const { values: a } = parseArgs({ options: { out: { type: 'string', default: 'out' }, strict: { type: 'boolean' } } })
const read = (f) => JSON.parse(fs.readFileSync(`${a.out}/${f}`, 'utf8'))
const files = fs.readdirSync(a.out).filter((f) => /^scan_.*\.json$/.test(f))
if (!files.length) { console.error(`no scan_*.json in ${a.out}: run the scans first`); process.exit(2) }
const all = files.flatMap(read)
const lines = []
const say = (s = '') => lines.push(s)
const uniq = (xs) => [...new Set(xs)]
const where = (xs) => xs.map((x) => `${x.id}@${x.width}${x.theme[0]}`).slice(0, 6).join(', ') + (xs.length > 6 ? ` (+${xs.length - 6})` : '')
let hard = 0

const ok = all.filter((x) => !x.error)
const forced = new Set(['err']) // scenarios where console errors are the point
say(`# Audit summary: ${ok.length} renders (${uniq(ok.map((x) => x.id)).length} routes, widths ${uniq(ok.map((x) => x.width)).sort((p, q) => p - q).join('/')}, scenarios ${uniq(ok.map((x) => x.scenario)).join('/')})`)

const errors = all.filter((x) => x.error)
say(`\n## Render errors: ${errors.length}`)
errors.slice(0, 10).forEach((x) => say(`  ${x.id}@${x.width}: ${x.error}`))
hard += errors.length

const overflow = ok.filter((x) => x.overflowX)
say(`\n## Horizontal overflow: ${overflow.length}`)
overflow.slice(0, 10).forEach((x) => say(`  ${x.id}@${x.width}${x.theme[0]} ${x.scenario}: doc ${x.docW} > ${x.innerW}; ${(x.overflowers || []).join(' | ')}`))
hard += overflow.length

const noMain = ok.filter((x) => !x.hasMain)
const badH1 = ok.filter((x) => x.h1Count !== 1)
const skips = ok.filter((x) => x.headingSkips.length)
say(`\n## Landmarks and headings`)
say(`  no <main>: ${noMain.length} ${where(noMain)}`)
say(`  h1 count != 1: ${badH1.length} ${where(badH1)}`)
say(`  skipped heading level: ${skips.length} ${skips.slice(0, 6).map((x) => `${x.id} ${x.headingSkips.join(',')}`).join('; ')}`)
hard += noMain.length + badH1.length + skips.length

// Touch targets under 44 px, grouped by control signature (class list). Inline links inside running text are exempt (WCAG 2.5.8).
const small = {}
for (const x of ok) for (const [sig, e] of Object.entries(x.small)) { const g = (small[sig] ||= { routes: new Set(), n: 0, minW: 999, minH: 999, sample: e.sample, inline: e.inline, phone: false }); g.routes.add(x.id); g.n += e.n; g.minW = Math.min(g.minW, e.minW); g.minH = Math.min(g.minH, e.minH); g.phone ||= x.width < 700 }
const smallRows = Object.entries(small).filter(([, g]) => !g.inline).sort((p, q) => q[1].routes.size - p[1].routes.size)
say(`\n## Touch targets under 44 px: ${smallRows.length} kinds of control (inline links in text excluded)`)
smallRows.slice(0, 20).forEach(([sig, g]) => say(`  ${sig.slice(0, 70).padEnd(70)} ${String(g.routes.size).padStart(3)} routes  min ${g.minW}x${g.minH}  «${g.sample}»${g.phone ? '' : ' (desktop only)'}`))

const noName = ok.filter((x) => x.noName.length)
say(`\n## Controls without an accessible name: ${noName.length} renders`)
noName.slice(0, 8).forEach((x) => say(`  ${x.id}@${x.width}: ${x.noName.join(', ')}`))
const noAlt = ok.filter((x) => x.imgsNoAlt)
say(`  images without alt: ${noAlt.length} renders ${where(noAlt)}`)

const contrast = {}
for (const x of ok) for (const [k, e] of Object.entries(x.contrastFails)) { const g = (contrast[k] ||= { routes: new Set(), ratio: e.ratio, need: e.need, sample: e.sample }); g.routes.add(x.id); g.ratio = Math.min(g.ratio, e.ratio) }
const contrastRows = Object.entries(contrast).sort((p, q) => q[1].routes.size - p[1].routes.size)
say(`\n## Text contrast under 4.5:1 (3:1 large) over flat fills: ${contrastRows.length} kinds`)
contrastRows.slice(0, 12).forEach(([k, g]) => say(`  ${g.ratio}:1 (need ${g.need}) ${String(g.routes.size).padStart(3)} routes  ${k.slice(0, 80)}  «${g.sample}»`))

const tiny = {}
for (const x of ok) for (const [k, e] of Object.entries(x.tinyText)) (tiny[k] ||= new Set()).add(x.id)
say(`\n## Text under 12 px: ${Object.keys(tiny).length} kinds`)
Object.entries(tiny).slice(0, 8).forEach(([k, s]) => say(`  ${k.slice(0, 70)}  ${s.size} routes`))

const errs = ok.filter((x) => x.consoleErrs.length && !forced.has(x.scenario) && !x.expectErrors)
say(`\n## Console errors outside the error scenario: ${errs.length} renders`)
errs.slice(0, 8).forEach((x) => say(`  ${x.id}@${x.width} ${x.scenario}: ${x.consoleErrs[0]}`))

const emojiBy = new Map()
for (const x of ok) if (x.width === 1280 && x.scenario === 'in' && x.emojiCount && !emojiBy.has(x.id)) emojiBy.set(x.id, x.emojiCount)
say(`\n## Emoji in rendered text (1280, signed in, once per route): ${[...emojiBy.values()].reduce((n, c) => n + c, 0)} text nodes on ${emojiBy.size} routes`)

// Hover scan (deep pass).
const hovered = ok.filter((x) => x.hover)
if (hovered.length) {
  const underlined = {}
  for (const x of hovered) for (const h of x.hover) if (h.hoverUnderline) (underlined[h.key] ||= { buttonLike: h.buttonLike, text: h.text, routes: new Set() }).routes.add(x.id)
  const rows = Object.entries(underlined)
  const controls = rows.filter(([, g]) => g.buttonLike)
  say(`\n## Underline on hover (${hovered.length} renders): ${controls.length} control classes underline (target: 0), ${rows.length - controls.length} text-link classes`)
  controls.slice(0, 12).forEach(([k, g]) => say(`  CONTROL ${k.slice(0, 70)}  ${g.routes.size} routes  «${g.text}»`))
}

if (fs.existsSync(`${a.out}/focus.json`)) {
  const focus = read('focus.json')
  say(`\n## Keyboard path (1280, signed in): stops before the first control in <main>`)
  const byStops = [...focus].sort((p, q) => q.stopsBeforeMain - p.stopsBeforeMain)
  say(`  min ${Math.min(...focus.map((f) => f.stopsBeforeMain))}, max ${byStops[0].stopsBeforeMain} (${byStops[0].id}); routes with no stop in <main>: ${focus.filter((f) => f.stopsBeforeMain < 0).length}`)
  say(`  backward jumps in content: ${focus.filter((f) => f.backwardJumps).length} routes; stops with no outline: ${focus.filter((f) => f.noOutline.length).length} routes; positive tabindex: ${focus.filter((f) => f.posTabindex).length} routes`)
  focus.filter((f) => f.noOutline.length).slice(0, 6).forEach((f) => say(`  no outline on ${f.id}: ${f.noOutline.slice(0, 3).join(' | ')}`))
}

if (fs.existsSync(`${a.out}/seen.json`)) {
  const seen = read('seen.json')
  say(`\n## Mock coverage: tables read without fixtures: ${seen.unmocked.tables.join(', ') || 'none'}; RPCs without a fixture: ${seen.unmocked.rpc.join(', ') || 'none'}`)
}

fs.writeFileSync(`${a.out}/summary.txt`, lines.join('\n') + '\n')
console.log(lines.join('\n'))
if (a.strict && hard) { console.error(`\n${hard} hard failure(s)`); process.exit(1) }
