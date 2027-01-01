import type { IconName } from './components/Icon'

// Shared primitive types

export type Model = 'E2' | 'E2+'
export type Color = 'Blanco' | 'Verde' | 'Gris' | 'Beige' | 'Negro' | 'Naranja'

export interface TipItem {
  bold?: string
  text: string
}

export interface StatItem {
  value: string
  label: string
  model?: Model | null
}

// ── Charging data ────────────────────────────────────────────────────────────

export type AutonomyStandard = 'CLTC' | 'NEDC' | 'WLTP'

export interface AutonomyEntry {
  km: number
  note: string
}

export interface AutonomyData {
  standards: AutonomyStandard[]
  models: Record<Model, Record<AutonomyStandard, AutonomyEntry>>
  realConsumption: StatItem[]
  disclaimer: string
}

export type SourceTag = 'manual' | 'comunidad'

// Badge color names used by curated JSON (badgeColor fields). The Badge
// primitive maps each to a role: green/amber/red = status, blue = curated /
// official, gray = neutral (src/components/UI.module.css).
export type BadgeColor = 'green' | 'amber' | 'red' | 'blue' | 'gray'

export interface Charger {
  name: string
  badge: string
  badgeColor: BadgeColor
  details: string
  tips?: string
  source?: SourceTag
  // Slug linking the curated card to community charging_stations data, so
  // the computed $/kWh (D4) can render on it once samples exist.
  network?: string
}

export interface PublicChargingData {
  alert: string
  chargers: Charger[]
  alerts: string[]
}

export interface HomeChargingData {
  title: string
  tips: TipItem[]
}

export interface ChargingData {
  stats: StatItem[]
  autonomy: AutonomyData
  homeCharging: HomeChargingData
  publicCharging: PublicChargingData
  v2l: HomeChargingData
  troubleshooting: HomeChargingData
}

// ── Routes data ──────────────────────────────────────────────────────────────

export type StopType = 'origin' | 'destination' | 'charge' | 'warning'

export interface Stop {
  type: StopType
  name: string
  note?: string
  // Community-trip charge stops tell the stop chronologically: arrival
  // battery above the badge, charge details (min · kWh · $) inline with it,
  // departure battery below. Curated JSON stops only use `note`.
  arrivalNote?: string
  chargeDetail?: string
  departureNote?: string
}

export interface Route {
  id: string
  title: string
  distance: string
  difficulty: string
  stops: Stop[]
  tips?: string[]
}

export interface RoutesData {
  generalTips: TipItem[]
  routes: Route[]
}

// ── Costs data ───────────────────────────────────────────────────────────────

export interface PerKmRow {
  label: string
  value: string
  badge?: string
  badgeColor?: BadgeColor
}

export interface ChargeOption {
  label: string
  total: number
  note: string
  base: number
  energy: number
}

export interface ModelFullCharge {
  battery: number
  options: ChargeOption[]
}

export interface RealCase {
  title: string
  km: number
  period: string
  cost: string
  costPerKm: string
  conditions: string
  comparison: string
}

export interface PatentEntry {
  valuation: string
  patent: string
}

export interface PatentData {
  e2: PatentEntry
  e2plus: PatentEntry
  note: string
  policyNotes: string[]
}

export interface InsuranceData {
  range: string
  disclaimer: string
  insurers: string[]
}

export interface CostsData {
  perKm: PerKmRow[]
  fullCharge: Record<Model, ModelFullCharge>
  realCases: RealCase[]
  patent: PatentData
  insurance: InsuranceData
}

// ── Parts catalog data ───────────────────────────────────────────────────────

export interface PartCategory {
  id: string
  icon: IconName
  title: string
  spec?: string
  tips?: TipItem[]
}

export interface PartsData {
  intro: string
  categories: PartCategory[]
}

// ── Accessories data ─────────────────────────────────────────────────────────

export interface Category {
  id: string
  /** A glyph name; absent when the category has no concept to draw. */
  icon?: IconName
  title: string
  items: TipItem[]
}

