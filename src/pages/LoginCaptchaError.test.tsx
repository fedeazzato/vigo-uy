import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useEffect } from 'react'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LoginPage, { CAPTCHA_WAIT_MS } from './LoginPage'
import { LOGIN_PASSKEY } from '../lib/credentials'

const mocks = vi.hoisted(() => ({
  enabled: true,
  sendOtp: vi.fn(),
  mounts: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    sendOtp: mocks.sendOtp,
    verifyOtp: vi.fn(),
    status: 'signedOut',
    passkeysSupported: true,
    signInWithPasskey: vi.fn(),
  }),
}))

// Stand-in for Cloudflare Turnstile: buttons play its callbacks; every mount is counted.
vi.mock('../components/TurnstileWidget', () => ({
  get TURNSTILE_ENABLED() {
    return mocks.enabled
  },
  TurnstileWidget: ({
    onToken,
    onError,
  }: {
    onToken: (token: string | null) => void
    onError?: () => void
  }) => {
    useEffect(() => {
      mocks.mounts()
    }, [])
    return (
      <>
        <button type="button" data-testid="solve-captcha" onClick={() => onToken('tok-1')} />
        <button type="button" data-testid="expire-captcha" onClick={() => onToken(null)} />
        <button type="button" data-testid="error-captcha" onClick={() => onError?.()} />
      </>
    )
  },
}))

const VERIFYING = 'Verificando que sos una persona…'
const FAILURE = /No pudimos verificar que sos una persona\. Recargá la página para intentar de nuevo\./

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
const retryBtn = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Reintentar' })
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))

describe('LoginPage does not wait for the Cloudflare check forever (#87 follow-up)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.enabled = true
    mocks.mounts.mockClear()
    mocks.sendOtp.mockReset()
    mocks.sendOtp.mockResolvedValue({ error: null })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('the widget reports an error: the line becomes a message with «Reintentar»; buttons stay disabled', () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('error-captcha'))
    expect(screen.getByText(FAILURE)).toBeTruthy()
    expect(screen.queryByText(VERIFYING)).toBeNull()
    expect(retryBtn()).toBeTruthy()
    expect(passkeyBtn().disabled).toBe(true)
    expect(sendBtn().disabled).toBe(true)
  })

  it('no token before the wait is over: still «Verificando…»; right after: the message', () => {
    renderLogin()
    wait(CAPTCHA_WAIT_MS - 1)
    expect(screen.getByText(VERIFYING)).toBeTruthy()
    expect(screen.queryByText(FAILURE)).toBeNull()
    wait(1)
    expect(screen.getByText(FAILURE)).toBeTruthy()
    expect(screen.queryByText(VERIFYING)).toBeNull()
    expect(passkeyBtn().disabled).toBe(true)
    expect(sendBtn().disabled).toBe(true)
  })

  it('a token inside the wait keeps the page as it was: no message, no later failure', () => {
    renderLogin()
    wait(CAPTCHA_WAIT_MS - 1000)
    fireEvent.click(screen.getByTestId('solve-captcha'))
    wait(CAPTCHA_WAIT_MS)
    expect(screen.queryByText(FAILURE)).toBeNull()
    expect(screen.queryByText(VERIFYING)).toBeNull()
    expect(passkeyBtn().disabled).toBe(false)
    expect(sendBtn().disabled).toBe(false)
  })

  it('«Reintentar» remounts the widget, shows «Verificando…» again and restarts the wait', () => {
    renderLogin()
    expect(mocks.mounts).toHaveBeenCalledTimes(1)
    wait(CAPTCHA_WAIT_MS)
    fireEvent.click(retryBtn())
    expect(mocks.mounts).toHaveBeenCalledTimes(2)
    expect(screen.getByText(VERIFYING)).toBeTruthy()
    expect(screen.queryByText(FAILURE)).toBeNull()
    wait(CAPTCHA_WAIT_MS - 1)
    expect(screen.queryByText(FAILURE)).toBeNull()
    wait(1)
    expect(screen.getByText(FAILURE)).toBeTruthy()
  })

  it('after a retry a token enables both buttons', () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('error-captcha'))
    fireEvent.click(retryBtn())
    fireEvent.click(screen.getByTestId('solve-captcha'))
    expect(screen.queryByText(FAILURE)).toBeNull()
    expect(screen.queryByText(VERIFYING)).toBeNull()
    expect(passkeyBtn().disabled).toBe(false)
    expect(sendBtn().disabled).toBe(false)
  })

  it('an expired token is not a failure: «Verificando…» returns, with the same wait', () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    fireEvent.click(screen.getByTestId('expire-captcha'))
    expect(screen.getByText(VERIFYING)).toBeTruthy()
    expect(screen.queryByText(FAILURE)).toBeNull()
    wait(CAPTCHA_WAIT_MS)
    expect(screen.getByText(FAILURE)).toBeTruthy()
  })

  it('a late token after the message puts the page back to normal', () => {
    renderLogin()
    wait(CAPTCHA_WAIT_MS)
    fireEvent.click(screen.getByTestId('solve-captcha'))
    expect(screen.queryByText(FAILURE)).toBeNull()
    expect(sendBtn().disabled).toBe(false)
  })

  it('on the code step the resend button gets the same message and retry', async () => {
    renderLogin()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ana@example.com' } })
    await act(async () => {
      fireEvent.submit(sendBtn().closest('form')!)
    })
    expect(screen.getByLabelText('Código de verificación')).toBeTruthy()
    const resend = () => screen.getByRole<HTMLButtonElement>('button', { name: /Reenviar código/ })
    expect(resend().disabled).toBe(true)
    expect(screen.queryByText(FAILURE)).toBeNull()

    wait(CAPTCHA_WAIT_MS)
    expect(screen.getByText(FAILURE)).toBeTruthy()
    expect(resend().disabled).toBe(true)

    const mountsBefore = mocks.mounts.mock.calls.length
    fireEvent.click(retryBtn())
    expect(mocks.mounts.mock.calls.length).toBe(mountsBefore + 1)
    expect(screen.queryByText(FAILURE)).toBeNull()
    fireEvent.click(screen.getByTestId('solve-captcha'))
    wait(60_000)
    expect(resend().disabled).toBe(false)
  })

  it('Turnstile off: no waiting line, no failure message, buttons enabled, even after a long time', () => {
    mocks.enabled = false
    renderLogin()
    wait(CAPTCHA_WAIT_MS * 3)
    expect(screen.queryByText(VERIFYING)).toBeNull()
    expect(screen.queryByText(FAILURE)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull()
    expect(passkeyBtn().disabled).toBe(false)
    expect(sendBtn().disabled).toBe(false)
  })
})
