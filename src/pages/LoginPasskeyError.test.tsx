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

describe('LoginPage without Turnstile configured (#87)', () => {
  it('leaves both buttons enabled and shows no check line', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    )
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(LOGIN_PASSKEY.name) }).disabled
    ).toBe(false)
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Enviar código' }).disabled).toBe(false)
    expect(screen.queryByText(/Verificando que sos una persona/)).toBeNull()
  })
})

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
