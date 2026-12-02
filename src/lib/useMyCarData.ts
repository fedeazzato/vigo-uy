import { useCallback, useEffect, useState } from 'react'
import {
  deleteMyCarData,
  fetchFaultCounts,
  fetchMyCarData,
  setSharing,
  type DataKind,
  type FaultCountRow,
  type MyCarData,
  type SharingKey,
} from './carData'
import { confirmDialog } from './confirmDialog'

export interface MyCarDataState {
  /** null until the first read ends (or when the table does not exist). */
  data: MyCarData | null
  counts: FaultCountRow[]
  loaded: boolean
  /** The vehicle has some car data to show. */
  hasData: boolean
  busy: boolean
  error: string | null
  toggle: (key: SharingKey, on: boolean) => Promise<void>
  remove: (kind: DataKind, what: string) => Promise<void>
}

/**
 * What Carga sent for the member's vehicle, with the sharing switches and the delete buttons (specs/car-data-a3-a9.md). One read for
 * the «Datos del auto» card and for the «Privacidad» section under it on the Datos page, which are two places of one page.
 */
export function useMyCarData(): MyCarDataState {
  const [data, setData] = useState<MyCarData | null>(null)
  const [counts, setCounts] = useState<FaultCountRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void fetchMyCarData().then((d) => {
      setData(d)
      setLoaded(true)
    })
    void fetchFaultCounts().then(setCounts)
  }, [])
  useEffect(load, [load])

  const toggle = async (key: SharingKey, on: boolean) => {
    setBusy(true)
    setError(await setSharing(key, on))
    setBusy(false)
    load()
  }
  const remove = async (kind: DataKind, what: string) => {
    if (!(await confirmDialog(`¿Eliminar ${what}? No se puede deshacer.`))) return
    setBusy(true)
    if (!(await deleteMyCarData(kind))) setError('No se pudo eliminar. Probá de nuevo.')
    setBusy(false)
    load()
  }

  const hasData = data != null && data.odometer.length + data.battery.length + data.drives.length + data.faults.length > 0
  return { data, counts, loaded, hasData, busy, error, toggle, remove }
}
