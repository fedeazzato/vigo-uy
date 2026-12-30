// specs/installer-activation.md test plan: the page «Activar el instalador». A plain notice for an account that is not on the list,
// the request code checked before it is sent, the install code with its expiry and a Copiar button, and every server error in words.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { ERROR_MESSAGE } from '../../supabase/functions/_shared/installerActivation'
import vectors from '../../supabase/functions/_shared/fixtures/activationVectors.json'

interface Auth {
  user: { id: string; email: string } | null
  status: string
}
const mocks = vi.hoisted(() => ({
  fetchMyActivation: vi.fn(),
  requestInstallCode: vi.fn(),
  requestLinkedInstallCode: vi.fn(),
  recordLinkConsent: vi.fn(),
  signOutHere: vi.fn(),
}))
const session = vi.hoisted((): { auth: Auth } => ({ auth: { user: null, status: 'signedOut' } }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ ...session.auth, signOutHere: mocks.signOutHere }) }))
vi.mock('../lib/installerActivation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerActivation')>()),
  fetchMyActivation: mocks.fetchMyActivation,
  requestInstallCode: mocks.requestInstallCode,
  requestLinkedInstallCode: mocks.requestLinkedInstallCode,
  recordLinkConsent: mocks.recordLinkConsent,
}))

import ActivateInstallerPage from './ActivateInstallerPage'
import RequireAuth from '../components/RequireAuth'
import LoginPage from './LoginPage'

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
  mocks.requestLinkedInstallCode.mockReset()
  mocks.recordLinkConsent.mockReset()
  mocks.signOutHere.mockReset()
  session.auth = { user: { id: 'u1', email: 'persona@example.com' }, status: 'signedIn' }
  sessionStorage.clear()
  mocks.fetchMyActivation.mockResolvedValue(ALLOWED)
  mocks.recordLinkConsent.mockResolvedValue({ kind: 'on', until: null })
})

