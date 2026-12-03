import { useEffect, useRef } from 'react'
import { autoColor, autoModel, fetchReportedCar } from '../lib/vehicleFacts'
import { useUserPrefs } from '../context/UserPrefsContext'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabaseClient'

// Keeps the device-local "Mi Vigo" prefs (model/color) and the account
// profile row in sync, so Mi Vigo stays the single place to pick them:
// - when the profile first loads after sign-in, prefs unset on this device
//   adopt the account's stored values
// - from then on local prefs are the source of truth: changes made in
//   Mi Vigo (including "Limpiar") push to the profiles row silently
// - the car's own model and color (specs/car-model-color.md) are applied ONCE, only while the owner has none (neither on this
//   device nor on the account): a choice is never overwritten, and after that only the explicit «Usar el del auto» changes it.
//   The color is never applied for white, and nothing is applied when the connected screens disagree. «Limpiar» goes back to
//   «no choice», so the next read (opening the app, coming back to the tab) can apply it again.
export default function ProfilePrefsSync() {
  const { model, color, setModel, setColor } = useUserPrefs()
  const { user, profile, refreshProfile } = useAuth()
  const hydrated = useRef(false)
  // What the car-read callback below needs to see at the moment it runs, not at the render that started it.
  const latest = useRef({ model, color, profile, setModel, setColor })
  latest.current = { model, color, profile, setModel, setColor }

  useEffect(() => {
    hydrated.current = false
  }, [user?.id])

  useEffect(() => {
    if (!supabase || !profile) return

    let localModel = model ?? null
    let localColor = color ?? null

    if (!hydrated.current) {
      hydrated.current = true
      if (!localModel && profile.model) {
        localModel = profile.model
        setModel(profile.model)
      }
      if (!localColor && profile.color) {
        localColor = profile.color
        setColor(profile.color)
      }
    }

    if (localModel === (profile.model ?? null) && localColor === (profile.color ?? null)) return

    supabase
      .from('profiles')
      .update({ model: localModel, color: localColor })
      .eq('id', profile.id)
      .then(({ error }) => {
        if (!error) void refreshProfile()
      })
    // setters/refreshProfile deliberately omitted: they are recreated per
    // render and the effect only needs to react to value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, model, color])

  const profileId = profile?.id ?? null
  useEffect(() => {
    if (!supabase || !profileId) return
    let alive = true
    const apply = () =>
      void fetchReportedCar().then((reported) => {
        const cur = latest.current
        if (!alive || !hydrated.current || !cur.profile) return
        if (!cur.model && !cur.profile.model) {
          const m = autoModel(reported)
          if (m) cur.setModel(m)
        }
        if (!cur.color && !cur.profile.color) {
          const c = autoColor(reported)
          if (c) cur.setColor(c)
        }
      })
    apply()
    const onVisible = () => {
      if (document.visibilityState === 'visible') apply()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [profileId])

  return null
}
