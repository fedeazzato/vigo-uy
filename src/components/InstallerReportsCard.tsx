import { Link } from 'react-router'
import { Card, CardTitle } from './UI'
import { INSTALLER_PATH } from '../lib/installerReports'
import styles from './CarDraftsCard.module.css'

// Ways in to «Informes del instalador» (specs/installer-reports.md «The page», #250). Same glyph as the page's own header (`pulse`).

/** Mi Vigo › Pantalla y mejoras, next to «Diagnósticos del auto»: `CarMoreDetails` renders it only when the account has a report or a
 *  connected installer (moderators: any report, RLS lets them read every one). */
export default function InstallerReportsCard({ reports, installers }: { reports: number; installers: number }) {
  return (
    <Card>
      <CardTitle icon="pulse">Informes del instalador</CardTitle>
      <p className={styles.text}>
        {reports === 0
          ? 'Todavía no hay informes enviados'
          : reports === 1
            ? 'Hay un informe enviado'
            : `Hay ${reports} informes enviados`}{' '}
        desde el instalador de Windows
        {installers === 0 ? '' : installers === 1 ? ', con un instalador conectado' : `, con ${installers} instaladores conectados`}.
      </p>
      <Link to={INSTALLER_PATH} className={styles.link}>
        Ver informes del instalador
      </Link>
    </Card>
  )
}

/** Moderación › Instalador: moderators read every report on the page and search it by name or code. Always shown there. */
export function InstallerReportsModerationCard() {
  return (
    <Card>
      <CardTitle icon="pulse">Informes del instalador</CardTitle>
      <p className={styles.text}>
        Los problemas que mandó el instalador de Windows. En Moderación ves los informes de todas las cuentas y podés buscarlos
        por nombre o por código.
      </p>
      <Link to={INSTALLER_PATH} className={styles.link}>
        Ver informes del instalador
      </Link>
    </Card>
  )
}
