// Shared fetch layer for community (Supabase-backed) content, used by the
// public wiki pages (Rutas, Costos, Mi Vigo) and the community feed so they
// don't each reimplement fetching, author-name resolution, and error state.
// Every function null-guards `supabase` and resolves to empty results, so the
// pages render curated JSON only when the backend isn't configured.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import { formatCurrency } from './format'
import { purchaseCategoryTitle } from './purchaseCatalog'
import { isFlaky } from '../../supabase/functions/_shared/recentFailures'
import type {
  ChargingCostStat,
  ChargingNetwork,
  ChargingStation,
  CityCostStat,
  CommunitySearchResult,
  CommunityTotals,
  ContentComment,
  ContentReaction,
  InsuranceAddon,
  InsuranceAddonLimitKind,
  InsuranceCostStat,
  InsuranceCoverageLevel,
  InsuranceProvider,
  InsuranceQuote,
  InsuranceQuoteAddon,
  ModelTripStat,
  PartPurchase,
  PublicProfile,
  ReactableContent,
  ServiceEntry,
  StatItem,
  StationConnector,
  StationCurrentType,
  StationReliability,
  TripLog,
  VehicleLeaderboardEntry,
} from '../types'

// ── TTL cache ─────────────────────────────────────────────────────────────
// Pages remount on every navigation and would otherwise refetch the same
// community rows each time (repeated skeletons on mobile, avoidable egress).
// Caching the *promise* also dedupes identical requests fired by components
// mounting simultaneously. Deliberately not a client-cache framework: a TTL
// memo is all this app needs (no new dependency).

const TTL_MS = 60_000
const cache = new Map<string, { promise: Promise<unknown>; at: number }>()

function cached<T>(key: string, fn: () => Promise<T>, failed?: (result: T) => boolean): Promise<T> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.promise as Promise<T>
  const promise = fn().then(
    (result) => {
      // Failures are not cached; the next mount retries.
      if (failed?.(result)) cache.delete(key)
      return result
    },
    (err) => {
      cache.delete(key)
      throw err
    }
  )
  cache.set(key, { promise, at: Date.now() })
  return promise
}

// Call after every successful community-content mutation (insert/update/
// delete/hide) so the next page visit sees fresh data instead of a stale
// 60-second snapshot.
export function invalidateCommunityCache(): void {
  cache.clear()
}

// The static→dynamic gate (audit item D1): curated JSON is placeholder
// filler transcribed from the WhatsApp group; once a section has enough
// real community rows, the community data takes over. Trivial on purpose —
// the value is the uniform convention and the tagged `source` forcing
// callers to render provenance. Thresholds per section are documented in
// specs/CONTENT-MIGRATION.md.
// TODO(D2 hook): thresholds may later count only moderator-verified rows.
export function preferCommunity<T, U>(options: {
  curated: T
  community: U[]
  minSamples: number
}): { source: 'comunidad'; data: U[] } | { source: 'grupo'; data: T } {
  const { curated, community, minSamples } = options
  if (community.length >= minSamples) return { source: 'comunidad', data: community }
  return { source: 'grupo', data: curated }
}

// Moderator-verified rows first, otherwise preserving the given order
// (Array.prototype.sort is stable). Used wherever community content renders
// so "Oficial" entries lead their section.
export function verifiedFirst<T extends { verified: boolean }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Number(b.verified) - Number(a.verified))
}

// ── Fetch helpers ─────────────────────────────────────────────────────────

