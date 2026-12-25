// specs/community-notifications.md test plan.
import { describe, expect, it } from 'vitest'
import { NOTIFICATION_ICON, countUnread, followsToKeys, isFollowing, notificationLink } from './notifications'
import { isIconName } from '../components/iconGlyphs'

describe('notifications helpers', () => {
  it('links each kind to the page where its content lives', () => {
    const n = { part_purchase_id: null, service_entry_id: null }
    expect(notificationLink({ ...n, kind: 'station_failure' })).toBe('/carga')
    expect(notificationLink({ ...n, kind: 'vehicle_trip' })).toBe('/mi-vigo/registros')
    expect(notificationLink({ ...n, kind: 'vehicle_service' })).toBe('/mi-vigo/registros')
    expect(notificationLink({ ...n, kind: 'comment' })).toBe('/comunidad')
    expect(notificationLink({ ...n, kind: 'reaction', part_purchase_id: 'p' })).toBe('/cuidar/repuestos')
    expect(notificationLink({ ...n, kind: 'comment', service_entry_id: 's' })).toBe('/costos')
    expect(notificationLink({ ...n, kind: 'car_beta_request' })).toBe('/moderacion?tab=versiones')
    expect(notificationLink({ ...n, kind: 'car_beta' })).toBe('/mi-vigo')
    expect(notificationLink({ ...n, kind: 'car_guest_mode' })).toBe('/mi-vigo/controles')
    expect(notificationLink({ ...n, kind: 'car_chain_expiring' })).toBe('/moderacion?tab=versiones')
    expect(notificationLink({ ...n, kind: 'car_vault_restore' })).toBe('/mi-vigo/boveda')
    expect(notificationLink({ ...n, kind: 'car_released' })).toBe('/mi-vigo/pantalla')
    expect(notificationLink({ ...n, kind: 'car_disconnected', car_device_id: 'd1' })).toBe('/mi-vigo/desconexion?pantalla=d1')
    expect(notificationLink({ ...n, kind: 'car_disconnect_report' })).toBe('/moderacion?tab=instalador')
    expect(notificationLink({ ...n, kind: 'family_admin_offer' })).toBe('/mi-vigo/familia')
    expect(notificationLink({ ...n, kind: 'family_admin_answer' })).toBe('/mi-vigo/familia')
    for (const kind of ['license_claim', 'license_returned', 'license_left'] as const) {
      expect(notificationLink({ ...n, kind, license_id: 'l1' })).toBe('/mi-vigo/licencia?l=l1')
    }
  })

  it('counts unread rows', () => {
    expect(countUnread([{ read_at: null }, { read_at: '2026-11-22T00:00:00Z' }, { read_at: null }])).toBe(2)
  })

  it('maps follow rows to keys per kind', () => {
    const keys = followsToKeys([
      { station_id: 's1', trip_log_id: null, service_entry_id: null, part_purchase_id: null },
      { station_id: null, trip_log_id: 't1', service_entry_id: null, part_purchase_id: null },
    ])
    expect(isFollowing(keys, { kind: 'station', id: 's1' })).toBe(true)
    expect(isFollowing(keys, { kind: 'trip_log', id: 't1' })).toBe(true)
    expect(isFollowing(keys, { kind: 'trip_log', id: 's1' })).toBe(false)
  })
})

describe('NOTIFICATION_ICON', () => {
  it('gives every notification kind a line glyph of the icon set, one concept each', () => {
    const kinds = Object.keys(NOTIFICATION_ICON)
    expect(kinds).toHaveLength(20)
    for (const glyph of Object.values(NOTIFICATION_ICON)) expect(isIconName(glyph)).toBe(true)
    // A beta request and a beta are the same concept (the flask), and so are the two notices of a family handover (the family's
    // glyph) and the three of a license; nothing else shares one.
    const shared = Object.entries(NOTIFICATION_ICON).filter(
      ([, g], _i, all) => all.filter(([, other]) => other === g).length > 1
    )
    expect(shared.map(([k]) => k).sort()).toEqual(['car_beta', 'car_beta_request', 'family_admin_answer', 'family_admin_offer', 'license_claim', 'license_left', 'license_returned'])
  })
})
