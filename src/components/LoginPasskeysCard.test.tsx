import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import LoginPasskeysCard from './LoginPasskeysCard'
import { passkeyLabel } from '../lib/loginPasskeys'

const auth = vi.hoisted(() => ({
  supported: true,
  listPasskeys: vi.fn(),
  deletePasskey: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    passkeysSupported: auth.supported,
    listPasskeys: auth.listPasskeys,
    deletePasskey: auth.deletePasskey,
  }),
}))
// The site's confirm dialog, answered by the test.
const confirm = vi.hoisted(() => ({ ask: vi.fn(), answer: true }))
vi.mock('../lib/confirmDialog', () => ({
  confirmDialog: (m: string) => {
    confirm.ask(m)
    return Promise.resolve(confirm.answer)
  },
}))

const keys = [
  { id: 'k1', friendly_name: 'Teléfono de Ana', created_at: '2026-11-20T12:00:00Z', last_used_at: '2026-12-01T09:00:00Z' },
  { id: 'k2', created_at: '2025-03-02T12:00:00Z' },
]

beforeEach(() => {
  auth.supported = true
  auth.listPasskeys.mockReset().mockResolvedValue({ data: keys, error: null })
  auth.deletePasskey.mockReset().mockResolvedValue({ error: null })
  confirm.ask.mockReset()
  confirm.answer = true
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('LoginPasskeysCard', () => {
  it('lists the login passkeys with their name or a plain one, and when they were made and last used', async () => {
    render(<LoginPasskeysCard />)
    expect(await screen.findByRole('heading', { name: /Aparatos que entran sin código/ })).toBeTruthy()
    expect(screen.getByText(/Teléfono de Ana/)).toBeTruthy()
    expect(screen.getByText(/Aparato 2/)).toBeTruthy()
    expect(screen.getByText(/última vez el 1 dic/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(2)
  })

  it('shows nothing without passkey support, without passkeys, or when the list cannot be read', async () => {
    auth.supported = false
    const first = render(<LoginPasskeysCard />)
    expect(first.container.textContent).toBe('')
    expect(auth.listPasskeys).not.toHaveBeenCalled()
    first.unmount()

    auth.supported = true
    auth.listPasskeys.mockResolvedValue({ data: [], error: null })
    const second = render(<LoginPasskeysCard />)
    await waitFor(() => expect(auth.listPasskeys).toHaveBeenCalledTimes(1))
    expect(second.container.textContent).toBe('')
    second.unmount()

    auth.listPasskeys.mockResolvedValue({ data: null, error: new Error('not enabled') })
    const third = render(<LoginPasskeysCard />)
    await waitFor(() => expect(auth.listPasskeys).toHaveBeenCalledTimes(2))
    expect(third.container.textContent).toBe('')
  })

  it('asks before removing, says the e-mail code keeps working and the vault does not change, then removes only that key', async () => {
    render(<LoginPasskeysCard />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quitar' }))[0])
    await waitFor(() => expect(confirm.ask).toHaveBeenCalledTimes(1))
    const question = String(confirm.ask.mock.calls[0][0])
    expect(question).toMatch(/¿Quitar «Teléfono de Ana»\?/)
    expect(question).toMatch(/código por email/)
    expect(question).toMatch(/Bóveda y sus llaves no cambian/)
    await waitFor(() => expect(auth.deletePasskey).toHaveBeenCalledWith('k1'))
    expect((await screen.findByRole('status')).textContent).toMatch(/«Teléfono de Ana» ya no entra sin código/)
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(1)
  })

  it('removes nothing when the owner cancels', async () => {
    confirm.answer = false
    render(<LoginPasskeysCard />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quitar' }))[0])
    await waitFor(() => expect(confirm.ask).toHaveBeenCalled())
    expect(auth.deletePasskey).not.toHaveBeenCalled()
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(2)
  })

  it('keeps the key in the list and says so when the server refuses', async () => {
    auth.deletePasskey.mockResolvedValue({ error: new Error('nope') })
    render(<LoginPasskeysCard />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quitar' }))[1])
    expect((await screen.findByRole('alert')).textContent).toMatch(/No pudimos quitar ese dispositivo/)
    expect(screen.getAllByRole('button', { name: 'Quitar' })).toHaveLength(2)
  })
})

describe('passkeyLabel', () => {
  it('uses the name the device gave, or «Aparato N»', () => {
    expect(passkeyLabel({ id: 'a', friendly_name: '  Tablet ', created_at: '' }, 0)).toBe('Tablet')
    expect(passkeyLabel({ id: 'a', friendly_name: '', created_at: '' }, 2)).toBe('Aparato 3')
  })
})
