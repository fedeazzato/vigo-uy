import { useEffect, useState } from 'react'
import { Badge, Card, CardTitle } from './UI'
import { fetchMyLicenses, licenseText, type MyLicense } from '../lib/myLicenses'
import styles from './LicensesCard.module.css'

// «Tus licencias» (Mi Vigo › Cuenta, specs/licenses.md "The owner's view", issue #271): one line for each license of the account. Nothing at all
// while licenses are not in use, when they cannot be read, and for an account that has none.
export default function LicensesCard() {
  const [licenses, setLicenses] = useState<MyLicense[] | null>(null)

  useEffect(() => {
    let alive = true
    void fetchMyLicenses().then((l) => alive && setLicenses(l))
    return () => {
      alive = false
    }
  }, [])

  if (!licenses?.length) return null
  return (
    <Card>
      <CardTitle icon="license">Tus licencias</CardTitle>
      <p className={styles.text}>Cada licencia es para un auto, y con ella funcionan ahí las apps de la comunidad.</p>
      <ul className={styles.list} aria-label="Tus licencias">
        {licenses.map((l, i) => (
          <li key={i} className={styles.item}>
            {licenseText(l)}
            {l.suspended && <Badge color="red">Suspendida</Badge>}
          </li>
        ))}
      </ul>
      {licenses.some((l) => l.suspended) && (
        <p className={styles.note}>Una licencia suspendida no se renueva ni se puede usar en otro auto. Si creés que es un error, escribinos.</p>
      )}
    </Card>
  )
}