export interface AccessoriesData {
  categories: Category[]
}

// ── Tech / FAQ data ──────────────────────────────────────────────────────────

export interface TechSection {
  id: string
  icon: IconName
  title: string
  items: TipItem[]
}

export interface FaqEntry {
  id: string
  q: string
  a: string
}

export interface TechFaqData {
  tech: TechSection[]
  faq: FaqEntry[]
}

// ── Ficha técnica data ───────────────────────────────────────────────────────

export interface SpecRow {
  label: string
  value: string
  model?: Model | null
}

export interface SpecGroup {
  id: string
  icon: IconName
  title: string
  rows: SpecRow[]
  note?: string
}

export type LightSeverity = 'danger' | 'warning' | 'info'

export interface WarningLight {
  name: string
  meaning: string
  severity: LightSeverity
}

export interface VinLocation {
  label: string
  text: string
}

export interface FichaTecnicaData {
  specGroups: SpecGroup[]
  warningLights: WarningLight[]
  vinLocations: VinLocation[]
  warranty: TipItem[]
}

// ── Mantenimiento data ───────────────────────────────────────────────────────

export interface ScheduleItem {
  interval: string
  tasks: string[]
}

export interface DealerPriceRow {
  dealer: string
  service: string
  price: string
  note?: string
}

export interface MantenimientoData {
  officialNote: string
  schedule: ScheduleItem[]
  severeConditions: TipItem[]
  dealerPrices: DealerPriceRow[]
  knownIssues: Category[]
  safety: TipItem[]
  warrantyNote: string
}

// ── Supabase-backed shapes (derived from generated DB types) ────────────────
// The base shapes come from src/lib/database.types.ts (regenerate with
// `npm run gen:types` after every migration) so schema drift becomes a
// compile error. Hand-written overrides exist only where we know more than
// the codegen:
//  - `model`/`color` are narrowed from `string` to their union types;
//  - `charging_stops` is jsonb, narrowed to TripChargingStop[] (the cast at
//    the fetch boundary is the only place that shape is asserted);
//  - view columns are all `| null` in codegen (Postgres can't prove view
//    nullability) but several are coalesced/aggregated and never null in
//    practice — NonNullableRow re-tightens those.

import type { Database } from './lib/database.types'

type Tables = Database['public']['Tables']
type Views = Database['public']['Views']

type NonNullableRow<T> = { [K in keyof T]-?: NonNullable<T[K]> }

// ── Auth profile ─────────────────────────────────────────────────────────────

export type Profile = Omit<Tables['profiles']['Row'], 'model' | 'color'> & {
  model: Model | null
  color: Color | null
}

// Minimal author info exposed to everyone (incl. anonymous visitors) through
// the public_profiles view — never the full profiles table. Both columns come
// from NOT NULL profile columns, so the view's codegen nulls are spurious.
export type PublicProfile = NonNullableRow<Views['public_profiles']['Row']>

// ── User-submitted content ───────────────────────────────────────────────────

export type ServiceEntry = Tables['service_entries']['Row']

export type PartPurchase = Tables['part_purchases']['Row']

// ── Reactions & comments (thumbs-up + short comments) ───────────────────────
// Community content only (service_entries, trip_logs, part_purchases) --
// curated JSON (FAQ, routes) is deliberately excluded, see migration 0027.

export type ContentReaction = Tables['content_reactions']['Row']
export type ContentComment = Tables['content_comments']['Row']

// Which content row a reaction/comment targets, expressed without leaking
// the three-nullable-FK-column DB shape into callers. `id` is always the
// target row's own uuid.
export type ReactableContent =
  | { kind: 'service_entry'; id: string }
  | { kind: 'trip_log'; id: string }
  | { kind: 'part_purchase'; id: string }

