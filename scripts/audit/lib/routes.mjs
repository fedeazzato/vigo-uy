import fs from 'node:fs'

const here = new URL('..', import.meta.url)
export const loadRoutes = () => JSON.parse(fs.readFileSync(new URL('routes.json', here), 'utf8')).routes.map((r) => ({ ...r, id: routeId(r.path) }))
export const loadMatrix = () => JSON.parse(fs.readFileSync(new URL('matrix.json', here), 'utf8'))

export const routeId = (p) => (p === '/' ? 'home' : p.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '').slice(0, 48))

/** Select routes with a spec: `all`, `kind:public`, `tag:hub`, or a comma list of ids / paths. */
export function selectRoutes(routes, spec = 'all') {
  if (spec === 'all') return routes
  const parts = spec.split(',')
  return routes.filter((r) => parts.some((p) => (p.startsWith('kind:') ? r.kind === p.slice(5) : p.startsWith('tag:') ? (r.tags || []).includes(p.slice(4)) : p === r.id || p === r.path)))
}
