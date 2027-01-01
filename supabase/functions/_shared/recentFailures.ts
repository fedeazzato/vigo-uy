// Which stations failed recently (specs/station-alerts.md): one rule for the site's badge and planner and for the Edge Function
// `route-reach`. Pure TypeScript with no imports.
export const RECENT_FAILURE_HOURS = 48

export interface StationReportLite {
  station_id: string
  status: string
  created_at: string
}

export interface StationAlert {
  failures: number
  lastFailureAt: string
}

export function recentFailures(
  reports: StationReportLite[],
  now: Date = new Date()
): Map<string, StationAlert> {
  const since = now.getTime() - RECENT_FAILURE_HOURS * 3600_000
  const byStation = new Map<string, StationReportLite[]>()
  for (const r of reports) {
    if (new Date(r.created_at).getTime() < since) continue
    const list = byStation.get(r.station_id) ?? []
    list.push(r)
    byStation.set(r.station_id, list)
  }
  const alerts = new Map<string, StationAlert>()
  for (const [stationId, list] of byStation) {
    list.sort((a, b) => b.created_at.localeCompare(a.created_at))
    const lastFailure = list.find((r) => r.status === 'fallo')
    if (!lastFailure) continue
    // A "funcionó" newer than the last failure clears the alert; "ocupado" says nothing about it.
    const workedSince = list.some((r) => r.status === 'funciono' && r.created_at > lastFailure.created_at)
    if (workedSince) continue
    alerts.set(stationId, {
      failures: list.filter((r) => r.status === 'fallo').length,
      lastFailureAt: lastFailure.created_at,
    })
  }
  return alerts
}

/** Many failures among at least 3 reports of the last 90 days (the view station_reliability). */
export function isFlaky(reportCount: number, failureRatio: number): boolean {
  return reportCount >= 3 && failureRatio > 0.3
}
