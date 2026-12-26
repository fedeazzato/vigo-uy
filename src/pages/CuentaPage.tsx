import { useState } from 'react'
import { Link } from 'react-router'
import AreaPage from '../components/AreaPage'
import ProfileCard from '../components/ProfileCard'
import PasskeyCard from '../components/PasskeyCard'
import LoginPasskeysCard from '../components/LoginPasskeysCard'
import LicensesCard from '../components/LicensesCard'
import DataExportCard from '../components/DataExportCard'
import AccountDeletionCard from '../components/AccountDeletionCard'
import { Alert, Card, CardTitle } from '../components/UI'
import { useAuth } from '../context/AuthContext'
import { isPlaceholderName } from '../lib/hubSummary'
import { SELL_PATH } from '../lib/carRelease'
import styles from './CuentaPage.module.css'

// «Cuenta» (/mi-vigo/cuenta, specs/my-vigo-ia.md 3.2, W3d): the account itself: public name and city, the login passkey («Entrar
// sin código»; the places to add and to remove them), the notifications and signing out. The cards moved from the hub's «Cuenta»
// group unchanged apart from the new name of the passkey card. The Bóveda is its own area: nothing of it is here, and the passkeys
// on this page are the login ones only. «Tus licencias» (specs/licenses.md) comes before «Vender o entregar», and only while licenses are in use. The suspended-account notice stays at the top of the hub, where it cannot be missed.
// «Tus datos» (#215, specs/account-data-export.md) comes after the session: the account's data, then its deletion (#216, specs/account-deletion.md), last.
export default function CuentaPage() {
  const { profile, user, signOut } = useAuth()
  const [namePromptDismissed, setNamePromptDismissed] = useState(false)
  const showNamePrompt = !namePromptDismissed && profile != null && isPlaceholderName(profile.display_name)

  return (
    <AreaPage title="Cuenta" subtitle="Cómo aparecés, cómo entrás y tu sesión.">
      {showNamePrompt && profile && (
        <Alert type="info">
          Elegí cómo querés aparecer en la comunidad — ahora te mostramos como <strong>{profile.display_name}</strong>. Podés
          cambiar tu nombre acá abajo.{' '}
          <button type="button" className={styles.dismissBtn} onClick={() => setNamePromptDismissed(true)}>
            Ocultar
          </button>
        </Alert>
      )}
      <ProfileCard />
      <PasskeyCard />
      <LoginPasskeysCard />
      <Card>
        <CardTitle icon="bell">Notificaciones</CardTitle>
        <p className={styles.text}>Los avisos de tu auto y de lo que seguís en la comunidad.</p>
        <Link to="/notificaciones" className={styles.link}>
          Ver mis notificaciones
        </Link>
      </Card>
      <LicensesCard />
      <Card>
        <CardTitle icon="handover">Vender o entregar el auto</CardTitle>
        <p className={styles.text}>Liberá el auto de tu cuenta para que quien lo recibe lo conecte a la suya.</p>
        <Link to={SELL_PATH} className={styles.link}>
          Vender o entregar el auto
        </Link>
      </Card>
      {/* The only sign-out on a phone: the sidebar's is hidden at 700 px and below (UX audit F-4). */}
      <Card>
        <CardTitle>Sesión iniciada</CardTitle>
        {user?.email && (
          <p className={styles.text}>
            Entraste como <strong className={styles.email}>{user.email}</strong>.
          </p>
        )}
        <button type="button" className={styles.signOutBtn} onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </Card>
      <DataExportCard />
      <AccountDeletionCard />
    </AreaPage>
  )
}
