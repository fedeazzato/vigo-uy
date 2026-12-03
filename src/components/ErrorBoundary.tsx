import { Component, ReactNode } from 'react'
import { Card } from './UI'
import { Icon } from './Icon'
import styles from './ErrorBoundary.module.css'
import { markAutoReload, shouldAutoReload } from '../lib/reloadGuard'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  isReloading: boolean
}

// Browsers' wording for a failed dynamic import() — this is the shape a
// stale tab's lazy route chunk (specs/route-code-splitting.md) throws in
// after a deploy replaces dist/assets/ with new content-hashed filenames.
const CHUNK_LOAD_ERROR_PATTERN = /dynamically imported module|importing a module script failed/i

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return CHUNK_LOAD_ERROR_PATTERN.test(message)
}

// Error boundaries must be class components — there is no hook equivalent.
// Mounted inside Layout's content area so the sidebar/header survive a page
// crash and navigation stays usable.
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, isReloading: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true, isReloading: false }
  }

  componentDidCatch(error: unknown) {
    console.error('Uncaught render error:', error)
    if (isChunkLoadError(error) && shouldAutoReload()) {
      markAutoReload()
      this.setState({ isReloading: true })
      location.reload()
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children
    if (this.state.isReloading) {
      return (
        <div className={styles.wrapper}>
          <Card>
            <div className={styles.content}>
              <Icon name="refresh" size={40} className={styles.icon} />
              <h2 className={styles.title}>Hay una versión nueva</h2>
              <p className={styles.text}>Actualizando la página...</p>
            </div>
          </Card>
        </div>
      )
    }
    return (
      <div className={styles.wrapper}>
        <Card>
          <div className={styles.content}>
            <Icon name="danger" size={40} className={styles.icon} />
            <h2 className={styles.title}>Uy, algo falló.</h2>
            <p className={styles.text}>
              No pudimos mostrar esta página. Recargala; si sigue pasando, avisanos en la Comunidad.
            </p>
            <button className={styles.reloadBtn} onClick={() => location.reload()}>
              Recargar la página
            </button>
          </div>
        </Card>
      </div>
    )
  }
}
