import React from 'react'
import ReactDOM from 'react-dom/client'
import { HashRouter } from 'react-router'
import { UserPrefsProvider } from './context/UserPrefsContext'
import { AuthProvider } from './context/AuthContext'
import App from './App'
import { registerSW } from 'virtual:pwa-register'
import { startPwaUpdates } from './lib/pwaUpdate'
import { captureShare, safeSession } from './lib/sharedPlace'
// Self-hosted Roboto (the head unit's system font, specs/stock-head-unit-look.md)
// — no Google Fonts request, and the woff2 files land in the PWA precache for
// offline use. Only the used weights (400/500/700) and the latin + latin-ext
// subsets (Spanish needs no cyrillic/greek/vietnamese, and every subset would
// otherwise bloat the precache).
import '@fontsource/roboto/latin-400.css'
import '@fontsource/roboto/latin-500.css'
import '@fontsource/roboto/latin-700.css'
import '@fontsource/roboto/latin-ext-400.css'
import '@fontsource/roboto/latin-ext-500.css'
import '@fontsource/roboto/latin-ext-700.css'
import './index.css'

// A share from another app (manifest share_target): keep what was shared and move to #/enviar before the router reads the address
// (specs/car-navigate-b2.md R6).
captureShare(window.location, window.history, safeSession())

// Service worker: registered here (not by the plugin's injected script) so the site decides when a new version is applied.
startPwaUpdates(registerSW)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <HashRouter>
      <UserPrefsProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </UserPrefsProvider>
    </HashRouter>
  </React.StrictMode>
)
