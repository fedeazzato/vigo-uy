// Which build of the site is running, so a bug report can say it (specs/pwa-updates.md). `__BUILD_TIME__` is the moment `vite build`
// ran (vite.config.ts `define`); under Vitest and `vite dev` it is undefined.
declare const __BUILD_TIME__: string | undefined

export const BUILD_TIME: string | null = typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null

/** «2 dic 2026, 20:15» (the owner's clock), or null for a build without the stamp. */
export function formatBuildTime(iso: string | null = BUILD_TIME): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('es-UY', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
}
