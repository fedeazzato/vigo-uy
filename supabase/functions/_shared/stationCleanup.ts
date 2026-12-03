// Name and city cleanup of the stations the Open Charge Map proxy serves (specs/ocm-proxy.md D9, issue #79).
//
// The name rules are the ones reviewed by hand and applied to the seeded Uruguayan stations in migration 0035
// (specs/charging-stations-filters-and-cleanup.md): OCM contributors prefix a station's name with its operator
// ("[DMC] Estación Mercedes", "UTE Joanicó"), which is pure duplication once the station is shown under that operator. The rule
// strips ONE leading bracketed tag or plain label, matched against THAT station's own operator only (case- and accent-insensitive,
// the longest label first, a separator such as `-` or `|` after the label goes with it, double spaces collapsed); a name that merely starts with another operator's word, or is a brand / host
// name, stays. It works for any country: the labels come from the station's own operator title as OCM carries it (`eOne (UY)`, `DMC Mobility`,
// `YPF (AR)`), not from a list of networks (labelsForOperator).
//
// Pure TypeScript with no imports besides the city list: Deno (the Edge Function), Vitest and the web load it as it is. The tile
// cache keeps OCM's names as OCM wrote them, so a change to these rules applies to everything already cached.
import { canonicalUyCity } from './uyCities.ts'

/** Spelled-out country suffixes OCM contributors add to an operator tag: "[UTE Uruguay]", "UTE Uruguay Joanicó". */
const COUNTRY_WORDS = ['Uruguay', 'Argentina', 'Brasil', 'Brazil', 'Chile', 'Paraguay', 'Bolivia', 'Perú', 'Peru']

/** Legal-form endings dropped from an operator title to get the label people write ("Evergo S.A." -> "Evergo"). */
const LEGAL_SUFFIX =
  /[\s,]+(?:s\.?\s?a\.?(?:\s?s\.?)?|s\.?\s?r\.?\s?l\.?|s\.?\s?a\.?\s?de\s?c\.?\s?v\.?|ltda\.?|ltd\.?|llc|inc\.?|gmbh|ag|b\.?\s?v\.?|corp\.?|co\.?)$/i

/** A trailing country or region OCM adds to an operator's title: "eOne (UY)", "YPF (AR)", "UTE (Uruguay)". */
const TRAILING_PARENTHETICAL = /\s*\([^()]{1,24}\)\s*$/

/** Words an operator's title often ends with that its station names leave out ("DMC Mobility" -> "[DMC] ..."). */
const GENERIC_WORDS = new Set([
  'mobility', 'movilidad', 'charge', 'charging', 'recharge', 'ev', 'energia', 'energy', 'power',
])

