import type { ReactNode } from 'react'
import { Link } from 'react-router'
import rawData from '../data/licences.json'
import { PageHeader, Card, CardTitle, Alert, Badge } from '../components/UI'
import styles from './LicencesPage.module.css'
import type { LicenceComponent, LicencesData } from '../types'
import { formatBuildTime } from '../lib/buildInfo'

const data = rawData as LicencesData
const BUILD_LABEL = formatBuildTime()

const OPEN_RAIL_M_URL = 'https://huggingface.co/spaces/bigscience/license'
const RELEASES_URL = 'https://github.com/fedeazzato/vigo-releases/releases'

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

function ComponentRow({ c, linkLabel = 'Código fuente' }: { c: LicenceComponent; linkLabel?: string }) {
  return (
    <div className={styles.component}>
      <p className={styles.name}>
        {c.name}
        {c.gpl && <Badge color="amber">GPL: código fuente disponible</Badge>}
        {c.restrictions && <Badge color="blue">Con restricciones de uso</Badge>}
      </p>
      <dl className={styles.facts}>
        <dt>Versión</dt>
        <dd>{c.version}</dd>
        <dt>Licencia</dt>
        <dd>
          {c.licence} · <ExternalLink href={c.licenceUrl}>texto de la licencia</ExternalLink>
        </dd>
        <dt>{linkLabel}</dt>
        <dd>
          <ExternalLink href={c.sourceUrl}>{c.sourceUrl}</ExternalLink>
        </dd>
        <dt>Qué cambiamos</dt>
        <dd>{c.changes}</dd>
      </dl>
    </div>
  )
}

