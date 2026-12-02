// The two credentials (login passkey / Bóveda key) never share a name or an icon on any screen (specs/my-vigo-ia.md F-3, W4, #53).
import { describe, it, expect } from 'vitest'
import { LOGIN_PASSKEY, VAULT_KEY } from './credentials'
import { GLOSSARY } from './glossary'
import { isIconName } from '../components/iconGlyphs'

// `lock` is the Bóveda itself (hub row, page title, checklist), so the key must differ from it too.
const BOVEDA_ICON = 'lock'

// Every source file under src/ (not the tests) as [path, text].
const FILES = Object.entries(
  import.meta.glob<string>('../**/*.{ts,tsx,json}', { query: '?raw', import: 'default', eager: true })
).filter(([path]) => !/\.test\.tsx?$/.test(path))

describe('credentials', () => {
  it("have different names, list titles and icons, and the key's icon is not the Bóveda's", () => {
    expect(LOGIN_PASSKEY.icon).not.toBe(VAULT_KEY.icon)
    expect(new Set([LOGIN_PASSKEY.icon, VAULT_KEY.icon, BOVEDA_ICON]).size).toBe(3)
    // both are drawn glyphs of Icon.tsx (W6, #54), not emoji
    expect(isIconName(LOGIN_PASSKEY.icon) && isIconName(VAULT_KEY.icon) && isIconName(BOVEDA_ICON)).toBe(true)
    const names = [LOGIN_PASSKEY.name, LOGIN_PASSKEY.devicesTitle, VAULT_KEY.name, VAULT_KEY.listTitle].map((n) =>
      n.toLowerCase()
    )
    expect(new Set(names).size).toBe(names.length)
  })

  it('each says it is not the other (the «no es lo mismo que…» lines)', () => {
    expect(LOGIN_PASSKEY.notTheSame).toMatch(/^No es lo mismo que la llave de la Bóveda/)
    expect(VAULT_KEY.notTheSame).toContain(`«${LOGIN_PASSKEY.name}»`)
  })

  it('the old shared name «llave de acceso» is on no card, button or page text of the login or the Bóveda', () => {
    expect(FILES.length).toBeGreaterThan(100) // the glob found the sources
    // Left on purpose: src/lib/vault/ (error messages of the Bóveda, outside the copy-only scope of W4: only its screens' own
    // copy changed, specs/my-vigo-ia.md «W4 as built») and the Google/Waze step of «Preparar el auto» (Google's own passkey).
    const left = (path: string) => path.includes('/vault/') || path.endsWith('/PrepareCarPage.tsx')
    const offenders = FILES.filter(([path]) => !left(path))
      .filter(([, text]) => /llaves? de acceso|Acceso rápido/i.test(text))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('no source hard-codes either credential icon: every screen takes it from lib/credentials', () => {
    // The login passkey keeps its emoji only on the login page (outside Mi Vigo), read from credentials.emoji.
    const glyphs = [LOGIN_PASSKEY.icon, VAULT_KEY.icon].map((n) => new RegExp(`(icon|name)=["'{]+${n}\b`))
    const offenders = FILES.filter(([path]) => !path.endsWith('/credentials.ts'))
      .filter(([, text]) => text.includes(LOGIN_PASSKEY.emoji) || text.includes('🗝') || glyphs.some((g) => g.test(text)))
      .map(([path]) => path)
    expect(offenders).toEqual([])
  })

  it('the glossary explains each credential in its own entry, and each says it is not the other', () => {
    const login = GLOSSARY.find((t) => t.id === 'entrar-sin-codigo')
    const vault = GLOSSARY.find((t) => t.id === 'llave-de-la-boveda')
    expect(login?.word).toContain(LOGIN_PASSKEY.name)
    expect(vault?.word).toBe(VAULT_KEY.name)
    expect(login?.definition).toMatch(/No es lo mismo/)
    expect(vault?.definition).toMatch(/no es lo mismo/)
  })
})
