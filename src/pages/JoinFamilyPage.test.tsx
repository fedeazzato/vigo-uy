// «Sumarte a una familia» (issue #214): the page an invite link opens. It says what changes before anything does; signed out,
// «Sumarme» goes through sign-in and comes back with the code; nothing is joined without the tap.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import type { InvitePreview } from '../lib/familyInvite'

interface Holder {
  status: 'signedIn' | 'signedOut' | 'loading'
  preview: unknown
  available: boolean
  join: ReturnType<typeof vi.fn<(code: string) => Promise<{ error: string | null }>>>
}
const h = vi.hoisted(
  (): Holder => ({
    status: 'signedIn',
    preview: null,
    available: true,
    join: vi.fn<(code: string) => Promise<{ error: string | null }>>(),
  })
)
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: h.status }) }))
vi.mock('../lib/familyInvite', async (orig) => ({
  ...(await orig<typeof import('../lib/familyInvite')>()),
  fetchInvitePreview: () => Promise.resolve({ available: h.available, preview: h.preview, error: null }),
  joinFamily: (code: string) => h.join(code),
}))

import JoinFamilyPage from './JoinFamilyPage'

function LoginProbe() {
  const location = useLocation()
  return <p>login page, back to {(location.state as { from?: string } | null)?.from}</p>
}

const view = (url = '/mi-vigo/familia/unirse?c=abcd-2345') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/mi-vigo/familia/unirse" element={<JoinFamilyPage />} />
        <Route path="/login" element={<LoginProbe />} />
      </Routes>
    </MemoryRouter>
  )

const base: InvitePreview = {
  ok: true,
  inviter: 'Ana',
  role: 'control',
  expiresAt: '',
  alreadyMember: false,
  mustHandOver: false,
  othersInMyFamily: 0,
}

beforeEach(() => {
  h.status = 'signedIn'
  h.preview = { ...base }
  h.available = true
  h.join.mockReset()
  h.join.mockResolvedValue({ error: null })
})

describe('Sumarte a una familia', () => {
  it('says who invites, what the member will see and do, and what is left behind; joins only on «Sumarme»', async () => {
    view()
    expect(await screen.findByRole('heading', { name: 'Ana te invitó a su familia' })).toBeTruthy()
    expect(screen.getByText(/También vas a poder mandarle órdenes y ver dónde está/)).toBeTruthy()
    expect(screen.getByText(/Dejás tu Vigo de ahora \(estás solo vos\)\. Los viajes que ya registraste quedan como están/)).toBeTruthy()
    expect(h.join).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() => expect(h.join).toHaveBeenCalledWith('ABCD2345'))
    expect(await screen.findByRole('heading', { name: 'Ya sos parte de la familia' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Ver mi familia' }).getAttribute('href')).toBe('/mi-vigo/familia')
  })

  it('«Solo ver», and leaving a family of several', async () => {
    h.preview = { ...base, role: 'view', othersInMyFamily: 2 }
    view()
    expect(await screen.findByText('Vas a ver el auto en tu teléfono: el estado, los avisos y los datos.')).toBeTruthy()
    expect(screen.getByText(/Dejás tu familia de ahora \(la compartís con 2 personas más\)/)).toBeTruthy()
  })

  it('signed out: a plain invitation, and «Sumarme» goes to sign-in and back with the code', async () => {
    h.status = 'signedOut'
    view()
    expect(screen.getByRole('heading', { name: 'Te invitaron a una familia de WikiVigo' })).toBeTruthy()
    expect(screen.getByText(/¿No tenés cuenta\? Al tocar «Sumarme» te pedimos tu e-mail y un código, y volvés acá\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    expect(await screen.findByText('login page, back to /mi-vigo/familia/unirse?c=abcd-2345')).toBeTruthy()
    expect(h.join).not.toHaveBeenCalled()
  })

  it('a link that no longer works says so and offers nothing to tap', async () => {
    h.preview = { ...base, ok: false }
    view()
    expect(await screen.findByText(/Este enlace ya no sirve/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sumarme' })).toBeNull()
  })

  it('already in that family; or the administrator of a family with members must hand it over first', async () => {
    h.preview = { ...base, alreadyMember: true }
    const { unmount } = view()
    expect(await screen.findByText('Ya estás en esta familia.')).toBeTruthy()
    unmount()
    h.preview = { ...base, mustHandOver: true }
    view()
    expect(await screen.findByText(/Antes de irte, pasale la administración a alguien de tu familia/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Sumarme' })).toBeNull()
  })

  it('the server\'s refusal on joining is shown', async () => {
    h.join.mockResolvedValue({ error: 'Antes de irte, pasale la administración a alguien de tu familia.' })
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Sumarme' }))
    expect(await screen.findByText('Antes de irte, pasale la administración a alguien de tu familia.')).toBeTruthy()
  })

  it('before migration 0121 (no preview): a plain invitation that still joins', async () => {
    h.available = false
    h.preview = null
    view()
    expect(await screen.findByRole('heading', { name: 'Te invitaron a una familia de WikiVigo' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() => expect(h.join).toHaveBeenCalledWith('ABCD2345'))
  })

  it('an incomplete link says so', () => {
    view('/mi-vigo/familia/unirse')
    expect(screen.getByText(/Este enlace está incompleto/)).toBeTruthy()
  })
})
