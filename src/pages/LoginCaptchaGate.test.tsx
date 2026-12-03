import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LoginPage from './LoginPage'
import { LOGIN_PASSKEY } from '../lib/credentials'

const sendOtp = vi.hoisted(() => vi.fn())
const signInWithPasskey = vi.hoisted(() => vi.fn())

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    sendOtp,
    verifyOtp: vi.fn(),
    status: 'signedOut',
    passkeysSupported: true,
    signInWithPasskey,
  }),
}))

// Stand-in for Cloudflare Turnstile: nothing happens until a button hands over a token or expires it.
vi.mock('../components/TurnstileWidget', () => ({
  TURNSTILE_ENABLED: true,
  TurnstileWidget: ({ onToken }: { onToken: (token: string | null) => void }) => (
    <>
      <button type="button" data-testid="solve-captcha" onClick={() => onToken('tok-1')} />
      <button type="button" data-testid="expire-captcha" onClick={() => onToken(null)} />
    </>
  ),
}))

const REASON = 'Verificando que sos una persona…'

function renderLogin() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>
  )
}

const passkeyBtn = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: new RegExp(LOGIN_PASSKEY.name) })
const sendBtn = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Enviar código' })

describe('LoginPage buttons wait for the Cloudflare check (#87)', () => {
  it('no token yet: both buttons are disabled and one line says why', () => {
    renderLogin()
    expect(passkeyBtn().disabled).toBe(true)
    expect(sendBtn().disabled).toBe(true)
    expect(screen.getAllByText(REASON)).toHaveLength(1)
  })

  it('token arrives: both buttons enable and the line goes away', () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    expect(passkeyBtn().disabled).toBe(false)
    expect(sendBtn().disabled).toBe(false)
    expect(screen.queryByText(REASON)).toBeNull()
  })

  it('token expires or the widget errors: both disable again and the line returns', () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    fireEvent.click(screen.getByTestId('expire-captcha'))
    expect(passkeyBtn().disabled).toBe(true)
    expect(sendBtn().disabled).toBe(true)
    expect(screen.getAllByText(REASON)).toHaveLength(1)
  })

  it('keeps the missing-check error as a fallback when the form is submitted anyway', () => {
    renderLogin()
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } })
    fireEvent.submit(sendBtn().closest('form')!)
    expect(screen.getByText(/Completá la verificación de seguridad/)).toBeTruthy()
    expect(sendOtp).not.toHaveBeenCalled()
  })
})
