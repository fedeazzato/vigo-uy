// What the shared car link's devices read (fetchCarDevices) answers in card tests: one active car, or none.
import type { CarDevice } from '../types'

export function carDevice(over: Partial<CarDevice> = {}): CarDevice {
  return {
    id: 'd1',
    vehicle_id: 'v1',
    name: 'Vigo',
    app_version: '2.38',
    created_by: 'u1',
    created_at: '2026-11-01T12:00:00Z',
    last_seen_at: null,
    revoked_at: null,
    revoked_by: null,
    ...over,
  }
}

/** A vehicle with one active car last seen at `lastSeenAt`. */
export const oneCar = (lastSeenAt: string | null = null) => ({
  devices: [carDevice({ last_seen_at: lastSeenAt })],
  error: null,
})

/** A vehicle with no connected screen. */
export const noCar = () => ({ devices: [] as CarDevice[], error: null })
