import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import type { Model, Color } from '../types'

export type { Model, Color }
type Theme = 'light' | 'dark' | null // null = follow system
export type EffectiveTheme = 'light' | 'dark'

export const MODELS: Model[] = ['E2', 'E2+']
export const COLORS: Color[] = ['Blanco', 'Verde', 'Gris', 'Beige', 'Negro', 'Naranja']

export const COLOR_HEX: Record<Color, string> = {
  Blanco: '#EEEEE6',
  Verde: '#7A924E', // olive green
  Gris: '#B8BCBF', // silver
  Beige: '#FFEFD6', // light sand
  Negro: '#1C1C1C',
  Naranja: '#E8672A', // vivid orange
}

// CSS border value for each color swatch/dot, or null if no border needed
export const COLOR_BORDER: Record<Color, string | null> = {
  Blanco: 'var(--border-strong)',
  Verde: null,
  Gris: 'var(--border-strong)',
  Beige: 'var(--border-strong)',
  Negro: 'var(--swatch-dark-border)',
  Naranja: null,
}

// Whether the swatch label/checkmark needs dark text for contrast
export const COLOR_DARK_TEXT: Record<Color, boolean> = {
  Blanco: true,
  Verde: true, // olive is light enough for dark text
  Gris: true, // silver is light
  Beige: true,
  Negro: false,
  Naranja: true,
}

const STORAGE_KEY = 'vigo-prefs'

interface Prefs {
  model: Model | null
  color: Color | null
  theme: Theme
}

interface UserPrefsContextValue extends Prefs {
  effectiveTheme: EffectiveTheme
  setModel: (m: Model) => void
  setColor: (c: Color) => void
  setTheme: (t: Theme) => void
  clear: () => void
}

const UserPrefsContext = createContext<UserPrefsContextValue | null>(null)

function load(): Prefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Prefs>
      return { model: parsed.model ?? null, color: parsed.color ?? null, theme: parsed.theme ?? null }
    }
  } catch {
    /* ignore */
  }
  return { model: null, color: null, theme: null }
}

function save(prefs: Prefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    /* storage unavailable (private mode, full): the choice still holds for this visit */
  }
}

export function UserPrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(load)
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  // A patch on the latest prefs, not on this render's copy: two setters called in the same tick (the car's model and color
  // applied together by ProfilePrefsSync) must both stick.
  function update(patch: Partial<Prefs>) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch }
      save(next)
      return next
    })
  }

  // Only used as a fallback until the user explicitly picks Claro/Oscuro
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', listener)
    return () => mq.removeEventListener('change', listener)
  }, [])

  const effectiveTheme: EffectiveTheme = prefs.theme ?? (systemDark ? 'dark' : 'light')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', effectiveTheme)
    // Browser chrome (mobile address bar, PWA title bar) follows the page
    // background token of the active theme: car night black / car day gray.
    const pageBg = getComputedStyle(document.documentElement).getPropertyValue('--surface-secondary').trim()
    if (pageBg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pageBg)
  }, [effectiveTheme])

  return (
    <UserPrefsContext.Provider
      value={{
        ...prefs,
        effectiveTheme,
        setModel: (model) => update({ model }),
        setColor: (color) => update({ color }),
        setTheme: (theme) => update({ theme }),
        clear: () => update({ model: null, color: null, theme: null }),
      }}
    >
      {children}
    </UserPrefsContext.Provider>
  )
}

export function useUserPrefs(): UserPrefsContextValue {
  const ctx = useContext(UserPrefsContext)
  if (!ctx) throw new Error('useUserPrefs must be used within UserPrefsProvider')
  return ctx
}
