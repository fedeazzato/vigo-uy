import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LoginPage from './LoginPage'
import { LOGIN_PASSKEY } from '../lib/credentials'

const signInWithPasskey = vi.hoisted(() => vi.fn())

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    sendOtp: vi.fn(),
    verifyOtp: vi.fn(),
    status: 'signedOut',
    passkeysSupported: true,
    signInWithPasskey,
  }),
}))

vi.mock('../components/TurnstileWidget', () => ({
  TURNSTILE_ENABLED: false,
  TurnstileWidget: () => null,
}))

describe('LoginPage passkey sign-in failure (#43)', () => {
  it('shows the short error code with the failure message', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    signInWithPasskey.mockResolvedValue({
      error: Object.assign(new Error('x'), { code: 'passkey_not_found' }),
    })
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LOGIN_PASSKEY.name) }))
    await waitFor(() =>
      expect(screen.getByText(/No se pudo entrar sin código/).textContent).toMatch(
        /Código: passkey_not_found/
      )
    )
  })
})
