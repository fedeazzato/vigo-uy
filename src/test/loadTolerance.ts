import { vi } from 'vitest'
import { configure } from '@testing-library/react'

/** How long a findBy / waitFor of a file that calls `tolerateLoad` keeps looking for its condition. */
export const LOADED_WAIT_MS = 10_000
/** The test timeout of such a file: above LOADED_WAIT_MS, so a wait runs out (with its own message) before the test does. */
export const LOADED_TEST_MS = 30_000

/**
 * For a test file whose waits cover real work that is slow on a busy machine (#201, #225): WebCrypto (key wrapping, sealing),
 * lazy route chunks compiled on demand, many components mounting at once. Alone those waits take well under a second, but in a full
 * `npm test` that shares the CPU with other suites they ran past RTL's default 1 s wait or vitest's 5 s test timeout. The tests
 * still wait for the same condition; only the ceiling is higher, and a missing condition still fails (after LOADED_WAIT_MS).
 * Call it once at the top of the file: RTL's configure and vi.setConfig both apply to the current test file only.
 */
export function tolerateLoad(): void {
  configure({ asyncUtilTimeout: LOADED_WAIT_MS })
  vi.setConfig({ testTimeout: LOADED_TEST_MS })
}
