// specs/installer-reports.md test plan: «Permitir» (the code from the link, the warning sentence, success and failure), the connected
// installers and «Desconectar», the reports' list, «Ver registros», delete asks twice, moderators see whose report it is (owners do not),
// search by code, `?codigo=`, and the empty state when the feature is absent.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import type { InstallerReportRow } from '../lib/installerReports'

const mocks = vi.hoisted(() => ({
  claimInstallerSignIn: vi.fn(),
  deleteInstallerReport: vi.fn(),
  disconnectInstaller: vi.fn(),
  fetchConnectedInstallers: vi.fn(),
  fetchInstallerReport: vi.fn(),
  fetchInstallerReports: vi.fn(),
  fetchOwnerNames: vi.fn(),
}))

vi.mock('../lib/installerReports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/installerReports')>()),
  ...mocks,
}))

const auth = vi.hoisted(() => {
  const current: { profile: { is_moderator: boolean } } = { profile: { is_moderator: false } }
  return { current }
})
vi.mock('../context/AuthContext', () => ({ useAuth: () => auth.current }))

import InstallerReportsPage from './InstallerReportsPage'

const ROW: InstallerReportRow = {
  id: '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b',
  user_id: 'user-1',
  parts: 2,
  received: 2,
  bundle: '20261208-abcdef01',
  step: 'instalar',
  ok: false,
  windows: '10.0.26300.0',
  note: 'se trabó al instalar',
  complete: true,
  created_at: new Date(Date.UTC(2026, 11, 9, 15)).toISOString(),
}

const page = (at = '/mi-vigo/instalador') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <InstallerReportsPage />
    </MemoryRouter>
  )

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset()
  mocks.fetchConnectedInstallers.mockResolvedValue([])
  mocks.fetchInstallerReports.mockResolvedValue([])
  mocks.fetchOwnerNames.mockResolvedValue(new Map())
  auth.current = { profile: { is_moderator: false } }
})

describe('«Permitir»', () => {
  it('shows the code from the link, the warning, and sends the code', async () => {
    mocks.claimInstallerSignIn.mockResolvedValue({ ok: true })
    page('/mi-vigo/instalador?c=k7q2m9')
    const input = await screen.findByLabelText<HTMLInputElement>('Código del instalador')
    expect(input.value).toBe('K7Q2M9')
    expect(screen.getByText(/solo si el instalador de tu computadora muestra este mismo código/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Permitir' }))
    expect(await screen.findByText(/Volvé al instalador de tu computadora: sigue solo/)).toBeTruthy()
    expect(mocks.claimInstallerSignIn).toHaveBeenCalledWith('K7Q2M9')
    await waitFor(() => expect(mocks.fetchConnectedInstallers).toHaveBeenCalledTimes(2)) // the list is read again
  })

  it('says the code is not valid or expired, and keeps the form', async () => {
    mocks.claimInstallerSignIn.mockResolvedValue({ ok: false, message: 'Código no válido o vencido. Pedí otro en el instalador.' })
    page('/mi-vigo/instalador?c=K7Q2M9')
    fireEvent.click(await screen.findByRole('button', { name: 'Permitir' }))
    expect(await screen.findByText('Código no válido o vencido. Pedí otro en el instalador.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Permitir' })).toBeTruthy()
  })

  it('does not allow a code that is not complete', async () => {
    page('/mi-vigo/instalador?c=K7Q')
    expect((await screen.findByRole('button', { name: 'Permitir' })).hasAttribute('disabled')).toBe(true)
    fireEvent.change(screen.getByLabelText('Código del instalador'), { target: { value: 'k7q-2m9' } })
    expect(screen.getByRole('button', { name: 'Permitir' }).hasAttribute('disabled')).toBe(false)
  })

  it('warns about the letters the installer never shows', async () => {
    page('/mi-vigo/instalador?c=K7QIL0')
    expect(await screen.findByText(/no usa las letras I, L ni O/)).toBeTruthy()
  })

  it('is not shown without a code in the address', async () => {
    page()
    await screen.findByText(/No hay informes/)
    expect(screen.queryByRole('button', { name: 'Permitir' })).toBeNull()
  })

  it('is shown when the feature is not there at all, so the page is not a dead end', async () => {
    mocks.fetchConnectedInstallers.mockResolvedValue(null)
    mocks.fetchInstallerReports.mockResolvedValue(null)
    page()
    expect(await screen.findByRole('button', { name: 'Permitir' })).toBeTruthy()
  })
})

describe('the connected installers', () => {
  it('lists them and disconnects one', async () => {
    mocks.fetchConnectedInstallers.mockResolvedValue([{ code: 'K7Q2M9', claimedAt: '2026-12-09T12:00:00Z', expiresAt: '2027-01-08T12:00:00Z' }])
    mocks.disconnectInstaller.mockResolvedValue(true)
    page()
    expect(await screen.findByText(/Conectado el .* vence el /)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Desconectar' }))
    await waitFor(() => expect(screen.queryByText(/Conectado el /)).toBeNull())
    expect(mocks.disconnectInstaller).toHaveBeenCalledWith('K7Q2M9')
  })

  it('says when it could not disconnect', async () => {
    mocks.fetchConnectedInstallers.mockResolvedValue([{ code: 'K7Q2M9', claimedAt: '2026-12-09T12:00:00Z', expiresAt: '2027-01-08T12:00:00Z' }])
    mocks.disconnectInstaller.mockResolvedValue(false)
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Desconectar' }))
    expect(await screen.findByText('No pudimos desconectar el instalador. Probá de nuevo.')).toBeTruthy()
    expect(screen.getByText(/Conectado el /)).toBeTruthy()
  })
})

describe('the reports', () => {
  it('lists a report with its code, result, step and note', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    page()
    expect(await screen.findByText(/código 0b9d6a7e/)).toBeTruthy()
    expect(screen.getByText('Con problemas')).toBeTruthy()
    expect(screen.getByText(/Último paso: Instalar · paquete 20261208-abcdef01 · Windows 10\.0\.26300\.0/)).toBeTruthy()
    expect(screen.getByText('«se trabó al instalar»')).toBeTruthy()
  })

  it('says what a report holds and what is removed from it, with the limits', async () => {
    page()
    expect(await screen.findByText(/sin contraseñas, números de serie ni el nombre de tu usuario de Windows/)).toBeTruthy()
    expect(screen.getByText(/Se guardan 90 días y podés mandar hasta 3 por día/)).toBeTruthy()
  })

  it('an incomplete upload cannot be opened', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([{ ...ROW, complete: false, received: 1 }])
    page()
    expect(await screen.findByText('Incompleto (1 de 2 partes)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ver registros' }).hasAttribute('disabled')).toBe(true)
  })

  it('«Ver registros» loads and shows the files', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    mocks.fetchInstallerReport.mockResolvedValue({
      schema: 1,
      created_at: '',
      bundle: '',
      windows: '',
      step: 'instalar',
      ok: false,
      message: 'No se pudo instalar',
      note: '',
      parts: [{ id: 'waze', state: 'skipped', why: 'no viene en este paquete' }],
      files: [{ name: 'instalador.log', text: 'linea del registro' }],
    })
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registros' }))
    expect(await screen.findByText('linea del registro')).toBeTruthy()
    expect(screen.getByText('instalador.log')).toBeTruthy()
    expect(screen.getByText(/Resultado: No se pudo instalar/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ocultar registros' }))
    await waitFor(() => expect(screen.queryByText('linea del registro')).toBeNull())
  })

  it('a report that cannot be read says so', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    mocks.fetchInstallerReport.mockResolvedValue(null)
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registros' }))
    expect(await screen.findByText(/llegó incompleto/)).toBeTruthy()
  })

  it('a report over the size cap says so and shows nothing of it', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    mocks.fetchInstallerReport.mockResolvedValue('too_large')
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Ver registros' }))
    expect(await screen.findByText(/Informe demasiado grande/)).toBeTruthy()
    expect(screen.queryByText(/llegó incompleto/)).toBeNull()
  })

  it('delete needs a second tap', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    mocks.deleteInstallerReport.mockResolvedValue(true)
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    expect(await screen.findByText(/Tocá «Borrar» otra vez/)).toBeTruthy()
    expect(mocks.deleteInstallerReport).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    await waitFor(() => expect(mocks.deleteInstallerReport).toHaveBeenCalledWith(ROW.id))
    await waitFor(() => expect(screen.queryByText(/código 0b9d6a7e/)).toBeNull())
  })

  it('a failed delete keeps the report and says so', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    mocks.deleteInstallerReport.mockResolvedValue(false)
    page()
    fireEvent.click(await screen.findByRole('button', { name: 'Borrar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Borrar' }))
    expect(await screen.findByText('No pudimos borrar el informe. Probá de nuevo.')).toBeTruthy()
    expect(screen.getByText(/código 0b9d6a7e/)).toBeTruthy()
  })
})

