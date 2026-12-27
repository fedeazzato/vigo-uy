// specs/licenses.md "Moderation" (issue #271): each reason to look at a license, which actions each license offers, that every action asks first and
// says what it causes in the car, what is sent, why it was refused, and the allow list with licenses in use, without them and before 0149.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const rpc = vi.hoisted(() => vi.fn())
const confirmDialog = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc } }))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog }))

import InstallerActivationAdmin from './InstallerActivationAdmin'

const person = (name: string, o = {}) => ({ user_id: `id-${name}`, email: `${name}@example.com`, name, listed: true, revoked: false, ...o })
const license = (id: string, o = {}) => ({
  id, state: 'in_use', holder: person('ana'), car_hash: '0e2b29c59811810e9611', linked: true, expires: '2027-01-20', suspended: false, deactivated: false,
  claim_until: null, other: null, can_give: false, can_return: true, can_move_back: false, review: [], events: [], ...o,
})
const account = {
  user_id: 'id-ana', email: 'ana@example.com', display_name: 'ana', account_tag: 7, max_cars: 2, validity_days: 14, daily_limit: 10, revoked_at: null, created_at: '2026-12-05T10:00:00Z', note: null, requests_24h: 0,
  cars: [{ car_hash: '0e2b29c59811810e9611', first_issued_at: '2026-12-05T10:00:00Z', last_issued_at: '2026-12-05T10:00:00Z', issue_count: 1, shared: false, status: 'linked' }],
}
const answer = (items: unknown[], o = {}) => ({ licenses: true, calls: true, cars_linked: 1, cars_licensed: 1, screens_unknown: 0, cars_without: [], items, ...o })

let licenses: { data: unknown; error: unknown }
let refused: string | null
const actions = () => rpc.mock.calls.filter(([fn]) => /^admin_(license_(?!list)|installer_activation_(add|set))/.test(String(fn))).map(([fn, args]) => [fn, args] as [string, unknown])
const asked = () => String(confirmDialog.mock.calls[confirmDialog.mock.calls.length - 1]?.[0])

beforeEach(() => {
  refused = null
  licenses = { data: answer([]), error: null }
  confirmDialog.mockReset().mockResolvedValue(true)
  rpc.mockReset().mockImplementation((fn: string) => {
    if (fn === 'admin_license_list') return Promise.resolve(licenses)
    if (fn === 'admin_installer_activation_list') return Promise.resolve({ data: [account], error: null })
    if (/admin_license_/.test(fn) && refused) return Promise.resolve({ data: null, error: { code: 'P0001', message: refused } })
    return Promise.resolve({ data: [], error: null })
  })
})

async function show(items: unknown[], o = {}) {
  licenses = { data: answer(items, o), error: null }
  render(<InstallerActivationAdmin />)
  await screen.findByRole('heading', { name: 'Licencias' })
}
const rows = (label: string) => within(screen.getByRole('list', { name: label })).getAllByRole('listitem')
const press = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0])

