// specs/licenses.md "Linking and unlinking" (issue #270): the license's own page, the question of «Liberar el auto», the page of a screen that
// disconnected, and that none of them mentions a license until the server says that licenses are in use.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), fetchMyCarRole: vi.fn(), fetchCarDevices: vi.fn(), confirmDialog: vi.fn(), revokeCarDevice: vi.fn() }))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
  revokeCarDevice: mocks.revokeCarDevice,
}))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))

import CarLicensePage from './CarLicensePage'
import CarDisconnectedPage from './CarDisconnectedPage'
import SellCarReviewPage from './SellCarReviewPage'
import SellCarDonePage from './SellCarDonePage'
import CarDevicesCard from '../components/CarDevicesCard'
import { parseLicenseNotice, parseMyCarLicense } from '../lib/carLicense'

const L = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
const UNTIL = new Date(2026, 11, 28, 12).toISOString()
type Reply = { data: unknown; error: unknown }

/** What each function answers; one that is not named does not exist on the server. */
function server(replies: Record<string, unknown>) {
  mocks.rpc.mockImplementation((name: string): Promise<Reply> => Promise.resolve(name in replies ? { data: replies[name], error: null } : MISSING))
}
const calls = (name: string) => mocks.rpc.mock.calls.filter((c) => c[0] === name)

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mi-vigo/licencia" element={<CarLicensePage />} />
        <Route path="/mi-vigo/desconexion" element={<CarDisconnectedPage />} />
        <Route path="/mi-vigo/vender/antes" element={<SellCarReviewPage />} />
        <Route path="/mi-vigo/vender/listo" element={<SellCarDonePage />} />
        <Route path="/mi-vigo/pantalla" element={<CarDevicesCard />} />
      </Routes>
    </MemoryRouter>
  )
}
const PAGE = `/mi-vigo/licencia?l=${L}`
const device = (revoked: string | null) => ({
  id: 'd1', vehicle_id: 'v', name: 'Vigo', app_version: null, created_by: 'u', created_at: '2026-12-01T10:00:00Z', last_seen_at: null,
  revoked_at: revoked, revoked_by: null,
})
const RELEASED = { ok: true, screens: 1, data_deleted: false }

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.fetchMyCarRole.mockResolvedValue('owner')
  mocks.fetchCarDevices.mockResolvedValue({ devices: [device(null)], error: null })
  mocks.confirmDialog.mockResolvedValue(true)
  mocks.revokeCarDevice.mockResolvedValue({ error: null })
})

describe('the answers of the server', () => {
  it.each([null, undefined, 'x', [], {}, { licenses: false }, { licenses: 'true', state: 'on_car' }, { ok: true }])('%j means that licenses are not in use', (raw) => {
    expect(parseMyCarLicense(raw)).toBeNull()
    expect(parseLicenseNotice(raw)).toBeNull()
  })

  it('an unknown state, or one that cannot be answered, offers nothing', () => {
    expect(parseMyCarLicense({ licenses: true, state: 'new' })).toEqual({ state: 'none', mine: false })
    expect(parseLicenseNotice({ licenses: true, state: 'claim' })).toEqual({ state: 'none', license: null, until: null })
    expect(parseLicenseNotice({ licenses: true, state: 'claim', license: L, until: 'x' })).toEqual({ state: 'claim', license: L, until: null })
  })
})

