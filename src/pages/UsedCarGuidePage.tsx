import { Link } from 'react-router'
import { PageHeader, Card, CardTitle } from '../components/UI'
import { CONTROLS_PATH } from '../lib/hubSummary'
import styles from './SellCar.module.css'

// «Compré un Vigo usado» (specs/selling-a-car.md R3, issue #212): the public guide under Aprender › Conocé tu Vigo, the page a seller shares
// from «El auto quedó libre». It says only what the site already says about the screen, Mi Vigo and the PIN: nothing of the car's internals,
// and nothing about who had the car before.
export default function UsedCarGuidePage() {
  return (
    <div className={styles.page}>
      <PageHeader
        icon="handover"
        title="Compré un Vigo usado"
        subtitle="Cómo hacerlo tuyo en WikiVigo y en el auto. No hace falta que esté quien te lo vendió."
      />
      <Card>
        <CardTitle step={1}>Creá tu cuenta</CardTitle>
        <p className={styles.text}>
          En WikiVigo entrás con tu email y un código que te mandamos: no hay contraseñas.{' '}
          <Link to="/login">Iniciar sesión</Link>
        </p>
      </Card>
      <Card>
        <CardTitle step={2}>Conectá la pantalla</CardTitle>
        <p className={styles.text}>
          En el auto, abrí <strong>Mi Vigo</strong> › <strong>Mi cuenta</strong> y tocá <strong>Conectar la pantalla</strong>. Escaneá el
          código QR con tu teléfono, o escribí el código en <Link to="/mi-vigo/vincular">Conectar la pantalla</Link>.
        </p>
        <p className={styles.text}>
          Si la pantalla dice que ya está conectada a otra cuenta, tocá <strong>Desconectar</strong> en el mismo lugar y después
          conectala a la tuya. No hace falta el PIN.
        </p>
      </Card>
      <Card>
        <CardTitle step={3}>Hacelo tuyo del todo</CardTitle>
        <ul className={styles.steps}>
          <li>
            ¿El auto pide un PIN que no sabés? Con la pantalla ya conectada a tu cuenta, entrá a{' '}
            <Link to={CONTROLS_PATH}>Controles</Link> y pedile al auto que quite el PIN anterior. Después el auto te pide uno nuevo.
          </li>
          <li>Hacé una clave de privacidad nueva para las grabaciones y guardala en tu Bóveda.</li>
          <li>Revisá los teléfonos de Bluetooth, la cuenta de Google y el fondo de pantalla.</li>
          <li>
            Si el auto quedó en <strong>modo invitado</strong>, pedile a quien te lo vendió que lo apague desde WikiVigo antes de
            desconectarlo.
          </li>
        </ul>
      </Card>
      <Card>
        <CardTitle icon="info">Bueno saber</CardTitle>
        <ul className={styles.steps}>
          <li>Las mejoras de la comunidad que ya tiene el auto siguen funcionando.</li>
          <li>Lo que registró la cuenta anterior (viajes, cargas, ubicación) no pasa a la tuya, y esa cuenta no ve nada de lo que registres vos.</li>
          <li>
            ¿Dudas? Mirá las <Link to="/faq">preguntas frecuentes</Link>.
          </li>
        </ul>
      </Card>
    </div>
  )
}