describe('whose report it is', () => {
  const OTHER: InstallerReportRow = { ...ROW, id: 'ffffffff-1c2f-4e3d-8a5b-9c0d1e2f3a4b', user_id: 'user-2' }

  it('a moderator sees the account of each report and can search by name', async () => {
    auth.current = { profile: { is_moderator: true } }
    mocks.fetchInstallerReports.mockResolvedValue([ROW, OTHER])
    mocks.fetchOwnerNames.mockResolvedValue(new Map([['user-1', 'Ana']]))
    page()
    expect(await screen.findByText('Cuenta de Ana')).toBeTruthy()
    expect(screen.getByText('Cuenta user-2')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Buscar por código o nombre'), { target: { value: 'ana' } })
    expect(screen.queryByText(/código ffffffff/)).toBeNull()
    expect(screen.getByText(/código 0b9d6a7e/)).toBeTruthy()
  })

  it('an owner sees no names and nothing is looked up', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW, OTHER])
    page()
    await screen.findByText(/código 0b9d6a7e/)
    expect(screen.queryByText(/^Cuenta /)).toBeNull()
    expect(mocks.fetchOwnerNames).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Buscar por código')).toBeTruthy()
  })

  it('one report shows no search, and ?codigo= fills it', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW])
    const first = page()
    await screen.findByText(/código 0b9d6a7e/)
    expect(screen.queryByRole('searchbox')).toBeNull()
    first.unmount()
    mocks.fetchInstallerReports.mockResolvedValue([ROW, OTHER])
    page('/mi-vigo/instalador?codigo=ffffffff')
    const box = await screen.findByRole<HTMLInputElement>('searchbox')
    expect(box.value).toBe('ffffffff')
    expect(screen.queryByText(/código 0b9d6a7e/)).toBeNull()
    expect(screen.getByText(/código ffffffff/)).toBeTruthy()
  })

  it('says when nothing matches', async () => {
    mocks.fetchInstallerReports.mockResolvedValue([ROW, OTHER])
    page('/mi-vigo/instalador?codigo=zzzz')
    expect(await screen.findByText('Ningún informe coincide con «zzzz».')).toBeTruthy()
  })
})