export default function LicencesPage() {
  return (
    <div>
      <PageHeader
        icon="document"
        title="Licencias y código fuente"
        subtitle="Programas de otros que usan nuestras apps, con su licencia y su código."
      />

      <Card>
        <CardTitle icon="info">Antes de leer</CardTitle>
        <p className={styles.text}>
          Las mejoras que instalás desde <Link to="/mi-vigo/preparar">Preparar mi Vigo</Link> usan programas y
          datos de otros proyectos. Cada uno sigue bajo su propia licencia; acá están, con enlaces a la licencia y al
          código fuente (o a la página oficial, si el código no es público). Última revisión: {data.updated}, con {data.checkedWith}.
        </p>
        <Alert type="info">
          <strong>Código fuente (GPL):</strong> la app «Voz en español», que ya no se entrega, incluye eSpeak NG, que
          tiene licencia GPL-3.0-or-later. El código fuente correspondiente es público y está en los enlaces de esa
          sección.
        </Alert>
      </Card>

      {data.groups.map((g) => (
        <Card key={g.id}>
          <CardTitle icon={g.icon}>{g.title}</CardTitle>
          <p className={styles.text}>{g.intro}</p>
          {g.components.map((c) => (
            <ComponentRow key={c.name} c={c} linkLabel={g.linkLabel} />
          ))}
        </Card>
      ))}

      <Card>
        <CardTitle icon="code">Dónde está el código fuente</CardTitle>
        <p className={styles.text}>
          Los componentes grandes que baja el instalador (nuestras apps, las bibliotecas de Copiloto y Android Auto) se
          publican en{' '}
          <ExternalLink href={RELEASES_URL}>github.com/fedeazzato/vigo-releases</ExternalLink>. La publicación actual
          no trae el código fuente de Open Headunit, de FFmpeg ni de libusb: está en los sitios de esos proyectos, en
          los enlaces de abajo. Para todo lo demás, la ficha de cada pieza (arriba) enlaza su código fuente.
        </p>
        <Alert type="info">
          <strong>Código fuente (AGPL y LGPL):</strong> Open Headunit 4.0.0:{' '}
          <ExternalLink href="https://github.com/andreknieriem/open-headunit/archive/refs/tags/v.4.0.0.tar.gz">
            github.com/andreknieriem/open-headunit
          </ExternalLink>
          ; FFmpeg 9.0.2:{' '}
          <ExternalLink href="https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz">ffmpeg.org/releases</ExternalLink>;
          libusb 1.0.27:{' '}
          <ExternalLink href="https://github.com/libusb/libusb/releases/tag/v1.0.27">github.com/libusb/libusb</ExternalLink>.
        </Alert>
      </Card>

      <Card>
        <CardTitle icon="document">Voz Supertonic: restricciones de uso (Open RAIL-M)</CardTitle>
        <p className={styles.text}>
          La voz de la app «Voz en español», que ya no se entrega, es Supertonic 2. Sus pesos tienen la licencia
          BigScience Open RAIL-M. Se pueden usar y
          compartir gratis, pero quien los usa o los recibe acepta no usarlos para, entre otras cosas:
        </p>
        <ul className={styles.list}>
          <li>violar leyes o regulaciones nacionales o internacionales;</li>
          <li>explotar, dañar o intentar dañar a menores de edad;</li>
          <li>generar o difundir información falsa verificable con el fin de perjudicar a otros;</li>
          <li>generar o difundir datos personales que puedan usarse para dañar a alguien;</li>
          <li>difamar, menospreciar o acosar a otras personas;</li>
          <li>tomar decisiones totalmente automáticas que afecten los derechos legales de una persona;</li>
          <li>discriminar o dañar a personas o grupos por su comportamiento social o sus características;</li>
          <li>aprovecharse de la vulnerabilidad de un grupo de personas (edad, discapacidad, etc.);</li>
          <li>dar consejos médicos o interpretar resultados médicos;</li>
          <li>generar información para la administración de justicia, la policía o migraciones.</li>
        </ul>
        <p className={styles.text}>
          Este resumen no reemplaza la licencia: el texto completo, que rige y que acompaña a la voz, está en{' '}
          <ExternalLink href={OPEN_RAIL_M_URL}>{OPEN_RAIL_M_URL}</ExternalLink>. Si compartís la app con la
          voz, tenés que pasar estas mismas restricciones y una copia de la licencia.
        </p>
      </Card>

      <Card>
        <CardTitle icon="document">Marcas</CardTitle>
        <p className={styles.text}>
          YouTube, YouTube Music, Chrome, Waze, Google Play, Android Auto y Speech Recognition & Synthesis son marcas de Google
          LLC. VRadio es de su autor. Mi Vigo muestra los íconos de las apps que podés instalar, que son de sus dueños. Este
          proyecto no está afiliado a Google ni a ninguno de ellos.
        </p>
      </Card>

      <Card>
        <CardTitle icon="code">Nuestro propio código</CardTitle>
        <p className={styles.text}>
          El código de este sitio (WikiVigo) tiene licencia MIT; sus dependencias están en{' '}
          <ExternalLink href="https://github.com/fedeazzato/vigo-uy/blob/main/THIRD-PARTY-NOTICES.md">
            THIRD-PARTY-NOTICES.md
          </ExternalLink>
          .
        </p>
        <p className={styles.text}>
          El código de Mi Vigo, Carga, Cargadores, Copiloto y del instalador también tiene licencia MIT (y el de Voz en
          español, que ya no se entrega). Las partes de terceros que incluyen mantienen sus propias licencias (arriba). El
          texto de la licencia MIT está en{' '}
          <ExternalLink href="https://github.com/fedeazzato/vigo-uy/blob/main/LICENSE">LICENSE</ExternalLink>.
        </p>
        <p className={styles.text}>
          <strong>Dashcam es distinta:</strong> desde la actualización r27 tiene todos los derechos reservados. Podés instalarla
          y usarla gratis en tu auto, pero no venderla, distribuirla ni modificarla sin permiso.
        </p>
        {BUILD_LABEL && (
          <p className={styles.text}>Versión del sitio: {BUILD_LABEL}. Si algo falla, decinos cuál es.</p>
        )}
      </Card>
    </div>
  )
}