function fetchPublicTrips(limit: number): Promise<{ trips: TripLog[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ trips: [], error: null })
  return cached(
    `publicTrips:${limit}`,
    async () => {
      const { data, error } = await client
        .from('trip_logs')
        .select('*')
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .limit(limit)
      return { trips: (data ?? []) as TripLog[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

function fetchPublicServiceEntries(
  limit: number
): Promise<{ entries: ServiceEntry[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ entries: [], error: null })
  return cached(
    `publicServiceEntries:${limit}`,
    async () => {
      const { data, error } = await client
        .from('service_entries')
        .select('*')
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .limit(limit)
      return { entries: data ?? [], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

function fetchPublicPartPurchases(
  limit: number
): Promise<{ purchases: PartPurchase[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ purchases: [], error: null })
  return cached(
    `publicPartPurchases:${limit}`,
    async () => {
      const { data, error } = await client
        .from('part_purchases')
        .select('*')
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .limit(limit)
      return { purchases: data ?? [], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

// Resolves author display names through the public_profiles view, which is
// readable without a session (the profiles table is not).
export function fetchAuthorNames(userIds: string[]): Promise<Record<string, string>> {
  const client = supabase
  if (!client || userIds.length === 0) return Promise.resolve({})
  const key = `authorNames:${[...userIds].sort().join(',')}`
  return cached(key, async () => {
    const { data } = await client.from('public_profiles').select('id, display_name').in('id', userIds)
    const map: Record<string, string> = {}
    for (const p of (data ?? []) as PublicProfile[]) map[p.id] = p.display_name
    return map
  })
}

export function fetchCommunityStats(): Promise<{
  cityStats: CityCostStat[]
  modelStats: ModelTripStat[]
  error: string | null
}> {
  const client = supabase
  if (!client) return Promise.resolve({ cityStats: [], modelStats: [], error: null })
  return cached(
    'communityStats',
    async () => {
      const [cityRes, modelRes] = await Promise.all([
        client.from('service_cost_stats_by_city').select('*'),
        client.from('trip_stats_by_model').select('*'),
      ])
      return {
        cityStats: (cityRes.data ?? []) as CityCostStat[],
        modelStats: (modelRes.data ?? []) as ModelTripStat[],
        error: cityRes.error
          ? toFriendlyError(cityRes.error)
          : modelRes.error
            ? toFriendlyError(modelRes.error)
            : null,
      }
    },
    (r) => r.error !== null
  )
}

// Renders the per-city average service cost as StatGrid items, shared by
// Costos, Mantenimiento, and the Comunidad feed so the wording stays in sync.
export function cityCostStatItems(cityStats: CityCostStat[]): StatItem[] {
  return cityStats.map((s) => ({
    value: formatCurrency(s.avg_cost_uyu),
    label: `Costo medio de service en ${s.city} (${s.entry_count})`,
  }))
}

// The fetch-into-state effect that goes with cityCostStatItems, for pages
// that only need the city stats (the feed also needs modelStats and keeps
// its own effect).
export function useCityCostStats(): CityCostStat[] {
  const [cityStats, setCityStats] = useState<CityCostStat[]>([])
  useEffect(() => {
    if (!supabase) return
    void fetchCommunityStats().then(({ cityStats: cs }) => setCityStats(cs))
  }, [])
  return cityStats
}

// Minimum community purchases per category before showing an average price.
const MIN_PURCHASE_PRICE_SAMPLES = 2

export interface PurchaseSection {
  priceStats: StatItem[]
  recentPurchases: PartPurchase[]
}

// Shared by PartsPage/AccessoriesPage: both filter the same part_purchases
// table down to their own category slice (via isPartCategory/
// isAccessoryCategory), then derive the same price-stat and
// recent-purchases lists from it.
export function usePurchaseSection(
  allPurchases: PartPurchase[],
  isInScope: (category: string) => boolean
): PurchaseSection {
  const purchases = useMemo(() => allPurchases.filter((p) => isInScope(p.category)), [allPurchases, isInScope])

  const priceStats = useMemo(() => {
    const byCategory = new Map<string, number[]>()
    for (const p of purchases) {
      const list = byCategory.get(p.category) ?? []
      list.push(p.price_uyu)
      byCategory.set(p.category, list)
    }
    return [...byCategory.entries()]
      .filter(([, prices]) => prices.length >= MIN_PURCHASE_PRICE_SAMPLES)
      .map(([category, prices]) => ({
        value: formatCurrency(prices.reduce((a, b) => a + b, 0) / prices.length),
        label: `Precio medio · ${purchaseCategoryTitle(category)} (${prices.length})`,
      }))
  }, [purchases])

  const recentPurchases = useMemo(() => verifiedFirst(purchases).slice(0, 15), [purchases])

  return { priceStats, recentPurchases }
}

export function fetchLeaderboard(): Promise<{ rows: VehicleLeaderboardEntry[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ rows: [], error: null })
  return cached(
    'leaderboard',
    async () => {
      const { data, error } = await client.from('vehicle_km_leaderboard').select('*')
      return { rows: (data ?? []) as VehicleLeaderboardEntry[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchCommunityTotals(): Promise<{ totals: CommunityTotals | null; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ totals: null, error: null })
  return cached(
    'communityTotals',
    async () => {
      const { data, error } = await client.from('community_totals').select('*').single()
      return { totals: (data as CommunityTotals) ?? null, error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

// ── Charging stations (D4) ────────────────────────────────────────────────

// Providers with their per-network usage instructions (0024). Sorted by
// sort_order: Uruguay first, then AR/BR, 'otro' last.
export function fetchChargingNetworks(): Promise<{ networks: ChargingNetwork[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ networks: [], error: null })
  return cached(
    'chargingNetworks',
    async () => {
      const { data, error } = await client
        .from('charging_networks')
        .select('*')
        .order('sort_order')
        .order('name')
      return { networks: (data ?? []) as ChargingNetwork[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchChargingStations(): Promise<{ stations: ChargingStation[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ stations: [], error: null })
  return cached(
    'chargingStations',
    async () => {
      const { data, error } = await client
        .from('charging_stations')
        .select('*')
        .order('network')
        .order('name')
      return { stations: (data ?? []) as ChargingStation[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchChargingCostStats(): Promise<{ stats: ChargingCostStat[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ stats: [], error: null })
  return cached(
    'chargingCostStats',
    async () => {
      const { data, error } = await client.from('charging_cost_stats').select('*')
      return { stats: (data ?? []) as ChargingCostStat[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchStationReliability(): Promise<{ rows: StationReliability[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ rows: [], error: null })
  return cached(
    'stationReliability',
    async () => {
      const { data, error } = await client.from('station_reliability').select('*')
      return { rows: (data ?? []) as StationReliability[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

// Prices only render at this many real charges; below it the curated text
// stays (see specs/CONTENT-MIGRATION.md).
export const MIN_COST_SAMPLES = 3

// Station-level average preferred; per-network rollup (station_id null) as
// fallback; null when neither reaches the sample floor.
export function pickCostStat(
  stats: ChargingCostStat[],
  network: string,
  stationId: string
): ChargingCostStat | null {
  const station = stats.find((s) => s.station_id === stationId && s.sample_count >= MIN_COST_SAMPLES)
  if (station) return station
  return (
    stats.find((s) => s.network === network && s.station_id === null && s.sample_count >= MIN_COST_SAMPLES) ??
    null
  )
}

export type ReliabilityLevel = 'ok' | 'flaky' | 'unknown'

// >30% failures over >=3 reports in the last 90 days reads as flaky.
export function reliabilityLevel(rel: StationReliability | undefined): ReliabilityLevel {
  if (!rel || rel.report_count < 3) return 'unknown'
  return isFlaky(rel.report_count, rel.failure_ratio) ? 'flaky' : 'ok'
}

export interface NetworkCostStat {
  network: ChargingNetwork
  stat: ChargingCostStat
}

// All network-level rollups (station_id null) that clear the sample floor,
// joined to their network's display info, cheapest first — the "which
// provider is cheapest" view that per-network lookups (pickCostStat,
// ChargingPage's networkAverage) don't answer on their own.
export function networkCostStats(stats: ChargingCostStat[], networks: ChargingNetwork[]): NetworkCostStat[] {
  const bySlug = new Map(networks.map((n) => [n.slug, n]))
  return stats
    .filter((s) => s.station_id === null && s.sample_count >= MIN_COST_SAMPLES && bySlug.has(s.network))
    .map((stat) => ({ network: bySlug.get(stat.network)!, stat }))
    .sort((a, b) => a.stat.avg_cost_per_kwh - b.stat.avg_cost_per_kwh)
}

export interface NewChargingStationInput {
  userId: string
  name: string
  network: string
  city?: string | null
  connector: StationConnector
  currentType: StationCurrentType
  maxPowerKw?: number | null
  accessNotes?: string | null
  lat: number
  lng: number
}

// Shared by CommunityStations' own "+ Agregar estación" form and the trip
// form's inline "link this stop to a real station" affordance — one insert
// shape instead of two.
export async function createChargingStation(
  input: NewChargingStationInput
): Promise<{ station: ChargingStation | null; error: string | null }> {
  const client = supabase
  if (!client) return { station: null, error: null }
  const { data, error } = await client
    .from('charging_stations')
    .insert({
      user_id: input.userId,
      name: input.name,
      network: input.network,
      city: input.city ?? null,
      connector: input.connector,
      current_type: input.currentType,
      max_power_kw: input.maxPowerKw ?? null,
      access_notes: input.accessNotes ?? null,
      lat: input.lat,
      lng: input.lng,
    })
    .select()
    .single()
  if (error) return { station: null, error: toFriendlyError(error) }
  invalidateCommunityCache()
  return { station: data as ChargingStation, error: null }
}

// ── Insurance quotes ─────────────────────────────────────────────────────
// Providers (moderator-curated, mirrors charging_networks), user-submitted
// quotes, and the computed per-(provider, coverage_level) cost average --
// see specs/insurance-quotes.md.

export function fetchInsuranceProviders(): Promise<{ providers: InsuranceProvider[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ providers: [], error: null })
  return cached(
    'insuranceProviders',
    async () => {
      const { data, error } = await client
        .from('insurance_providers')
        .select('*')
        .order('sort_order')
        .order('name')
      return { providers: data ?? [], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchInsuranceQuotes(limit: number): Promise<{ quotes: InsuranceQuote[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ quotes: [], error: null })
  return cached(
    `insuranceQuotes:${limit}`,
    async () => {
      const { data, error } = await client
        .from('insurance_quotes')
        .select('*')
        .eq('is_public', true)
        .order('created_at', { ascending: false })
        .limit(limit)
      return { quotes: (data ?? []) as InsuranceQuote[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export function fetchInsuranceCostStats(): Promise<{ stats: InsuranceCostStat[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ stats: [], error: null })
  return cached(
    'insuranceCostStats',
    async () => {
      const { data, error } = await client.from('insurance_cost_stats').select('*')
      return { stats: (data ?? []) as InsuranceCostStat[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

// Prices only render at this many real quotes; below it the curated text
// stays (see specs/CONTENT-MIGRATION.md). Not exported -- unlike
// MIN_COST_SAMPLES, nothing outside this module needs the raw threshold;
// the two helpers below apply it internally.
const MIN_INSURANCE_SAMPLES = 3

export interface ProviderCostStat {
  provider: InsuranceProvider
  stat: InsuranceCostStat
}

// Per-provider rollups (coverage_level null) that clear the sample floor,
// joined to their provider's display info, cheapest first -- the
// "which insurer is cheapest overall" view, mirrors networkCostStats.
export function insuranceCostStatsByProvider(
  stats: InsuranceCostStat[],
  providers: InsuranceProvider[]
): ProviderCostStat[] {
  const bySlug = new Map(providers.map((p) => [p.slug, p]))
  return stats
    .filter((s) => s.coverage_level === null && s.sample_count >= MIN_INSURANCE_SAMPLES && bySlug.has(s.provider))
    .map((stat) => ({ provider: bySlug.get(stat.provider)!, stat }))
    .sort((a, b) => a.stat.avg_cost_per_year_uyu - b.stat.avg_cost_per_year_uyu)
}

export interface ProviderCoverageCostStat {
  provider: InsuranceProvider
  coverageLevel: InsuranceCoverageLevel
  stat: InsuranceCostStat
}

// Same shape, one level finer: per (provider, coverage_level) rollups.
export function insuranceCostStatsByProviderAndCoverage(
  stats: InsuranceCostStat[],
  providers: InsuranceProvider[]
): ProviderCoverageCostStat[] {
  const bySlug = new Map(providers.map((p) => [p.slug, p]))
  return stats
    .filter((s) => s.coverage_level !== null && s.sample_count >= MIN_INSURANCE_SAMPLES && bySlug.has(s.provider))
    .map((stat) => ({ provider: bySlug.get(stat.provider)!, coverageLevel: stat.coverage_level!, stat }))
    .sort((a, b) => a.stat.avg_cost_per_year_uyu - b.stat.avg_cost_per_year_uyu)
}

// ── Insurance addons (extensible "included at no cost" perks, 0044) ──────
// The catalog (moderator-curated, mirrors insurance_providers) plus the
// per-quote junction table. A moderator adds a perk with one INSERT into
// insurance_addons; the form and quote cards pick it up with no code change.

export function fetchInsuranceAddons(): Promise<{ addons: InsuranceAddon[]; error: string | null }> {
  const client = supabase
  if (!client) return Promise.resolve({ addons: [], error: null })
  return cached(
    'insuranceAddons',
    async () => {
      const { data, error } = await client
        .from('insurance_addons')
        .select('*')
        .order('sort_order')
        .order('badge_label')
      return { addons: (data ?? []) as InsuranceAddon[], error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

// One round trip for a whole page's worth of quotes, grouped by quote_id --
// same batching shape as fetchReactions/fetchComments.
export function fetchInsuranceQuoteAddons(
  quoteIds: string[]
): Promise<{ addonsByQuote: Map<string, InsuranceQuoteAddon[]>; error: string | null }> {
  const client = supabase
  if (!client || quoteIds.length === 0) return Promise.resolve({ addonsByQuote: new Map(), error: null })
  const key = `insuranceQuoteAddons:${[...quoteIds].sort().join(',')}`
  return cached(
    key,
    async () => {
      const { data, error } = await client.from('insurance_quote_addons').select('*').in('quote_id', quoteIds)
      const addonsByQuote = new Map<string, InsuranceQuoteAddon[]>()
      for (const row of data ?? []) {
        const list = addonsByQuote.get(row.quote_id) ?? []
        list.push(row)
        addonsByQuote.set(row.quote_id, list)
      }
      return { addonsByQuote, error: error ? toFriendlyError(error) : null }
    },
    (r) => r.error !== null
  )
}

export interface InsuranceAddonDisplay {
  icon: string
  badgeLabel: string
  limitKind: InsuranceAddonLimitKind
  limitUyu: number | null
  limitCount: number | null
}

// Joins a quote's addon selections to their catalog display info, in
// catalog sort order. Rows whose addon isn't in the given catalog (stale
// cache, deleted addon) are skipped rather than rendered with blanks.
export function insuranceQuoteAddonDisplays(
  rows: InsuranceQuoteAddon[],
  addons: InsuranceAddon[]
): InsuranceAddonDisplay[] {
  const bySlug = new Map(addons.map((a) => [a.slug, a]))
  return rows
    .filter((row) => bySlug.has(row.addon))
    .map((row) => ({ row, def: bySlug.get(row.addon)! }))
    .sort((a, b) => a.def.sort_order - b.def.sort_order)
    .map(({ row, def }) => ({
      icon: def.icon,
      badgeLabel: def.badge_label,
      limitKind: def.limit_kind,
      limitUyu: row.limit_uyu,
      limitCount: row.limit_count,
    }))
}

// Renders one addon's badge text -- "{icon} {badge_label} sin cargo" /
// "hasta $X" / "hasta Nx/año" depending on its limit_kind and whether a
// limit was actually given (falls back to "sin cargo" either way, same
// wording the form's placeholder implies). Shared by InsuranceQuoteCard
// (JSX) and DashboardPage's CSV export (plain text).
export function addonBadgeText(addon: InsuranceAddonDisplay): string {
  if (addon.limitKind === 'cost' && addon.limitUyu != null) {
    return `${addon.icon} ${addon.badgeLabel} hasta ${formatCurrency(addon.limitUyu, 2)}`
  }
  if (addon.limitKind === 'count' && addon.limitCount != null) {
    return `${addon.icon} ${addon.badgeLabel} hasta ${addon.limitCount}x/año`
  }
  return `${addon.icon} ${addon.badgeLabel} sin cargo`
}

export interface InsuranceQuoteAddonSelection {
  addon: string
  limitUyu: number | null
  limitCount: number | null
}

// Replaces a quote's whole addon set (delete then insert) -- simpler than
// diffing/updating individual rows, and matches how the form always submits
// its full current selection rather than an incremental change. Shared by
// both the new-quote and edit-quote submit paths. Returns the *raw*
// Supabase error (not a friendly string): callers compose this into the
// same `run()` a quote insert/update goes through, and useEntrySubmit's
// `submit()` already runs toFriendlyError exactly once on whatever error
// comes out -- pre-friendlying here would just get overwritten by a generic
// fallback when submit() tries to friendly an already-friendly string.
export async function replaceInsuranceQuoteAddons(
  quoteId: string,
  selections: InsuranceQuoteAddonSelection[]
): Promise<{ error: unknown }> {
  const client = supabase
  if (!client) return { error: null }
  const { error: deleteError } = await client.from('insurance_quote_addons').delete().eq('quote_id', quoteId)
  if (deleteError) return { error: deleteError }
  if (selections.length > 0) {
    const { error: insertError } = await client.from('insurance_quote_addons').insert(
      selections.map((s) => ({
        quote_id: quoteId,
        addon: s.addon,
        limit_uyu: s.limitUyu,
        limit_count: s.limitCount,
      }))
    )
    if (insertError) return { error: insertError }
  }
  invalidateCommunityCache()
  return { error: null }
}

// ── Reactions & comments (D5, community content only) ────────────────────
// content_reactions/content_comments (migration 0027) each target exactly
// one of three nullable FK columns; this maps the app-facing `ReactableContent`
// kind to that column name everywhere a raw Supabase call needs it.

type ReactableKind = ReactableContent['kind']

const REACTION_COLUMN: Record<ReactableKind, 'service_entry_id' | 'trip_log_id' | 'part_purchase_id'> = {
  service_entry: 'service_entry_id',
  trip_log: 'trip_log_id',
  part_purchase: 'part_purchase_id',
}

// All three FK columns always present (two undefined) so the return type is
// one exact shape instead of a union of differently-keyed objects -- Supabase's
// insert() typing rejects a union whose members don't all carry the same keys.
function reactionRow(kind: ReactableKind, contentId: string, userId: string) {
  return {
    service_entry_id: kind === 'service_entry' ? contentId : undefined,
    trip_log_id: kind === 'trip_log' ? contentId : undefined,
    part_purchase_id: kind === 'part_purchase' ? contentId : undefined,
    user_id: userId,
  }
}

function commentRow(kind: ReactableKind, contentId: string, userId: string, body: string) {
  return { ...reactionRow(kind, contentId, userId), body }
}

export interface ReactionState {
  counts: Record<string, number>
  likedByMe: Set<string>
}

// One round trip for a whole page's worth of content ids: fetches the raw
// rows (not the content_reaction_counts view) so the count and "did I like
// this" set come from the same query instead of two.
export function fetchReactions(
  kind: ReactableKind,
  ids: string[],
  userId: string | null
): Promise<ReactionState> {
  const client = supabase
  if (!client || ids.length === 0) return Promise.resolve({ counts: {}, likedByMe: new Set() })
  const column = REACTION_COLUMN[kind]
  return cached(`reactions:${kind}:${[...ids].sort().join(',')}`, async () => {
    const { data } = await client.from('content_reactions').select('*').in(column, ids)
    const counts: Record<string, number> = {}
    const likedByMe = new Set<string>()
    for (const row of (data ?? []) as ContentReaction[]) {
      const id = row[column]
      if (!id) continue
      counts[id] = (counts[id] ?? 0) + 1
      if (userId && row.user_id === userId) likedByMe.add(id)
    }
    return { counts, likedByMe }
  })
}

export function fetchComments(kind: ReactableKind, ids: string[]): Promise<ContentComment[]> {
  const client = supabase
  if (!client || ids.length === 0) return Promise.resolve([])
  const column = REACTION_COLUMN[kind]
  return cached(`comments:${kind}:${[...ids].sort().join(',')}`, async () => {
    const { data } = await client
      .from('content_comments')
      .select('*')
      .in(column, ids)
      .order('created_at', { ascending: true })
    return data ?? []
  })
}

// Toggle: insert to like, delete the (unique) row to unlike.
export async function toggleReaction(
  kind: ReactableKind,
  contentId: string,
  userId: string,
  currentlyLiked: boolean
): Promise<{ error: string | null }> {
  const client = supabase
  if (!client) return { error: null }
  const column = REACTION_COLUMN[kind]
  const { error } = currentlyLiked
    ? await client.from('content_reactions').delete().eq(column, contentId).eq('user_id', userId)
    : await client.from('content_reactions').insert(reactionRow(kind, contentId, userId))
  invalidateCommunityCache()
  return { error: error ? toFriendlyError(error) : null }
}

export async function postComment(
  kind: ReactableKind,
  contentId: string,
  userId: string,
  body: string
): Promise<{ error: string | null }> {
  const client = supabase
  if (!client) return { error: null }
  const { error } = await client.from('content_comments').insert(commentRow(kind, contentId, userId, body))
  invalidateCommunityCache()
  return { error: error ? toFriendlyError(error) : null }
}

// Own comment or moderator (enforced by RLS); id is the comment's own uuid.
export async function deleteComment(id: string): Promise<{ error: string | null }> {
  const client = supabase
  if (!client) return { error: null }
  const { error } = await client.from('content_comments').delete().eq('id', id)
  invalidateCommunityCache()
  return { error: error ? toFriendlyError(error) : null }
}

// ── Site search (0028) ───────────────────────────────────────────────────
// Deliberately not run through `cached()`: each call is keyed by a
// free-typed query string with low reuse, so memoizing it would just grow
// the TTL cache with one-off entries instead of saving round trips.

export async function searchCommunityContent(
  query: string,
  limit = 20
): Promise<{ results: CommunitySearchResult[]; error: string | null }> {
  const client = supabase
  if (!client || query.trim() === '') return { results: [], error: null }
  const { data, error } = await client.rpc('search_community_content', {
    search_query: query,
    result_limit: limit,
  })
  return {
    results: (data ?? []) as CommunitySearchResult[],
    error: error ? toFriendlyError(error) : null,
  }
}

export interface CommunityContent {
  trips: TripLog[]
  entries: ServiceEntry[]
  purchases: PartPurchase[]
  names: Record<string, string>
  loading: boolean
  error: string | null
}

// Public trips / service entries / part purchases plus resolved author
// names — the pattern previously inlined in CommunityFeedPage.
export function useCommunityContent(options?: {
  trips?: boolean
  entries?: boolean
  purchases?: boolean
  limit?: number
}): CommunityContent {
  const wantTrips = options?.trips ?? true
  const wantEntries = options?.entries ?? true
  const wantPurchases = options?.purchases ?? false
  const limit = options?.limit ?? 30

  const [trips, setTrips] = useState<TripLog[]>([])
  const [entries, setEntries] = useState<ServiceEntry[]>([])
  const [purchases, setPurchases] = useState<PartPurchase[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!supabase) return
    let cancelled = false

    async function load() {
      const [tripsRes, entriesRes, purchasesRes] = await Promise.all([
        wantTrips ? fetchPublicTrips(limit) : Promise.resolve({ trips: [] as TripLog[], error: null }),
        wantEntries
          ? fetchPublicServiceEntries(limit)
          : Promise.resolve({ entries: [] as ServiceEntry[], error: null }),
        wantPurchases
          ? fetchPublicPartPurchases(limit)
          : Promise.resolve({ purchases: [] as PartPurchase[], error: null }),
      ])
      if (cancelled) return

      setTrips(tripsRes.trips)
      setEntries(entriesRes.entries)
      setPurchases(purchasesRes.purchases)
      setError(tripsRes.error ?? entriesRes.error ?? purchasesRes.error)

      const userIds = [
        ...new Set([
          ...tripsRes.trips.map((t) => t.user_id),
          ...entriesRes.entries.map((e) => e.user_id),
          ...purchasesRes.purchases.map((p) => p.user_id),
        ]),
      ]
      const nameMap = await fetchAuthorNames(userIds)
      if (cancelled) return
      setNames(nameMap)
      setLoading(false)
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [wantTrips, wantEntries, wantPurchases, limit])

  return { trips, entries, purchases, names, loading, error }
}
