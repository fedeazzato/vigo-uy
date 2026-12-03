import { Alert } from '../../components/UI'
import { MAX_DASHCAM_KEYS } from '../../lib/vault/limits'

/** The vault holds the most privacy keys it can (moved from DashcamCard, #97; the choice screen says it too). */
export function MaxKeysNotice() {
  return (
    <Alert type="info">
      Tu Bóveda ya tiene {MAX_DASHCAM_KEYS} claves de privacidad, el máximo. Para guardar otra, borrá antes
      una.
    </Alert>
  )
}
