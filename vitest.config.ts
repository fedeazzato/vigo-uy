import { configDefaults, defineConfig } from 'vitest/config'

// Folders under the checkout that hold other checkouts of this repository (agents' git worktrees, #201): run from the main
// checkout, the tests must not pick up other branches' copies of the code. Anchored at the root on purpose: a worktree that itself
// lives under `.claude/worktrees/` still finds its own tests. eslint.config.mjs ignores the same folders.
const OTHER_CHECKOUTS = ['.claude/**', '.worktrees/**']

// Deliberately separate from vite.config.ts: the tests don't need the PWA
// plugin or the /vigo-uy/ base, and keeping them apart avoids any interplay
// between vitest and the build config.
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
    exclude: [...configDefaults.exclude, ...OTHER_CHECKOUTS],
    // CSS stays stubbed in tests, except `?raw` imports: the design-token
    // test (src/designTokens.test.ts) reads the stylesheets as text.
    css: { include: [/\?raw/] },
    // Node 25+ ships its own global localStorage/sessionStorage (Web Storage), which shadows jsdom's and is undefined without a
    // backing file: turn it off so the tests get jsdom's storage, as on older Node.
    execArgv: ['--no-experimental-webstorage'],
  },
})
