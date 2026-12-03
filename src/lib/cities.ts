// Uruguayan cities and towns offered as suggestions (via CityCombobox) on
// every city input — free text still allowed, so places abroad or missing
// towns can simply be typed. The list itself lives in the module the Open
// Charge Map proxy shares (one list, no drift).
import { UY_CITIES, foldAccents } from '../../supabase/functions/_shared/uyCities'

export { UY_CITIES, foldAccents }

// Spanish connector words kept lowercase in title-casing (except as the
// first word) — mirrors how UY_CITIES itself is written: "Punta del Este",
// "San José de Mayo", "Ciudad de la Costa".
const LOWERCASE_CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'y'])

function titleCaseCity(input: string): string {
  return input
    .trim()
    .split(/\s+/)
    .map((word, i) => {
      const lower = word.toLowerCase()
      if (i > 0 && LOWERCASE_CONNECTORS.has(lower)) return lower
      return lower.charAt(0).toUpperCase() + lower.slice(1)
    })
    .join(' ')
}

// UY_CITIES entries whose folded form contains the folded query, capped to
// `limit`. Used to populate CityCombobox's dropdown as the user types.
export function matchCities(query: string, limit = 6): string[] {
  const trimmed = query.trim()
  if (!trimmed) return []
  const folded = foldAccents(trimmed)
  return UY_CITIES.filter((city) => foldAccents(city).includes(folded)).slice(0, limit)
}

// Snaps free text to canonical casing so it visually matches the curated
// list: exact UY_CITIES casing when the value matches one accent/case
// -insensitively, otherwise a Spanish-aware title-case fallback (for
// places not in the list, e.g. trips abroad). Called on blur, not on every
// keystroke, so it never fights the user mid-typing.
export function normalizeCityCasing(input: string): string {
  const trimmed = input.trim()
  if (!trimmed) return trimmed
  const folded = foldAccents(trimmed)
  const canonical = UY_CITIES.find((city) => foldAccents(city) === folded)
  return canonical ?? titleCaseCity(trimmed)
}