// Shape of one element of trip_logs.charging_stops (jsonb — no generated
// shape; this is the one hand-maintained DB shape left).
export type TripChargingStop = {
  name: string
  note?: string
  distance_from_previous_km?: number
  arrival_percentage?: number
  departure_percentage?: number
  duration_minutes?: number
  average_speed_kmh?: number
  // D4: what the charge cost. energy_kwh is the charger-billed figure the
  // user read off the equipment (NOT derived from battery percentages —
  // charging losses would overstate $/kWh). Both present -> the stop feeds
  // charging_cost_stats. station_id links a community charging station.
  cost_uyu?: number
  energy_kwh?: number
  station_id?: string
}

// One drive of a trip published from the car (specs/trip-publish.md). An absent figure is unknown, never zero.
export type TripDrive = {
  /** How many of the trip's stops come before it. */
  after_stops: number
  consumption_kwh_100km?: number
  climate_pct?: number
  outside_temp_c?: number
  outside_temp_approx?: boolean
}

// The columns of 0154: optional, because a trip read before that migration (or written by hand) has none.
type TripCarColumns = 'consumption_kwh_100km' | 'distance_approx' | 'climate_pct' | 'outside_temp_c' | 'outside_temp_approx'

export type TripLog = Omit<Tables['trip_logs']['Row'], 'model' | 'charging_stops' | 'drives' | TripCarColumns> &
  Partial<Pick<Tables['trip_logs']['Row'], TripCarColumns>> & {
    model: Model | null
    charging_stops: TripChargingStop[]
    drives?: TripDrive[] | null
  }

// ── Charging stations (D4, community-maintained) ────────────────────────────

// Networks live in the charging_networks table since 0024 (moderators can
// add providers with an INSERT), so the slug is an open string — the FK is
// the real constraint.
export type NetworkCountry = 'UY' | 'AR' | 'BR' | 'otro'

export type ChargingNetwork = Omit<Tables['charging_networks']['Row'], 'country'> & {
  country: NetworkCountry
}
// Pairing with current_type is enforced by a DB constraint (0025):
// Tipo 2 / Tipo 1 are AC, CCS2 / CCS1 are DC, GB/T and Sin cable fit both.
// Keep CONNECTORS_BY_CURRENT (src/lib/stations.ts) in sync.
export type StationConnector = 'Tipo 2' | 'Tipo 1' | 'CCS2' | 'CCS1' | 'GB/T' | 'Sin cable'
export type StationCurrentType = 'AC' | 'DC'
export type StationReportStatus = 'funciono' | 'fallo' | 'ocupado'

export type ChargingStation = Omit<Tables['charging_stations']['Row'], 'connector' | 'current_type'> & {
  connector: StationConnector
  current_type: StationCurrentType
}

// Rolling-365-day average of what members actually paid. station_id is null
// on the per-network rollup rows (GROUPING SETS); everything else is
// aggregate output and never null.
export type ChargingCostStat = Omit<NonNullableRow<Views['charging_cost_stats']['Row']>, 'station_id'> & {
  station_id: string | null
}

export type StationReliability = NonNullableRow<Views['station_reliability']['Row']>

// ── Insurance quotes (community-submitted) ──────────────────────────────────

export type InsuranceCoverageLevel =
  'soa' | 'terceros' | 'terceros_completo' | 'todo_riesgo_franquicia' | 'todo_riesgo_sin_franquicia'

export const INSURANCE_COVERAGE_LABELS: Record<InsuranceCoverageLevel, string> = {
  soa: 'SOA (obligatorio)',
  terceros: 'Responsabilidad Civil (Terceros)',
  terceros_completo: 'Terceros Completo',
  todo_riesgo_franquicia: 'Todo Riesgo con Deducible',
  todo_riesgo_sin_franquicia: 'Todo Riesgo sin Deducible',
}

export type InsuranceZone = 'montevideo' | 'area_metropolitana' | 'interior'

export const INSURANCE_ZONE_LABELS: Record<InsuranceZone, string> = {
  montevideo: 'Montevideo',
  area_metropolitana: 'Área Metropolitana (Canelones/San José)',
  interior: 'Interior',
}

// Providers live in the insurance_providers table (moderators can add more
// with an INSERT), so the slug is an open string -- the FK is the real
// constraint, same as ChargingNetwork.
export type InsuranceProvider = Tables['insurance_providers']['Row']

