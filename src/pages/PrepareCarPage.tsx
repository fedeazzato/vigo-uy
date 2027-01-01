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
import { ACTIVATION_PATH } from '../lib/installerActivation'
import { INSTALLER_PATH } from '../lib/installerReports'

// "Preparar mi Vigo" (specs/prepare-my-vigo.md): guides the owner through the engineering menu (Factory + Master codes) and links
// the Windows installer: one exe, its steps and pictures of its window (D12, #165). The PDSN stays in component state: never sent, never stored (D2).

/** The hosted installer exe; null until it is published (D6). */
export const INSTALLER_URL: string | null = null

/** How the installer's file name starts (D12): the exe is `<this>.<package>.exe`, and the final name is not decided yet. */
export const INSTALLER_FILE_NAME = 'VigoInstaller'

/** About how much the installer downloads the first time (D12; the issue's figure, to be confirmed by the lead). */
export const COMPONENTS_SIZE = 'unos 200 MB'

const BASE = import.meta.env.BASE_URL

/**
 * A picture (opens large on a tap) with a one-line caption. The car's pictures are 1280x720; the installer window's (D12) are 1280 wide
 * and give their own height.
 */
function Shot({ file, alt, caption, height = 720 }: { file: string; alt: string; caption: string; height?: number }) {
  return (
    <figure className={styles.shot}>
      <ShotViewer src={`${BASE}installer/${file}`} alt={alt} width={1280} height={height} />
      <figcaption>{caption}</figcaption>
    </figure>
  )
}

