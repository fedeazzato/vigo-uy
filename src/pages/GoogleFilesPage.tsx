import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import styles from './PrepareCarPage.module.css'

// "Archivos de Google para el instalador" (specs/prepare-my-vigo.md, D7, D10): which APKMirror files the owner picks for the
// installer's mandatory Waze step: the Play Store, Google Play services and the Services Framework. Waze itself is not a
// file: the owner installs it on the car from the Play Store (#36). The rules mirror the installer's own checks
// (vigo-hack/installer/windows/VigoInstaller.Gms.ps1); no Google file is hosted or linked directly.

const search = (q: string) =>
  `https://www.apkmirror.com/?post_type=app_release&searchtype=apk&s=${encodeURIComponent(q)}`

const APKMIRROR_STORE = search('google play store')
const APKMIRROR_GMS = search('google play services')
const APKMIRROR_GSF = search('google services framework')

function Ext({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

export default function GoogleFilesPage() {
  return (
    <div>
      <AreaHeader
        backTo="/mi-vigo/preparar"
        backLabel="Preparar mi Vigo"
        icon="download"

        title="Archivos de Google para el instalador"
        subtitle="Qué bajar de APKMirror para que el instalador deje lista la Play Store y los servicios de Google Play. Waze se instala después, en el auto."
      />

      <Card>
        <CardTitle icon="info">Por qué los bajás vos</CardTitle>
        <p className={styles.text}>
          La Play Store y los servicios de Google Play son de Google, y Google no permite que otros los
          repartan. Por eso <strong>no vienen dentro del instalador</strong>: los bajás vos de{' '}
          <Ext href="https://www.apkmirror.com/">APKMirror</Ext>, una página conocida que publica los archivos
          originales tal cual los firma Google.
        </p>
        <p className={styles.text}>
          Son <strong>3 archivos</strong>. Copialos a la carpeta <strong>«componentes»</strong>, junto al
          instalador (si no existe, creala): el instalador los encuentra solo. Si no, en su paso «Archivos de Google»
          podés tocar «Elegirlos a mano».
        </p>
        <p className={styles.text}>
          <strong>Waze no se baja acá.</strong> Se instala en el auto: después del reinicio lo bajás desde la
          Play Store de la propia pantalla, con internet y tu cuenta de Google.
        </p>
        <Alert type="info">
          Tranqui: el instalador revisa que cada archivo tenga la{' '}
          <strong>firma oficial de Google</strong>. Si uno no sirve, lo rechaza y te dice cuál
          bajar. No se instala nada raro.
        </Alert>
      </Card>

      <Card>
        <CardTitle icon="planner">Cómo se elige en APKMirror</CardTitle>
        <ol className={styles.list}>
          <li>Abrí el enlace de búsqueda de cada app (abajo) y entrá a la versión que se indica.</li>
          <li>
            Bajá hasta la tabla de descargas: cada fila es una «variante», con columnas de{' '}
            <strong>arquitectura</strong>, <strong>Android mínimo</strong> y <strong>DPI</strong> (pantalla).
          </li>
          <li>
            Elegí la fila que coincide con lo que se pide acá, tocá su botón de descarga y después{' '}
            <strong>«Download APK Bundle»</strong> o <strong>«Download APK»</strong>.
          </li>
          <li>
            Usá siempre los botones de la propia página de APKMirror; ignorá los avisos de publicidad que
            dicen «Download».
          </li>
        </ol>
        <p className={styles.text}>
          Las filas que son paquetes completos tienen la etiqueta <strong>BUNDLE</strong> y bajan un archivo{' '}
          <span className={styles.mono}>.apkm</span>. Las de un solo archivo tienen la etiqueta{' '}
          <strong>APK</strong>.
        </p>
      </Card>

      <Card>
        <CardTitle step={1}>Play Store (Google Play Store)</CardTitle>
        <p className={styles.text}>
          <Ext href={APKMIRROR_STORE}>Buscar Google Play Store en APKMirror</Ext>
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Versión:</strong> la de <strong>teléfono</strong>, la que en el nombre lleva «[0]». La que
            dice «[9]» es para autos con Google integrado y el instalador la rechaza.
          </li>
          <li>
            <strong>Fila de la tabla:</strong> arquitectura <strong>arm64-v8a</strong>, Android
            mínimo <strong>«Android 10+»</strong> (no «Android 11+» ni más nuevo). Puede ser un{' '}
            <strong>BUNDLE</strong> (<span className={styles.mono}>.apkm</span>) o un <strong>APK</strong>.
          </li>
          <li>Sin la Play Store no hay forma de bajar Waze en el auto: por eso este archivo es obligatorio.</li>
        </ul>
      </Card>

      <Card>
        <CardTitle step={2}>Servicios de Google Play (Google Play services)</CardTitle>
        <p className={styles.text}>
          <Ext href={APKMIRROR_GMS}>Buscar Google Play services en APKMirror</Ext>
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Versión:</strong> <strong>la más nueva que sea 26.45 o mayor</strong> (26.4x o más). La
            probada en la Vigo es 26.45: una más vieja el instalador la rechaza, y una más nueva te pide una
            segunda confirmación. Evitá las que dicen <strong>beta</strong>.
          </li>
          <li>
            <strong>Fila de la tabla:</strong> etiqueta <strong>BUNDLE</strong> (archivo{' '}
            <span className={styles.mono}>.apkm</span>), arquitectura <strong>«arm64-v8a + arm-v7a»</strong>,
            Android mínimo <strong>«Android 10+»</strong> (no «Android 11+» ni más nuevo).
          </li>
          <li>
            <strong>DPI:</strong> un rango que incluya <strong>160</strong> (la pantalla de la Vigo, «mdpi»),
            por ejemplo «120-640dpi». Una fila con solo «480dpi» no sirve: le falta el archivo de pantalla
            mdpi, y sin él iniciar sesión se cierra.
          </li>
          <li>Si ves filas para Wear OS, TV o Auto, no son: elegí la de teléfono (sin esas palabras).</li>
        </ul>
      </Card>

      <Card>
        <CardTitle step={3}>Google Services Framework</CardTitle>
        <p className={styles.text}>
          <Ext href={APKMIRROR_GSF}>Buscar Google Services Framework en APKMirror</Ext>
        </p>
        <ul className={styles.list}>
          <li>
            <strong>Versión:</strong> la de <strong>Android 10</strong> (su número empieza con «10»).
          </li>
          <li>
            <strong>Fila de la tabla:</strong> etiqueta <strong>APK</strong> (un solo archivo{' '}
            <span className={styles.mono}>.apk</span>), Android mínimo <strong>Android 10 o anterior</strong>.
          </li>
          <li>Va siempre junto con los servicios de Google Play: el instalador no acepta uno sin el otro.</li>
        </ul>
      </Card>

      <Card>
        <CardTitle icon="success">Antes de abrir el instalador</CardTitle>
        <ul className={styles.list}>
          <li>
            Guardá los 3 archivos en la carpeta «componentes», junto al instalador: la Play Store y los servicios de Google Play (por lo
            general <span className={styles.mono}>.apkm</span>) y Google Services Framework (un{' '}
            <span className={styles.mono}>.apk</span>).
          </li>
          <li>
            No los descomprimas ni los renombres. Un <span className={styles.mono}>.zip</span> (por ejemplo
            OpenGApps) no sirve.
          </li>
          <li>
            Si tu pantalla ya tiene servicios de Google Play nuevos, alcanza con la Play Store; el instalador te
            lo dice.
          </li>
          <li>
            No hace falta ningún archivo de Waze: si elegís uno por error, el instalador lo deja de lado y te
            avisa.
          </li>
          <li>
            Si el instalador rechaza un archivo, leé el mensaje: dice cuál es y qué variante bajar en su
            lugar.
          </li>
        </ul>
        <p className={styles.text}>
          Volver a <Link to="/mi-vigo/preparar">Preparar mi Vigo</Link>.
        </p>
      </Card>
    </div>
  )
}
