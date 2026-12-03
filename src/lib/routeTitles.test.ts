import { describe, expect, it } from 'vitest'
import appSource from '../App.tsx?raw'
import {
  NOT_FOUND_TITLE,
  ROUTE_TITLES,
  SITE_NAME,
  documentTitleForPath,
  pageTitleForPath,
} from './routeTitles'

// The pages App.tsx declares, as full paths: every <Route> that renders a page (not a redirect or the 404), with the
// path prefixes of the layout routes it sits in. Read from the source so a new route cannot be forgotten here.
function declaredPagePaths(source: string): string[] {
  const paths: string[] = []
  const prefixes: string[] = []
  const join = (a: string, b: string) => `${a.replace(/\/$/, '')}/${b}`.replace(/\/$/, '') || '/'
  for (const line of source.split('\n')) {
    if (/<\/Route>/.test(line)) {
      prefixes.pop()
      continue
    }
    if (!/<Route\b/.test(line)) continue
    const path = /\bpath="([^"]*)"/.exec(line)?.[1]
    const selfClosing = /\/>\s*$/.test(line)
    const current = prefixes[prefixes.length - 1] ?? ''
    const full = path === undefined ? current : path === '/' ? '/' : join(current || '/', path)
    if (!selfClosing) {
      prefixes.push(full)
      continue
    }
    const isRedirect = /<(Navigate|RedirectKeepState)\b/.test(line)
    if (isRedirect || path === '*') continue
    paths.push(full)
  }
  return paths
}

describe('route titles', () => {
  it('has a title for every page App.tsx declares, and none for a page that does not exist', () => {
    const declared = declaredPagePaths(appSource).sort()
    expect(declared.length).toBeGreaterThan(40) // the parser found the routes
    expect(ROUTE_TITLES.map((r) => r.path).sort()).toEqual(declared)
  })

  it('gives every page its own plain title: no emoji, no site name, no duplicates', () => {
    const titles = ROUTE_TITLES.map((r) => r.title)
    expect(new Set(titles).size).toBe(titles.length)
    for (const title of titles) {
      expect(title).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(title).not.toContain(SITE_NAME)
      expect(title.trim()).toBe(title)
      expect(title.length).toBeGreaterThan(0)
    }
  })

  it('resolves static and parameter paths', () => {
    expect(pageTitleForPath('/carga')).toBe('Carga')
    expect(pageTitleForPath('/costos/abc-123/editar')).toBe('Editar costo de service')
    expect(pageTitleForPath('/costos/seguro/abc-123/editar')).toBe('Editar seguro')
    expect(pageTitleForPath('/cuidar/repuestos')).toBe('Repuestos · Cuidar tu Vigo')
    expect(pageTitleForPath('/')).toBe('Inicio')
  })

  it('uses the 404 title for an address that is not a page', () => {
    expect(pageTitleForPath('/no-existe')).toBe(NOT_FOUND_TITLE)
    expect(pageTitleForPath('/carga/extra')).toBe(NOT_FOUND_TITLE)
  })

  it('writes the whole title as «Página · WikiVigo»', () => {
    expect(documentTitleForPath('/carga')).toBe('Carga · WikiVigo')
    expect(documentTitleForPath('/nada')).toBe('Página no encontrada · WikiVigo')
  })
})