describe('Licencias (Moderación › Instalador)', () => {
  it('right after the switch: how many cars have a license, and what to do about each one that has none', async () => {
    const without = [
      { car_hash: 'aaaaaaaa000000000000', account: person('beto'), has_free: true },
      { car_hash: 'bbbbbbbb000000000000', account: person('caro', { listed: false }), has_free: false },
      { car_hash: 'cccccccc000000000000', account: person('dani', { revoked: true }), has_free: false },
    ]
    await show([], { calls: false, cars_linked: 4, cars_licensed: 1, screens_unknown: 2, cars_without: without })
    expect(screen.getByText(/4 autos conectados, 1 con licencia\. 2 pantallas todavía no informaron/)).toBeTruthy()
    expect(screen.getByText(/Los autos todavía no renuevan solos/)).toBeTruthy()
    const list = rows('Autos conectados sin licencia').map((r) => r.textContent)
    expect(list[0]).toContain('beto@example.com')
    expect(list[1]).toContain('No está en la lista: agregala en «Cuentas»')
    expect(list[2]).toContain('La cuenta está suspendida.')
    expect(screen.getAllByRole('button', { name: 'Darle una licencia' })).toHaveLength(1)
    press('Darle una licencia')
    await waitFor(() => expect(actions()).toEqual([['admin_license_grant', { p_user: 'id-beto', p_car: 'aaaaaaaa000000000000' }]]))
    expect(asked()).toContain('Usa la que esa cuenta tiene libre.')
  })

  it('says why each license is listed for review, and lists the others only once', async () => {
    const other = person('beto')
    const why = ['claim', 'unanswered', 'refused', 'conflict', 'other_account', 'holder_left', 'not_reported', 'not_renewed', 'many_moves']
    await show([...why.map((w) => license(w, { review: [w], other, claim_until: '2026-12-30T12:00:00Z' })), license('fine')])
    expect(screen.getByRole('heading', { name: 'Licencias para revisar (9)' })).toBeTruthy()
    expect(rows('Todas las licencias')).toHaveLength(10)
    const text = rows('Licencias para revisar').map((r) => r.textContent ?? '')
    const say = [/beto@example\.com conectó este auto.*hasta el 30 de diciembre/, /no contestó en 7 días/, /«No fui yo» cuando beto@example\.com/, /volvió a conectarse/, /tiene este auto conectado/, /no está en la familia/, /Ninguna pantalla/, /no renovó/, /más de 4 veces/]
    say.forEach((re, i) => expect(text[i]).toMatch(re))
  })

  it('offers what each license admits', async () => {
    await show([
      license('1', { holder: person('u1') }),
      license('2', { holder: person('u2'), state: 'free', car_hash: null, linked: false, expires: null, can_return: false }),
      license('3', { holder: null, state: 'waiting', linked: false, can_return: false, suspended: true }),
      license('4', { holder: person('u4'), suspended: true }),
      license('5', { holder: person('u5'), suspended: true, deactivated: true }),
      license('6', { holder: person('u6', { revoked: true }), suspended: true }),
      license('7', { holder: person('u7'), state: 'leaving', can_return: false, can_move_back: true, expires: '2027-01-11' }),
      license('8', { holder: person('u8'), can_give: true, other: person('beto'), review: ['refused'] }),
    ])
    const offered = rows('Todas las licencias').map((r) => within(r).queryAllByRole('button').map((b) => b.textContent))
    expect(offered).toEqual([
      ['Devolver a su cuenta', 'Suspender'],
      ['Suspender'],
      ['Levantar la suspensión'],
      ['Devolver a su cuenta', 'Levantar la suspensión', 'Desactivar ahora'],
      ['Devolver a su cuenta', 'Levantar la suspensión'],
      ['Devolver a su cuenta', 'Desactivar ahora'],
      ['Volver a dejarla en el auto', 'Suspender'],
      ['Dejarla a la otra cuenta', 'Devolver a su cuenta', 'Suspender'],
    ])
    expect(rows('Todas las licencias')[6].textContent).toContain('Se libera el 12 de enero')
    expect(rows('Todas las licencias')[2].textContent).toContain('Sin dueño Esperando en el auto')
  })

  it.each([
    ['Suspender', {}, 'admin_license_suspend', { p_license: 'x', p_on: true }, /siguen funcionando hasta que se termina su último código, el 20 de enero.*Lo de fábrica sigue igual/],
    ['Levantar la suspensión', { suspended: true }, 'admin_license_suspend', { p_license: 'x', p_on: false }, /Vuelve a funcionar como antes/],
    ['Desactivar ahora', { suspended: true }, 'admin_license_deactivate', { p_license: 'x' }, /la próxima vez que se prenda, las mejoras de Vigo dejan de funcionar ahí\. No pasa mientras alguien maneja\. Lo de fábrica sigue igual/],
    ['Devolver a su cuenta', {}, 'admin_license_return', { p_license: 'x' }, /la próxima vez que se prenda, las mejoras de Vigo.*No pasa mientras alguien maneja/],
    ['Dejarla a la otra cuenta', { can_give: true, other: person('beto') }, 'admin_license_give', { p_license: 'x', p_account: 'id-beto' }, /Deja de ser de ana@example\.com, y le avisamos/],
    ['Volver a dejarla en el auto', { can_move_back: true }, 'admin_license_move_back', { p_license: 'x' }, /Queda para la próxima cuenta que conecte ese auto/],
  ])('«%s» asks first, says what it causes, and sends that license only', async (label, o, fn, args, question) => {
    await show([license('x', o)])
    confirmDialog.mockResolvedValueOnce(false)
    press(label)
    await waitFor(() => expect(asked()).toMatch(question))
    expect(actions()).toEqual([])
    expect(asked()).not.toMatch(/usar Vigo|Vigo dejab/)
    const reads = () => rpc.mock.calls.filter(([n]) => n === 'admin_license_list').length
    const before = reads()
    press(label)
    await waitFor(() => expect(actions()).toEqual([[fn, args]]))
    await waitFor(() => expect(reads()).toBe(before + 1))
  })

  it('with cars that do not renew yet, «Desactivar ahora» says when the car hears of it', async () => {
    await show([license('x', { suspended: true })], { calls: false })
    press('Desactivar ahora')
    await waitFor(() => expect(asked()).toContain('recién cuando se active la renovación'))
  })

  it('says next to the license why the server refused', async () => {
    refused = 'esa licencia cambió recién: actualizá la página y fijate de nuevo'
    await show([license('x')])
    press('Suspender')
    expect((await screen.findByRole('alert')).textContent).toContain(refused)
  })

  it('finds a license by account or car, and shows its history', async () => {
    await show([license('1', { events: [{ kind: 'suspended', by: 'moderator', email: 'mod@example.com', day: '2026-12-24' }, { kind: 'linked', by: 'car', email: null, day: '2026-12-20' }] }), license('2', { holder: person('beto'), car_hash: 'ffff29c59811810e9611' })])
    expect(screen.getByText('24 de diciembre · Suspendida · moderación (mod@example.com)')).toBeTruthy()
    expect(screen.getByText('20 de diciembre · Auto conectado · el auto')).toBeTruthy()
    const search = screen.getByLabelText('Buscar por cuenta o auto')
    fireEvent.change(search, { target: { value: 'BETO' } })
    expect(rows('Todas las licencias')).toHaveLength(1)
    fireEvent.change(search, { target: { value: '0e2b' } })
    expect(rows('Todas las licencias')[0].textContent).toContain('ana@example.com')
    fireEvent.change(search, { target: { value: 'zz' } })
    expect(screen.getByText('No hay licencias con esa búsqueda.')).toBeTruthy()
  })
})

