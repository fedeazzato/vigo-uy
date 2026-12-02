import AreaPage from '../components/AreaPage'
import VehicleCard from '../components/VehicleCard'

// «Familia» (/mi-vigo/familia, specs/my-vigo-ia.md 3.2, W3c): who shares this Vigo and what each person may do: the members and
// their permissions, the one-time invite, joining someone else's vehicle with a code and, as a labelled section of its own at the
// foot, «Dejar este vehículo». The card moved from «Mi auto» unchanged apart from that last section; every action keeps its confirm
// dialog and its RPC (these actions move data: joining moves the caller, removing a member ejects them). The plate stays in «Tu Vigo».
export default function FamiliaPage() {
  return (
    <AreaPage title="Familia" subtitle="Quiénes comparten tu Vigo y qué puede hacer cada persona.">
      <VehicleCard />
    </AreaPage>
  )
}
