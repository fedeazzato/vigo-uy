// «Familia» (specs/my-vigo-ia.md W3c): the members card moved from «Mi auto» to its own page. These actions move data (joining moves
// the caller, removing ejects a member), so every one keeps its confirm dialog, its text and its RPC; the leave button now sits in
// a labeled «Dejar esta familia» section.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import FamiliaPage from './FamiliaPage'

interface HandoverRow {
  id: string
  from_user: string | null
  to_user: string
  by_moderator: boolean
  expires_at: string
}
interface Holder {
  createdBy: string
  /** null = the table does not exist yet (before migration 0120) */
  handovers: HandoverRow[] | null
  role: 'owner' | 'control' | 'view'
  rows: { user_id: string; car_role: string }[]
  rpc: ReturnType<typeof vi.fn<(...args: unknown[]) => Promise<{ data: unknown; error: unknown }>>>
  confirm: ReturnType<typeof vi.fn<(message: string) => Promise<boolean>>>
}
const h = vi.hoisted((): Holder => ({
  createdBy: 'u1',
  handovers: [],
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
        data: {
          id: 'v1',
          created_by: h.createdBy,
          plate: null,
          join_code: null,
          model: null,
          color: null,
          created_at: '',
        },
        error: null,
      }),
    then: (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null }),
  }
  // family_admin_handovers (0120): select → is → is → gt → order → limit
  const handovers = {
    select: () => handovers,
    is: () => handovers,
    gt: () => handovers,
    order: () => handovers,
    limit: () =>
      Promise.resolve(
        h.handovers === null
          ? {
              data: null,
              error: { message: 'relation "public.family_admin_handovers" does not exist', code: '42P01' },
            }
          : { data: h.handovers, error: null }
      ),
  }
  return {
    supabase: {
      from: (table: string) => (table === 'family_admin_handovers' ? handovers : builder),
      rpc: (...a: unknown[]) => h.rpc(...a),
    },
  }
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

const LATER = new Date(Date.now() + 3 * 86_400_000).toISOString()

