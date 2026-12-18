// «Invitar a tu familia» (issue #214): the permission first, then a single-use link and its QR. Only the administrator offers
// «Ver y controlar» (lead, 2026-12-18); a control member's invite is «Solo ver»; a view-only member cannot invite.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

interface Holder {
  role: 'owner' | 'control' | 'view' | null
  create: ReturnType<typeof vi.fn<(role: string) => Promise<{ invite: unknown; error: string | null }>>>
}
const h = vi.hoisted(
  (): Holder => ({
    role: 'owner',
    create: vi.fn<(role: string) => Promise<{ invite: unknown; error: string | null }>>(),
  })
)
vi.mock('../lib/carRole', async (orig) => ({
  ...(await orig<typeof import('../lib/carRole')>()),
  fetchMyCarRole: () => Promise.resolve(h.role),
}))
vi.mock('../lib/familyInvite', async (orig) => ({
  ...(await orig<typeof import('../lib/familyInvite')>()),
  createFamilyInvite: (role: string) => h.create(role),
}))

import FamilyInvitePage from './FamilyInvitePage'

const view = () =>
  render(
    <MemoryRouter>
      <FamilyInvitePage />
    </MemoryRouter>
  )

beforeEach(() => {
  h.role = 'owner'
  h.create.mockReset()
  h.create.mockImplementation((role) =>
    Promise.resolve({ invite: { code: role === 'control' ? 'CTRL2345' : 'VIEW2345', expiresAt: '', role }, error: null })
  )
})

describe('Invitar a tu familia', () => {
  it('the administrator chooses the permission, then gets the QR, share and copy; a new choice needs a new link', async () => {
    view()
    expect(screen.getByRole('heading', { level: 1, name: /Invitar a tu familia/ })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Familia' }).getAttribute('href')).toBe('/mi-vigo/familia')
    const control = await screen.findByRole('radio', { name: 'Ver y controlar' })
    expect(screen.getByRole('radio', { name: 'Solo ver' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(control)
    expect(control.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Crear el enlace' }))
    await waitFor(() => expect(h.create).toHaveBeenCalledWith('control'))
    const qr = await screen.findByRole('img', { name: /Código QR del enlace/ })
    expect(qr.querySelector('path')?.getAttribute('d')).toMatch(/^M\d+ \d+h1v1h-1z/)
    expect(screen.getByRole('button', { name: 'Compartir el enlace' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Copiar el enlace' })).toBeTruthy()
    expect(screen.getByText(/Va a poder ver y controlar el auto\. Sirve para una persona y vence en 24 horas/)).toBeTruthy()

    // switching the permission drops the link: it carries the permission
    fireEvent.click(screen.getByRole('radio', { name: 'Solo ver' }))
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Crear el enlace' })).toBeTruthy()
  })

  it('copies the link (not a code to type)', async () => {
    const writeText = vi.fn<(t: string) => Promise<void>>().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Crear el enlace' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar el enlace' }))
    await waitFor(() => expect(writeText).toHaveBeenCalled())
    expect(writeText.mock.calls[0][0]).toMatch(/#\/mi-vigo\/familia\/unirse\?c=VIEW2345$/)
  })

  it('a member with control invites with «Solo ver» only', async () => {
    h.role = 'control'
    view()
    expect(await screen.findByText(/Solo quien administra la familia invita con permiso de control/)).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'Ver y controlar' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Crear el enlace' }))
    await waitFor(() => expect(h.create).toHaveBeenCalledWith('view'))
  })

  it('a view-only member cannot invite', async () => {
    h.role = 'view'
    view()
    expect(await screen.findByText(/Tu permiso en esta familia es solo ver/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Crear el enlace' })).toBeNull()
  })

  it('shows the server\'s refusal and no link', async () => {
    h.create.mockResolvedValue({ invite: null, error: 'Creaste muchas invitaciones seguidas.' })
    view()
    fireEvent.click(await screen.findByRole('button', { name: 'Crear el enlace' }))
    expect(await screen.findByText('Creaste muchas invitaciones seguidas.')).toBeTruthy()
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull()
  })
})
