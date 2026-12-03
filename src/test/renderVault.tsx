// Test-only: the four Bóveda screens at their real addresses in one memory router, so a test can walk the flow and read the
// history (the address, the router state, Back). The caller mocks AuthContext, vaultApi, inboxFlag and confirmDialog.
import { render } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import VaultPage from '../pages/VaultPage'
import VaultAddKeyPage from '../pages/VaultAddKeyPage'
import VaultAddKeyCarPage from '../pages/VaultAddKeyCarPage'
import VaultAddKeyWordsPage from '../pages/VaultAddKeyWordsPage'
import { ADD_KEY_CAR_PATH, ADD_KEY_PATH, ADD_KEY_WORDS_PATH } from '../pages/vault/paths'
import { VAULT_PATH } from '../lib/hubSummary'

export function renderVaultAt(path: string = VAULT_PATH, initialEntries: string[] = [path]) {
  const router = createMemoryRouter(
    [
      { path: VAULT_PATH, element: <VaultPage /> },
      { path: ADD_KEY_PATH, element: <VaultAddKeyPage /> },
      { path: ADD_KEY_CAR_PATH, element: <VaultAddKeyCarPage /> },
      { path: ADD_KEY_WORDS_PATH, element: <VaultAddKeyWordsPage /> },
    ],
    { initialEntries, initialIndex: initialEntries.length - 1 }
  )
  return { router, ...render(<RouterProvider router={router} />) }
}