describe('«Otra cuenta se conectó a tu auto»', () => {
  const CLAIM = { licenses: true, state: 'claim', license: L, until: UNTIL }

  it('asks, with the three answers and the last day', async () => {
    server({ my_license_notice: CLAIM })
    open(PAGE)
    expect(await screen.findByRole('heading', { name: 'Otra cuenta se conectó a tu auto. ¿Lo vendiste?' })).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Sí, dejar la licencia', 'Sí, llevármela', 'No fui yo'])
    expect(screen.getByText(/Podés contestar hasta el lunes 28 de diciembre\./)).toBeTruthy()
    expect(calls('my_license_notice')[0][1]).toEqual({ p_license: L })
  })

  it.each([
    ['Sí, dejar la licencia', 'leave', /pasó a la otra cuenta/, true],
    ['Sí, llevármela', 'take', /vuelve a tu cuenta\. La podés usar/, true],
    ['No fui yo', 'not_me', /sigue en tu cuenta y en tu auto/, false],
  ])('«%s» sends %s once', async (label, answer, text, sold) => {
    server({ my_license_notice: CLAIM, answer_license_claim: { ok: true } })
    open(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: label }))
    expect(await screen.findByText(text)).toBeTruthy()
    expect(calls('answer_license_claim')).toEqual([['answer_license_claim', { p_license: L, p_answer: answer }]])
    expect(mocks.confirmDialog).toHaveBeenCalledTimes(sold ? 1 : 0)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Vender o entregar el auto' }) !== null).toBe(sold)
  })

  it('sends nothing without the confirmation', async () => {
    server({ my_license_notice: CLAIM, answer_license_claim: { ok: true } })
    mocks.confirmDialog.mockResolvedValue(false)
    open(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'Sí, dejar la licencia' }))
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalled())
    expect(calls('answer_license_claim')).toEqual([])
    expect(screen.getByRole('button', { name: 'No fui yo' })).toBeTruthy()
  })

  it('a question closed meanwhile says so and shows what is left', async () => {
    let notice: unknown = CLAIM
    mocks.rpc.mockImplementation((name: string) => {
      if (name === 'my_license_notice') return Promise.resolve({ data: notice, error: null })
      notice = { licenses: true, state: 'returned', license: L }
      return Promise.resolve({ data: { ok: false, error: 'no_claim' }, error: null })
    })
    open(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'No fui yo' }))
    expect(await screen.findByText('Esta pregunta ya está cerrada.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Dejarla en el auto' })).toBeTruthy()
  })
})

describe('the license came back', () => {
  it.each([PAGE, '/mi-vigo/desconexion?pantalla=d1'])('may be left on the car (%s)', async (path) => {
    mocks.fetchCarDevices.mockResolvedValue({ devices: [device('2026-12-14T10:00:00Z')], error: null })
    server({ my_license_notice: { licenses: true, state: 'returned', license: L }, leave_license_on_car: { ok: true } })
    open(path)
    expect(await screen.findByText('La licencia volvió a tu cuenta.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dejarla en el auto' }))
    expect(await screen.findByText(/quedó en el auto, para la próxima cuenta/)).toBeTruthy()
    expect(calls('leave_license_on_car')).toEqual([['leave_license_on_car', { p_license: L }]])
  })

  it('on another car by now: the refusal in words', async () => {
    server({ my_license_notice: { licenses: true, state: 'returned', license: L }, leave_license_on_car: { ok: false, error: 'in_use' } })
    open(PAGE)
    fireEvent.click(await screen.findByRole('button', { name: 'Dejarla en el auto' }))
    expect(await screen.findByText('Esta licencia ya está en otro auto.')).toBeTruthy()
  })

  it.each([
    ['elsewhere', 'Esta licencia ya está en otro auto.'],
    ['left', 'Esta licencia quedó en el auto. Ya no está en tu cuenta.'],
    ['in_use', 'No hay nada para contestar: la licencia sigue en uso en tu auto.'],
    ['none', 'Este aviso ya no está vigente. No tenés que hacer nada.'],
  ])('state %s only says so', async (state, text) => {
    server({ my_license_notice: { licenses: true, state, license: L } })
    open(PAGE)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('«Liberar el auto»', () => {
  const release = async () => {
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Liberar el auto' })
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
  }

  it.each([
    ['take', /Me llevo la licencia/, 'taken', / La licencia vuelve a tu cuenta\./, /La licencia vuelve a tu cuenta\. La podés usar/],
    ['leave', /La dejo en el auto/, 'left', / La licencia queda en el auto para la próxima cuenta/, /La licencia quedó en el auto/],
  ])('asks about the license and sends %s', async (choice, label, answer, asked, done) => {
    server({ my_car_license: { licenses: true, state: 'on_car', mine: true }, release_my_car_with_license: { ...RELEASED, license: answer } })
    open('/mi-vigo/vender/antes')
    expect(await screen.findByRole('group', { name: '¿Qué hacemos con la licencia?' })).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: /Me llevo la licencia/ }).checked).toBe(true)
    expect(screen.queryByText('Instalador')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: label }))
    await release()
    expect(await screen.findByText(done)).toBeTruthy()
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(asked)
    expect(calls('release_my_car_with_license')).toEqual([['release_my_car_with_license', { p_delete_data: false, p_license: choice }]])
    expect(calls('release_my_car')).toEqual([])
  })

  it('the license of somebody else of the family goes back to them', async () => {
    server({ my_car_license: { licenses: true, state: 'on_car', mine: false }, release_my_car_with_license: { ...RELEASED, license: 'taken' } })
    open('/mi-vigo/vender/antes')
    expect(await screen.findByRole('radio', { name: /La licencia vuelve a su dueño/ })).toBeTruthy()
    expect(screen.queryByText(/tuya|Me llevo/)).toBeNull()
    await release()
    expect(await screen.findByText(/La licencia vuelve a la cuenta de su dueño, y ya le avisamos/)).toBeTruthy()
  })

  it.each([
    ['elsewhere', 'Esta licencia ya está en otro auto.'],
    ['suspended', /está suspendida: vuelve a tu cuenta/],
    ['none', null],
  ])('state %s asks nothing and releases as always', async (state, text) => {
    server({ my_car_license: { licenses: true, state }, release_my_car: RELEASED })
    open('/mi-vigo/vender/antes')
    if (text) expect(await screen.findByText(text)).toBeTruthy()
    await release()
    expect(await screen.findByRole('heading', { name: 'El auto quedó libre' })).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
    expect(calls('release_my_car')).toEqual([['release_my_car', { p_delete_data: false }]])
  })

  it('a member who may only view is asked nothing', async () => {
    mocks.fetchMyCarRole.mockResolvedValue('view')
    server({ my_car_license: { licenses: true, state: 'on_car', mine: false } })
    open('/mi-vigo/vender/antes')
    expect(await screen.findByText(/Tu permiso en esta familia es solo ver/)).toBeTruthy()
    expect(screen.queryByRole('radio')).toBeNull()
  })
})

