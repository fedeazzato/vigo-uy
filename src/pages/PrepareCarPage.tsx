import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Card, CardTitle, Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { SCREEN_PATH } from '../lib/hubSummary'
import { MASTER_CODE, factoryCode, isValidPdsn, normalizePdsn } from '../lib/vigoPass'
import styles from './PrepareCarPage.module.css'
import formStyles from '../styles/formControls.module.css'
import GlossaryLink from '../components/GlossaryLink'
import ShotViewer from '../components/ShotViewer'
import { INSTALLER_FEATURES_PATH } from '../lib/installerFeatures'
import { useInstallerFeaturesAccess } from '../lib/installerFeaturesAccess'

// "Preparar mi Vigo" (specs/prepare-my-vigo.md): guides the owner through the engineering menu (Factory + Master codes) and links
// the Windows installer. The PDSN stays in component state: never sent, never stored (D2).

/** The hosted installer (one .exe file, about 6 MB); null until it is published (D6). */
export const INSTALLER_URL: string | null = null

/**
 * The installer's file name as the owner sees it on the page (specs/prepare-my-vigo.md D11). A PLACEHOLDER: the project lead picks the
 * final name after his own first-install test (#165), and this one constant is the only place to change.
 */
export const INSTALLER_EXE_NAME = 'INSTALLER_EXE_NAME.exe'

/** The public repository the installer downloads its components from, after the activation. */
const BASE_RELEASE_URL = 'https://github.com/fedeazzato/vigo-releases'

const BASE = import.meta.env.BASE_URL

/** A picture of the car's screen (opens large on a tap) with a one-line caption. The pictures are 1280x720. */
function Shot({ file, alt, caption }: { file: string; alt: string; caption: string }) {
  return (
    <figure className={styles.shot}>
      <ShotViewer src={`${BASE}installer/${file}`} alt={alt} width={1280} height={720} />
      <figcaption>{caption}</figcaption>
    </figure>
  )
}

function Code({ value, label }: { value: string; label: string }) {
  return (
    <p className={styles.code} aria-label={label}>
      {value}
    </p>
  )
}

const TRIES_WARNING =
  'Escribilo exactamente igual. Cada pantalla se bloquea después de unos 5 intentos fallidos: si falla dos veces, pará y revisá antes de seguir.'

