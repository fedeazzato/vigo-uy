// The built-in towns are where they should be (#315): each one within 3 km of the same town in the list of migration 0157 (GeoNames).
import { describe, expect, it } from 'vitest'
import { CITY_COORDINATES } from '../../supabase/functions/_shared/cityCoordinates'
import { haversineKm } from '../../supabase/functions/_shared/geo'
import { foldPlace } from '../../supabase/functions/_shared/reachPlaces'
import { UY_CITIES } from '../../supabase/functions/_shared/uyCities'
import sql from '../../supabase/migrations/0157_route_reach_towns.sql?raw'

const list = (/\$towns\$([^$]+)\$towns\$/.exec(sql)?.[1] ?? '')
  .split(/\r?\n/)
  .map((line) => line.split('\t'))
  .filter((f) => f[4] === 'Uruguay')
  .map((f) => ({ names: [f[2], ...f[8].split(',')], lat: Number(f[5]), lng: Number(f[6]) }))

describe('the built-in towns', () => {
  it('are the towns of uyCities.ts', () => {
    expect(list.length).toBeGreaterThan(1000)
    expect(Object.keys(CITY_COORDINATES).sort()).toEqual([...UY_CITIES].sort())
  })

  it.each(Object.entries(CITY_COORDINATES))('%s is where the list has it', (name, [lat, lng]) => {
    const km = list.filter((t) => t.names.includes(foldPlace(name))).map((t) => haversineKm({ lat, lng }, t))
    expect(Math.min(...km)).toBeLessThan(3)
  })
})