describe('the allow list', () => {
  it('with licenses: gives one more, and suspending and restoring say what happens to them', async () => {
    await show([license('1'), license('2')])
    expect(screen.getByText(/Etiqueta 7 · 2 licencias · pedidos en 24 h: 0 de 10/)).toBeTruthy()
    expect(screen.getByText('Al entrar en la lista, la cuenta recibe una licencia.')).toBeTruthy()
    for (const label of ['Máximo de autos', 'Días de validez']) expect(screen.queryByLabelText(label)).toBeNull()
    expect(screen.queryByRole('button', { name: /^Quitar/ })).toBeNull()
    press('Dar una licencia')
    await waitFor(() => expect(actions()).toEqual([['admin_license_grant', { p_user: 'id-ana' }]]))
    const row = screen.getByRole('list', { name: 'Cuentas habilitadas' })
    fireEvent.click(within(row).getByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(actions()).toHaveLength(2))
    expect(asked()).toMatch(/Se suspenden sus 2 licencias.*Lo de fábrica sigue igual.*«Desactivar ahora»/)
    fireEvent.change(within(row).getByLabelText('Pedidos por día'), { target: { value: '20' } })
    fireEvent.click(within(row).getByRole('button', { name: 'Guardar límite' }))
    await waitFor(() => expect(actions()[2]).toEqual(['admin_installer_activation_set_limits', { p_user: 'id-ana', p_max_cars: 2, p_validity_days: 14, p_daily_limit: 20 }]))
  })

  it.each([
    ['the switch off', { data: { licenses: false }, error: null }],
    ['a database without the migration', { data: null, error: { code: 'PGRST202', message: 'not found' } }],
  ])('with %s: the section of before, and no license mentioned', async (_, a) => {
    licenses = a
    const { container } = render(<InstallerActivationAdmin />)
    expect(await screen.findByText(/autos 1 de 2 · códigos duran 14 días/)).toBeTruthy()
    expect(screen.getByLabelText('Máximo de autos')).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Quitar/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(asked()).toBe('¿Suspender a ana@example.com? No va a poder pedir códigos nuevos. Los que ya tiene siguen funcionando hasta que venzan.'))
    expect(container.textContent).not.toMatch(/licencia/i)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says it when the licenses cannot be read', async () => {
    licenses = { data: null, error: { message: 'Failed to fetch' } }
    render(<InstallerActivationAdmin />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
