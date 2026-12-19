import { useEffect, useState } from 'react'
import CarDiagnosticsCard from './CarDiagnosticsCard'
import InstallerReportsCard from './InstallerReportsCard'
import { fetchDiagnostics } from '../lib/carDiagnostics'
import { fetchConnectedInstallers, fetchInstallerReports } from '../lib/installerReports'

// «Más detalles (para curiosos)» of Pantalla y mejoras: a closed <details> with «Diagnósticos del auto» (specs/car-diagnostics.md R3) and
// «Informes del instalador» (specs/installer-reports.md, #250). Each card shows only when it has something (a diagnostic; a report or a
// connected installer), and nothing at all, not even the empty section, is rendered while neither has (owner 2026-11-24: «Más
// detalles» showed up empty). A read that fails (feature absent, migration not applied) counts as nothing.
export default function CarMoreDetails({ summary, className }: { summary: string; className?: string }) {
  const [counts, setCounts] = useState({ diagnostics: 0, reports: 0, installers: 0 })

  useEffect(() => {
    let cancelled = false
    void Promise.all([fetchDiagnostics(), fetchInstallerReports(), fetchConnectedInstallers()]).then(([d, r, i]) => {
      if (!cancelled) setCounts({ diagnostics: d?.length ?? 0, reports: r?.length ?? 0, installers: i?.length ?? 0 })
    })
    return () => {
      cancelled = true
    }
  }, [])

  const { diagnostics, reports, installers } = counts
  const showInstaller = reports > 0 || installers > 0
  if (diagnostics === 0 && !showInstaller) return null
  return (
    <details className={className}>
      <summary>{summary}</summary>
      {diagnostics > 0 && <CarDiagnosticsCard count={diagnostics} />}
      {showInstaller && <InstallerReportsCard reports={reports} installers={installers} />}
    </details>
  )
}
