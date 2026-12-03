import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { Skeleton } from './UI'

export default function RequireAuth() {
  const { status } = useAuth()
  const location = useLocation()

  // A deep link paints the placeholder, not an empty content area, for as long as the session takes to load.
  if (status === 'loading') return <Skeleton lines={3} />
  // Remember where the user was headed so the login page can explain the
  // redirect and send them back there afterwards. Keep the query string:
  // the car's QR link (#/mi-vigo/vincular?c=K7Q2M9) carries the pairing code
  // there (specs/car-link-phase0.md).
  if (status !== 'signedIn') {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  return <Outlet />
}
