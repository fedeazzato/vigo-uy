import { useEffect, useState } from 'react'
import AreaHeader from '../components/AreaHeader'
import SetupCard from '../components/SetupCard'
import { CarLinkProvider, useCarLink } from '../context/CarLinkContext'
import { canControl } from '../lib/carRole'
import { fetchMemberCount } from '../lib/hubSummary'
import { useSetupProgress } from '../lib/useSetupProgress'

// «Empezar con tu Vigo», the page (/mi-vigo/empezar, specs/setup-checklist.md R4; lead 2026-12-18 «Page yes, Cuenta link no»): the hub's
// checklist with one more sentence per step. It reads fresh data every time and stays reachable after the end; the hub's card links here.
export default function SetupPage() {
  return (
    // a page of its own (outside MyVigoLayout): one shared car link for the card and the family check, read once
    <CarLinkProvider>
      <SetupPageBody />
    </CarLinkProvider>
  )
}

function SetupPageBody() {
  const progress = useSetupProgress({ enabled: true, page: true })
  const { role, roleLoaded } = useCarLink()
  const [members, setMembers] = useState<number | null>(null)
  useEffect(() => {
    let alive = true
    void fetchMemberCount().then((n) => {
      if (alive) setMembers(n)
    })
    return () => {
      alive = false
    }
  }, [])

  return (
    <div>
      <AreaHeader
        icon="flag"
        title="Empezar con tu Vigo"
        subtitle="Cinco pasos para tener la pantalla de tu auto conectada y tu clave de privacidad a salvo. Cada paso se marca solo, cuando WikiVigo lo ve hecho."
      />
      <SetupCard progress={progress} detailed family={members === 1 && roleLoaded && canControl(role)} />
    </div>
  )
}