export type InsuranceQuote = Omit<
  Tables['insurance_quotes']['Row'],
  'coverage_level' | 'zone' | 'cost_per_year_uyu'
> & {
  coverage_level: InsuranceCoverageLevel
  zone: InsuranceZone
  // Generated column (total_cost_uyu / period_years). Codegen can't prove a
  // generated column is non-null, but it's derived from two NOT NULL
  // columns and is never actually null.
  cost_per_year_uyu: number
}

// Rolling-730-day average by (provider, coverage_level); coverage_level is
// null on the per-provider rollup rows (GROUPING SETS), like
// ChargingCostStat.station_id.
export type InsuranceCostStat = Omit<
  NonNullableRow<Views['insurance_cost_stats']['Row']>,
  'coverage_level'
> & {
  coverage_level: InsuranceCoverageLevel | null
}

// ── Insurance addons (moderator-curated, extensible) ────────────────────────
// "Included at no extra cost" perks (hail repair, glass repair, roadside
// assistance, ...) live in a table instead of one boolean column per perk,
// so a moderator can add a new one with an INSERT -- no migration, no
// frontend change. See specs/insurance-quotes.md and migration 0044.

export type InsuranceAddonLimitKind = 'none' | 'count' | 'cost'

export type InsuranceAddon = Omit<Tables['insurance_addons']['Row'], 'limit_kind'> & {
  limit_kind: InsuranceAddonLimitKind
}

// One row per addon a quote includes. limit_uyu is set only when the
// addon's limit_kind is 'cost', limit_count only when it's 'count' --
// enforced server-side by a trigger (0044), not just convention.
export type InsuranceQuoteAddon = Tables['insurance_quote_addons']['Row']

// ── Vehicles (shared cars) ───────────────────────────────────────────────────

// Vehicles have no public name: the leaderboard labels them by their
// members' display names. `plate` is optional and, like join_code, only
// visible to the vehicle's own members (members-only RLS).
export type Vehicle = Omit<Tables['vehicles']['Row'], 'model'> & {
  model: Model | null
}

// Row shape of the vehicle_km_leaderboard view (public; never join_code/plate).
// Every column is grouped/coalesced — never null despite the view codegen.
export type VehicleLeaderboardEntry = NonNullableRow<Views['vehicle_km_leaderboard']['Row']>

// A car head unit linked to the vehicle (specs/car-link-phase0.md). Only the
// columns `authenticated` is granted (0045): the public key and the replay /
// rate-limit counters never leave the server.
export type CarDevice = Pick<
  Tables['car_devices']['Row'],
  | 'id'
  | 'vehicle_id'
  | 'name'
  | 'app_version'
  | 'created_by'
  | 'created_at'
  | 'last_seen_at'
  | 'revoked_at'
  | 'revoked_by'
> &
  // What the screen reports about the car (0094, specs/car-model-color.md). Absent from a read made before that migration is
  // applied (the site then falls back to the columns above), so each is optional here. So is the car it is in (0151).
  Partial<
    Pick<
      Tables['car_devices']['Row'],
      'reported_model' | 'reported_trim' | 'reported_color' | 'reported_color_index' | 'reported_at' | 'car_id'
    >
  >

// Bóveda (specs/secret-vault.md, 0046): ciphertext only, own rows only.
export type VaultItemKind = 'dashcam_recovery' | 'settings_backup_passphrase' | 'vault_inbox_private_key'

// Bóveda inbox (0049, specs/vault-onboarding.md Phase C): the user's inbox public key and what the car sent (ciphertext).
export type VaultInboxKeyRow = Pick<Tables['vault_inbox_keys']['Row'], 'key_id' | 'public_key' | 'created_at'>
export type VaultInboxRow = Pick<
  Tables['vault_inbox']['Row'],
  'id' | 'kind' | 'key_id' | 'epk' | 'iv' | 'ciphertext' | 'created_at'
