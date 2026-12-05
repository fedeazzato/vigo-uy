// specs/installer-activation.md test plan: the page «Activar el instalador». A plain notice for an account that is not on the list,
// the request code checked before it is sent, the install code with its expiry and a Copiar button, and every server error in words.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import vectors from '../../supabase/functions/_shared/fixtures/activationVectors.json'

const mocks = vi.hoisted(() => ({ fetchMyActivation: vi.fn(), requestInstallCode: vi.fn() }))
vi.mock('../lib/installerActivation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerActivation')>()),
  fetchMyActivation: mocks.fetchMyActivation,
  requestInstallCode: mocks.requestInstallCode,
}))

import ActivateInstallerPage from './ActivateInstallerPage'

const REQUEST = vectors.car_ids[0].request_code as string
const CODE = 'AEAA-ADRL-FHCZ-QEMB-B2LB-DINS-YPKF-COCR-I35U-76JY-IGOM-ZBEZ-6MKV-AMW5-X24L-32LM-ZMCL-UJL3-I2X7-7OUD-SWVE-TJDV-LGZT-OKNE-MMSY-F4YV-Z7SN-MNPG-3QLM-GHZU-K3GE-Y6AM-T4BJ-BDQZ'
const ALLOWED = { allowed: true, revoked: false, maxCars: 2, carsUsed: 1, validityDays: 14 }
const ISSUED = { ok: true, code: CODE, issued: '2026-12-05', expires: '2026-12-19', days: 14, carsUsed: 2, maxCars: 2 }

function renderPage() {
  return render(
    <MemoryRouter>
      <ActivateInstallerPage />
    </MemoryRouter>
  )
}
const input = () => screen.getByLabelText('Código de pedido')
const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Pedir código' }))

beforeEach(() => {
  mocks.fetchMyActivation.mockReset()
  mocks.requestInstallCode.mockReset()
  mocks.fetchMyActivation.mockResolvedValue(ALLOWED)
})

describe('ActivateInstallerPage', () => {
  it('has the title, a way back and the cars the account may still add', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Activar el instalador' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Preparar mi Vigo/ }).getAttribute('href')).toBe('/mi-vigo/preparar')
    expect(await screen.findByText('Autos habilitados: 1 de 2. Podés sumar 1 auto más.')).toBeTruthy()
    expect(input()).toBeTruthy()
  })

  it('shows a plain notice, and no form, to an account that is not on the list', async () => {
    mocks.fetchMyActivation.mockResolvedValue({ allowed: false })
    renderPage()
    expect(await screen.findByText('Tu cuenta todavía no está habilitada para el instalador. Escribinos para pedir acceso.')).toBeTruthy()
    expect(screen.queryByLabelText('Código de pedido')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pedir código' })).toBeNull()
  })

  it('says the access is suspended for a revoked account', async () => {
    mocks.fetchMyActivation.mockResolvedValue({ ...ALLOWED, revoked: true })
    renderPage()
    expect(await screen.findByText('Tu acceso al instalador está suspendido. Escribinos si creés que es un error.')).toBeTruthy()
    expect(screen.queryByLabelText('Código de pedido')).toBeNull()
  })

  it('lets the person ask when the status cannot be read (before the migration or offline): the server decides', async () => {
    mocks.fetchMyActivation.mockResolvedValue(null)
    renderPage()
    expect(await screen.findByLabelText('Código de pedido')).toBeTruthy()
  })

  it('stops a typo here, with the server wording, without spending a request', async () => {
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: 'AYVS-TRMY-CGAQ-5FQR-AH6A' } })
    ask()
    const problem = await screen.findByRole('alert')
    expect(problem.textContent).toContain('Al código de pedido le falta algo o tiene un error.')
    expect(input().getAttribute('aria-invalid')).toBe('true')
    expect(input().getAttribute('aria-describedby')).toBe(problem.id)
    expect(mocks.requestInstallCode).not.toHaveBeenCalled()
  })

  it('keeps «Pedir código» disabled while the box is empty', async () => {
    renderPage()
    await screen.findByLabelText('Código de pedido')
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pedir código' }).disabled).toBe(true)
  })

  it('shows the install code with its expiry in words, and the cars left', async () => {
    mocks.requestInstallCode.mockResolvedValue(ISSUED)
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect(await screen.findByText(/hasta el 19 de diciembre\. Pegalo en el instalador\./)).toBeTruthy()
    expect(screen.getByLabelText('Código de instalación').textContent).toBe(CODE)
    expect(mocks.requestInstallCode).toHaveBeenCalledWith(REQUEST)
    expect(screen.getByText(/Autos habilitados: 2 de 2/)).toBeTruthy()
    expect(screen.getByText(/no cuenta como un auto más/)).toBeTruthy()
    expect((input() as HTMLInputElement).value).toBe('') // the request code is cleared, the page is ready for another car
  })

  it('copies the install code and says so; when copying fails it says to copy it by hand', async () => {
    mocks.requestInstallCode.mockResolvedValue(ISSUED)
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    fireEvent.click(await screen.findByRole('button', { name: 'Copiar' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CODE))
    expect(await screen.findByText('Copiado.')).toBeTruthy()
    writeText.mockRejectedValue(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: 'Copiar' }))
    expect(await screen.findByText('No se pudo copiar. Seleccioná el código y copialo a mano.')).toBeTruthy()
  })

  it.each([
    ['not_allowed', 'Tu cuenta todavía no está habilitada para el instalador. Escribinos para pedir acceso.'],
    ['car_limit', 'Tu cuenta ya tiene el máximo de autos habilitados (2). Si necesitás otro, escribinos.'],
    ['rate_limited', 'Pediste muchos códigos hoy. Probá de nuevo mañana.'],
    ['server', 'No pudimos generar el código. Probá más tarde.'],
  ])('shows the %s message and no code', async (error, message) => {
    mocks.requestInstallCode.mockResolvedValue({ ok: false, error, message })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect((await screen.findByRole('alert')).textContent).toContain(message)
    expect(screen.queryByLabelText('Código de instalación')).toBeNull()
    expect((input() as HTMLInputElement).value).toBe(REQUEST) // what was pasted stays, to try again
  })
})
