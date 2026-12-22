// Fictional rows for the mock backend. Every name, place, e-mail and number here is made up (people are «… (ejemplo)»,
// places «Ciudad A…D», e-mails on `example.invalid`, one city-centre coordinate). Never paste real data here.
import { U1, U2, V1, D1 } from './session.mjs'

const now = new Date()
const iso = (minAgo) => new Date(now.getTime() - minAgo * 60000).toISOString()
const day = (n) => new Date(now.getTime() - n * 86400000).toISOString().slice(0, 10)

const trips = [
  ['Ciudad A', 'Ciudad B', 142, 4],
  ['Ciudad B', 'Ciudad C', 96, 9],
  ['Ciudad A', 'Ciudad D', 310, 20],
].map(([origin, destination, km, ago], i) => ({
  id: `00000000-0000-4000-8000-00000000e${i}01`, user_id: i === 2 ? U2 : U1, vehicle_id: V1, origin, destination,
  title: `${origin} → ${destination}`, trip_date: day(ago), distance_km: km, model: 'E2+', notes: 'Viaje de ejemplo (dato ficticio)',
  rating: 4, hidden: false, is_public: true, verified: i === 0, created_at: iso(ago * 1440), charging_stops: [],
  starting_charge_percentage: 90, ending_charge_percentage: 22, average_speed_kmh: 88,
}))

const services = [0, 1, 2].map((i) => ({
  id: `00000000-0000-4000-8000-00000000f${i}01`, user_id: i === 2 ? U2 : U1, vehicle_id: V1, service_date: day(30 * (i + 1)), odometer_km: 5000 * (i + 1),
  dealer: ['Taller Ejemplo', 'Concesionario Ejemplo', 'Taller Norte'][i], service_type: ['Revisión general', 'Cambio de filtros', 'Alineación'][i],
  cost_uyu: [4200, 2800, 1500][i], city: 'Ciudad A', notes: 'Nota de ejemplo', hidden: false, is_public: true, verified: i === 0, created_at: iso(i * 1440),
}))

const stations = [0, 1, 2].map((i) => ({
  id: `00000000-0000-4000-8000-0000000a${i}001`, user_id: U2, name: ['Estación Ejemplo Centro', 'Estación Ejemplo Ruta 1', 'Estación Ejemplo Norte'][i],
  network: ['Red Ejemplo', 'Red Ejemplo', 'Otra Red'][i], city: 'Ciudad A', address: 'Calle Ejemplo 123', connector: ['CCS2', 'Type 2', 'CCS2'][i],
  current_type: ['DC', 'AC', 'DC'][i], max_power_kw: [60, 22, 120][i], lat: -34.9055 + i * 0.01, lng: -56.1913 + i * 0.01, access_notes: 'Nota de acceso de ejemplo',
  hidden: false, verified: i === 0, ocm_id: null, ocm_last_synced_at: null, created_at: iso(5000), updated_at: iso(100),
}))

const parts = [
  ['Cubiertas', 'Neumáticos de ejemplo', 'Tienda Ejemplo', 12400, 3],
  ['Filtro de cabina', 'Filtro de ejemplo', 'Repuestos Ejemplo', 950, 5],
].map(([category, item, store, price, ago], i) => ({
  id: `00000000-0000-4000-8000-00000000d${i}01`, user_id: i === 0 ? U1 : U2, vehicle_id: V1, category, item, store, price_uyu: price, city: 'Ciudad A',
  purchase_date: day(ago * 10), odometer_km: 9000 + i * 3000, rating: 4 + (i % 2), notes: 'Compra de ejemplo (dato ficticio)', link: null, image_url: null,
  hidden: false, is_public: true, verified: i === 0, created_at: iso(ago * 1440),
}))

const quotes = [
  ['todo_riesgo_franquicia', 'Aseguradora Ejemplo', 61000],
  ['terceros_completo', 'Aseguradora Ejemplo', 28000],
].map(([coverage_level, provider, total], i) => ({
  id: `00000000-0000-4000-8000-00000000c${i}01`, user_id: i === 0 ? U1 : U2, vehicle_id: V1, provider, coverage_level, zone: 'Ciudad A',
  hire_date: day(40 * (i + 1)), period_years: 1, total_cost_uyu: total, cost_per_year_uyu: total, deductible_uyu: i === 0 ? 15000 : null,
  driver_count: 1, average_driver_age: 38, notes: 'Cotización de ejemplo (dato ficticio)', hidden: false, is_public: true, verified: false, created_at: iso(i * 1440 + 60),
}))

