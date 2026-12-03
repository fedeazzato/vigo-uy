import { Link, Navigate, Outlet } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { Alert, Skeleton } from './UI'

export default function RequireModerator() {
  const { status, profile } = useAuth()

  if (status === 'loading') return <Skeleton lines={3} />
  if (status !== 'signedIn') return <Navigate to="/login" replace />
  if (!profile) return <Skeleton lines={3} />
  // Say why instead of sending the person away unexplained (a bookmark, or a moderator who lost the role).
  if (!profile.is_moderator) {
    return (
      <div>
        <Alert type="info">Esta sección es solo para moderadores.</Alert>
        <p>
          <Link to="/mi-vigo">Ir a Mi Vigo</Link>
        </p>
      </div>
    )
  }

  return <Outlet />
}
