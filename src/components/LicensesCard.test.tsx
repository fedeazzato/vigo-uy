// specs/licenses.md "The owner's view" (issue #271): the three texts, nothing about another account, and nothing at all while licenses are not in
// use (the switch, a database without the migration, an error, an answer that is not the expected one).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc } }))

import LicensesCard from './LicensesCard'
import { carLicenseLines, deletedLicenseLines, licenseText, parseLicenseFates } from '../lib/myLicenses'

beforeEach(() => rpc.mockReset())

const items = [
  { state: 'in_use', car: 'mine', suspended: false },
  { state: 'leaving', frees_on: '2027-01-12', suspended: false },
  { state: 'free', suspended: false },
]

describe('LicensesCard', () => {
  it('one line for each license, in the server’s order', async () => {
    rpc.mockResolvedValue({ data: { licenses: true, items }, error: null })
    render(<LicensesCard />)
    expect(await screen.findByRole('heading', { name: 'Tus licencias' })).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['En uso en tu Vigo', expect.stringMatching(/^Se libera el 12 de enero/), 'Libre'])
    expect(rpc).toHaveBeenCalledWith('my_licenses')
    expect(screen.queryByText(/suspendida/)).toBeNull()
  })

  it('a suspended one says so, and what that means', async () => {
    rpc.mockResolvedValue({ data: { licenses: true, items: [{ ...items[0], suspended: true }] }, error: null })
    render(<LicensesCard />)
    expect((await screen.findByRole('listitem')).textContent).toBe('En uso en tu VigoSuspendida')
    expect(screen.getByText(/no se renueva ni se puede usar en otro auto/)).toBeTruthy()
  })

  it.each([
    ['the switch is off', { data: { licenses: false }, error: null }],
    ['the migration is not applied', { data: null, error: { code: 'PGRST202', message: 'not found' } }],
    ['the call fails', { data: null, error: { message: 'TypeError: Failed to fetch' } }],
    ['the account has none', { data: { licenses: true, items: [] }, error: null }],
    ['the answer is not the expected one', { data: [], error: null }],
  ])('shows nothing when %s', async (_, answer) => {
    rpc.mockResolvedValue(answer)
    const { container } = render(<LicensesCard />)
    await waitFor(() => expect(rpc).toHaveBeenCalled())
    await Promise.resolve()
    expect(container.textContent).toBe('')
  })
})

describe('the texts', () => {
  const one = { suspended: false, freesOn: null }
  it('a car nobody connected yet, a car of another family, and a far date with its year', () => {
    expect(licenseText({ ...one, state: 'in_use', car: 'unlinked' })).toBe('En uso en un auto que todavía no conectaste')
    expect(licenseText({ ...one, state: 'in_use', car: 'other' })).toBe('En uso en un auto que no es de tu familia')
    const now = Date.parse('2026-12-25T12:00:00Z')
    expect(licenseText({ ...one, state: 'leaving', car: null, freesOn: '2027-01-12' }, now)).toBe('Se libera el 12 de enero')
    expect(licenseText({ ...one, state: 'leaving', car: null, freesOn: '2041-01-01' }, now)).toMatch(/2041$/)
  })

  it('deleting the account: what goes, and what happens in the cars', () => {
    const f = parseLicenseFates({ licenses: true, family: 1, stays: 1, ends: 1, withdrawn: 1, deleted: 2 })
    expect(deletedLicenseLines(f)).toEqual(['Licencias libres: 2', 'Licencias que se están liberando: 1', 'Licencias suspendidas en un auto: 1'])
    expect(carLicenseLines(f)).toEqual([
      'La licencia del auto pasa a quien administra la familia, y el auto sigue igual.',
      'La licencia queda en el auto, para la próxima cuenta que lo conecte. Si nadie lo conecta, las apps de la comunidad dejan de funcionar cuando se termina su último código. Lo de fábrica sigue igual.',
      'En el auto con la licencia suspendida, las apps de la comunidad dejan de funcionar cuando se termina su último código. Lo de fábrica sigue igual.',
    ])
    for (const none of [parseLicenseFates({ licenses: false }), parseLicenseFates(null), parseLicenseFates({ licenses: true })]) {
      expect([deletedLicenseLines(none), carLicenseLines(none)]).toEqual([[], []])
    }
  })
})
