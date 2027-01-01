import { stayText } from './tripPublish'
import type { Stop, TripLog } from '../types'

// Maps a community trip log onto the same Stop timeline the curated routes
// use, so both render through RouteMap.
export function tripToStops(
  trip: Pick<TripLog, 'origin' | 'destination' | 'charging_stops' | 'starting_charge_percentage' | 'ending_charge_percentage'>
): Stop[] {
  const stops: Stop[] = [
    {
      type: 'origin',
      name: trip.origin,
      note:
        trip.starting_charge_percentage != null ? `Salió con ${trip.starting_charge_percentage}%` : undefined,
    },
  ]
  for (const cs of trip.charging_stops) {
    const detailParts: string[] = []
    if (cs.duration_minutes != null) detailParts.push(cs.duration_minutes < 120 ? `${cs.duration_minutes} min` : stayText(cs.duration_minutes))
    if (cs.energy_kwh != null) detailParts.push(`${cs.energy_kwh.toLocaleString('es-UY')} kWh`)
    if (cs.cost_uyu != null) detailParts.push(`$${cs.cost_uyu.toLocaleString('es-UY')}`)
    stops.push({
      type: 'charge',
      name: cs.name,
      arrivalNote: cs.arrival_percentage != null ? `Llegó con ${cs.arrival_percentage}%` : undefined,
      chargeDetail: detailParts.join(' · ') || undefined,
      departureNote: cs.departure_percentage != null ? `Salió con ${cs.departure_percentage}%` : undefined,
      note: cs.note || undefined,
    })
  }
  stops.push({
    type: 'destination',
    name: trip.destination,
    note: trip.ending_charge_percentage != null ? `Llegó con ${trip.ending_charge_percentage}%` : undefined,
  })
  return stops
}
