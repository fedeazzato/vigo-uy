// specs/car-pin-confirm.md (issue #272): the page of the car's QR code. What each account is told, one answer, and what it says while the
// migration is not applied.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), signOutHere: vi.fn(), user: { id: 'u1', email: 'persona@example.com' } }))
vi.mock('../lib/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: 'signedIn', user: mocks.user, signOutHere: mocks.signOutHere }) }))

import CarPinPage from './CarPinPage'
import { parsePinRequest } from '../lib/carPin'

const CODE = '00112233445566778899aabbccddeeff'
const OPEN = { state: 'open', name: 'Vigo', model: 'E2+', color: 'Blanco', expires_in: 540 }
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }
const ok = (data: unknown) => ({ data, error: null })

function server(read: unknown, answer: unknown = ok({ ok: true })) {
  mocks.rpc.mockImplementation((name: string) => Promise.resolve(name === 'my_pin_request' ? read : answer))
}
const answers = (): unknown[] => (mocks.rpc.mock.calls as unknown[][]).filter((c) => c[0] === 'answer_pin_request').map((c) => c[1])
const open = (path = `/mi-vigo/pin?c=${CODE}`) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/mi-vigo/pin" element={<CarPinPage />} />
      </Routes>
    </MemoryRouter>
  )
const QUESTION = '¿Elegir un PIN nuevo en «Vigo»?'
const GONE = /Este pedido ya no está vigente\./

beforeEach(() => {
  mocks.rpc.mockReset()
  mocks.signOutHere.mockReset().mockResolvedValue({ error: null })
  mocks.user = { id: 'u1', email: 'persona@example.com' }
})

describe('the answer of the server', () => {
  it.each([null, undefined, 'x', [], {}, { state: 'open' }, { state: 'open', name: ' ' }, { state: 'new' }])('%j is an error', (raw) => {
    expect(parsePinRequest(raw)).toEqual({ state: 'error' })
  })
  it('keeps nothing of a car that is not the person’s', () => {
    expect(parsePinRequest({ state: 'not_yours', name: 'Vigo', model: 'E2' })).toEqual({ state: 'not_yours' })
    expect(parsePinRequest({ state: 'open', name: 'Vigo', model: null, color: null })).toEqual({ state: 'open', name: 'Vigo', facts: null })
  })
})

describe('the page of the QR', () => {
  it('names the car and offers the two answers; opening it answers nothing', async () => {
    server(ok(OPEN))
    open()
    expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy()
    expect(screen.getByText('E2+ · Blanco')).toBeTruthy()
    expect(screen.getByText('Aceptá solo si estás frente al auto.')).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Aceptar', 'No fui yo'])
    expect(mocks.rpc.mock.calls).toEqual([['my_pin_request', { p_code: CODE }]])
  })

  it.each([
    ['Aceptar', true, 'Listo. Elegí el PIN nuevo en la pantalla del auto.'],
    ['No fui yo', false, 'Listo. El auto no va a cambiar el PIN.'],
  ])('«%s» answers once', async (label, accept, text) => {
    server(ok(OPEN))
    open()
    const button = await screen.findByRole('button', { name: label })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(answers()).toEqual([{ p_code: CODE, p_accept: accept }])
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('heading', { name: QUESTION })).toBeNull()
  })

  it('an account without control is told so, and nothing about the car', async () => {
    server(ok({ state: 'not_yours' }))
    const { container } = open()
    expect(await screen.findByRole('heading', { name: 'Esta cuenta no puede confirmarlo' })).toBeTruthy()
    expect(screen.getByText('Entraste como persona@example.com.')).toBeTruthy()
    expect(container.textContent).not.toMatch(/«|E2|Aceptar|No fui yo/)
    fireEvent.click(screen.getByRole('button', { name: 'Usar otra cuenta' }))
    await waitFor(() => expect(mocks.signOutHere).toHaveBeenCalledTimes(1))
  })

  it('a session that does not close says so', async () => {
    server(ok({ state: 'not_yours' }))
    mocks.signOutHere.mockResolvedValue({ error: new Error('x') })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Usar otra cuenta' }))
    expect(await screen.findByText(/No pudimos cerrar la sesión\./)).toBeTruthy()
  })

  it('another account in the same browser is asked about anew', async () => {
    server(ok(OPEN))
    const view = open()
    await screen.findByRole('heading', { name: QUESTION })
    server(ok({ state: 'not_yours' }))
    mocks.user = { id: 'u2', email: 'otra@example.com' }
    await act(async () => view.rerender(
      <MemoryRouter initialEntries={[`/mi-vigo/pin?c=${CODE}`]}>
        <Routes>
          <Route path="/mi-vigo/pin" element={<CarPinPage />} />
        </Routes>
      </MemoryRouter>
    ))
    expect(await screen.findByText('Entraste como otra@example.com.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: QUESTION })).toBeNull()
  })

  it.each([['ended', `/mi-vigo/pin?c=${CODE}`], ['no code', '/mi-vigo/pin']])('a request that is not open: %s', async (_, path) => {
    server(ok({ state: 'gone' }))
    open(path)
    expect(await screen.findByText(GONE)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each([['gone', GONE], ['not_yours', 'Esta cuenta no puede confirmarlo']])('%s when it is answered', async (error, text) => {
    server(ok(OPEN), ok({ ok: false, error }))
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar' }))
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByText(/^Listo/)).toBeNull()
  })

  it.each([['the network', { data: null, error: { message: 'x' } }], ['an answer nobody knows', ok(null)]])('a failure of %s may be tried again', async (_, reply) => {
    server(ok(OPEN), reply)
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Aceptar' }))
    expect(await screen.findByText(/No se pudo guardar tu respuesta\./)).toBeTruthy()
    server(ok(OPEN))
    fireEvent.click(screen.getByRole('button', { name: 'Aceptar' }))
    expect(await screen.findByText(/^Listo\. Elegí/)).toBeTruthy()
  })

  it('before the migration it cannot be read, and offers to try again', async () => {
    server(MISSING)
    open()
    expect(await screen.findByText(/No pudimos leer el pedido del auto\./)).toBeTruthy()
    server(ok(OPEN))
    fireEvent.click(screen.getByRole('button', { name: 'Probar de nuevo' }))
    expect(await screen.findByRole('heading', { name: QUESTION })).toBeTruthy()
  })
})
