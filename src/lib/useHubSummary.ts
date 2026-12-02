import { useEffect, useState } from 'react'
import { useCarLink } from '../context/CarLinkContext'
import { fetchServiceEntries, nextService, type ReminderState } from './serviceReminder'
import { fetchMemberCount, fetchPendingDraftCount, fetchVaultKeyCount } from './hubSummary'

export interface HubSummary {
  /** Every read ended (an answer or «unknown»): the to-do list can say «nothing pending» without it being a guess. */
  loaded: boolean
  drafts: number | null
  vaultKeys: number | null
  /** People who share the vehicle (the number on the «Familia» row); null while unknown. */
  members: number | null
  service: ReminderState | null
}

/**
 * The few counts the hub needs besides the shared car link (specs/my-vigo-ia.md W3a): pending drafts, the vault's keys, the
 * vehicle's members (the number on the «Familia» row) and the state of the next service. Each is one request, read once when the hub opens (the hub is read-only and polls nothing of its own).
 */
export function useHubSummary(enabled: boolean): HubSummary {
  const { status, hasCar } = useCarLink({ enabled })
  const vehicleId = status?.vehicle_id ?? null
  const odometerKm = status?.odometer_km ?? null
  const [counts, setCounts] = useState<{ drafts: number | null; vaultKeys: number | null; members: number | null } | null>(null)
  const [service, setService] = useState<{ vehicleId: string; state: ReminderState } | null>(null)

  useEffect(() => {
    if (!enabled) return
    let alive = true
    void Promise.all([fetchPendingDraftCount(), fetchVaultKeyCount(), fetchMemberCount()]).then(([drafts, vaultKeys, members]) => {
      if (alive) setCounts({ drafts, vaultKeys, members })
    })
    return () => {
      alive = false
    }
  }, [enabled])

  const hasOdometer = odometerKm != null
  useEffect(() => {
    if (!enabled || !vehicleId || !hasOdometer) return
    let alive = true
    void fetchServiceEntries(vehicleId).then((list) => {
      if (alive) setService({ vehicleId, state: nextService(odometerKm, list).state })
    })
    return () => {
      alive = false
    }
    // Once per vehicle, like the card: an odometer that moves while the hub is open does not re-read the entries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, vehicleId, hasOdometer])

  // The service state waits for the status only when there is a car whose status can still arrive.
  const serviceKnown = hasCar === false || status === null || !hasOdometer || service?.vehicleId === vehicleId
  return {
    loaded: counts !== null && hasCar !== null && serviceKnown,
    drafts: counts?.drafts ?? null,
    vaultKeys: counts?.vaultKeys ?? null,
    members: counts?.members ?? null,
    service: service?.vehicleId === vehicleId ? (service?.state ?? null) : null,
  }
}
