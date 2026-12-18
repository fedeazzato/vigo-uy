import { Card, CardTitle } from './UI'
import { FAMILY_PERMISSIONS, type FamilyPermission } from '../lib/familyAdmin'
import styles from './FamilyPermissionsTable.module.css'

const COLUMNS: { key: FamilyPermission; label: string }[] = [
  { key: 'admin', label: 'Administra' },
  { key: 'control', label: 'Controla' },
  { key: 'view', label: 'Solo ve' },
]

// «Qué puede hacer cada uno» on Familia (issue #213, specs/family-admin-handover.md): what each permission allows, from the server's
// rules (FAMILY_PERMISSIONS says where each one is enforced).
export default function FamilyPermissionsTable() {
  return (
    <Card>
      <CardTitle icon="info">Qué puede hacer cada uno</CardTitle>
      <table className={styles.table}>
        <thead>
          <tr>
            <td />
            {COLUMNS.map((c) => (
              <th key={c.key} scope="col">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {FAMILY_PERMISSIONS.map((row) => (
            <tr key={row.what}>
              <th scope="row">{row.what}</th>
              {COLUMNS.map((c) => (
                <td key={c.key} className={row.who[c.key] ? undefined : styles.no}>
                  {row.who[c.key] ? 'Sí' : 'No'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}
