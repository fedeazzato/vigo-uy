import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import PasskeyCard from './PasskeyCard'

const auth = vi.hoisted(() => ({ registerPasskey: vi.fn() }))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ passkeysSupported: true, registerPasskey: auth.registerPasskey }),
}))


describe('PasskeyCard', () => {
  it('is called «Entrar sin código», says it is only for signing in, and keeps the «Ahora no» that hides it on this device', () => {
    localStorage.clear()
    render(<PasskeyCard />)
    expect(screen.getByRole('heading', { name: /Entrar sin código/ })).toBeTruthy()
    expect(screen.queryByText(/Acceso rápido/)).toBeNull()
    expect(screen.getByText(/solo para entrar a tu cuenta; la bóveda tiene sus propias llaves/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    expect(screen.queryByRole('heading', { name: /Entrar sin código/ })).toBeNull()
    expect(localStorage.getItem('vigo-passkey-prompt-dismissed')).toBe('1')
  })
  it('shows a short code when creating the passkey fails', async () => {
    localStorage.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    auth.registerPasskey.mockResolvedValue({ error: Object.assign(new Error('x'), { name: 'NotAllowedError' }) })
    render(<PasskeyCard />)
    fireEvent.click(screen.getByRole('button', { name: /huella o tu cara/i }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/Código: NotAllowedError/))
  })
  it('says the device already has the passkey instead of failing', async () => {
    localStorage.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    auth.registerPasskey.mockResolvedValue({
      error: Object.assign(new Error('x'), { code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' }),
    })
    render(<PasskeyCard />)
    fireEvent.click(screen.getByRole('button', { name: /huella o tu cara/i }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/ya tiene una llave de acceso/))
    expect(localStorage.getItem('vigo-passkey-prompt-dismissed')).toBe('1')
  })
})
