// specs/installer-activation.md test plan: Moderación › Instalador. The list with its cars, adding by e-mail, the limits, suspend /
// restore and remove a car (each asks first), the issued codes and their filters, and the section before migration 0096.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  fetchActivationAccounts: vi.fn(),
  fetchActivationIssues: vi.fn(),
  addActivationAccount: vi.fn(),
  setActivationLimits: vi.fn(),
  setActivationRevoked: vi.fn(),
  removeActivationCar: vi.fn(),
  confirmDialog: vi.fn(),
}))

vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))
vi.mock('../lib/installerActivation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerActivation')>()),
  fetchActivationAccounts: mocks.fetchActivationAccounts,
  fetchActivationIssues: mocks.fetchActivationIssues,
  addActivationAccount: mocks.addActivationAccount,
  setActivationLimits: mocks.setActivationLimits,
  setActivationRevoked: mocks.setActivationRevoked,
  removeActivationCar: mocks.removeActivationCar,
}))

import InstallerActivationAdmin from './InstallerActivationAdmin'

const HASH = '0e2b29c59811810e9611'
const account = (o: Record<string, unknown> = {}) => ({
  userId: 'u1',
  email: 'tester@example.com',
  displayName: 'Tester',
  accountTag: 2712847316,
  maxCars: 2,
  validityDays: 14,
  dailyLimit: 10,
  revokedAt: null,
  createdAt: '2026-12-05T10:00:00Z',
  note: 'conocido del grupo',
  requests24h: 3,
  cars: [{ carHash: HASH, firstIssuedAt: '2026-12-05T10:00:00Z', lastIssuedAt: '2026-12-05T11:00:00Z', issueCount: 2, shared: false, status: 'not_seen', lastSeenAt: null, otherAccount: false }],
  ...o,
})
const issue = {
  id: 9,
  userId: 'u1',
  email: 'tester@example.com',
  accountTag: 2712847316,
  carHash: HASH,
  keyId: 1,
  codeRef: 'bdd4a871',
  issued: '2026-12-05',
  expires: '2026-12-19',
  active: true,
  createdAt: '2026-12-05T11:00:00Z',
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.fetchActivationAccounts.mockResolvedValue({ rows: [account()], error: null, missing: false })
  mocks.fetchActivationIssues.mockResolvedValue({ rows: [issue], error: null })
  mocks.addActivationAccount.mockResolvedValue(null)
  mocks.setActivationLimits.mockResolvedValue(null)
  mocks.setActivationRevoked.mockResolvedValue(null)
  mocks.removeActivationCar.mockResolvedValue(null)
  mocks.confirmDialog.mockResolvedValue(true)
})

