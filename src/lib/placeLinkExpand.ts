// «Enviar al auto» from a shared link (specs/car-navigate-b2.md R6): a Google or Apple Maps short link is expanded by the Edge Function
// `place-link` (specs/place-link-function.md), then parsed again; a name or an address goes to the Nominatim search. Every failure,
// including the function not being deployed yet, ends as «not recognized» and the page offers the search.
import { supabase } from './supabaseClient'
import { searchPlaces, type FoundPlace } from './nominatimGeocoding'
import { SHARED_LABEL_FALLBACK, parsePlace } from './placeLink'

/** The expanded Maps URL, or null (not signed in, not deployed, a link it refuses, a timeout). Never throws. */
export async function expandShortLink(url: string): Promise<string | null> {
  if (!supabase) return null
  try {
    const result = await supabase.functions.invoke('place-link', { method: 'POST', body: { url } })
    if (result.error) return null
    const data = result.data as { ok?: unknown; url?: unknown } | null
    return data?.ok === true && typeof data.url === 'string' ? data.url : null
  } catch {
    return null
  }
}

export type ResolvedPlace =
  | { kind: 'found'; place: FoundPlace }
  | { kind: 'choose'; places: FoundPlace[] }
  /** `query`: the words we got, to prefill the search box. */
  | { kind: 'none'; query: string }

export interface ResolveDeps {
  expand: (url: string) => Promise<string | null>
  search: (query: string) => Promise<FoundPlace[]>
}

const DEFAULT_DEPS: ResolveDeps = { expand: expandShortLink, search: searchPlaces }

function found(lat: number, lon: number, label: string | null): ResolvedPlace {
  const name = label ?? SHARED_LABEL_FALLBACK
  return { kind: 'found', place: { lat, lon, label: name, detail: name } }
}

/** A shared or typed text → a place, a list to pick from, or nothing (with the words for the search box). */
export async function resolvePlace(input: string, deps: ResolveDeps = DEFAULT_DEPS): Promise<ResolvedPlace> {
  let parsed = parsePlace(input)
  let hint: string | null = null
  if (parsed.kind === 'short') {
    hint = parsed.label
    const expanded = await deps.expand(parsed.url)
    if (!expanded) return { kind: 'none', query: hint ?? '' }
    parsed = parsePlace(expanded)
  }
  if (parsed.kind === 'point') return found(parsed.lat, parsed.lon, parsed.label ?? hint)
  if (parsed.kind === 'query') {
    const places = await deps.search(parsed.text)
    return places.length > 0 ? { kind: 'choose', places } : { kind: 'none', query: parsed.text }
  }
  return { kind: 'none', query: hint ?? '' }
}