// What follows is the signed-in user's view of the community: reactions and comments on the rows above, a reported station,
// the notifications and follows of Ana, and one saved route plan.
const reactions = [
  { id: 'r1', user_id: U1, trip_log_id: trips[2].id, service_entry_id: null, part_purchase_id: null, created_at: iso(300) },
  { id: 'r2', user_id: U2, trip_log_id: trips[0].id, service_entry_id: null, part_purchase_id: null, created_at: iso(200) },
  { id: 'r3', user_id: U2, trip_log_id: null, service_entry_id: services[0].id, part_purchase_id: null, created_at: iso(100) },
  { id: 'r4', user_id: U2, trip_log_id: null, service_entry_id: null, part_purchase_id: parts[0].id, created_at: iso(90) },
]
const reactionCounts = [
  { trip_log_id: trips[2].id, service_entry_id: null, part_purchase_id: null, like_count: 1 },
  { trip_log_id: trips[0].id, service_entry_id: null, part_purchase_id: null, like_count: 1 },
  { trip_log_id: null, service_entry_id: services[0].id, part_purchase_id: null, like_count: 1 },
  { trip_log_id: null, service_entry_id: null, part_purchase_id: parts[0].id, like_count: 1 },
]
const comments = [
  { id: 'cm1', user_id: U2, trip_log_id: trips[0].id, service_entry_id: null, part_purchase_id: null, body: 'Comentario de ejemplo (dato ficticio)', created_at: iso(150) },
  { id: 'cm2', user_id: U1, trip_log_id: null, service_entry_id: services[0].id, part_purchase_id: null, body: 'Otro comentario de ejemplo', created_at: iso(60) },
]
const reports = [
  ['funciono', 40], ['fallo', 90], ['ocupado', 200],
].map(([status, ago], i) => ({
  id: `00000000-0000-4000-8000-0000000b${i}001`, station_id: stations[i % 3].id, user_id: i === 0 ? U1 : U2, status, created_at: iso(ago), from_car: i === 0,
  note: 'Reporte de ejemplo (dato ficticio)', achieved_kw: status === 'funciono' ? 52 : null, duration_min: status === 'funciono' ? 35 : null, energy_kwh: status === 'funciono' ? 28 : null,
}))
const notifications = [
  ['reaction', 'A Beto (ejemplo) le sirvió tu viaje', 30, null],
  ['comment', 'Beto (ejemplo) comentó tu viaje', 120, null],
  ['station_failure', 'Una estación que seguís reportó una falla', 300, iso(200)],
  ['vehicle_trip', 'Se registró un viaje de tu familia', 1500, iso(1400)],
  ['car_chain_expiring', 'La clave de tu pantalla vence pronto', 2900, iso(2000)],
].map(([kind, title, ago, read_at], i) => ({
  id: `00000000-0000-4000-8000-0000000e${i}001`, user_id: U1, actor_id: U2, kind, title, created_at: iso(ago), read_at,
  trip_log_id: kind === 'reaction' || kind === 'comment' ? trips[0].id : null, service_entry_id: null, part_purchase_id: null, station_id: kind === 'station_failure' ? stations[0].id : null,
}))
const follows = [
  { id: 'f1', user_id: U1, station_id: stations[0].id, trip_log_id: null, service_entry_id: null, part_purchase_id: null, created_at: iso(5000) },
  { id: 'f2', user_id: U1, station_id: null, trip_log_id: trips[2].id, service_entry_id: null, part_purchase_id: null, created_at: iso(4000) },
]
const routePlans = [{
  id: '00000000-0000-4000-8000-00000000a001', user_id: U1, title: 'Ciudad A → Ciudad D (ejemplo)', origin: 'Ciudad A', destination: 'Ciudad D', model: 'E2+',
  consumption_kwh_100km: 16, start_soc: 90, min_arrival_soc: 10, created_at: iso(2000),
  snapshot: { distance_km: 310, arrival_soc: 18, feasible: true, stops: [{ station_id: stations[0].id, name: stations[0].name, km: 150, arrival_soc: 35, departure_soc: 80 }] },
}]

const profileFor = (extra = {}) => ({ id: U1, display_name: 'Ana (ejemplo)', city: 'Ciudad A', model: 'E2+', color: 'Blanco', is_moderator: false, banned_at: null, created_at: iso(90000), ...extra })

