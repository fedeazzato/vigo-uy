// Station-name cleanup rules of the monthly Open Charge Map re-sync (specs/ocm-monthly-resync.md, issue #79).
//
// The rules are the ones applied by hand in migration 0035 (specs/charging-stations-filters-and-cleanup.md): strip the
// redundant network tag OCM contributors put in front of a station name ("[DMC] Estación Mercedes", "UTE Joanicó"), matched
// against THAT row's own network only. Pure TypeScript: no Supabase, no network, no Node APIs, so the Vitest suite pins it
// against the 59 reviewed before/after pairs (fixtures/nameCleanup.json) and the Node script imports it as it is.

/**
 * Labels a station of each network may carry in front of its name, as OCM contributors write them (matched case-insensitively,
 * longest first). Only a network's OWN labels are ever stripped from its stations. The network's display name from
 * `charging_networks` is added by `labelsForNetwork`.
 */
export const NETWORK_LABELS: Readonly<Record<string, readonly string[]>> = {
  ute: ['UTE Uruguay', 'UTE'],
  eone: ['EOne'],
  dmc: ['DMC'],
  evergo: ['Evergo'],
  eosvolt: ['Eosvolt', 'Eos Volt'],
  'eve-move': ['Eve Move', 'EVE'],
  nes: ['NES Charge', 'NES'],
  umt: ['UMT EV Charge', 'UMT'],
}

export type NameFlag =
  /** A leading `[tag]` that is not one of the row's own network labels: never stripped, a human decides. */
  | 'foreign-tag'
  /** The name is only a network label: stripping it would leave nothing, so the name is kept. */
  | 'only-label'

export interface CleanName {
  name: string
  /** The prefix that was removed, as written; null when nothing was stripped. */
  removed: string | null
  flags: NameFlag[]
}

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** The labels to strip for one network: the static table plus its display name, deduplicated, longest first. */
export function labelsForNetwork(slug: string, networkName?: string | null): string[] {
  const all = [...(NETWORK_LABELS[slug] ?? []), ...(networkName ? [networkName] : [])].map(collapse).filter(Boolean)
  const seen = new Set<string>()
  const unique: string[] = []
  for (const label of all) {
    const key = label.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(label)
  }
  return unique.sort((a, b) => b.length - a.length || a.localeCompare(b))
}

/**
 * Cleans an OCM station name for a station of one network. Strips ONE leading prefix: a bracketed tag `[label]` or a plain
 * `label ` (case-insensitive, the longest label first so `UTE Uruguay` does not leave a dangling `Uruguay`), then collapses runs of
 * whitespace. A name that merely starts with another operator's word, or that is a brand / host name, is left as it is.
 */
export function cleanStationName(raw: string, labels: readonly string[]): CleanName {
  const name = collapse(raw)
  const flags: NameFlag[] = []
  const ordered = [...labels].map(collapse).filter(Boolean).sort((a, b) => b.length - a.length)

  for (const label of ordered) {
    const bracket = new RegExp(`^\\[\\s*${escapeRegExp(label)}\\s*\\]\\s*`, 'i').exec(name)
    if (bracket) return stripped(name, bracket[0], flags)
  }
  for (const label of ordered) {
    const plain = new RegExp(`^${escapeRegExp(label)}\\s+`, 'i').exec(name)
    if (plain) return stripped(name, plain[0], flags)
  }
  if (ordered.some((label) => label.toLowerCase() === name.toLowerCase())) flags.push('only-label')
  else if (/^\[[^\]]{1,40}\]\s*\S/.test(name)) flags.push('foreign-tag')
  return { name, removed: null, flags }
}

function stripped(name: string, prefix: string, flags: NameFlag[]): CleanName {
  const rest = collapse(name.slice(prefix.length))
  if (!rest) return { name, removed: null, flags: [...flags, 'only-label'] }
  return { name: rest, removed: prefix.trim(), flags }
}
