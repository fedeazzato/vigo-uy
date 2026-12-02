// «Familia» (specs/my-vigo-ia.md W3c): the members card moved from «Mi auto» to its own page. These actions move data (joining moves
// the caller, removing ejects a member), so every one keeps its confirm dialog, its text and its RPC; the leave button now sits in
// a labelled «Dejar este vehículo» section.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import FamiliaPage from './FamiliaPage'

interface Holder {
  createdBy: string
  role: 'owner' | 'control' | 'view'
  rows: { user_id: string; car_role: string }[]
  rpc: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: unknown }>>>
  confirm: ReturnType<typeof vi.fn<(message: string) => Promise<boolean>>>
}
const h = vi.hoisted((): Holder => ({
  createdBy: 'u1',
  role: 'owner',
  rows: [],
  rpc: vi.fn(),
  confirm: vi.fn(),
}))

vi.mock('../lib/supabaseClient', () => {
  const builder = {
    select: () => builder,
    maybeSingle: () =>
      Promise.resolve({
        data: { id: 'v1', created_by: h.createdBy, plate: null, join_code: null, model: null, color: null, created_at: '' },
        error: null,
      }),
    then: (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null }),
  }
  return { supabase: { from: () => builder, rpc: (...a: unknown[]) => h.rpc(...a) } }
})
vi.mock('../lib/communityData', () => ({
  fetchAuthorNames: () => Promise.resolve({ u1: 'Ana', u2: 'Beto', u3: 'Carla' }),
}))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: (m: string) => h.confirm(m) }))
vi.mock('../context/AuthContext', () => {
  // A stable object: a new user on every render would re-run the card's load effect forever.
  const value = { user: { id: 'u1' } }
  return { useAuth: () => value }
})
vi.mock('../context/CarLinkContext', () => ({ useCarLink: () => ({ role: h.role }) }))

const view = () =>
  render(
    <MemoryRouter initialEntries={['/mi-vigo/familia']}>
      <FamiliaPage />
    </MemoryRouter>
  )

beforeEach(() => {
  h.createdBy = 'u1'
  h.role = 'owner'
  h.rows = [
    { user_id: 'u1', car_role: 'control' },
    { user_id: 'u2', car_role: 'view' },
  ]
  h.rpc.mockReset()
  h.rpc.mockResolvedValue({ data: true, error: null })
  h.confirm.mockReset()
  h.confirm.mockResolvedValue(true)
})

