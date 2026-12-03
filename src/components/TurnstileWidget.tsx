import { useEffect, useRef } from 'react'

const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: Record<string, unknown>) => string
      reset: (widgetId?: string) => void
    }
  }
}

let scriptPromise: Promise<void> | null = null

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js'
    script.async = true
    script.defer = true
    script.onload = () => resolve()
    // Blocked or offline: forget the attempt so a retry loads the script again (issue #87).
    script.onerror = () => {
      script.remove()
      scriptPromise = null
      reject(new Error('Turnstile script failed to load'))
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

interface TurnstileWidgetProps {
  /** The token when the check passes; `null` when it expires (a new one is needed). */
  onToken: (token: string | null) => void
  /** The check cannot finish: Cloudflare reported an error, timed out or does not support the browser, or its script did not load. */
  onError?: () => void
}

// Renders nothing (and callers should treat the CAPTCHA as not required) if
// no site key is configured, so local dev without Cloudflare set up still
// works — mirrors how supabaseClient.ts tolerates missing env vars.
export function TurnstileWidget({ onToken, onError }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError

  useEffect(() => {
    if (!SITE_KEY) return
    let cancelled = false

    const fail = () => {
      if (!cancelled) onErrorRef.current?.()
    }

    void loadTurnstileScript().then(() => {
      if (cancelled || !containerRef.current || !window.turnstile) return
      window.turnstile.render(containerRef.current, {
        sitekey: SITE_KEY,
        callback: (token: string) => onToken(token),
        'expired-callback': () => onToken(null),
        'error-callback': fail,
        'timeout-callback': fail,
        'unsupported-callback': fail,
      })
    }, fail)

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!SITE_KEY) return null
  return <div ref={containerRef} />
}

export const TURNSTILE_ENABLED = Boolean(SITE_KEY)
