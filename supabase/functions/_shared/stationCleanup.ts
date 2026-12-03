// Name and city cleanup of the stations the Open Charge Map proxy serves (specs/ocm-proxy.md D9, issue #79).
//
// The name rules are the ones reviewed by hand and applied to the seeded Uruguayan stations in migration 0035
// (specs/charging-stations-filters-and-cleanup.md): OCM contributors prefix a station's name with its operator
// ("[DMC] Estación Mercedes", "UTE Joanicó"), which is pure duplication once the station is shown under that operator. The rule
// strips ONE leading bracketed tag or plain label, matched against THAT station's own operator only (case-insensitive, the
// longest label first, double spaces collapsed); a name that merely starts with another operator's word, or is a brand / host
// name, stays. It works for any country: the label comes from the station's own operator, not from a list of networks.
//
// Pure TypeScript with no imports besides the city list: Deno (the Edge Function), Vitest and the web load it as it is. The tile
// cache keeps OCM's names as OCM wrote them, so a change to these rules applies to everything already cached.
import { canonicalUyCity } from './uyCities.ts'

/** Spelled-out country suffixes OCM contributors add to an operator tag: "[UTE Uruguay]", "UTE Uruguay Joanicó". */
const COUNTRY_WORDS = ['Uruguay', 'Argentina', 'Brasil', 'Brazil', 'Chile', 'Paraguay', 'Bolivia', 'Perú', 'Peru']

/** Legal-form endings dropped from an operator title to get the label people write ("Evergo S.A." -> "Evergo"). */
const LEGAL_SUFFIX =
  /[\s,]+(?:s\.?\s?a\.?(?:\s?s\.?)?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?de\s?c\.?\s?v\.?|ltda\.?|ltd\.?|llc|inc\.?|gmbh|ag|b\.?\s?v\.?|corp\.?|co\.?)$/i

/**
 * Short forms the reviewed station names use that the operator's title does not spell out. Matched on the folded title: equal to
 * `match`, or starting with it and a space. Add an entry only for a short form seen in real names and checked by a human.
 */
export const OPERATOR_ALIASES: readonly { match: string; labels: readonly string[] }[] = [
  { match: 'ute', labels: ['UTE'] },
  { match: 'eve move', labels: ['EVE'] },
  { match: 'nes charge', labels: ['NES'] },
  { match: 'umt ev charge', labels: ['UMT'] },
]

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function foldTitle(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * The labels one operator's stations may carry in front of their name: its title, the title without a legal-form ending, the
 * reviewed short forms, each also followed by a country word; deduplicated, longest first. Empty without an operator: a name is
 * never stripped when nobody is known to own the prefix.
 */
export function labelsForOperator(operator: string | null): string[] {
  const title = operator ? collapse(operator) : ''
  if (!title) return []
  const base = new Set<string>([title])
  const noLegal = collapse(title.replace(LEGAL_SUFFIX, ''))
  if (noLegal) base.add(noLegal)
  const folded = foldTitle(noLegal || title)
  for (const a of OPERATOR_ALIASES) {
    if (folded === a.match || folded.startsWith(a.match + ' ')) for (const l of a.labels) base.add(l)
  }
  const all = new Map<string, string>()
  for (const label of base) {
    all.set(label.toLowerCase(), label)
    for (const country of COUNTRY_WORDS) {
      const withCountry = `${label} ${country}`
      all.set(withCountry.toLowerCase(), withCountry)
    }
  }
  return [...all.values()].sort((a, b) => b.length - a.length || a.localeCompare(b))
}

export interface CleanedName {
  name: string
  /** The prefix that was stripped, as written; null when nothing was. */
  removed: string | null
}

/** The station's name without its operator's tag; see the file header. Never returns an empty name. */
export function cleanStationName(raw: string, operator: string | null): CleanedName {
  const name = collapse(raw)
  const labels = labelsForOperator(operator)
  for (const label of labels) {
    const m = new RegExp(`^\\[\\s*${escapeRegExp(label)}\\s*\\]\\s*`, 'i').exec(name)
    if (m) return strip(name, m[0])
  }
  for (const label of labels) {
    const m = new RegExp(`^${escapeRegExp(label)}\\s+`, 'i').exec(name)
    if (m) return strip(name, m[0])
  }
  return { name, removed: null }
}

function strip(name: string, prefix: string): CleanedName {
  const rest = collapse(name.slice(prefix.length))
  return rest ? { name: rest, removed: prefix.trim() } : { name, removed: null }
}

/** A trailing "1/4", "2 de 4", "(3/4)" or "- 2" that numbers the posts of one site. */
const TRAILING_COUNTER =
  /(?:\s*[-–·]\s*)?\s*\(?\s*#?\d{1,2}\s*(?:\/|\s+de\s+|\s+of\s+)\s*\d{1,2}\s*\)?\s*$|\s+#?\d{1,2}$/i

/** The name without a numbering of posts ("Car One 1/4" -> "Car One"); unchanged when stripping would leave nothing. */
export function withoutCounter(name: string): string {
  const stripped = collapse(name.replace(TRAILING_COUNTER, ''))
  return stripped || name
}

/**
 * OCM's town as shown: for Uruguay in UY_CITIES canonical casing when it is in the list, otherwise as OCM wrote it (trimmed).
 * Nothing is flagged or guessed here: this is the serving path, not a write.
 */
export function townFor(town: string | null, country: string | null): string | null {
  if (!town) return null
  const t = collapse(town)
  if (!t) return null
  if (country === 'UY') return canonicalUyCity(t) ?? t
  return t
}