/**
 * Short forms the reviewed station names use that the operator's title does not spell out. Matched on the folded base title:
 * equal to `match`, or starting with it and a space. Add an entry only for a short form seen in real names and checked by a human.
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

/** Lowercase without accents, one output character per input character (so positions line up). */
function foldChar(ch: string): string {
  return ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

function fold(s: string): string {
  return Array.from(s).map(foldChar).join('')
}

function foldTitle(s: string): string {
  return fold(s)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * The operator's title as people write it: without a trailing `(UY)` / `(Uruguay)` and without a legal-form ending
 * ("eOne (UY)" -> "eOne", "Evergo S.A." -> "Evergo"). Empty without an operator.
 */
export function operatorBase(operator: string | null): string {
  let t = operator ? collapse(operator) : ''
  t = collapse(t.replace(TRAILING_PARENTHETICAL, ''))
  t = collapse(t.replace(LEGAL_SUFFIX, ''))
  return t
}

/** What two titles of one operator share: "YPF" and "YPF (AR)" are the same operator. null without one. */
export function operatorKey(operator: string | null): string | null {
  return foldTitle(operatorBase(operator)) || null
}

const isAcronym = (word: string): boolean => /^[A-ZÁÉÍÓÚÑ]{2,6}$/.test(word)

/**
 * The labels one operator's stations may carry in front of their name: its base title; the title without trailing generic words
 * ("DMC Mobility" -> "DMC", "ETIA Charge" -> "ETIA", "Shell Recharge" -> "Shell"); a leading acronym ("DMC Mobility Uruguay" -> "DMC");
 * the reviewed short forms; each also followed by a country word. Never shorter than 2 characters. Deduplicated, longest first.
 * Empty without an operator: a name is never stripped when nobody is known to own the prefix.
 */
export function labelsForOperator(operator: string | null): string[] {
  const base = operatorBase(operator)
  if (!base) return []
  const labels = new Set<string>([base])
  const words = base.split(' ')
  // Dropping trailing generic words: "DMC Mobility", "NES Charge", "UMT EV Charge".
  for (let end = words.length - 1; end >= 1; end--) {
    if (!GENERIC_WORDS.has(foldTitle(words[end]))) break
    labels.add(words.slice(0, end).join(' '))
  }
  // A leading acronym on its own ("DMC Mobility Uruguay" -> "DMC"); a leading ordinary word is not a label (it could be any name).
  if (words.length > 1 && isAcronym(words[0])) labels.add(words[0])
  const folded = foldTitle(base)
  for (const a of OPERATOR_ALIASES) {
    if (folded === a.match || folded.startsWith(a.match + ' ')) for (const l of a.labels) labels.add(l)
  }
  const all = new Map<string, string>()
  for (const label of labels) {
    if (collapse(label).length < 2) continue
    all.set(fold(label), label)
    for (const country of COUNTRY_WORDS) all.set(fold(`${label} ${country}`), `${label} ${country}`)
  }
  return [...all.values()].sort((a, b) => b.length - a.length || a.localeCompare(b))
}

export interface CleanedName {
  name: string
  /** The prefix that was stripped, as written; null when nothing was. */
  removed: string | null
}

/** Characters OCM contributors put between a label and the name: "YPF - Figueroa Alcorta", "Shell Recharge | Recoleta". */
const SEPARATORS = '-–—|:·'

/**
 * How many characters of `name` form `label` followed by a space or a separator (`label - `), comparing case- and accent-insensitively;
 * -1 when the name does not start that way.
 */
function plainPrefixLength(name: string, label: string): number {
  const want = fold(collapse(label))
  const chars = Array.from(name)
  let got = ''
  let i = 0
  while (i < chars.length && got.length < want.length) got += foldChar(chars[i++])
  if (got !== want) return -1
  let j = i
  while (j < chars.length && /\s/.test(chars[j])) j++
  if (j > i) return j
  // No space: only a separator followed by a space counts ("YPF- X" is not "YPFX").
  if (j < chars.length && SEPARATORS.includes(chars[j]) && j + 1 < chars.length && /\s/.test(chars[j + 1])) return j
  return -1
}

/** The station's name without its operator's tag; see the file header. Never returns an empty name. */
export function cleanStationName(raw: string, operator: string | null): CleanedName {
  const name = collapse(raw)
  const labels = labelsForOperator(operator)
  // A name that is only the operator ("DMC Mobility" for DMC Mobility) has nothing left to say once stripped: keep it.
  if (labels.some((l) => fold(collapse(l)) === fold(name))) return { name, removed: null }
  if (name.startsWith('[')) {
    const close = name.indexOf(']')
    if (close > 0) {
      const inner = fold(collapse(name.slice(1, close)))
      if (labels.some((l) => fold(l) === inner)) return strip(name, name.slice(0, close + 1), name.slice(close + 1))
    }
  }
  for (const label of labels) {
    const n = plainPrefixLength(name, label)
    if (n > 0) {
      const chars = Array.from(name)
      let rest = chars.slice(n).join('')
      // A separator after the label goes with it: "YPF - Figueroa Alcorta" -> "Figueroa Alcorta".
      const sep = new RegExp(`^[${SEPARATORS}]\\s+`).exec(rest)
      if (sep) rest = rest.slice(sep[0].length)
      return strip(name, chars.slice(0, n).join('') + (sep ? sep[0] : ''), rest)
    }
  }
  return { name, removed: null }
}

function strip(name: string, prefix: string, rest: string): CleanedName {
  const clean = collapse(rest)
  // Something must be left to name the station ("YPF -" is not a name).
  return /[\p{L}\p{N}]/u.test(clean) ? { name: clean, removed: prefix.trim() } : { name, removed: null }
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