beforeEach(() => {
  h.createdBy = 'u1'
  h.handovers = []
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
    expect(screen.getByRole('link', { name: 'Mi Vigo' }).getAttribute('href')).toBe('/mi-vigo')
    expect(await screen.findByText('Beto', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText('Ana')).toBeTruthy()
    // «Administra la familia» under the administrator's name, what each other member may do under theirs (#213, Q15)
    expect(screen.getByText('Administra la familia')).toBeTruthy()
    expect(screen.getByText('Solo ve el auto')).toBeTruthy()
    expect(screen.queryByText(/creador/)).toBeNull()
    expect(screen.getByRole('heading', { level: 3, name: /Mi familia/ })).toBeTruthy()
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
      expect(h.confirm).toHaveBeenCalledWith('¿Quitar a Beto de la familia? Va a quedar con un Vigo propio.')
    )
    expect(h.rpc).not.toHaveBeenCalledWith('remove_vehicle_member', expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('remove_vehicle_member', { target_user: 'u2' }))
    expect(await screen.findByText('Beto ya no integra tu familia.')).toBeTruthy()
  })

  it('joining someone else asks first, sends the code only when confirmed and says so', async () => {
    h.rows = [{ user_id: 'u1', car_role: 'control' }] // alone: nothing to hand over
    view()
    const input = await screen.findByLabelText('Código para sumarte')
    fireEvent.change(input, { target: { value: 'ABCD2345' } })

    h.confirm.mockResolvedValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() =>
      expect(h.confirm).toHaveBeenCalledWith(
        'Vas a dejar tu familia actual y sumarte a la de otra persona. ¿Continuar?'
      )
    )
    expect(h.rpc).not.toHaveBeenCalledWith('join_vehicle_by_code', expect.anything())

    // a declined join keeps the typed code only until the form is submitted again
    fireEvent.change(screen.getByLabelText('Código para sumarte'), { target: { value: 'ABCD2345' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('join_vehicle_by_code', { code: 'ABCD2345' }))
    expect(await screen.findByText('Listo, ya compartís el auto con tu familia.')).toBeTruthy()
  })

  it('an invalid code is refused with the same message', async () => {
    h.rows = [{ user_id: 'u1', car_role: 'control' }]
    h.rpc.mockResolvedValue({ data: null, error: null })
    view()
    fireEvent.change(await screen.findByLabelText('Código para sumarte'), { target: { value: 'XXXXXXXX' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sumarme' }))
    expect(await screen.findByText(/Código no válido/)).toBeTruthy()
  })

  it('the administrator alone has nothing to leave: no «Dejar esta familia» section', async () => {
    h.rows = [{ user_id: 'u1', car_role: 'control' }]
    view()
    await screen.findByText('Administra la familia')
    expect(screen.queryByRole('heading', { name: /Dejar esta familia/ })).toBeNull()
    expect(screen.queryByText('Pasar la administración', { selector: 'span' })).toBeNull()
  })

  it('the administrator with other members must hand the family over before leaving or joining another', async () => {
    view()
    const leave = await screen.findByRole('heading', { level: 3, name: /Dejar esta familia/ })
    expect(
      within(leave.parentElement!).getByText(
        /Antes de irte, pasale la administración a alguien de tu familia/
      )
    ).toBeTruthy()
    expect(within(leave.parentElement!).queryByRole('button')).toBeNull()
    // the typed code is not offered either: joining would leave the family without an administrator
    expect(screen.queryByLabelText('Código para sumarte')).toBeNull()
  })

  it('«Pasar la administración»: choose a member, confirm, and the offer is sent; nothing is sent when declined', async () => {
    view()
    const who = await screen.findByLabelText('Quién va a administrar la familia')
    const pass = screen.getByRole<HTMLButtonElement>('button', { name: 'Pasar la administración' })
    expect(pass.disabled).toBe(true)
    fireEvent.change(who, { target: { value: 'u2' } })

    h.confirm.mockResolvedValueOnce(false)
    fireEvent.click(pass)
    await waitFor(() =>
      expect(h.confirm).toHaveBeenCalledWith(
        expect.stringMatching(/^¿Proponerle a Beto que administre la familia\?/)
      )
    )
    expect(h.rpc).not.toHaveBeenCalledWith('offer_family_admin', expect.anything())

    fireEvent.change(screen.getByLabelText('Quién va a administrar la familia'), { target: { value: 'u2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pasar la administración' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('offer_family_admin', { p_user: 'u2' }))
    expect(
      await screen.findByText('Le avisamos a Beto. Hasta que acepte, seguís administrando la familia.')
    ).toBeTruthy()
  })

  it('an offer waiting for the member: says so and can be canceled', async () => {
    h.handovers = [{ id: 'o1', from_user: 'u1', to_user: 'u2', by_moderator: false, expires_at: LATER }]
    view()
    expect(await screen.findByText(/Le pediste a Beto que administre la familia/)).toBeTruthy()
    expect(screen.queryByLabelText('Quién va a administrar la familia')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar el pedido' }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('cancel_family_admin_offer'))
  })

  it('before migration 0120: no handover and no leave section, the page as it was', async () => {
    h.handovers = null
    view()
    await screen.findByText('Beto', { selector: 'span' })
    expect(screen.queryByText('Pasar la administración', { selector: 'span' })).toBeNull()
    expect(screen.queryByRole('heading', { name: /Dejar esta familia/ })).toBeNull()
  })

  it('«Qué puede hacer cada uno»: the three permissions and what only the administrator does', async () => {
    view()
    const title = await screen.findByRole('heading', { level: 3, name: /Qué puede hacer cada uno/ })
    const table = within(title.parentElement!).getByRole('table')
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((c) => c.textContent)
    ).toEqual(['Administra', 'Controla', 'Solo ve'])
    const row = within(table).getByRole('row', { name: /Permisos, quitar a alguien/ })
    expect(
      within(row)
        .getAllByRole('cell')
        .map((c) => c.textContent)
    ).toEqual(['Sí', 'No', 'No'])
  })

  it('the administrator never gets the leave button', async () => {
    view()
    await screen.findByText('Beto', { selector: 'span' })
    expect(screen.queryByRole('button', { name: 'Volver a mi propio Vigo' })).toBeNull()
  })

  describe("as a member of someone else's vehicle", () => {
    beforeEach(() => {
      h.createdBy = 'u2'
      h.role = 'control'
    })

    it('has «Dejar esta familia» as its own section after the members card, with the confirmation and the same RPC', async () => {
      view()
      const danger = await screen.findByRole('heading', { level: 3, name: /Dejar esta familia/ })
      const members = screen.getByRole('heading', { level: 3, name: /Mi familia/ })
      expect(members.compareDocumentPosition(danger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      // the button is inside the section that the heading titles, not in the members card
      const section = danger.parentElement!
      const leave = within(section).getByRole('button', { name: 'Volver a mi propio Vigo' })
      expect(
        within(members.parentElement!).queryByRole('button', { name: 'Volver a mi propio Vigo' })
      ).toBeNull()

      h.confirm.mockResolvedValueOnce(false)
      fireEvent.click(leave)
      await waitFor(() =>
        expect(h.confirm).toHaveBeenCalledWith(
          'Vas a dejar la familia y volver a un Vigo propio. ¿Continuar?'
        )
      )
      expect(h.rpc).not.toHaveBeenCalledWith('reset_my_vehicle')

      fireEvent.click(leave)
      await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('reset_my_vehicle'))
      expect(await screen.findByText('Volviste a tu propio Vigo.')).toBeTruthy()
    })

    it('cannot change permissions or remove anyone, and sees who administers and their own role', async () => {
      view()
      await screen.findByText('Beto', { selector: 'span' })
      expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
      expect(screen.queryByLabelText('Permiso de Beto')).toBeNull()
      expect(screen.getByText('Administra la familia')).toBeTruthy()
      expect(screen.getByText('Ve y controla el auto')).toBeTruthy()
      expect(screen.queryByText('Pasar la administración', { selector: 'span' })).toBeNull()
    })

    it('the chosen member is asked, accepts, and the role moves only then', async () => {
      h.handovers = [{ id: 'o1', from_user: 'u2', to_user: 'u1', by_moderator: false, expires_at: LATER }]
      view()
      const title = await screen.findByRole('heading', {
        level: 3,
        name: /Te proponen administrar la familia/,
      })
      expect(
        within(title.parentElement!).getByText(/Beto te propone que administres la familia/)
      ).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Aceptar' }))
      await waitFor(() =>
        expect(h.rpc).toHaveBeenCalledWith('answer_family_admin_offer', { p_id: 'o1', p_accept: true })
      )
      expect(await screen.findByText('Listo, ahora administrás la familia.')).toBeTruthy()
    })

    it("«Ahora no» declines; a moderator's offer comes from WikiVigo", async () => {
      h.handovers = [{ id: 'o2', from_user: null, to_user: 'u1', by_moderator: true, expires_at: LATER }]
      view()
      expect(await screen.findByText(/WikiVigo te propone que administres la familia/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
      await waitFor(() =>
        expect(h.rpc).toHaveBeenCalledWith('answer_family_admin_offer', { p_id: 'o2', p_accept: false })
      )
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
      await screen.findByText('Beto', { selector: 'span' })
      expect(screen.queryByRole('button', { name: 'Sumar a tu familia' })).toBeNull()
      expect(screen.getByText(/Pedile el código a quien administra la familia/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Quitar' })).toBeNull()
      expect(screen.queryByLabelText('Permiso de Beto')).toBeNull()
      expect(screen.getByText('Solo ve el auto')).toBeTruthy()
    })
  })
})
