import { describe, it, expect, vi, beforeEach } from 'vitest'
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

// Stand-in for Cloudflare Turnstile: a button that hands over a token.
vi.mock('../components/TurnstileWidget', () => ({
  TURNSTILE_ENABLED: true,
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <button type="button" data-testid="solve-captcha" onClick={() => onToken('tok-xyz')}>
      solve
    </button>
  ),
}))

function renderLogin() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>
  )
}

describe('LoginPage passkey sign-in needs the CAPTCHA (#43: captcha_failed)', () => {
  beforeEach(() => {
    signInWithPasskey.mockReset()
    signInWithPasskey.mockResolvedValue({ error: null })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('asks for the verification first and does not call the server without a token', () => {
    renderLogin()
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LOGIN_PASSKEY.name) }))
    expect(screen.getByText(/Completá la verificación de seguridad/)).toBeTruthy()
    expect(signInWithPasskey).not.toHaveBeenCalled()
  })

  it('hands the solved token to the sign-in', async () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LOGIN_PASSKEY.name) }))
    await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledWith('tok-xyz'))
  })

  it('needs a fresh verification for the next try (tokens are single-use)', async () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LOGIN_PASSKEY.name) }))
    await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: new RegExp(LOGIN_PASSKEY.name) }))
    expect(signInWithPasskey).toHaveBeenCalledTimes(1)
  })
})
