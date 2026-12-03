// Compare the routes of src/App.tsx with routes.json, so a route added to the site is not forgotten by the audit.
//   node check-routes.mjs [path to App.tsx]       exit 1 when a route is missing from routes.json
import fs from 'node:fs'
import { loadRoutes } from './lib/routes.mjs'

const file = process.argv[2] || new URL('../../src/App.tsx', import.meta.url)
// Drop the element props first: their JSX («<Page />») would end the tag early.
const src = fs.readFileSync(file, 'utf8').replace(/element={<[^}]*}/g, '')
// Rebuild each <Route path="..."> as a full path from the nesting (a path without a leading «/» hangs from its parent).
const paths = new Set()
const stack = []
for (const m of src.matchAll(/<Route\b([^>]*?)(\/?)>|<\/Route>/g)) {
  if (m[0] === '</Route>') { stack.pop(); continue }
  const p = /\bpath="([^"]*)"/.exec(m[1])?.[1]
  const parent = stack.at(-1) ?? ''
  let full = parent
  if (p !== undefined) full = p.startsWith('/') ? p : (parent.replace(/\/$/, '') + '/' + p).replace(/\/$/, '') || '/'
  const index = /\bindex\b/.test(m[1])
  if (p !== undefined || index) paths.add(index ? parent || '/' : full)
  if (!m[2]) stack.push(full)
}
const norm = (p) => p.split('?')[0].replace(/\/[0-9a-f]{8}-[0-9a-f-]{27}\b/g, '/:id')
const listed = new Set(loadRoutes().map((r) => norm(r.path)))
const skip = (p) => p === '*' || p === '/*'
const missing = [...paths].filter((p) => !skip(p) && !listed.has(p) && !listed.has(p.replace(/\/:[a-z]+/g, '/:id')))
console.log(`${paths.size} routes in App.tsx, ${listed.size} in routes.json`)
if (missing.length) { console.log('missing from routes.json (add them, with a fictional id for dynamic segments):\n  ' + missing.join('\n  ')); process.exit(1) }
console.log('routes.json covers every route of App.tsx')