describe('InstallerActivationAdmin', () => {
  it('says the migration is missing before 0096 is applied', async () => {
    mocks.fetchActivationAccounts.mockResolvedValue({ rows: [], error: null, missing: true })
    render(<InstallerActivationAdmin />)
    expect(await screen.findByText(/falta aplicar la migración 0096/)).toBeTruthy()
    expect(screen.queryByLabelText('Correo de la cuenta')).toBeNull()
  })

  it('lists the accounts with their tag, cars and limits, and the issued codes', async () => {
    render(<InstallerActivationAdmin />)
    const accounts = await screen.findByRole('list', { name: 'Cuentas habilitadas' })
    expect(within(accounts).getByText(/tester@example\.com/)).toBeTruthy()
    expect(screen.getByText(/Etiqueta 2712847316 · autos 1 de 2 · códigos duran 14 días · pedidos en 24 h: 3 de 10/)).toBeTruthy()
    expect(screen.getByText(/conocido del grupo/)).toBeTruthy()
    expect(within(accounts).getByText('0e2b29c5').getAttribute('title')).toBe(HASH)
    const issues = await screen.findByRole('list', { name: 'Códigos emitidos' })
    expect(within(issues).getByText(/bdd4a871/)).toBeTruthy()
    expect(within(issues).getByText('Vigente')).toBeTruthy()
    expect(within(issues).getByText(/emitido 5 de diciembre, vence 19 de diciembre/)).toBeTruthy()
  })

  it('says there are no accounts yet', async () => {
    mocks.fetchActivationAccounts.mockResolvedValue({ rows: [], error: null, missing: false })
    render(<InstallerActivationAdmin />)
    expect(await screen.findByText('Todavía no hay cuentas en la lista.')).toBeTruthy()
  })

  it('adds an account by e-mail with a note, then reloads; a refusal is shown', async () => {
    render(<InstallerActivationAdmin />)
    fireEvent.change(await screen.findByLabelText('Correo de la cuenta'), { target: { value: ' nueva@example.com ' } })
    fireEvent.change(screen.getByLabelText('Nota (solo la ves vos)'), { target: { value: 'tester 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a la lista' }))
    await waitFor(() => expect(mocks.addActivationAccount).toHaveBeenCalledWith('nueva@example.com', 'tester 2'))
    await waitFor(() => expect(mocks.fetchActivationAccounts).toHaveBeenCalledTimes(2))

    mocks.addActivationAccount.mockResolvedValue('esa cuenta ya está en la lista')
    fireEvent.change(screen.getByLabelText('Correo de la cuenta'), { target: { value: 'otra@example.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a la lista' }))
    expect((await screen.findByRole('alert')).textContent).toContain('esa cuenta ya está en la lista')
  })

  it('asks for an e-mail before calling the server', async () => {
    render(<InstallerActivationAdmin />)
    await screen.findByLabelText('Correo de la cuenta')
    fireEvent.click(screen.getByRole('button', { name: 'Agregar a la lista' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Escribí el correo de la cuenta.')
    expect(mocks.addActivationAccount).not.toHaveBeenCalled()
  })

  it('saves the limits of an account, and refuses values out of range without calling the server', async () => {
    render(<InstallerActivationAdmin />)
    const max = await screen.findByLabelText('Máximo de autos')
    fireEvent.change(max, { target: { value: '3' } })
    fireEvent.change(screen.getByLabelText('Días de validez'), { target: { value: '30' } })
    fireEvent.change(screen.getByLabelText('Pedidos por día'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar límites' }))
    await waitFor(() => expect(mocks.setActivationLimits).toHaveBeenCalledWith('u1', { maxCars: 3, validityDays: 30, dailyLimit: 5 }))

    mocks.setActivationLimits.mockClear()
    fireEvent.change(screen.getByLabelText('Días de validez'), { target: { value: '61' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar límites' }))
    expect((await screen.findByRole('alert')).textContent).toContain('La validez va de 1 a 60 días.')
    expect(mocks.setActivationLimits).not.toHaveBeenCalled()
  })

  it('suspends after asking, and does nothing when the question is declined', async () => {
    mocks.confirmDialog.mockResolvedValueOnce(false)
    render(<InstallerActivationAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalled())
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(/Los que ya tiene siguen funcionando hasta que venzan/)
    expect(mocks.setActivationRevoked).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(mocks.setActivationRevoked).toHaveBeenCalledWith('u1', true))
  })

  it('restores a suspended account', async () => {
    mocks.fetchActivationAccounts.mockResolvedValue({ rows: [account({ revokedAt: '2026-12-06T10:00:00Z' })], error: null, missing: false })
    render(<InstallerActivationAdmin />)
    expect(await screen.findByText('Suspendida')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Restablecer' }))
    await waitFor(() => expect(mocks.setActivationRevoked).toHaveBeenCalledWith('u1', false))
  })

  it('removes a car after asking, and marks a car that is also in another account', async () => {
    mocks.fetchActivationAccounts.mockResolvedValue({
      rows: [account({ cars: [{ carHash: HASH, firstIssuedAt: '', lastIssuedAt: '', issueCount: 1, shared: true }] })],
      error: null,
      missing: false,
    })
    render(<InstallerActivationAdmin />)
    expect(await screen.findByText('También en otra cuenta')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Quitar el auto 0e2b29c5 de tester@example\.com/ }))
    await waitFor(() => expect(mocks.removeActivationCar).toHaveBeenCalledWith('u1', HASH))
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(/siguen funcionando hasta que venzan/)
  })

  it('searches the issued codes by reference, tag, car and account', async () => {
    render(<InstallerActivationAdmin />)
    fireEvent.change(await screen.findByLabelText('Referencia (8 letras)'), { target: { value: ' BDD4A871 ' } })
    fireEvent.change(screen.getByLabelText('Etiqueta'), { target: { value: '2712847316' } })
    fireEvent.change(screen.getByLabelText('Auto (inicio)'), { target: { value: '0e2b' } })
    fireEvent.change(screen.getByLabelText('Cuenta'), { target: { value: 'u1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    await waitFor(() =>
      expect(mocks.fetchActivationIssues).toHaveBeenLastCalledWith({ user: 'u1', codeRef: 'BDD4A871', carHash: '0e2b', accountTag: 2712847316 })
    )
  })

  it('says when no code matches, and refuses a tag that is not a number', async () => {
    render(<InstallerActivationAdmin />)
    fireEvent.change(await screen.findByLabelText('Etiqueta'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect((await screen.findByRole('alert')).textContent).toContain('La etiqueta es un número.')
    mocks.fetchActivationIssues.mockResolvedValue({ rows: [], error: null })
    fireEvent.change(screen.getByLabelText('Etiqueta'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))
    expect(await screen.findByText('No hay códigos emitidos con esos filtros.')).toBeTruthy()
  })
})

// The car's own report of its request code (migration 0097, issue #159): the status of each car in the account's set.
describe('InstallerActivationAdmin: the status of each car', () => {
  const car = (o: Record<string, unknown>) => ({ carHash: HASH, firstIssuedAt: '2026-12-05T10:00:00Z', lastIssuedAt: '2026-12-05T11:00:00Z', issueCount: 1, shared: false, status: 'not_seen', lastSeenAt: null, otherAccount: false, ...o })
  const show = async (c: Record<string, unknown>) => {
    mocks.fetchActivationAccounts.mockResolvedValue({ rows: [account({ cars: [car(c)] })], error: null, missing: false })
    render(<InstallerActivationAdmin />)
    return within(await screen.findByRole('list', { name: 'Cuentas habilitadas' }))
  }
  const ago = (ms: number) => new Date(Date.now() - ms).toISOString()

  it('a car that is linked to its account says so, with when it was seen', async () => {
    const list = await show({ status: 'linked', lastSeenAt: ago(10 * 60_000) })
    expect(list.getByText(/^Vinculado \(visto hace 10 min\)$/)).toBeTruthy()
  })

  it('a car that is not seen says so', async () => {
    const list = await show({ status: 'not_seen' })
    expect(list.getByText('Sin ver')).toBeTruthy()
  })

  it('a car seen only under another account is flagged, never blocked (no extra button, the same ones as before)', async () => {
    const list = await show({ status: 'other_account', otherAccount: true, lastSeenAt: ago(3 * 3_600_000) })
    expect(list.getByText(/^Visto en otra cuenta \(visto hace 3 h\)$/)).toBeTruthy()
    expect(list.getAllByRole('button').map((b) => b.textContent)).toContain('Quitar')
  })

  it('a car linked here and also seen under another account keeps both facts', async () => {
    const list = await show({ status: 'linked', otherAccount: true, lastSeenAt: ago(60_000) })
    expect(list.getByText(/^Vinculado \(visto hace 1 min\) · también visto en otra cuenta$/)).toBeTruthy()
  })
})