/** The installer window's pictures (D12): day theme, title bar cropped, 1280x747 unless they say otherwise. */
const WINDOW_HEIGHT = 747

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
        subtitle="Paso a paso para sumarle las mejoras de Vigo a tu pantalla, con una computadora con Windows. Primero se abre un menú oculto de la pantalla (el «modo de ingeniería»)."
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
                Una computadora con Windows 10 u 11, con internet: la primera vez el instalador baja sus componentes
                ({COMPONENTS_SIZE}).
              </li>
              <li>
                Tu cuenta de WikiVigo habilitada para el instalador. Si todavía no lo está, «Activar el instalador» te
                lo dice y nos escribís para pedir acceso.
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
              <li>Unos 20 minutos.</li>
            </ul>
          </Card>

          <Card>
            <CardTitle step={1}>Buscá el número de serie (PDSN)</CardTitle>
            <p className={styles.text}>
              En la pantalla del auto: <strong>Ajustes › Información del vehículo</strong> (si ya
              pasaste el instalador, puede decir solo <strong>«Información»</strong>), pestaña{' '}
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
            {showFeatures && (
              <p className={styles.text}>
                ¿Qué vas a tener después? Mirá{' '}
                <Link to={INSTALLER_FEATURES_PATH}>qué agrega el instalador</Link>.
              </p>
            )}
            {INSTALLER_URL ? (
              <a className={styles.download} href={INSTALLER_URL}>
                Descargar el instalador para Windows
              </a>
            ) : (
              <button type="button" className={styles.download} disabled>
                Descargar el instalador para Windows · Próximamente
              </button>
            )}
            <ol className={styles.list}>
              <li>
                El instalador es <strong>un solo archivo</strong>: su nombre empieza con{' '}
                <span className={styles.mono}>{INSTALLER_FILE_NAME}</span> y termina en{' '}
                <span className={styles.mono}>.exe</span>. No hay nada que descomprimir.
              </li>
              <li>
                Creá una carpeta solo para él (por ejemplo «Vigo», en Documentos) y guardalo ahí. Al lado de él, el
                instalador guarda lo que baja y sus registros.
              </li>
              <li>
                En esa carpeta, creá otra que se llame <strong>«componentes»</strong> y copiá ahí los 3 archivos de
                Google (<Link to="/mi-vigo/preparar/archivos-google">Archivos de Google para el instalador</Link>):
                el instalador los encuentra solo.
              </li>
              <li>
                Hacé doble clic en el instalador. Se abre una ventana: leé el aviso, aceptalo y seguí los pasos
                (abajo te contamos cada uno).
              </li>
            </ol>
            <Alert type="info">
              <strong>Si Windows avisa antes de abrirlo.</strong> El instalador todavía no tiene firma digital, así que
              Windows puede decir que es de un «editor desconocido» o mostrar «Windows protegió su PC». Si lo bajaste
              de WikiVigo, tocá «Más información» y después «Ejecutar de todas formas». Si Windows lo bloquea sin
              darte esa opción (puede pasar con el «Control inteligente de aplicaciones» de Windows 11), no apagues
              esa protección: escribinos y vemos cómo seguir.
            </Alert>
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
            <CardTitle step={5}>Seguí los pasos del instalador</CardTitle>
            <p className={styles.text}>
              La ventana tiene los pasos a la izquierda y te lleva de uno a otro. Esto es lo que vas a ver, en orden.
            </p>
            <h3 className={styles.subStep}>Tu cuenta</h3>
            <p className={styles.text}>
              El instalador te ofrece conectar tu cuenta de WikiVigo, para poder mandarnos un informe si algo falla.
              Con «Conectar mi cuenta» se abre WikiVigo en tu navegador y confirmás un código: en el instalador no
              escribís ningún correo ni contraseña. Podés tocar «Ahora no» y hacerlo después.
            </p>
            <Shot
              file="instalador-cuenta.jpg"
              height={WINDOW_HEIGHT}
              alt="La ventana del instalador en el paso «Tu cuenta», con el título «Conectá tu cuenta de WikiVigo» y el botón «Conectar mi cuenta» marcado con un recuadro rojo"
              caption="«Conectar mi cuenta», marcado en rojo. A su izquierda está «Ahora no»."
            />
            <h3 className={styles.subStep}>Preparar el auto</h3>
            <p className={styles.text}>
              Si es la primera vez, elegí <strong>«Primera vez»</strong>. El instalador te muestra los mismos pasos 1
              a 3 de esta página y también te calcula el código de fábrica: si ya los hiciste, solo seguí adelante.
              «Ya la tiene» es para un auto que ya tiene las mejoras.
            </p>
            <Shot
              file="instalador-preparar.jpg"
              height={WINDOW_HEIGHT}
              alt="La ventana del instalador en el paso «Preparar el auto», con dos opciones: «Es la primera vez con el instalador», con el botón «Primera vez» marcado con un recuadro rojo, y «Ya tiene las mejoras de Vigo», con el botón «Ya la tiene»"
              caption="El botón «Primera vez», marcado en rojo."
            />
            <h3 className={styles.subStep}>Conectar y activar</h3>
            <p className={styles.text}>
              Conectá la computadora al puerto USB-C izquierdo del auto, con el cable USB-A a USB-C. La primera vez
              el instalador baja una herramienta de Google para hablar con el auto; después encuentra el auto solo.
            </p>
            <p className={styles.text}>
              La primera vez con cada auto dice <strong>«Falta activar el instalador»</strong>. Se hace una sola
              vez por auto:
            </p>
            <ol className={styles.list}>
              <li>Tocá «Copiar» al lado del «Código de pedido».</li>
              <li>
                Tocá «Abrir WikiVigo»: se abre{' '}
                <Link to={ACTIVATION_PATH}>Activar el instalador</Link>. Con tu cuenta, pegá el código de pedido,
                tocá «Pedir código» y después «Copiar».
              </li>
              <li>
                Volvé al instalador, pegá el código de instalación en «Código de instalación» y tocá «Activar».
              </li>
            </ol>
            <Shot
              file="instalador-activar.jpg"
              height={WINDOW_HEIGHT}
              alt="La ventana del instalador en el paso «Conectar», con la tarjeta «Activar el instalador»: el código de pedido de ejemplo con el botón «Copiar», y el botón «Abrir WikiVigo», los dos marcados con un recuadro rojo; abajo, la casilla «Código de instalación» y el botón «Activar»"
              caption="El código de pedido con «Copiar», y «Abrir WikiVigo», marcados en rojo. El código de la foto es de ejemplo: el de tu auto es otro."
            />
            <h3 className={styles.subStep}>Revisar mi auto</h3>
            <p className={styles.text}>
              Tocá <strong>«Revisar mi auto»</strong>: todavía no se instala nada. La primera vez el instalador baja
              sus componentes ({COMPONENTS_SIZE}) y los revisa. Dejá la computadora con internet y el cable puesto;
              si se corta, sigue desde donde quedó. Lo que bajó queda guardado y no se vuelve a bajar.
            </p>
            <Shot
              file="instalador-componentes.jpg"
              height={WINDOW_HEIGHT}
              alt="La ventana del instalador con el título «Revisando tu auto. No desconectes el cable» y la tarjeta «Bajando los componentes del instalador», con su barra de avance, marcada con un recuadro rojo"
              caption="La tarjeta «Bajando los componentes del instalador», marcada en rojo, con su barra de avance. Los números de la foto son de ejemplo."
            />
            <h3 className={styles.subStep}>Instalar, reiniciar y tu PIN</h3>
            <ol className={styles.list}>
              <li>
                «Archivos de Google»: el instalador toma los 3 archivos de la carpeta «componentes» y los revisa. Si
                no los encuentra, podés tocar «Elegirlos a mano».
              </li>
              <li>«Android Auto» es opcional: marcá la casilla solo si lo querés.</li>
              <li>«Instalá las mejoras» muestra todo lo que se pone en la pantalla: tocá «Instalar».</li>
              <li>
                Al terminar, tocá «Reiniciar la pantalla». Si la pantalla no se reinicia sola, mantené apretado
                unos 6 segundos el botón «Mode» del lado derecho del volante.
              </li>
              <li>
                «Elegí tu PIN en el auto»: en la pantalla del auto, Mi Vigo te pide un PIN de 4 a 8 números. Se
                escribe solo en el auto, nunca en la computadora.
              </li>
              <li>
                «Listo»: dejá el cable puesto mientras hacés el paso 6 en la pantalla; el instalador lo va revisando.
                Cuando dice «Ya podés desenchufar el cable», terminaste.
              </li>
            </ol>
          </Card>

          <Card>
            <CardTitle step={6}>Instalá Waze e iniciá sesión</CardTitle>
            <p className={styles.text}>
              Después del reinicio, con la pantalla conectada a internet por Wi-Fi y el auto en P, instalá Waze
              desde la Play Store de la pantalla (Mi Vigo › Versiones › «Apps de Play Store» › «Waze» › «Instalar»).
              La primera vez, iniciá sesión con tu cuenta de Google, directamente en la pantalla. Si Google te
              pide una llave de acceso («passkey»), tocá <strong>«Probar otra manera»</strong> y elegí la
              contraseña u otro método.
            </p>
          </Card>

          <Card>
            <CardTitle icon="chat">Si algo falla, mandanos un informe</CardTitle>
            <p className={styles.text}>
              En el instalador, tocá <strong>«Ayuda»</strong>. En «Mandanos un informe» contá qué pasó (sin nombres
              ni teléfonos) y tocá <strong>«Enviar informe»</strong>. Si no conectaste tu cuenta en «Tu cuenta», el
              instalador te lo pide antes.
            </p>
            <Shot
              file="instalador-informe.jpg"
              height={382}
              alt="La pantalla «Ayuda» del instalador, con la tarjeta «Mandanos un informe», la casilla para contar qué pasó, «Ver lo que se manda» y el botón «Enviar informe» marcado con un recuadro rojo"
              caption="El botón «Enviar informe», marcado en rojo."
            />
            <ul className={styles.list}>
              <li>
                El informe lleva los registros de la instalación y tu nota. Antes de salir de tu computadora se les
                sacan las contraseñas, los números de serie y el nombre de tu usuario de Windows. La copia de tus
                ajustes no se manda nunca.
              </li>
              <li>
                Se manda solo cuando tocás «Enviar informe». Con «Ver lo que se manda» ves todo lo que lleva antes
                de mandarlo.
              </li>
              <li>
                Los informes que mandaste están en{' '}
                <Link to={INSTALLER_PATH}>Informes del instalador</Link>.
              </li>
            </ul>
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
