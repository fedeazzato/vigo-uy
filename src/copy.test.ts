// The site's names and words (CLAUDE.md «Language rule», site UX audit SW-11), read from the sources:
//  1. the product is «WikiVigo» in running text; the full name «Wiki Vigo Uruguay» only where the header, the home heading and
//     the manifest need it;
//  2. no visible «vehículo» (the car is «tu Vigo», the group «la familia»), but for the two labels that are not ours.
import { describe, it, expect } from 'vitest'

const SOURCES = import.meta.glob<string>(
  ['./**/*.{ts,tsx,json}', '!./**/*.test.*', '!./lib/database.types.ts', '../public/legal/**/*.html', '../index.html'],
  { query: '?raw', import: 'default', eager: true }
)
const CONFIG = import.meta.glob<string>(['../vite.config.ts'], { query: '?raw', import: 'default', eager: true })

function file(path: string): string {
  return path.split('/').pop() ?? path
}

// A line that is only a comment is not shown to anyone.
function code(text: string): string {
  return text
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\/\*|\*|\{\/\*)/.test(l))
    .join('\n')
}

describe('names and words', () => {
  it('reads the sources', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(200)
    expect(Object.keys(CONFIG)).toHaveLength(1)
  })

  it('«Wiki Vigo» (two words) is only the header, the home heading and the manifest', () => {
    // Layout.tsx: the sidebar's «Wiki Vigo» / «Uruguay» and the phone header; HomePage.tsx: the heading; vite.config.ts: the app name
    const ALLOWED = new Set(['Layout.tsx', 'HomePage.tsx', 'vite.config.ts'])
    const offenders = Object.entries({ ...SOURCES, ...CONFIG })
      .filter(([path, text]) => !ALLOWED.has(file(path)) && /Wiki Vigo/.test(code(text)))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('«vehículo» is not shown, except in the car’s own label and the spec sheet', () => {
    // errors.ts keeps it in the server sentences it matches and rewords (serverWording.test.ts)
    const ALLOWED: Record<string, RegExp> = {
      'errors.ts': /vehículo/g,
      'PrepareCarPage.tsx': /Información del vehículo/g,
      'FichaTecnicaPage.tsx': /Identificación del vehículo/g,
    }
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      // the curated guides (src/data) talk about cars in general, not about the shared group
      if (path.startsWith('./data/')) continue
      const allowed = ALLOWED[file(path)]
      const shown = code(text)
      const left = (allowed ? shown.replace(allowed, '') : shown).match(/[^\n]*[Vv]ehículo[^\n]*/g)
      if (left) offenders.push(`${file(path)}: ${left[0].trim().slice(0, 90)}`)
    }
    expect(offenders).toEqual([])
  })

  it('the family has an administrator, never a «creador» (#213, the lead’s decision Q15)', () => {
    // errors.ts matches the server's old sentences («quien creó el vehículo») to reword them
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      if (path.startsWith('./data/')) continue
      const shown = code(text).replace(file(path) === 'errors.ts' ? /[Qq]uien creó el vehículo/g : /$^/g, '')
      const left = shown.match(/[^\n]*(creador|[Qq]uien (la )?creó|creaste este grupo)[^\n]*/g)
      if (left) offenders.push(`${file(path)}: ${left[0].trim().slice(0, 90)}`)
    }
    expect(offenders).toEqual([])
  })
})

// Restarting the screen (#173): a long press of the Mode button on the right side of the steering wheel ([car] lead's report,
// 2026-12-06, seen once, so the time is «unos 6 segundos»). This car has no key in an ignition: no text sends the owner there.
describe('restarting the screen', () => {
  const TIP = 'mantené apretado unos 6 segundos el botón «Mode» del lado derecho del volante'
  const oneLine = (text: string) => text.split(/\s+/).join(' ').toLowerCase()

  it('the FAQ, Mantenimiento, the installer steps and the Glosario say how', () => {
    for (const name of ['tech-faq.json', 'mantenimiento.json', 'PrepareCarPage.tsx', 'glossary.ts']) {
      const entry = Object.entries(SOURCES).find(([path]) => file(path) === name)
      expect(entry, name).toBeDefined()
      expect(oneLine(entry?.[1] ?? ''), name).toContain(TIP.toLowerCase())
    }
  })

  it('no text names the MODE button without its place and time, nor a key in an ignition', () => {
    const offenders: string[] = []
    for (const [path, text] of Object.entries(SOURCES)) {
      for (const line of code(text).split('\n')) {
        if (/botón MODE/.test(line) || /llave (del|de) contacto|llave de arranque|(sacá|sacar|retirá) la llave|ignición|próximo arranque/i.test(line)) {
          offenders.push(`${file(path)}: ${line.trim().slice(0, 90)}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