> & {
  /** The screen that sent it; null when it is not (any longer) one of the caller's vehicle screens. */
  car_devices: { name: string } | null
}

// A car screen asking the owner to confirm the inbox key (0093, specs/vault-find-key.md). The answer columns are not readable.
export type VaultCarConfirmRow = Pick<
  Tables['vault_inbox_confirms']['Row'],
  'id' | 'car_tag' | 'created_at' | 'expires_at'
> & {
  car_devices: { name: string } | null
}

// A car screen asking for the saved Dashcam keys (0098, specs/vault-restore.md). The answer columns are not readable.
export type VaultCarRestoreRow = Pick<
  Tables['vault_restore_requests']['Row'],
  'id' | 'car_epk' | 'tag' | 'created_at' | 'expires_at'
> & {
  car_devices: { name: string } | null
}

// One enrolled passkey: its PRF salt and its wrap of the user's data key.
export type VaultKeyRow = Pick<
  Tables['vault_keys']['Row'],
  'credential_id' | 'prf_salt' | 'wrapped_dk' | 'label' | 'created_at'
>

// One encrypted secret; `kind` narrowed to the CHECK constraint's values. One row per kind, except 'dashcam_recovery':
// one row per saved key (0092, specs/vault-keys.md), told apart by `ref` ('' until the page fills it in).
export type VaultItemRow = Omit<
  Pick<Tables['vault_items']['Row'], 'kind' | 'ref' | 'version' | 'iv' | 'ciphertext' | 'updated_at'>,
  'kind'
> & {
  kind: VaultItemKind
}

// ── Community aggregates (Supabase views) ────────────────────────────────────

// city is filtered non-null in the view; the aggregates never are.
export type CityCostStat = NonNullableRow<Views['service_cost_stats_by_city']['Row']>

// model is filtered non-null and trip_count is count(*), but the medians are
// genuinely nullable (a group whose trips all lack distance/speed).
export type ModelTripStat = NonNullableRow<
  Pick<Views['trip_stats_by_model']['Row'], 'model' | 'trip_count'>
> &
  Pick<Views['trip_stats_by_model']['Row'], 'avg_distance_km' | 'avg_speed_kmh'>

export type CommunityTotals = NonNullableRow<Views['community_totals']['Row']>

// ── Moderation (admin_list_users RPC) ───────────────────────────────────────

// Function return types carry no nullability in codegen, so re-widen the
// columns that really can be null, and narrow `model` to its union.
export type AdminUserRow = Omit<
  Database['public']['Functions']['admin_list_users']['Returns'][number],
  'banned_at' | 'city' | 'model'
> & {
  banned_at: string | null
  city: string | null
  model: Model | null
}

// ── Site search (v1: plain keyword search, no LLM/embeddings) ──────────────

export type CommunitySearchKind = 'service_entry' | 'trip_log' | 'part_purchase'

// search_community_content RPC (0028): full-text search over public,
// non-hidden community rows. `category` is only set on part_purchase rows
// (null for the other two kinds via the RPC's UNION ALL) -- it picks
// /repuestos vs /accesorios via purchaseCatalog.ts. Codegen marks it non-null
// like the other Function-return columns (same limitation noted on
// AdminUserRow above), so re-widen it here to what it actually is.
export type CommunitySearchResult = Omit<
  Database['public']['Functions']['search_community_content']['Returns'][number],
  'kind' | 'category'
> & {
  kind: CommunitySearchKind
  category: string | null
}

// One "Guía" search hit: a curated page (nav label) or a snippet of curated
// JSON text, both pointing at a page path -- see src/lib/siteSearch.ts.
export interface CuratedSearchResult {
  path: string
  title: string
  subtitle?: string
}

// Last known status of the linked car (specs/car-status-e1.md R4; remain_charge_min / limit_pct from 0052, shown only for a
// fresh live row). No location column exists.
export type CarStatus = Pick<
  Tables['car_status']['Row'],
  | 'vehicle_id'
  | 'event'
  | 'soc'
  | 'range_km'
  | 'charging'
  | 'plugged'
  | 'charge_end_reason'
  | 'remain_charge_min'
  | 'limit_pct'
  | 'observed_at'
  | 'received_at'
