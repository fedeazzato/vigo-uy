import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { CONTACT_EMAIL, contactProblem } from './src/lib/contact'

export default defineConfig({
  // When this build was made: shown on «Licencias» so a bug report can say which version the owner had (specs/pwa-updates.md).
  define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) },
  plugins: [
    {
      // No build, and so no deploy, without the project's contact address (specs/trip-map.md, «Contact address»).
      name: 'contact-address',
      apply: 'build',
      buildStart() {
        const problem = contactProblem(CONTACT_EMAIL)
        if (problem) this.error(problem)
      },
    },
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Wiki Vigo Uruguay',
        short_name: 'Vigo Wiki',
        lang: 'es',
        description: 'Wiki de la comunidad Amantes de la Vigo Uruguay — guía colaborativa de carga, rutas, costos y accesorios.',
        // Car night (specs/stock-head-unit-look.md); the page updates the
        // theme-color meta to the active theme at runtime.
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        // Stable identity of the installed app, independent of start_url (specs/pwa-updates.md). Never change it: a new id is a new app.
        id: '/vigo-uy/',
        start_url: '.',
        // «Enviar al auto» from Google Maps / Waze «Compartir» (specs/car-navigate-b2.md R6, #256). GET to the base: the routes live in
        // the hash, so src/main.tsx reads these params before the router (src/lib/sharedPlace.ts SHARE_PARAMS, same names) and moves
        // to #/enviar. Own names, so they cannot collide with anything else.
        share_target: {
          action: './',
          method: 'GET',
          params: { title: 'compartido_titulo', text: 'compartido_texto', url: 'compartido_url' },
        },
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,jpeg,ico,woff2}'],
        // the installer page's car screenshots are only downloaded by whoever opens that page
        globIgnores: ['**/installer/**'],
        // Static legal pages (specs/legal-pages-dashcam.md) must never get the SPA shell.
        navigateFallbackDenylist: [/\/legal\//],
        runtimeCaching: [
          {
            // Auth/session and community data must always hit the network —
            // never served stale from the offline cache.
            urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  base: '/vigo-uy/',
  build: {
    rollupOptions: {
      output: {
        // React/react-dom/react-router and @supabase/supabase-js
        // together make up most of what's left in the main chunk after
        // route-level code splitting (specs/route-code-splitting.md) --
        // they're needed on every page (auth/profile sync runs on mount
        // regardless of route), so splitting them out doesn't shrink the
        // initial payload, but it separates code that changes on nearly
        // every deploy (our app) from code that doesn't (vendor deps), so
        // a typical deploy no longer forces a re-download of either.
        manualChunks(id: string) {
          if (id.includes('node_modules')) {
            if (/[\\/](react|react-dom|react-router|scheduler)[\\/]/.test(id)) return 'vendor-react'
            if (id.includes('@supabase')) return 'vendor-supabase'
          }
        },
      },
    },
  },
})
