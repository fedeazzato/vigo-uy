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

function ComponentRow({ c }: { c: LicenceComponent }) {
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
        <dt>Código fuente</dt>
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
          datos de otros proyectos. Cada uno sigue bajo su propia licencia; acá están todos, con enlaces a la
          licencia y al código fuente de la versión exacta. Última revisión: {data.updated}.
        </p>
        <Alert type="info">
          <strong>Oferta de código fuente (GPL):</strong> la app «Voz en español» incluye eSpeak NG, que tiene
          licencia GPL-3.0-or-later. El código fuente correspondiente es público y está en los enlaces de esa
          sección. Si un enlace deja de funcionar, pedinos una copia en{' '}
          <ExternalLink href="https://github.com/fedeazzato/vigo-uy/issues">
            github.com/fedeazzato/vigo-uy/issues
          </ExternalLink>{' '}
          y te la mandamos sin costo.
        </Alert>
      </Card>

      {data.groups.map((g) => (
        <Card key={g.id}>
          <CardTitle icon={g.icon}>{g.title}</CardTitle>
          <p className={styles.text}>{g.intro}</p>
          {g.components.map((c) => (
            <ComponentRow key={c.name} c={c} />
          ))}
        </Card>
      ))}

      <Card>
        <CardTitle icon="code">Dónde está el código fuente</CardTitle>
        <p className={styles.text}>
          Los componentes grandes que baja el instalador (Voz en español, las bibliotecas de Copiloto, Android Auto y
          nuestras apps) se publican en{' '}
          <ExternalLink href={RELEASES_URL}>github.com/fedeazzato/vigo-releases</ExternalLink>. El código fuente de
          Open Headunit viaja en la misma publicación que su APK, en la carpeta «fuentes» (el archivo{' '}
          <code>open-headunit-v.4.0.0.tar.gz</code>); el instalador lo baja y lo guarda junto con los demás
          componentes. Para todo lo demás, la ficha de cada pieza (arriba) enlaza el código fuente de la versión
          exacta.
        </p>
        <Alert type="info">
          <strong>Oferta de código fuente (AGPL y LGPL):</strong> si un enlace de arriba deja de funcionar, o si
          necesitás el código fuente de FFmpeg o de libusb, pedinos una copia sin costo en{' '}
          <ExternalLink href="https://github.com/fedeazzato/vigo-uy/issues">
            github.com/fedeazzato/vigo-uy/issues
          </ExternalLink>
          . La oferta vale por tres años desde que recibiste el archivo.
        </Alert>
      </Card>

      <Card>
        <CardTitle icon="document">Voces Supertonic: restricciones de uso (Open RAIL-M)</CardTitle>
        <p className={styles.text}>
          Los pesos de las voces Supertonic tienen la licencia BigScience Open RAIL-M. Se pueden usar y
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
          YouTube y Chrome son marcas de Google LLC. Este proyecto no está afiliado a Google.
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
          El código de las apps para el auto y del instalador también tiene licencia MIT. Las partes de
          terceros que incluyen mantienen sus propias licencias (arriba).
        </p>
        <p className={styles.text}>
          Las apps propias son Mi Vigo, Carga, Cargadores, Copiloto, Voz en español y Dashcam. El texto de la
          licencia MIT está en{' '}
          <ExternalLink href="https://github.com/fedeazzato/vigo-uy/blob/main/LICENSE">LICENSE</ExternalLink>.
        </p>
        {BUILD_LABEL && (
          <p className={styles.text}>Versión del sitio: {BUILD_LABEL}. Si algo falla, decinos cuál es.</p>
        )}
      </Card>
    </div>
  )
}