>

// The status row as the "Control remoto" card reads it (specs/car-remote-e3.md R2: live event, time to full, limit).
export type CarRemoteStatus = Pick<
  Tables['car_status']['Row'],
  | 'vehicle_id'
  | 'event'
  | 'soc'
  | 'range_km'
  | 'charging'
  | 'plugged'
  | 'remain_charge_min'
  | 'limit_pct'
  | 'observed_at'
  | 'received_at'
>

// A remote order (specs/car-remote-e3.md R1), as members read it. Written only through the RPCs.
export type CarOrder = Pick<
  Tables['car_orders']['Row'],
  | 'id'
  | 'kind'
  | 'args'
  | 'state'
  | 'created_by'
  | 'created_at'
  | 'expires_at'
  | 'taken_at'
  | 'finished_at'
  | 'result_code'
  | 'result_text'
>

// A trip shared from the linked car, waiting for review (specs/car-trip-drafts.md R3). Route and charges are jsonb.
// What publishing reads (drives, trip_id, choice; 0154) is asked for apart, in src/lib/tripPublish.ts.
export type CarTripDraftRow = Omit<Tables['car_trip_drafts']['Row'], 'drives' | 'trip_id' | 'choice'>

// A diagnostic sent from the linked car (specs/car-diagnostics.md R3); apps is the jsonb per-app summary of part 0. The issue
// columns (R5) belong to the server: the page does not read them.
export type CarDiagnosticRow = Omit<Tables['car_diagnostics']['Row'], 'issue_claimed_at' | 'issue_number'>
export type CarDiagnosticPartRow = Tables['car_diagnostic_parts']['Row']

// Licenses page (specs/licences-and-sources.md): third-party parts of the car apps and the installer.
export interface LicenceComponent {
  name: string
  version: string
  licence: string
  licenceUrl: string
  sourceUrl: string
  changes: string
  /** GPL code: the page must offer the corresponding source. */
  gpl?: boolean
  /** The license restricts what the part may be used for: shown as a badge. */
  restrictions?: boolean
}

export interface LicenceGroup {
  id: string
  title: string
  /** A glyph name; absent when the group has no concept to draw. */
  icon?: IconName
  intro: string
  /** What `sourceUrl` is called when it is not source code (a service, a closed program); «Código fuente» when absent. */
  linkLabel?: string
  components: LicenceComponent[]
}

export interface LicencesData {
  updated: string
  /** What the page was compared with, in the sentence «Última revisión: <updated>, con <checkedWith>.» */
  checkedWith: string
  groups: LicenceGroup[]
}

// "Qué agrega el instalador" (specs/installer-features-page.md). status: what the first public (launch) installer does with the feature (owner 2026-11-26).
//   incluido  = every owner gets it;  opcional = an installer checkbox / owner-picked files;
//   deFabrica = already on a stock Vigo, the installer does not touch it.
export type InstallerFeatureStatus = 'incluido' | 'opcional' | 'deFabrica'

export interface InstallerFeature {
  id: string
  name: string
  status: InstallerFeatureStatus
  /** A headline selling point (Modo invitado): the card stands out. */
  highlight?: boolean
  /** One sentence: what the owner gets. */
  benefit: string
  /** Where it is in the car. */
  where: string
  /** What it needs (phone, account, internet), when anything. */
  needs?: string
  /** Caption of the screenshot slot (specs/installer-features-photos.md). */
  photo: string
  /** Screenshots from the car (public/), shown instead of the empty slot. */
  shots?: { src: string; alt: string; width: number; height: number }[]
  /** Not shown: why this card still needs checking against the public kit ([verificar]). */
  verify?: string
}

export interface InstallerFeatureGroup {
  id: string
  icon: IconName
  title: string
  features: InstallerFeature[]
}

export interface InstallerFeaturesData {
  updated: string
  groups: InstallerFeatureGroup[]
}