describe('Familia page', () => {
  it('is an area page: the area title, the back link and the members with their roles, without the plate', async () => {
    view()
    expect(screen.getByRole('heading', { level: 2, name: 'Familia' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '‹ Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(await screen.findByText('Beto')).toBeTruthy()
    expect(screen.getByText('Ana')).toBeTruthy()
    expect(screen.getByText(/· creador/)).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: /Mi vehículo/ })).toBeTruthy()
    // the plate lives in «Tu Vigo» (PlateField), not here
    expect(screen.queryByText(/patente|matrícula/i)).toBeNull()
  })

  it('the creator changes a permission and removes a member, the removal after the same confirmation', async () => {
    view()
    const select = await screen.findByLabelText('Permiso de Beto')
    fireEvent.change(select, { target: { value: 'control' } })
    await waitFor(() =>
      expect(h.rpc).toHaveBeenCalledWith('set_vehicle_member_role', { p_user: 'u2', p_role: 'control' })
    )

    // declined: nothing is sent
    h.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    await waitFor(() =>
      expect(h.confirm).toHaveBeenCalledWith('¿Quitar a Beto del vehículo? Va a quedar con un vehículo propio.')
    )
    expect(h.rpc).not.toHaveBeenCalledWith('remove_vehicle_member', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('remove_vehicle_member', { target_user: 'u2' }))
    expect(await screen.findByText('Beto ya no integra tu vehículo.')).toBeTruthy()
  })

  it('joining someone else asks first, sends the code only when confirmed and says so', async () => {
    view()
    const input = await screen.findByLabelText('Código para sumarte')
    fireEvent.change(input, { target: { value: 'ABCD2345' } })

    h.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() =>
      expect(h.confirm).toHaveBeenCalledWith('Vas a dejar tu vehículo actual y sumarte al de otra persona. ¿Continuar?')
    )
    expect(h.rpc).not.toHaveBeenCalledWith('join_vehicle_by_code', expect.anything())

    // a declined join keeps the typed code only until the form is submitted again
    fireEvent.change(screen.getByLabelText('Código para sumarte'), { target: { value: 'ABCD2345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('join_vehicle_by_code', { code: 'ABCD2345' }))
    expect(await screen.findByText('Listo, ya compartís el vehículo con tu familia.')).toBeTruthy()
  })

  it('an invalid code is refused with the same message', async () => {
    h.rpc.mockResolvedValue({ data: null, error: null })
    view()
    fireEvent.change(await screen.findByLabelText('Código para sumarte'), { target: { value: 'XXXXXXXX' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    expect(await screen.findByText(/Código no válido/)).toBeTruthy()
  })

  it('the creator has nothing to leave: no «Dejar este vehículo» section', async () => {
    view()
    await screen.findByText('Beto')
    expect(screen.queryByRole('heading', { name: /Dejar este vehículo/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Volver a mi propio vehículo' })).toBeNull()
  })

  describe("as a member of someone else's vehicle", () => {
    beforeEach(() => {
      h.createdBy = 'u2'
      h.role = 'control'
    })

    it('has «Dejar este vehículo» as its own section after the members card, with the confirmation and the same RPC', async () => {
      view()
      const danger = await screen.findByRole('heading', { level: 3, name: /Dejar este vehículo/ })
      const members = screen.getByRole('heading', { level: 3, name: /Mi vehículo/ })
      expect(members.compareDocumentPosition(danger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // the button is inside the section that the heading titles, not in the members card
      const section = danger.parentElement!
      const leave = within(section).getByRole('button', { name: 'Volver a mi propio vehículo' })
      expect(within(members.parentElement!).queryByRole('button', { name: 'Volver a mi propio vehículo' })).toBeNull()

      h.confirm.mockResolvedValueOnce(false)
      fireEvent.click(leave)
      await waitFor(() =>
        expect(h.confirm).toHaveBeenCalledWith('Vas a dejar el vehículo compartido y volver a uno propio. ¿Continuar?')
      )
      expect(h.rpc).not.toHaveBeenCalledWith('reset_my_vehicle')

      fireEvent.click(leave)
      await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('reset_my_vehicle'))
      expect(await screen.findByText('Volviste a tu propio vehículo.')).toBeTruthy()
    })

    it('cannot change permissions or remove anyone, and sees their own role', async () => {
      view()
      await screen.findByText('Beto')
      expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
      expect(screen.queryByLabelText('Permiso de Beto')).toBeNull()
      expect(screen.getByText(/· ver y controlar el auto/)).toBeTruthy()
    })
  })

  describe('a view-only member (what #46 hid stays hidden)', () => {
    beforeEach(() => {
      h.createdBy = 'u2'
      h.role = 'view'
      h.rows = [
        { user_id: 'u1', car_role: 'view' },
        { user_id: 'u2', car_role: 'control' },
      ]
    })

    it('cannot create invite codes, change permissions or remove anyone', async () => {
      view()
      await screen.findByText('Beto')
      expect(screen.queryByRole('button', { name: 'Sumar a tu familia' })).toBeNull()
      expect(screen.getByText(/Pedile el código a quien creó el vehículo/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
      expect(screen.queryByLabelText('Permiso de Beto')).toBeNull()
      expect(screen.getByText(/· solo ver el auto/)).toBeTruthy()
    })
  })
})