export default function PrepareCarPage() {
  const [accepted, setAccepted] = useState(false)
  // «Qué agrega el instalador» links: beta testers and moderators only for now (specs/installer-features-page.md).
  const showFeatures = useInstallerFeaturesAccess() === 'allowed'
  const [raw, setRaw] = useState('')
  const [factory, setFactory] = useState<string | null>(null)
  const pdsn = normalizePdsn(raw)
  const valid = isValidPdsn(pdsn)

  useEffect(() => {
    let cancelled = false
    if (!valid) {
      setFactory(null)
      return
    }
    void factoryCode(pdsn).then((code) => {
      if (!cancelled) setFactory(code)
    })
    return () => {
      cancelled = true
    }
  }, [pdsn, valid])

  return (
    <div>
      <AreaHeader
        backTo={SCREEN_PATH}
        backLabel="Pantalla y mejoras"
        icon="maintenance"

        title="Preparar mi Vigo"
        subtitle="Paso a paso para sumarle las apps de la comunidad a tu pantalla, con una computadora con Windows. Primero se abre un menú oculto de la pantalla (el «modo de ingeniería»)."
      />

      {showFeatures && (
        <Card>
          <CardTitle icon="search">Antes de empezar, mirá qué vas a tener</CardTitle>
          <p className={styles.text}>
            El Modo invitado, Waze, Android Auto sin cable, Copiloto en español, el Centro de Energía
            inteligente, la Dashcam, Mi Vigo, la Radio y la Galería mejoradas, todo en buen español y más: una tarjeta por cada cosa que suma el
            instalador, con dónde la encontrás en el auto.
          </p>
          <Link to={INSTALLER_FEATURES_PATH} className={styles.featuresLink}>
            Qué agrega el instalador a tu Vigo
          </Link>
        </Card>
      )}

      <Card>
        <CardTitle icon="warning">Antes de empezar: leé esto</CardTitle>
        <div className={styles.disclaimer}>
          <p>
            Estas mejoras son <strong>software hecho por la comunidad de dueños de la Vigo</strong>, gratis y
            sin fines de lucro. <strong>No son de Dongfeng ni del concesionario</strong>, y nadie de ellos las
            revisó ni las respalda.
          </p>
          <h3>Qué cambia en tu auto</h3>
          <ul>
            <li>
              Para instalarlas hay que activar el modo de ingeniería de la pantalla y darle al instalador
              acceso de administrador («root»).
            </li>
            <li>
              El instalador <strong>agrega aplicaciones y ajustes al sistema de la pantalla central</strong>.
              No toca el motor, los frenos, la dirección, la batería ni ningún sistema de manejo o de
              seguridad del auto.
            </li>
            <li>
              Algunas funciones (por ejemplo Copiloto, que puede abrir ventanillas o encender el aire) mandan
              órdenes al auto{' '}
              <strong>con los mismos límites de seguridad que tiene la pantalla de fábrica</strong>: las
              ventanillas solo con el auto detenido, y nada de luces, puertas ni manejo.
            </li>
          </ul>
          <h3>Riesgos que aceptás</h3>
          <ul>
            <li>
              <strong>Garantía:</strong> modificar el software del auto puede afectar la garantía del
              fabricante o del concesionario. Es tu decisión.
            </li>
            <li>
              <strong>Fallas:</strong> como cualquier software, puede tener errores. En el peor caso la
              pantalla podría reiniciarse o una función dejar de andar. Nada de esto afecta la capacidad de
              manejar el auto, pero sí puede afectar funciones de la pantalla mientras lo arreglás.
            </li>
            <li>
              <strong>Actualizaciones del concesionario:</strong> una actualización oficial puede borrar estas
              mejoras o hacer que dejen de funcionar.{' '}
              <strong>Antes de llevar el auto al service, usá «Antes del service»</strong> (o «Quitar todo»)
              en el instalador.
            </li>
          </ul>
          <h3>Waze y la cuenta de Google</h3>
          <ul>
            <li>
              La Play Store y los servicios de Google Play son de Google y no vienen en el instalador: los bajás
              vos de APKMirror y el instalador solo verifica que estén firmados por Google. Waze tampoco viene:
              lo instalás en el auto, desde esa Play Store.
            </li>
            <li>
              La pantalla de la Vigo no está certificada por Google. Iniciar sesión con tu cuenta de Google en
              ella puede ir en contra de las condiciones de Google, y Google puede pedirte verificaciones
              extra o no dejarte entrar. Es tu decisión y tu cuenta.
            </li>
            <li>
              «Quitar todo» borra los servicios de Google Play que puso el instalador y con ellos tu cuenta de
              Google en la pantalla (la cuenta sigue existiendo; solo sale de la pantalla). Si el instalador
              había actualizado unos que ya tenías, vuelven los anteriores.
            </li>
          </ul>
          <h3>Lo que sí te garantizamos</h3>
          <ul>
            <li>
              <strong>Todo se puede quitar.</strong> El instalador tiene «Quitar todo», que deja la pantalla
              como vino de fábrica.
            </li>
            <li>
              <strong>Antes de cambiar nada, el instalador guarda una copia de tus ajustes</strong> para poder
              volver atrás.
            </li>
            <li>
              <strong>Tus datos son tuyos.</strong> Las apps no mandan nada a quienes las hacemos. Lo que
              elijas compartir con WikiVigo (por ejemplo el estado de la batería o tus viajes) va a tu propia
              cuenta y lo podés apagar cuando quieras.
            </li>
          </ul>
          <h3>Sin garantía</h3>
          <p>
            Las mejoras se ofrecen «tal cual», sin garantía de ningún tipo. En la máxima medida que permite la
            ley, quienes las hacemos no somos responsables por daños o pérdidas derivados de instalarlas o
            usarlas. Si algo no anda, avisanos y te ayudamos en lo que podamos, sin plazos prometidos.
          </p>
          <p>
            <strong>Contacto:</strong>{' '}
            <a href="https://github.com/fedeazzato/vigo-uy/issues" target="_blank" rel="noreferrer">
              github.com/fedeazzato/vigo-uy/issues
            </a>
          </p>
          <p>
            <strong>Licencias:</strong> las apps usan programas y datos de otros proyectos, cada uno con su
            licencia. Están todos, con su código fuente, en{' '}
            <a href="#/licencias">Licencias y código fuente</a>.
          </p>
        </div>
        <label className={styles.accept}>
          <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>Leí todo esto, entiendo los riesgos y quiero instalar las mejoras en mi auto.</span>
        </label>
      </Card>

      {accepted && (
        <>
          <Card>
            <CardTitle icon="accessories">Qué necesitás</CardTitle>
            <ul className={styles.list}>
              <li>El auto encendido y en P (no hace falta andar).</li>
              <li>
                Una computadora con Windows 10 o 11, <strong>con internet</strong>: la primera vez el instalador baja unos 200 MB.
              </li>
              <li>
                Tu cuenta de WikiVigo, <strong>habilitada para el instalador</strong>: la usás en el paso 5 para activarlo (
                <Link to="/mi-vigo/activar-instalador">Activar el instalador</Link>).
              </li>
              <li>
                Un cable <strong>USB-A a USB-C</strong>: la punta USB-A (la rectangular de siempre) va a la
                computadora y la USB-C al puerto <strong>izquierdo</strong> de la consola central (el derecho no
                sirve para esto). Un cable USB-C a USB-C no sirve: con ese, la computadora no encuentra el auto.
              </li>
              <li>
                Los <strong>3 archivos de Google</strong> (la Play Store, los servicios de Google Play y Google
                Services Framework), bajados de APKMirror:{' '}
                <Link to="/mi-vigo/preparar/archivos-google">cuáles bajar</Link>.
              </li>
              <li>
                Tu cuenta de Google e internet en la pantalla (para instalar Waze desde la Play Store del auto e
                iniciar sesión).
              </li>
              <li>Unos 30 minutos (más si tu internet es lenta).</li>
            </ul>
          </Card>

          <Card>
            <CardTitle step={1}>Buscá el número de serie (PDSN)</CardTitle>
            <p className={styles.text}>
              En la pantalla del auto: <strong>Ajustes › Información del vehículo</strong>, pestaña{' '}
              <strong>«Información del sistema» › «Acerca del IVI»</strong>, línea{' '}
              <strong>«Número de serie PDSN»</strong>. Escribilo acá tal cual lo ves.
            </p>
            <Shot
              file="preparar-ivi-pdsn.jpg"
              alt="La ventana «Acerca del IVI» de la pantalla del auto, con la línea «Número de serie PDSN» marcada con un recuadro rojo; el número que se ve es de ejemplo"
              caption="La línea «Número de serie PDSN» está marcada en rojo. El número de la foto es un número de ejemplo: el de tu pantalla es otro."
            />
            <div className={formStyles.field}>
              <label className={formStyles.label} htmlFor="pdsn">
                Número de serie PDSN
              </label>
              <input
                id="pdsn"
                className={`${formStyles.input} ${styles.pdsnInput}`}
                value={raw}
                onChange={(e) => setRaw(e.target.value)}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <p className={formStyles.hint}>
                Se calcula en tu navegador: el número no se envía a WikiVigo ni se guarda.
              </p>
              {pdsn.length > 0 && !valid && (
                <p className={formStyles.hintWarning}>
                  El número de serie tiene solo letras y números (al menos 6).
                </p>
              )}
              {valid && /[a-z]/.test(pdsn) && (
                <p className={formStyles.hintWarning}>
                  Escribiste letras minúsculas: revisá si en la pantalla están en mayúsculas, porque el código
                  cambia.
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardTitle step={2}>Entrá al modo de ingeniería</CardTitle>
            <p className={styles.text}>
              En la misma ventana <strong>«Acerca del IVI»</strong> donde viste el número de serie, tocá unas{' '}
              <strong>7 veces seguidas</strong>, rápido, la línea <strong>«Versión del software»</strong>.
              Aparece un cuadro que pide una contraseña: escribí el <strong>código de fábrica</strong>.
            </p>
            <Shot
              file="preparar-ivi-version-row.jpg"
              alt="La ventana «Acerca del IVI» con la línea «Versión del software» marcada con un recuadro rojo; los números de serie y de Bluetooth que se ven son de ejemplo"
              caption="La línea «Versión del software», marcada en rojo, es la que tocás unas 7 veces seguidas, rápido."
            />
            <Shot
              file="preparar-ivi-version.jpg"
              alt="El cuadro «Contraseña de modo fábrica», vacío, con el botón «Aceptar» y el teclado de la pantalla"
              caption="Así se ve el cuadro que aparece: todavía vacío, con el botón «Aceptar». Ahí escribís el código de fábrica."
            />
            <Alert type="warning">
              No toques el botón <strong>«Restaurar configuración de fábrica»</strong> que está en
              «Información del sistema»: vuelve la pantalla a como salió de fábrica y borra lo que tenga.
            </Alert>
            {factory ? (
              <>
                <p className={styles.echo}>
                  Código de fábrica para el PDSN <span className={styles.mono}>{pdsn}</span>:
                </p>
                <Code value={factory} label="Código de fábrica" />
              </>
            ) : (
              <p className={styles.text}>Escribí el PDSN en el paso 1 para ver tu código de fábrica.</p>
            )}
            <Alert type="warning">{TRIES_WARNING}</Alert>
            <p className={styles.hintCase}>
              Empieza con <span className={styles.mono}>DfCs</span> (D y C mayúsculas), sigue con letras
              minúsculas y números, y termina con <span className={styles.mono}>#!</span>.
            </p>
          </Card>

          <Card>
            <CardTitle step={3}>Abrí la conexión del instalador</CardTitle>
            <p className={styles.text}>
              Es la puerta por cable que usa el instalador (<GlossaryLink term="adb">qué es</GlossaryLink>).
              Se abre un menú en chino (工程调试模式). En la primera fila,{' '}
              <strong className={styles.mono}>USB/ADB切换</strong>, elegí <strong>ADB</strong>. Pide una segunda
              contraseña: escribí el <strong>código maestro</strong>, que es el mismo para todas las Vigo.
            </p>
            <Shot
              file="preparar-menu-adb.jpg"
              alt="El menú de ingeniería, en chino, con la primera fila «USB/ADB» y la opción «ADB» marcada con un recuadro rojo"
              caption="La opción «ADB» de la primera fila, marcada en rojo. En la foto ya está elegida; en tu pantalla la elegís vos."
            />
            <Code value={MASTER_CODE} label="Código maestro" />
            <Alert type="warning">{TRIES_WARNING}</Alert>
          </Card>

          <Card>
            <CardTitle step={4}>Bajá el instalador y abrilo</CardTitle>
            <p className={styles.text}>
              El instalador es <strong>un solo archivo</strong> de unos 6 MB, llamado{' '}
              <span className={styles.mono}>{INSTALLER_EXE_NAME}</span>. Guardalo en una carpeta propia (por ejemplo, una carpeta nueva
              «Vigo» dentro de Documentos) y hacé doble clic. No hay nada que instalar ni que descomprimir a mano: al abrirse se
              descomprime solo, en una carpeta con el mismo nombre al lado del archivo, y ahí guarda también sus registros.
            </p>
            {INSTALLER_URL ? (
              <a className={styles.download} href={INSTALLER_URL}>
                Descargar el instalador para Windows
              </a>
            ) : (
              <button type="button" className={styles.download} disabled>
                Descargar el instalador para Windows · Próximamente
              </button>
            )}
            <h3 className={styles.subhead}>Lo que Windows puede preguntarte</h3>
            <p className={styles.text}>
              El instalador todavía no está firmado digitalmente por un editor que Windows conozca. Por eso, la primera vez Windows
              puede mostrar un aviso azul, «Windows protegió tu PC», o preguntar si querés ejecutar una aplicación de un «editor
              desconocido». Si bajaste el archivo de esta página, tocá <strong>«Más información»</strong> y después{' '}
              <strong>«Ejecutar de todas formas»</strong> (o «Ejecutar»). Los carteles cambian un poco según tu versión de Windows.
            </p>
            <Alert type="info">
              Windows 11 puede tener activa una protección llamada <strong>«Control inteligente de aplicaciones»</strong> (en inglés,
              «Smart App Control»). Con ella, Windows puede bloquear el instalador sin darte la opción de ejecutarlo igual: el archivo
              no se abre, o aparece un aviso de que se bloqueó. Si te pasa, no cambies la seguridad de Windows por tu cuenta: probá con
              otra computadora con Windows que no tenga esa protección, o{' '}
              <a href="https://github.com/fedeazzato/vigo-uy/issues" target="_blank" rel="noreferrer">
                escribinos
              </a>{' '}
              y te ayudamos a encontrar la forma.
            </Alert>
            <h3 className={styles.subhead}>Las primeras pantallas</h3>
            <ol className={styles.list}>
              <li>
                <strong>«Aviso»</strong>: leelo hasta el final y marcá la casilla.
              </li>
              <li>
                <strong>«Preparar el auto»</strong>: es lo mismo que los pasos 1 a 3 de esta página (el instalador también te calcula
                los códigos). Si ya los hiciste, seguí.
              </li>
              <li>
                <strong>«Conectar»</strong>: conectá la computadora al puerto USB-C izquierdo del auto, con el cable USB-A a USB-C, y
                esperá a que el instalador encuentre el auto.
              </li>
            </ol>
            <Shot
              file="ventana-aviso.jpg"
              alt="La primera pantalla del instalador, «Aviso», con la casilla «Leí todo esto, entiendo los riesgos y quiero instalar las mejoras en mi auto» marcada con un recuadro rojo"
              caption="La pantalla «Aviso» del instalador: se lee hasta el final y se marca la casilla, marcada en rojo."
            />
          </Card>

          <Card>
            <CardTitle step={5}>Activá el instalador</CardTitle>
            <p className={styles.text}>
              La primera vez que lo usás en un auto, el instalador te pide un código de WikiVigo: dice «Falta activar el instalador» y
              muestra un <strong>«Código de pedido»</strong>, cinco grupos de cuatro letras y números. Se hace <strong>una sola vez
              por auto</strong>: después el instalador no lo vuelve a pedir, ni para reinstalar ni para «Después del service».
              «Quitar todo» y «Antes del service» nunca lo piden.
            </p>
            <ol className={styles.list}>
              <li>
                En el instalador, tocá <strong>«Copiar»</strong> junto al código de pedido.
              </li>
              <li>
                Tocá <strong>«Abrir WikiVigo»</strong> (o abrí{' '}
                <Link to="/mi-vigo/activar-instalador">Activar el instalador</Link> en tu navegador). Entrá con tu cuenta de WikiVigo,
                pegá el código de pedido y tocá <strong>«Pedir código»</strong>. Tu cuenta tiene que estar habilitada por la
                moderación: si no lo está, la página te lo dice y podés pedir acceso.
              </li>
              <li>
                WikiVigo te da un <strong>código de instalación</strong>: copialo, volvé al instalador, pegalo y tocá{' '}
                <strong>«Activar»</strong>.
              </li>
            </ol>
            <Shot
              file="ventana-activar.jpg"
              alt="El instalador con la tarjeta «Activar el instalador»: el código de pedido con su botón «Copiar», el botón «Abrir WikiVigo» y el cuadro para pegar el código de instalación con el botón «Activar», cada uno marcado con un recuadro rojo; el código de pedido que se ve es de ejemplo"
              caption="Los tres pasos, marcados en rojo: copiar el código de pedido, abrir WikiVigo, pegar el código de instalación y tocar «Activar». El código de pedido de la foto es un ejemplo: el de tu auto es otro."
            />
            <ul className={styles.list}>
              <li>
                Cada código de instalación sirve <strong>para un solo auto</strong> y vence a los 14 días; es personal, no lo
                compartas. Si vence o lo perdés, pedí uno nuevo con el mismo código de pedido: no cuenta como un auto más.
              </li>
              <li>
                Cada cuenta puede activar una cantidad limitada de autos distintos; la página de activación te muestra cuántos te
                quedan.
              </li>
              <li>
                WikiVigo no ve el número de serie de tu auto: el código de pedido se arma con él, pero no lo contiene.
              </li>
            </ul>
          </Card>

          <Card>
            <CardTitle step={6}>Instalá las mejoras</CardTitle>
            {showFeatures && (
              <p className={styles.text}>
                ¿Qué vas a tener después? Mirá{' '}
                <Link to={INSTALLER_FEATURES_PATH}>qué agrega el instalador</Link>.
              </p>
            )}
            <ol className={styles.list}>
              <li>
                Cuando el instalador diga que quedó activado, tocá <strong>«Revisar mi auto»</strong>. Todavía no instala nada en el
                auto.
              </li>
              <li>
                <strong>La primera vez, el instalador baja sus componentes</strong> (unos 200 MB) de la publicación pública del
                proyecto en GitHub (
                <a href={BASE_RELEASE_URL} target="_blank" rel="noreferrer">
                  github.com/fedeazzato/vigo-releases
                </a>
                ). Hace falta internet en la computadora, y recién empieza cuando el instalador ya está activado. Revisa la firma y el
                hash de cada archivo antes de usarlo y los guarda en la computadora: la próxima vez no se vuelven a bajar. Si se
                corta, sigue desde donde quedó.
              </li>
              <li>
                El instalador te pide los archivos de Google: elegí juntos los 3 que bajaste (
                <Link to="/mi-vigo/preparar/archivos-google">Archivos de Google para el instalador</Link>). Los busca solo en la
                carpeta Descargas; si los guardaste en otra, tocá «Elegirlos a mano».
              </li>
              <li>
                Tocá <strong>«Instalar»</strong> y esperá: no desconectes el cable ni cierres la tapa de la computadora.
              </li>
              <li>Al terminar, tocá «Reiniciar la pantalla». Se reinicia una sola vez (un par de minutos).</li>
              <li>
                Cuando el instalador te lo pida, elegí tu PIN de desbloqueo en la pantalla del auto (Mi Vigo › «Mi cuenta»). Con «Listo»
                ya podés desenchufar el cable.
              </li>
            </ol>
            <Shot
              file="ventana-descarga.jpg"
              alt="El instalador en «Revisando tu auto», con la línea que cuenta cuántos archivos y megabytes lleva bajados de los componentes, marcada con un recuadro rojo; los números son de ejemplo"
              caption="Mientras baja los componentes, el instalador dice cuántos archivos y megabytes lleva (marcado en rojo). Los números de la foto son de ejemplo."
            />
            <Shot
              file="ventana-instalando.jpg"
              alt="El instalador en «Instalando. No desconectes el cable», con la lista de partes y una barra de avance"
              caption="Mientras instala, la lista marca cada parte que ya está puesta. No desconectes el cable."
            />
            <p className={styles.text}>
              El instalador calcula solo la contraseña de administrador del auto; no tenés que escribirla ni
              la va a mostrar.
            </p>
            <p className={styles.text}>
              <strong>La Play Store y los servicios de Google no vienen en el instalador</strong> (son de
              Google): los elegís vos. El instalador revisa que sean los originales y rechaza un archivo
              equivocado. Waze no se elige: lo instalás en el auto, desde la Play Store, después del reinicio. Si
              Waze no se puede preparar, el instalador te dice por qué y el resto se instala igual.
            </p>
          </Card>

          <Card>
            <CardTitle step={7}>Instalá Waze e iniciá sesión</CardTitle>
            <p className={styles.text}>
              Después del reinicio, con la pantalla conectada a internet por Wi-Fi y el auto en P, instalá Waze
              desde la Play Store de la pantalla (Mi Vigo › Versiones › «Apps de Google» › «Waze» › «Instalar»).
              La primera vez, iniciá sesión con tu cuenta de Google, directamente en la pantalla. Si Google te
              pide una llave de acceso («passkey»), tocá <strong>«Probar otra manera»</strong> y elegí la
              contraseña u otro método.
            </p>
          </Card>

          <Card>
            <CardTitle icon="refresh">Los otros botones del instalador</CardTitle>
            <ul className={styles.list}>
              <li>
                <strong>«Quitar todo»</strong>: deja la pantalla como vino de fábrica. Saca todas las mejoras,
                Waze y los servicios de Google Play que puso el instalador (con ellos sale tu cuenta de Google
                de la pantalla; la cuenta sigue existiendo).
              </li>
              <li>
                <strong>«Antes del service»</strong>: usalo antes de llevar el auto al concesionario. Guarda
                una copia de tus ajustes y vuelve a fábrica el cambio de sistema, las apps de fábrica que el
                instalador mejoró (Energía, Radio, Galería, pantalla de inicio) y el asistente de voz; las
                apps nuevas quedan. Si a «¿Ocultar también las apps?» respondés <strong>Sí</strong>, hace lo
                mismo que «Quitar todo»: saca todo, incluidos Waze y Google.
              </li>
              <li>
                <strong>«Después del service»</strong>: cuando el auto vuelve, instala todo de nuevo y te
                ofrece recuperar tus ajustes de antes del service, preguntándote uno por uno los de seguridad.
              </li>
            </ul>
            <Alert type="info">
              Esta conexión (la opción <strong>ADB</strong>) se apaga sola cuando se
              reinicia la pantalla. Para usar el instalador otra vez, repetí los pasos 2 y 3.
            </Alert>
          </Card>
        </>
      )}
    </div>
  )
}
