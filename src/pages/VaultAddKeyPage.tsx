import type { ReactNode } from 'react'
import { Link, Navigate } from 'react-router'
import { Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { Icon, type IconName } from '../components/Icon'
import { VAULT_PATH } from '../lib/hubSummary'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { MAX_DASHCAM_KEYS } from '../lib/vault/limits'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import styles from './VaultAddKey.module.css'
import formStyles from '../styles/formControls.module.css'
import { MaxKeysNotice } from './vault/MaxKeysNotice'
import { NeedsPasskeyNotice } from './vault/NeedsPasskeyNotice'
import { ADD_KEY_CAR_PATH, ADD_KEY_WORDS_PATH } from './vault/paths'
import { savedKeysOf } from './vault/shared'
import { useVaultShared } from './vault/useVaultShared'

// «Agregar una clave a la Bóveda» (specs/vault-add-key-flow.md 3.4, #97): the one entry, two ways. Reads only the vault (as the
// Bóveda page), never the inbox. Without a passkey the options are disabled buttons, not links: a disabled link would still navigate.

function Option({
  to,
  enabled,
  icon,
  title,
  badge,
  line,
  who,
}: {
  to: string
  enabled: boolean
  icon: IconName
  title: string
  badge?: string
  line: string
  who: string
}) {
  const content: ReactNode = (
    <>
      <span className={styles.tile} aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <span className={styles.body}>
        <span className={styles.title}>{title}</span>
        {badge && <span className={styles.badge}>{badge}</span>}
        <span className={styles.line}>{line}</span>
        <span className={styles.who}>{who}</span>
      </span>
      <span className={styles.chevron} aria-hidden="true">
        <Icon name="chevron" size={20} />
      </span>
    </>
  )
  return enabled ? (
    <Link to={to} className={styles.option}>
      {content}
    </Link>
  ) : (
    <button type="button" className={styles.option} disabled>
      {content}
    </button>
  )
}

function Choice() {
  const { shared, support, loadError } = useVaultShared()
  const canUse = shared !== null && shared.prfUsable && shared.keys.length > 0
  return (
    <div>
      <AreaHeader
        backTo={VAULT_PATH}
        backLabel="Bóveda"
        icon="lock"
        title="Agregar una clave a la Bóveda"
        subtitle="Elegí cómo agregar tu clave de privacidad. Guardar otra no borra las anteriores."
      />
      {support === 'unsupported' && <Alert type="warning">{PRF_UNSUPPORTED_MESSAGE}</Alert>}
      {loadError && <Alert type="danger">{loadError}</Alert>}
      {!shared ? (
        !loadError && <p className={formStyles.hint}>Cargando la Bóveda…</p>
      ) : (
        <>
          <NeedsPasskeyNotice shared={shared} />
          {savedKeysOf(shared.items).length >= MAX_DASHCAM_KEYS && <MaxKeysNotice />}
          <div className={styles.options}>
            <Option
              to={ADD_KEY_CAR_PATH}
              enabled={canUse}
              icon="download"
              title="Recibir la clave desde el auto"
              badge="Lo más fácil"
              line="El auto la envía cifrada directo a tu Bóveda: no escribís nada."
              who="Para cuando la Dashcam está instalada y la pantalla del auto ya está conectada a tu cuenta."
            />
            <Option
              to={ADD_KEY_WORDS_PATH}
              enabled={canUse}
              icon="pencil"
              title="Escribir las 24 palabras"
              line="Copiás las 24 palabras de la pantalla del auto o de tu papel."
              who="Para cuando la pantalla no está conectada, el auto no tiene internet o la clave es de un auto anterior."
            />
          </div>
        </>
      )}
    </div>
  )
}

export default function VaultAddKeyPage() {
  // Receiving from the car is switched off: there is nothing to choose, so go straight to typing (replacing this entry).
  if (!VAULT_INBOX_ENABLED) return <Navigate to={ADD_KEY_WORDS_PATH} replace />
  return <Choice />
}
