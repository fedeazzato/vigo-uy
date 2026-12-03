// Run every pass of matrix.json (or --pass name) as scan.mjs children, one per width x theme, `-j` at a time, then the
// keyboard path (focus.mjs), then write the list of tables the site read that the mock has no rows for (<out>/seen.json).
//   node matrix.mjs --out out [-j 4] [--pass main] [--no-focus]
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { parseArgs } from 'node:util'
import { loadMatrix } from './lib/routes.mjs'
import { API } from './lib/browser.mjs'

const { values: a } = parseArgs({ options: { out: { type: 'string', default: 'out' }, j: { type: 'string', short: 'j', default: '4' }, pass: { type: 'string' }, 'no-focus': { type: 'boolean' } } })
fs.mkdirSync(a.out, { recursive: true })
const jobs = []
for (const p of loadMatrix().passes.filter((p) => !a.pass || p.name === a.pass)) {
  for (const theme of p.themes) for (const width of p.widths) {
    jobs.push(['scan.mjs', '--pass', p.name, '--widths', String(width), '--themes', theme, '--out', a.out])
  }
}
if (!a['no-focus'] && !a.pass) jobs.push(['focus.mjs', '--out', a.out])
const run = (args) => new Promise((resolve) => {
  const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] })
  c.stdout.on('data', (d) => process.stdout.write(d))
  c.on('exit', (code) => { if (code) console.error('FAILED', args.join(' ')); resolve(code || 0) })
})
const limit = Math.max(1, Number(a.j))
let failed = 0, next = 0
await Promise.all(Array.from({ length: limit }, async () => { while (next < jobs.length) { if (await run(jobs[next++])) failed++ } }))
try { fs.writeFileSync(`${a.out}/seen.json`, JSON.stringify(await (await fetch(`${API}/__seen`)).json(), null, 1)) } catch { console.error('could not read /__seen: is the server up?') }
console.log(failed ? `${failed} job(s) failed` : 'matrix done')
process.exit(failed ? 1 : 0)
