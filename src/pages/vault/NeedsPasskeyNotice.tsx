import { Link } from 'react-router'
import { Alert } from '../../components/UI'
import { VAULT_PATH } from '../../lib/hubSummary'
import textLink from '../../styles/textLink.module.css'
import type { Shared } from './shared'

/** Both ways need a «llave de la Bóveda» (N7). A browser without PRF has the page's own alert instead, so it says nothing here. */
export function NeedsPasskeyNotice({ shared }: { shared: Shared }) {
  if (!shared.prfUsable || shared.keys.length > 0) return null
  return (
    <Alert type="warning">
      Primero activá la Bóveda con una llave de la Bóveda.{' '}
      <Link to={VAULT_PATH} className={textLink.inline}>
        Ir a las llaves
      </Link>
    </Alert>
  )
}
