import { Card, CardTitle, Alert } from './UI'
import { InlineIcon } from './InlineIcon'
import { useAccountExport } from '../lib/useAccountExport'
import styles from './DataExportCard.module.css'

// «Tus datos» (Mi Vigo › Cuenta, issue #215, specs/account-data-export.md): one tap downloads a ZIP with everything the account and its
// family's car sent (datos.json) and the trips and charges as CSV files. The Bóveda is not in it: only the person's passkey opens it.
export default function DataExportCard() {
  const { start, busy, error, savedAs } = useAccountExport()
  return (
    <Card>
      <CardTitle icon="download">Tus datos</CardTitle>
      <p className={styles.text}>
        Un archivo con lo que cargaste vos y lo que mandó tu auto: viajes, cargas, service, repuestos, datos del auto. Los viajes y las
        cargas vienen también como planillas. No incluye tu Bóveda (está cifrada).
      </p>
      <button type="button" className={styles.button} onClick={() => void start()} disabled={busy} aria-busy={busy}>
        <InlineIcon name="download" />
        {busy ? 'Preparando…' : 'Descargar mis datos'}
      </button>
      {savedAs && !busy && <Alert type="success">Listo: se descargó «{savedAs}».</Alert>}
      {error && <Alert type="danger">{error}</Alert>}
    </Card>
  )
}