describe('ActivateInstallerPage', () => {
  it('has the title, a way back and the cars the account may still add', async () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Activar el instalador' })).toBeTruthy()
    expect(screen.getByRole('link', { name: /Preparar mi Vigo/ }).getAttribute('href')).toBe('/mi-vigo/preparar')
    expect(await screen.findByText('Autos habilitados: 1 de 2. Podés sumar 1 auto más.')).toBeTruthy()
    expect(input()).toBeTruthy()
  })

  it('says when a car the family released stops counting (specs/selling-a-car.md R2)', async () => {
    mocks.fetchMyActivation.mockResolvedValue({
      ...ALLOWED,
      cars: [{ status: 'not_seen', lastSeenAt: null, lastIssuedAt: '2026-12-01T10:00:00Z', freesAt: '2027-01-17T15:00:00Z' }],
    })
    renderPage()
    expect(await screen.findByText('Liberaste un auto: todavía cuenta. Se libera el 17 de enero.')).toBeTruthy()
  })

  it('says nothing about a release when no car waits', async () => {
    mocks.fetchMyActivation.mockResolvedValue({ ...ALLOWED, cars: [{ status: 'linked', lastSeenAt: null, lastIssuedAt: 'x', freesAt: null }] })
    renderPage()
    await screen.findByText(/Autos habilitados/)
    expect(screen.queryByText(/Se libera el/)).toBeNull()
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

// The car's own report of its request code (migration 0097, issue #159): the linked car and the one-click re-issue.
describe('ActivateInstallerPage: the linked car', () => {
  const seen = () => new Date(Date.now() - 5 * 60_000).toISOString()
  const withLinked = (known: boolean) => ({ ...ALLOWED, cars: [], linkedCar: { known, lastSeenAt: seen() } })
  const linkedButton = (name: RegExp | string) => screen.getByRole<HTMLButtonElement>('button', { name })

  it('says the car is activated and linked, and when it was seen', async () => {
    mocks.fetchMyActivation.mockResolvedValue(withLinked(true))
    renderPage()
    expect(await screen.findByText(/Tu auto está activado y vinculado\. Lo vimos hace 5 min\./)).toBeTruthy()
    expect(linkedButton('Pedir un código nuevo para mi auto vinculado')).toBeTruthy()
    // whoever reinstalled goes to the request code: the one-click code records no consent
    expect(screen.getByText('Si reinstalaste, pegá abajo el código de pedido: así también se conecta la pantalla.')).toBeTruthy()
  })

  it('a linked car that was never activated says that, and the button asks for its first code', async () => {
    mocks.fetchMyActivation.mockResolvedValue(withLinked(false))
    renderPage()
    expect(await screen.findByText(/Tu auto está vinculado a tu cuenta, pero todavía no lo activaste\./)).toBeTruthy()
    expect(linkedButton('Pedir el código para mi auto vinculado')).toBeTruthy()
    expect(screen.queryByText(/activado y vinculado/)).toBeNull()
  })

  it('one click asks for the code with nothing pasted, and shows it like any other', async () => {
    mocks.fetchMyActivation.mockResolvedValue(withLinked(true))
    mocks.requestLinkedInstallCode.mockResolvedValue(ISSUED)
    renderPage()
    await screen.findByText(/activado y vinculado/)
    fireEvent.click(linkedButton('Pedir un código nuevo para mi auto vinculado'))
    expect(await screen.findByText(/hasta el 19 de diciembre\. Pegalo en el instalador\./)).toBeTruthy()
    expect(screen.getByLabelText('Código de instalación').textContent).toBe(CODE)
    expect(mocks.requestLinkedInstallCode).toHaveBeenCalledTimes(1)
    expect(mocks.requestInstallCode).not.toHaveBeenCalled()
    expect((input() as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('button', { name: 'Copiar' })).toBeTruthy()
  })

  it('shows why when there is no linked car yet, and no code', async () => {
    mocks.fetchMyActivation.mockResolvedValue(withLinked(true))
    const message = 'Todavía no vemos el código de tu auto. Prendé el auto con internet y probá de nuevo en unos minutos, o pegá el código de pedido del instalador.'
    mocks.requestLinkedInstallCode.mockResolvedValue({ ok: false, error: 'no_linked_car', message })
    renderPage()
    await screen.findByText(/activado y vinculado/)
    fireEvent.click(linkedButton('Pedir un código nuevo para mi auto vinculado'))
    expect((await screen.findByRole('alert')).textContent).toContain('código de pedido del instalador')
    expect(screen.queryByLabelText('Código de instalación')).toBeNull()
  })

  it('shows a refusal (the limits are the same as a pasted code) and keeps the button for another try', async () => {
    mocks.fetchMyActivation.mockResolvedValue(withLinked(true))
    mocks.requestLinkedInstallCode.mockResolvedValue({ ok: false, error: 'rate_limited', message: 'Pediste muchos códigos hoy. Probá de nuevo mañana.' })
    renderPage()
    await screen.findByText(/activado y vinculado/)
    fireEvent.click(linkedButton('Pedir un código nuevo para mi auto vinculado'))
    expect((await screen.findByRole('alert')).textContent).toContain('Pediste muchos códigos hoy')
    expect(linkedButton('Pedir un código nuevo para mi auto vinculado').disabled).toBe(false)
  })

  it('no linked car, no card (before the migration or with no screen linked); the paste form is always there', async () => {
    for (const mine of [ALLOWED, { ...ALLOWED, cars: [], linkedCar: null }]) {
      mocks.fetchMyActivation.mockResolvedValue(mine)
      const { unmount } = renderPage()
      expect(await screen.findByLabelText('Código de pedido')).toBeTruthy()
      expect(screen.queryByText('Tu auto vinculado')).toBeNull()
      expect(screen.queryByRole('button', { name: /mi auto vinculado/ })).toBeNull()
      unmount()
    }
  })

  it('an account that is not on the list, or is suspended, gets no button', async () => {
    mocks.fetchMyActivation.mockResolvedValue({ allowed: false })
    const first = renderPage()
    await screen.findByText(/todavía no está habilitada/)
    expect(screen.queryByRole('button', { name: /mi auto vinculado/ })).toBeNull()
    first.unmount()
    mocks.fetchMyActivation.mockResolvedValue({ ...withLinked(true), revoked: true })
    renderPage()
    await screen.findByText(/suspendido/)
    expect(screen.queryByRole('button', { name: /mi auto vinculado/ })).toBeNull()
  })

  // 0103 (issue #202): «Conectar la pantalla de este auto a mi Vigo en WikiVigo»
  const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: /Conectar la pantalla de este auto a mi Vigo en WikiVigo/ })

  it('offers to connect the screen, ticked by default, and records the consent for the same request code after the code', async () => {
    mocks.requestInstallCode.mockResolvedValue(ISSUED)
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    expect(box().checked).toBe(true)
    ask()
    expect(await screen.findByText(/La pantalla del auto se va a conectar sola a tu Vigo la primera vez que tenga internet./)).toBeTruthy()
    expect(mocks.recordLinkConsent).toHaveBeenCalledWith(REQUEST, true)
    expect(screen.getByText(/«Pantalla y mejoras», donde la podés desconectar/)).toBeTruthy()
  })

  it('says that the code does both, and that it replaces the earlier screen after a reinstall (0152)', async () => {
    renderPage()
    await screen.findByLabelText('Código de pedido')
    expect(box().labels?.[0]?.textContent).toContain(
      'Este código activa el auto y también conecta su pantalla, sola, la primera vez que tenga internet. Si reinstalaste, reemplaza a la pantalla anterior de este auto. Vale una sola vez, durante 48 horas.'
    )
  })

  it('unticked: withdraws an earlier consent for that car and says nothing about the screen', async () => {
    mocks.requestInstallCode.mockResolvedValue(ISSUED)
    mocks.recordLinkConsent.mockResolvedValue({ kind: 'error' })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    fireEvent.click(box())
    expect(box().checked).toBe(false)
    ask()
    expect(await screen.findByLabelText('Código de instalación')).toBeTruthy()
    expect(mocks.recordLinkConsent).toHaveBeenCalledWith(REQUEST, false)
    expect(screen.queryByText(/pantalla/i, { selector: 'p' })).toBeNull()
  })

  it('records no consent when the code was refused', async () => {
    mocks.requestInstallCode.mockResolvedValue({ ok: false, error: 'server', message: 'No pudimos generar el código. Probá más tarde.' })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    await screen.findByRole('alert')
    expect(mocks.recordLinkConsent).not.toHaveBeenCalled()
  })

  it.each([
    ['no_vehicle', /todavía no creaste tu Vigo ni te uniste a una familia en WikiVigo/],
    ['view_only', /solo tenés permiso para ver/],
    ['error', /No pudimos guardar el permiso para conectar la pantalla/],
  ])('says why the screen will not connect by itself (%s), and still shows the install code', async (kind, text) => {
    mocks.requestInstallCode.mockResolvedValue(ISSUED)
    mocks.recordLinkConsent.mockResolvedValue({ kind })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByLabelText('Código de instalación').textContent).toBe(CODE)
  })
})

// specs/licenses.md, "Installation codes" (issue #269): the account is named before a code is asked for, only when the server uses licenses.
describe('ActivateInstallerPage: licenses', () => {
  const LICENSES = { ...ALLOWED, licenses: true, validityDays: 30, cars: [], linkedCar: null }
  const change = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Usar otra cuenta' })
  const accountLine = (text: string) => (_: string, el: Element | null) => el?.tagName === 'P' && el.textContent === text

  it('names the account that will hold the license, above the form', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    renderPage()
    const line = await screen.findByText(accountLine('Vas a usar una licencia de persona@example.com.'))
    expect(line.compareDocumentPosition(input()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('La cuenta tiene que ser la del dueño del auto.')).toBeTruthy()
    expect(change()).toBeTruthy()
    expect(screen.getByText('Licencias en uso: 1 de 2. Te queda 1 libre.')).toBeTruthy()
  })

  it('promises nothing while the server does not use licenses, or cannot say (the backend of before, or offline)', async () => {
    for (const mine of [ALLOWED, { ...ALLOWED, cars: [], linkedCar: { known: true, lastSeenAt: null } }, { allowed: false }, null]) {
      mocks.fetchMyActivation.mockResolvedValue(mine)
      const { container, unmount } = renderPage()
      await screen.findByText(mine && !mine.allowed ? /todavía no está habilitada/ : /Pegá el código de pedido/)
      expect(container.textContent).not.toMatch(/licencia/i)
      expect(container.textContent).not.toContain('persona@example.com')
      expect(screen.queryByRole('button', { name: 'Usar otra cuenta' })).toBeNull()
      unmount()
    }
  })

  it.each([
    ['not on the list', { allowed: false, licenses: true }],
    ['suspended', { ...LICENSES, revoked: true }],
    ['without a license', { ...LICENSES, maxCars: 0, carsUsed: 0 }],
  ])('an account %s is named, with the way to change it, and promised nothing', async (_, mine) => {
    mocks.fetchMyActivation.mockResolvedValue(mine)
    renderPage()
    expect(await screen.findByText(accountLine('Entraste como persona@example.com.'))).toBeTruthy()
    expect(screen.queryByText(/Vas a usar una licencia/)).toBeNull()
    expect(change()).toBeTruthy()
  })

  it('an account that is not on the list may ask for a car that already has a license, and is told so', async () => {
    mocks.fetchMyActivation.mockResolvedValue({ allowed: false, licenses: true })
    mocks.requestInstallCode.mockResolvedValue({ ...ISSUED, expires: '2027-01-04', days: 30, license: true })
    renderPage()
    expect(await screen.findByText(/no está habilitada para pedir licencias nuevas. Si el auto ya tiene una licencia, podés pedir el código igual/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect(await screen.findByText(/hasta el 4 de enero/)).toBeTruthy()
  })

  it('a code of a license: its date, the same license for the same car, the licenses in use', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.requestInstallCode.mockResolvedValue({ ...ISSUED, expires: '2027-01-04', days: 30, license: true })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect(await screen.findByText(/hasta el 4 de enero\. Pegalo en el instalador\./)).toBeTruthy()
    expect(screen.getByText(/usa la misma licencia, no una más/)).toBeTruthy()
    expect(screen.getByText(/Licencias en uso: 2 de 2/)).toBeTruthy()
    expect(screen.queryByText(/Autos habilitados/)).toBeNull()
  })

  it('a last code says the year', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.requestInstallCode.mockResolvedValue({ ...ISSUED, expires: '2040-12-31', days: 5140, license: true })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect(await screen.findByText(/hasta el 31 de diciembre de 2040\. Pegalo/)).toBeTruthy()
    expect(screen.getByText(/Vence el 31 de diciembre de 2040\./)).toBeTruthy()
  })

  it.each(['no_license', 'waiting', 'held'] as const)('shows the refusal %s in words, and the account to change', async (error) => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.requestInstallCode.mockResolvedValue({ ok: false, error, message: ERROR_MESSAGE[error] })
    renderPage()
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    expect((await screen.findByRole('alert')).textContent).toBe(ERROR_MESSAGE[error])
    expect(change().disabled).toBe(false)
  })

  it('the linked car: the same license, or a free one when it has none', async () => {
    for (const [known, text] of [[true, /Usa la misma licencia, no una más\./], [false, /Necesita una licencia libre de tu cuenta\./]] as const) {
      mocks.fetchMyActivation.mockResolvedValue({ ...LICENSES, linkedCar: { known, lastSeenAt: null } })
      const { unmount } = renderPage()
      expect(await screen.findByText(text)).toBeTruthy()
      unmount()
    }
  })

  it('«Usar otra cuenta» asks for the login and returns to the same activation, with the other account and the code pasted before', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.signOutHere.mockImplementation(() => {
      session.auth = { user: null, status: 'signedOut' }
      return Promise.resolve({ error: null })
    })
    const app = () => (
      <MemoryRouter initialEntries={['/mi-vigo/activar-instalador']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route path="/mi-vigo/activar-instalador" element={<ActivateInstallerPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    )
    const { rerender } = render(app())
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    fireEvent.click(change())
    await waitFor(() => expect(mocks.signOutHere).toHaveBeenCalledTimes(1))
    rerender(app()) // the session's change reaches the pages
    expect(await screen.findByRole('heading', { level: 1, name: 'Iniciar sesión' })).toBeTruthy()
    expect(screen.queryByText(/persona@example\.com/)).toBeNull()
    session.auth = { user: { id: 'u2', email: 'duenia@example.com' }, status: 'signedIn' }
    rerender(app())
    expect(await screen.findByText(accountLine('Vas a usar una licencia de duenia@example.com.'))).toBeTruthy()
    expect((input() as HTMLInputElement).value).toBe(REQUEST)
    expect(sessionStorage.length).toBe(0) // read once
    expect(mocks.requestInstallCode).not.toHaveBeenCalled()
  })

  it('stays, and says so, when the session cannot be closed', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.signOutHere.mockResolvedValue({ error: new Error('offline') })
    renderPage()
    await screen.findByLabelText('Código de pedido')
    fireEvent.click(change())
    expect((await screen.findByRole('alert')).textContent).toBe('No pudimos cerrar la sesión. Revisá tu conexión y probá de nuevo.')
    expect(change().disabled).toBe(false)
    expect(sessionStorage.length).toBe(0)
  })

  it('another account in the same browser starts clean: no code of the one before', async () => {
    mocks.fetchMyActivation.mockResolvedValue(LICENSES)
    mocks.requestInstallCode.mockResolvedValue({ ...ISSUED, license: true })
    const page = () => <MemoryRouter><ActivateInstallerPage /></MemoryRouter>
    const { rerender } = render(page())
    fireEvent.change(await screen.findByLabelText('Código de pedido'), { target: { value: REQUEST } })
    ask()
    await screen.findByLabelText('Código de instalación')
    session.auth = { user: { id: 'u2', email: 'duenia@example.com' }, status: 'signedIn' }
    rerender(page())
    expect(await screen.findByText(accountLine('Vas a usar una licencia de duenia@example.com.'))).toBeTruthy()
    expect(screen.queryByLabelText('Código de instalación')).toBeNull()
  })
})