/** Rows for every table / view the site reads, per scenario (`in`, `out`, `new`, `mod`). `err` never gets here: the server answers 500. */
export function fixtures(scenario) {
  const base = {
    community_totals: [{ contributor_count: 12, total_km: 18450, total_trips: 61 }],
    vehicle_km_leaderboard: [
      { vehicle_id: V1, member_names: ['Ana (ejemplo)'], total_km: 5420, trip_count: 12 },
      { vehicle_id: 'v2', member_names: ['Beto (ejemplo)'], total_km: 4110, trip_count: 9 },
      { vehicle_id: 'v3', member_names: ['Carla (ejemplo)'], total_km: 2300, trip_count: 5 },
    ],
    public_profiles: [{ id: U1, display_name: 'Ana (ejemplo)' }, { id: U2, display_name: 'Beto (ejemplo)' }],
    trip_logs: trips, service_entries: services, charging_stations: stations,
    charging_networks: [{ slug: 'red-ejemplo', name: 'Red Ejemplo', country: 'UY', instructions: 'Abrí la app de la red y escaneá el QR.', sort_order: 1, created_at: iso(9999) }],
    station_reliability: [], charging_cost_stats: [], insurance_cost_stats: [], service_cost_stats_by_city: [], trip_stats_by_model: [],
    content_reaction_counts: [], insurance_providers: [{ id: 'p1', name: 'Aseguradora Ejemplo', slug: 'ejemplo', created_at: iso(9999) }], insurance_addons: [],
  }
  if (scenario === 'out') return base
  if (scenario === 'new') {
    // A new account: placeholder name, no car details, no data.
    return {
      ...base,
      profiles: [profileFor({ display_name: 'Miembro 1234', model: null, color: null, city: null })],
      vehicles: [{ id: V1, created_by: U1, plate: null, model: null, color: null, join_code: null, created_at: iso(1000) }],
      vehicle_members: [{ vehicle_id: V1, user_id: U1, car_role: 'control', joined_at: iso(1000) }],
      trip_logs: [], service_entries: [],
    }
  }
  // `in` (signed in, a car connected and online, data) and `mod` (the same, with the moderator flag).
  return {
    ...base,
    profiles: [profileFor({ is_moderator: scenario === 'mod' })],
    vehicles: [{ id: V1, created_by: U1, plate: null, model: 'E2+', color: 'Blanco', join_code: null, created_at: iso(99999) }],
    vehicle_members: [
      { vehicle_id: V1, user_id: U1, car_role: 'control', joined_at: iso(99999) },
      { vehicle_id: V1, user_id: U2, car_role: 'view', joined_at: iso(5000) },
    ],
    car_devices: [{ id: D1, vehicle_id: V1, name: 'Pantalla del auto', app_version: '2.43', created_at: iso(20000), last_seen_at: iso(1), revoked_at: null, reported_model: 'E2+', reported_color: 'Blanco', reported_at: iso(1), created_by: U1 }],
    car_status: [{ vehicle_id: V1, device_id: D1, event: 'heartbeat', soc: 64, range_km: 290, range_cycle: 'NEDC', charging: false, plugged: false, limit_pct: 80, odometer_km: 17520, observed_at: iso(1), received_at: iso(1), remote_on: true, fw_version: '1.4.2', remain_charge_min: null, charge_end_reason: null }],
    part_purchases: parts, insurance_quotes: quotes, content_reactions: reactions, content_reaction_counts: reactionCounts, content_comments: comments,
    station_reports: reports, notifications, content_follows: follows, route_plans: routePlans,
  }
}

/** What each RPC answers; anything not listed answers an empty list. */
// my_setup_progress (0140): on the installer list with one car, and a consent still open for 30 hours (the «waiting» state while no
// screen is connected; with one, the screen step is simply done).
const RPC = { my_setup_progress: { installer: { allowed: true, cars: 1 }, consent: { expires_at: new Date(now.getTime() + 30 * 3600000).toISOString(), used: false } }, my_car_role: 'control', car_firmware_versions: [], battery_health_community: [], admin_list_users: [], admin_list_car_beta_requests: [], admin_list_car_updates: [] }
export const rpcFixture = (name) => (name in RPC ? RPC[name] : [])
export const knownRpc = (name) => name in RPC

/** Every table name any scenario serves (to report tables the site read but the mock has no rows for). */
export const knownTables = () => new Set(Object.keys(fixtures('in')).concat(Object.keys(fixtures('new')), Object.keys(fixtures('out'))))
