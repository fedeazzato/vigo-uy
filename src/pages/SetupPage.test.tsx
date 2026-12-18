import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import SetupPage from './SetupPage'

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    status: 'signedIn',
    user: { id: 'user-1' },
    profile: { id: 'user-1', display_name: 'Ana' },
  }),
}))
const data = vi.hoisted(() => ({ active: true, keys: 1, members: 2, serverReads: 0 }))
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: async () => {
    const fixtures = await import('../test/carLinkFixtures')
    return data.active ? fixtures.oneCar(null) : fixtures.noCar()
  },
}))
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: () => Promise.resolve(null),
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: () => Promise.resolve('owner'),
}))
vi.mock('../lib/hubSummary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/hubSummary')>()),
  fetchMemberCount: () => Promise.resolve(data.members),
}))
vi.mock('../lib/setupProgress', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/setupProgress')>()),
  fetchSetupServer: () => {
    data.serverReads++
    return Promise.resolve({ installer: { allowed: true, cars: 1 }, consent: null })
  },
  fetchSavedKeyCount: () => Promise.resolve(data.keys),
}))

beforeEach(() => {
  data.active = true
  data.keys = 1
  data.members = 2
  data.serverReads = 0
  localStorage.clear()
})

const page = () =>
  render(
    <MemoryRouter initialEntries={['/mi-vigo/empezar']}>
      <SetupPage />
    </MemoryRouter>
  )

describe('SetupPage (/mi-vigo/empezar)', () => {
  it('one h1 with the flag glyph and a back link to the hub', async () => {
    page()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(screen.getByRole('heading', { level: 1, name: 'Empezar con tu Vigo' }).querySelector('[data-icon="flag"]')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Mi Vigo/ }).getAttribute('href')).toBe('/mi-vigo')
    await screen.findByText('Listo: tu Vigo está preparado.')
  })

  it('reads every time, even when the hub remembers «done»; and when a step is open again it forgets', async () => {
    localStorage.setItem('vigo-setup-done', JSON.stringify(['user-1']))
    data.keys = 0
    page()
    expect(await screen.findByText('4 de 5 pasos')).toBeTruthy()
    expect(data.serverReads).toBe(1)
    await waitFor(() => expect(localStorage.getItem('vigo-setup-done')).toBeNull())
  })

  it('offers the family card to a creator alone in the family', async () => {
    data.active = false
    data.members = 1
    page()
    expect(await screen.findByRole('link', { name: 'Invitar a alguien' })).toBeTruthy()
  })
})