describe('before licenses are in use (switched off, or a server without the migration)', () => {
  const OFF = { my_car_license: { licenses: false }, my_license_notice: { licenses: false } }

  it.each([['switched off', OFF], ['without the migration', {}]])('%s: no page mentions one, and the car is released as today', async (_, off) => {
    server({ ...off, release_my_car: RELEASED })
    const review = open('/mi-vigo/vender/antes')
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Liberar el auto' })
    await waitFor(() => expect(button.disabled).toBe(false))
    expect(screen.getByText('Instalador')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/licencia/i)
    fireEvent.click(button)
    expect(await screen.findByRole('heading', { name: 'El auto quedó libre' })).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/licencia/i)
    expect(mocks.confirmDialog.mock.calls[0][0]).toBe(
      '¿Liberar el auto? La pantalla se desconecta y se borra la ubicación guardada. Tu historial queda en tu cuenta. No se puede deshacer.'
    )
    expect(calls('release_my_car')).toHaveLength(1)
    review.unmount()

    mocks.fetchCarDevices.mockResolvedValue({ devices: [device('2026-12-14T10:00:00Z')], error: null })
    const gone = open('/mi-vigo/desconexion?pantalla=d1')
    expect(await screen.findByText(/La pantalla «Vigo» se desconectó/)).toBeTruthy()
    await waitFor(() => expect(calls('my_license_notice')).toHaveLength(1))
    expect(document.body.textContent).not.toMatch(/licencia/i)
    gone.unmount()
  })

  it.each([[OFF, false], [{ my_car_license: { licenses: true, state: 'on_car', mine: true } }, true]])('disconnecting a screen says it only when they are', async (replies, on) => {
    server(replies)
    open('/mi-vigo/pantalla')
    fireEvent.click(await screen.findByRole('button', { name: 'Desconectar' }))
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalled())
    expect(/licencia/.test(String(mocks.confirmDialog.mock.calls[0][0]))).toBe(on)
  })
})
