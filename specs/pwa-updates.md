# PWA updates: finding and applying a new version (issue #75)

## Context

After a deploy, owners kept seeing the old site (an installed app only changed after opening a private tab) and the installed app
still showed an old green icon (lead, 2026-12-02: «other users won't be techy enough to bypass this»).

Facts (`[code]` read in the repository, `[doc]` documentation, `[inferred]` reasoned, `[unverified]` not yet seen on a phone):

- `[code]` `vite.config.ts` registers a Workbox `generateSW` worker with `registerType: 'autoUpdate'`: `skipWaiting()` +
  `clientsClaim()` in `dist/sw.js`, a precache of every built asset, `NavigationRoute` to `index.html` (denylist `/legal/`), and
  `NetworkOnly` for `*.supabase.co`. The installer page's screenshots are not precached.
- `[code]` `vite-plugin-pwa@1.3.0` (`dist/client/build/register.js`): in `autoUpdate` mode the plugin reloads the page on the worker's
  `activated` event (`isUpdate || isExternal`) unless the caller passes `onNeedReload`.
- `[doc]` A browser re-fetches `sw.js` on a navigation within scope and at most every 24 h otherwise; `registration.update()` forces
  the check ([web.dev: service worker lifecycle](https://web.dev/articles/service-worker-lifecycle)). An installed phone app stays alive
  in the background and resumes without a navigation, so `[inferred]` it can run an old build for a day or more.
- `[code]` The icon files in `public/` are the 2026-11-21 brand icon (amber/cream/white, no green; commit `01219b4`). On 2026-12-02 the
  live site served byte-identical files (sha256 of `favicon.svg`, `favicon.ico`, `pwa-64/192/512`, `maskable-512`, `apple-touch-icon`
  matched `main`), and `scripts/make-brand-icon.cjs` + `npx pwa-assets-generator` reproduce them. **Nothing stale is served**, so an old
  green icon on a phone is a copy taken at install time, or a home-screen shortcut (which never updates). `[inferred]`

## What the site can and cannot force

| Thing | Can the site force it? |
|---|---|
| The page and its code | **Yes**, within the limits below: the page looks for a new `sw.js` promptly and reloads onto it. |
| Android / Chrome installed app icon and name | **No.** Chrome re-reads the manifest on its own schedule (about daily, when the app is opened) and updates the installed app's icon when the manifest or icon bytes changed. `[doc]` [Chrome: WebAPK updates](https://developer.chrome.com/docs/android/trusted-web-activity/); `[unverified]` timing on the lead's phone. |
| A home-screen **shortcut** (not installed from «Instalar app») | **No.** It keeps the icon it was made with. |
| iOS / Safari Home Screen icon | **No.** iOS never refreshes it; the app must be removed and added again. `[doc]` |

One sentence for an owner (Spanish): «El ícono de la app instalada se actualiza solo cuando el teléfono quiere; para verlo ya, borrá la
app de la pantalla de inicio y volvé a instalarla desde el sitio».

## Requirements

1. **Prompt detection** (`src/lib/pwaUpdate.ts`). The worker is registered from `src/main.tsx` through `virtual:pwa-register`
   (`startPwaUpdates`), `autoUpdate` unchanged. `registration.update()` runs when the app becomes visible, on window focus, when the
   browser reconnects, and every 30 minutes while visible; never offline; never more than once a minute (`CHECK_THROTTLE_MS`), never two
   at once.
2. **Safe apply.** A new version that takes control reloads the page by itself only when nothing could be lost (`isSafeToReload`):
   - never while work is running (`trackBusy`, used by the configuration-file save) or a text field holds text the owner typed;
   - then yes if the page is hidden;
   - otherwise only with no editable field focused and no `role="dialog"` / `alertdialog` / `aria-modal` / open `<dialog>`.

   If it is not safe, `UpdateCard` (mounted in `Layout`) shows «Hay una versión nueva» + «Actualizar» in a persistent `role="status"`
   region: no focus change, 44 px car-style button, above the tab bar on a phone. The update is applied by «Actualizar» (even right
   after another reload: a click cannot loop), by the next route change when safe, and when the app goes to the background when safe.
3. **No loops.** One guard for every automatic reload (`src/lib/reloadGuard.ts`, sessionStorage `vigo-chunk-reload-at`, 10 s): the failed
   lazy chunk reload (`specs/chunk-load-auto-reload.md`) and the update reload share it. Within the cooldown the update waits as the card.
4. **Manifest identity.** `id: '/vigo-uy/'` is added. Today there is no `id`, so Chrome derives it from `start_url`; `start_url: '.'` in a
   manifest served at `/vigo-uy/manifest.webmanifest` resolves to `https://fedeazzato.github.io/vigo-uy/`, and `id: '/vigo-uy/'` resolves
   (against the origin) to the **same** URL, so installed copies keep the same identity and keep updating. **Never change this id**: a new
   id is a different app. Verified in `dist/manifest.webmanifest` (`id`, `start_url`, `scope`). Icons: the file names stay; the 192 and 512
   entries now say `purpose: 'any'` explicitly next to the `maskable` one.
5. **Which version is running.** `Licencias y código fuente` ends with «Versión del sitio: <build date and time>» (`__BUILD_TIME__`,
   `vite.config.ts` `define`, `src/lib/buildInfo.ts`; hidden in builds without the stamp). A bug report can quote it; it changes on every
   build.

## Files

`src/lib/pwaUpdate.ts`, `src/lib/reloadGuard.ts`, `src/lib/buildInfo.ts`, `src/components/UpdateCard.tsx` (+ `.module.css`),
`src/main.tsx`, `src/components/Layout.tsx`, `src/components/ErrorBoundary.tsx` (shared guard), `src/pages/VehicleConfigPage.tsx`
(`trackBusy`), `src/pages/LicencesPage.tsx`, `vite.config.ts`, `src/vite-env.d.ts`.

## Limits and risks

- With `skipWaiting` the new worker takes over a running page; the old page's lazy chunks are gone from the precache, so a stale page can
  hit a failed chunk before it reloads: the chunk-load reload (same guard) covers that.
- If the check or the reload keeps failing (offline, broken deploy) the owner sees the old version; nothing is lost.
- Not verifiable offline: Chrome's WebAPK update timing, iOS behaviour, a real deploy-to-update cycle.

## Test plan

Offline unit tests (`pwaUpdate.test.ts`, `reloadGuard.test.ts`, `buildInfo.test.ts`, `UpdateCard.test.tsx`, existing
`ErrorBoundary.test.tsx`): throttle, offline, visibility, focus, the timer and detaching; the safe-to-reload predicate (focus, typed
text, dialogs, hidden, running work); reload loop guard; the card (status region, no focus, button, next route, first render).
Manual, after deploy: install the app on Android, deploy a visible change, background and reopen the app: it should show the new version
within about a minute (or the card if a dialog was open); check «Licencias» for the build time; check `chrome://webapks` for the icon.

## Acceptance criteria

- [x] `npm run type-check`, `npm run lint`, `npm test`, `npm run build` pass
- [x] `dist/manifest.webmanifest` has `id`, equal after resolution to `start_url`
- [x] `dist/sw.js` still has `skipWaiting`/`clientsClaim`, the `/legal/` denylist, the Supabase `NetworkOnly` rule, no installer screenshots
- [ ] Seen on a real phone through a real deploy (after merge)
