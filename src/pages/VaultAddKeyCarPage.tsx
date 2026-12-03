import { useState } from 'react'
import { Alert } from '../components/UI'
import AreaHeader from '../components/AreaHeader'
import { VAULT_INBOX_ENABLED } from '../lib/vault/inboxFlag'
import { PRF_UNSUPPORTED_MESSAGE } from '../lib/vault/webauthn'
import formStyles from '../styles/formControls.module.css'
import { CarTopCards } from './vault/CarTopCards'
import { CarWaySteps } from './vault/CarWaySteps'
import { NeedsPasskeyNotice } from './vault/NeedsPasskeyNotice'
import { ADD_KEY_PATH } from './vault/paths'
import type { Shared } from './vault/shared'
import { useCarInbox } from './vault/useCarInbox'
import { useVaultShared } from './vault/useVaultShared'

// «Recibir la clave desde el auto» (specs/vault-add-key-flow.md 3.5, #97): the car way, moved from the former card of the Bóveda.
// The steps, the permission and every message are the card's, unchanged; what the car sent shows on top (the same cards as on the
// Bóveda). Reads the inbox, so with the car way switched off the screen only says it is not available and queries nothing.

function CarWayBody({ shared }: { shared: Shared }) {
  const [readError, setReadError] = useState<string | null>(null)
  const carInbox = useCarInbox(shared, setReadError)
  return (
    <>
      <NeedsPasskeyNotice shared={shared} />
      <CarTopCards shared={shared} carInbox={carInbox} readError={readError} keysLink />
      <CarWaySteps shared={shared} carInbox={carInbox} />
    </>
  )
}

function CarWayScreen() {
  const { shared, support, loadError } = useVaultShared()
  return (
    <>
      {support === 'unsupported' && <Alert type="warning">{PRF_UNSUPPORTED_MESSAGE}</Alert>}
      {loadError && <Alert type="danger">{loadError}</Alert>}
      {!shared ? !loadError && <p className={formStyles.hint}>Cargando la Bóveda…</p> : <CarWayBody shared={shared} />}
    </>
  )
}

export default function VaultAddKeyCarPage() {
  return (
    <div>
      <AreaHeader
        backTo={ADD_KEY_PATH}
        backLabel="Agregar una clave"
        icon="lock"
        title="Recibir la clave desde el auto"
        subtitle="Así el auto envía tu clave de privacidad directo a tu Bóveda, sin escribir nada. Viaja cifrada: WikiVigo no puede leerla. Lo que llega se guarda junto a las claves que ya tenés: ninguna se reemplaza."
      />
      {VAULT_INBOX_ENABLED ? (
        <CarWayScreen />
      ) : (
        <Alert type="warning">Recibir la clave desde el auto no está disponible en este momento.</Alert>
      )}
    </div>
  )
}
