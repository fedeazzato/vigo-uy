// specs/car-updates.md "Pedir beta": Moderación › Versiones del auto lists pending beta requests with Aprobar / Rechazar.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  fetchReleases: vi.fn(),
  fetchCarUpdates: vi.fn(),
  fetchBetaRequests: vi.fn(),
  decideBetaRequest: vi.fn(),
  publishRelease: vi.fn(),
  verifyManifestSignature: vi.fn(),
  withdrawRelease: vi.fn(),
  confirmDialog: vi.fn(),
  fetchRollbackNotices: vi.fn(),
}))

vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))

vi.mock('../lib/carReleases', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carReleases')>()),
  fetchReleases: mocks.fetchReleases,
  fetchCarUpdates: mocks.fetchCarUpdates,
  publishRelease: mocks.publishRelease,
  verifyManifestSignature: mocks.verifyManifestSignature,
  withdrawRelease: mocks.withdrawRelease,
  fetchRollbackNotices: mocks.fetchRollbackNotices,
}))
vi.mock('../lib/carBeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carBeta')>()),
  fetchBetaRequests: mocks.fetchBetaRequests,
  decideBetaRequest: mocks.decideBetaRequest,
}))

import CarReleasesAdmin from './CarReleasesAdmin'

const REQ = {
  id: 'r1',
  vehicle_id: 'v1',
  members: 'Ana, Beto',
  requested_by_name: 'Ana',
  created_at: '2026-11-25T12:00:00Z',
  linked: true,
  beta: false,
}

describe('CarReleasesAdmin beta requests', () => {
  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchRollbackNotices.mockResolvedValue([])
    mocks.fetchReleases.mockResolvedValue({ rows: [], error: null })
    mocks.fetchCarUpdates.mockResolvedValue({ rows: [], error: null })
  })

  it('no pending requests: no requests card', async () => {
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
    render(<CarReleasesAdmin />)
    await waitFor(() => expect(mocks.fetchBetaRequests).toHaveBeenCalled())
    expect(await screen.findByText('Ningún auto conectado todavía.')).toBeTruthy()
    expect(screen.queryByText(/Pedidos para probar beta/)).toBeNull()
  })

  it('lists a request; Aprobar approves it and the list reloads', async () => {
    mocks.fetchBetaRequests.mockResolvedValueOnce({ rows: [REQ], error: null })
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
    mocks.decideBetaRequest.mockResolvedValue(null)
    render(<CarReleasesAdmin />)
    expect(await screen.findByText(/Pedidos para probar beta/)).toBeTruthy()
    expect(screen.getByText('Ana, Beto')).toBeTruthy()
    expect(screen.getByText(/Pedido por Ana/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Aprobar' }))
    await waitFor(() => expect(mocks.decideBetaRequest).toHaveBeenCalledWith('r1', true))
    await waitFor(() => expect(screen.queryByText(/Pedidos para probar beta/)).toBeNull())
  })

  it('Rechazar rejects; a refusal (not the release maintainer) is shown', async () => {
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [{ ...REQ, linked: false }], error: null })
    mocks.decideBetaRequest.mockResolvedValue(
      'solo el responsable de las versiones puede aprobar pedidos de beta'
    )
    render(<CarReleasesAdmin />)
    expect(await screen.findByText(/sin pantalla conectada/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Rechazar' }))
    await waitFor(() => expect(mocks.decideBetaRequest).toHaveBeenCalledWith('r1', false))
    expect(await screen.findByText(/solo el responsable de las versiones/)).toBeTruthy()
  })
})

describe('CarReleasesAdmin publishing with a limit', () => {
  const BASE = 'https://github.com/fedeazzato/vigo-releases/releases/download/r9/'
  const MANIFEST = [
    'vigo-update 1',
    'serial 9',
    'issued 1795000000',
    'expires 1797600000',
    'kill 0',
    'rollout 100 r9',
    'app com.vigo.carga 27 0.27 app/Carga',
    `file Carga.apk 1234567 ${'a'.repeat(64)} Carga-0.27.apk`,
    `source ${BASE}`,
    'end',
    '',
  ].join(String.fromCharCode(10))

  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchRollbackNotices.mockResolvedValue([])
    mocks.fetchReleases.mockResolvedValue({ rows: [], error: null })
    mocks.fetchCarUpdates.mockResolvedValue({ rows: [], error: null })
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
    mocks.verifyManifestSignature.mockResolvedValue(true)
    mocks.publishRelease.mockResolvedValue(null)
  })

  async function fill(limit: string, manifest = MANIFEST) {
    render(<CarReleasesAdmin />)
    await screen.findByText('Ningún auto conectado todavía.')
    fireEvent.change(screen.getByLabelText(/Carpeta de descarga/), { target: { value: BASE } })
    fireEvent.change(screen.getByLabelText(/Manifiesto firmado/), { target: { value: manifest } })
    fireEvent.change(screen.getByLabelText(/^Firma/), { target: { value: 'c2ln' } })
    fireEvent.change(screen.getByLabelText(/Limitar a/), { target: { value: limit } })
    fireEvent.click(screen.getByRole('button', { name: 'Verificar firma y publicar' }))
  }

  it('publishes with the limit in the same call', async () => {
    await fill('10')
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ cap: 10, downloadBase: BASE })
  })

  it('no limit when left empty; 0 publishes it paused', async () => {
    await fill('')
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ cap: null })
    cleanup()
    mocks.publishRelease.mockClear()
    await fill('0')
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ cap: 0 })
  })

  it('refuses a limit out of range and publishes nothing', async () => {
    await fill('150')
    expect(await screen.findByText(/número entero de 0 a 100/)).toBeTruthy()
    expect(mocks.publishRelease).not.toHaveBeenCalled()
  })

  it('says a release is fully contained, and sends no "after"', async () => {
    await fill('')
    expect(screen.getByText(/Versión completa: la puede recibir cualquier auto/)).toBeTruthy()
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ after: undefined, confirm: false })
  })

  it('says a release is a step and publishes it with its "after"', async () => {
    await fill('', MANIFEST.replace('kill 0', ['kill 0', 'after 8'].join(String.fromCharCode(10))))
    expect(screen.getByText(/Paso: se instala solo en autos que ya aplicaron la versión 8/)).toBeTruthy()
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ after: 8 })
  })

  it('asks for the confirmation the server wants, and publishes only once it is given', async () => {
    mocks.publishRelease.mockResolvedValueOnce(
      'Confirmación necesaria: no trae com.vigo.carga 28 de un paso.'
    )
    await fill('')
    expect(await screen.findByText(/Falta confirmar: no trae com.vigo.carga 28/)).toBeTruthy()
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Verificar firma y publicar' })
    expect(button.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(2))
    expect(mocks.publishRelease.mock.calls[1][0]).toMatchObject({ confirm: true })
  })

  it('drops the confirmation when the manifest changes', async () => {
    mocks.publishRelease.mockResolvedValueOnce('Confirmación necesaria: algo.')
    await fill('')
    await screen.findByText(/Falta confirmar/)
    fireEvent.change(screen.getByLabelText(/Manifiesto firmado/), {
      target: { value: MANIFEST.replace('serial 9', 'serial 10') },
    })
    expect(screen.queryByText(/Falta confirmar/)).toBeNull()
  })
})

describe('CarReleasesAdmin release list with steps', () => {
  const nl = String.fromCharCode(10)
  const row = (serial: number, after: number | null, days: number) => ({
    id: `id${serial}`,
    serial,
    channel: 'stable',
    manifest: ['vigo-update 1', `serial ${serial}`, ...(after ? [`after ${after}`] : []), 'end', ''].join(nl),
    is_kill: false,
    rollout_percent: 100,
    rollout_cap: null,
    note: null,
    created_at: '2026-11-25T12:00:00Z',
    expires_at: new Date(Date.now() + days * 86400_000).toISOString(),
  })

  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchRollbackNotices.mockResolvedValue([])
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
  })

  it('shows the chain of each step, warns before it breaks, and says which cars take steps', async () => {
    mocks.fetchReleases.mockResolvedValue({
      rows: [row(22, 21, 80), row(21, 20, 70), row(20, null, 5)],
      error: null,
    })
    mocks.fetchCarUpdates.mockResolvedValue({
      rows: [
        {
          vehicle_id: 'v1',
          members: 'Ana',
          beta: false,
          installed: {},
          phase: 'IDLE',
          serial: 21,
          accepts_after: true,
          applied: 21,
        },
        { vehicle_id: 'v2', members: 'Beto', beta: false, installed: {}, phase: 'IDLE', serial: 20 },
      ],
      error: null,
    })
    render(<CarReleasesAdmin />)
    expect(await screen.findByText('Cadena: 20 → 21 → 22')).toBeTruthy()
    expect(screen.getByText('Paso después de 21')).toBeTruthy()
    expect(screen.getAllByText(/La versión 20 de la cadena vence el/)).toHaveLength(2)
    expect(screen.getByText(/paso después de 21.*completa más nueva: 20/)).toBeTruthy()
    expect(screen.getByText(/admite pasos, aplicada 21/)).toBeTruthy()
    expect(screen.getAllByText(/admite pasos/)).toHaveLength(1)
  })

  it('a step that depends on a withdrawn release says so, and the channel summary skips it', async () => {
    mocks.fetchReleases.mockResolvedValue({
      rows: [
        { ...row(22, 21, 80), withdrawn_at: null },
        { ...row(21, 20, 70), withdrawn_at: '2026-11-30T12:00:00Z' },
        { ...row(20, null, 60), withdrawn_at: null },
      ],
      error: null,
    })
    mocks.fetchCarUpdates.mockResolvedValue({ rows: [], error: null })
    render(<CarReleasesAdmin />)
    expect(
      await screen.findByText(/La versión 21 de la cadena está retirada: este paso ya no se ofrece/)
    ).toBeTruthy()
    expect(screen.getByText(/serial 20 · 100 %/)).toBeTruthy()
    expect(screen.queryByText(/paso después de 21/)).toBeNull()
  })
})

describe('CarReleasesAdmin withdraw', () => {
  const row = (serial: number, extra: Record<string, unknown> = {}) => ({
    id: `id${serial}`,
    serial,
    channel: 'beta',
    manifest: `vigo-update 1\nserial ${serial}\nend\n`,
    is_kill: false,
    rollout_percent: 100,
    rollout_cap: null,
    note: null,
    created_at: '2026-11-25T12:00:00Z',
    expires_at: new Date(Date.now() + 60 * 86400_000).toISOString(),
    ...extra,
  })

  beforeEach(() => {
    cleanup()
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchRollbackNotices.mockResolvedValue([])
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
    mocks.fetchCarUpdates.mockResolvedValue({ rows: [], error: null })
    mocks.withdrawRelease.mockResolvedValue(null)
  })

  it('withdraws only after the confirmation, which is asked over the whole history', async () => {
    mocks.fetchReleases.mockResolvedValue({ rows: [row(9, { withdrawn_at: null })], error: null })
    mocks.confirmDialog.mockResolvedValueOnce(false).mockResolvedValue(true)
    render(<CarReleasesAdmin />)
    const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Retirar' })
    fireEvent.click(button)
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalledTimes(1))
    expect(mocks.fetchReleases).toHaveBeenLastCalledWith(1000)
    expect(mocks.confirmDialog.mock.calls[0][0]).toContain('¿Retirar la versión 9?')
    expect(mocks.confirmDialog.mock.calls[0][1]).toMatchObject({ confirmLabel: 'Retirar', danger: true })
    expect(mocks.withdrawRelease).not.toHaveBeenCalled()
    await waitFor(() => expect(button.disabled).toBe(false))
    fireEvent.click(button)
    await waitFor(() => expect(mocks.withdrawRelease).toHaveBeenCalledWith('id9'))
  })

  it('asks nothing when the history cannot be read', async () => {
    mocks.fetchReleases.mockResolvedValueOnce({ rows: [row(9, { withdrawn_at: null })], error: null })
    mocks.fetchReleases.mockResolvedValue({ rows: [], error: 'Sin conexión.' })
    render(<CarReleasesAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar' }))
    expect(await screen.findByText(/Sin conexión/)).toBeTruthy()
    expect(mocks.confirmDialog).not.toHaveBeenCalled()
    expect(mocks.withdrawRelease).not.toHaveBeenCalled()
  })

  it("shows the server's refusal", async () => {
    mocks.fetchReleases.mockResolvedValue({ rows: [row(9, { withdrawn_at: null })], error: null })
    mocks.confirmDialog.mockResolvedValue(true)
    mocks.withdrawRelease.mockResolvedValue('solo el responsable de las versiones puede retirar una versión')
    render(<CarReleasesAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Retirar' }))
    expect(await screen.findByText(/puede retirar una versión/)).toBeTruthy()
  })

  it('a withdrawn release says so and offers no actions; the channel summary skips it', async () => {
    mocks.fetchReleases.mockResolvedValue({
      rows: [row(9, { withdrawn_at: '2026-11-27T12:00:00Z' }), row(8, { withdrawn_at: null })],
      error: null,
    })
    render(<CarReleasesAdmin />)
    expect(await screen.findByText('Retirada')).toBeTruthy()
    expect(screen.getByText(/Beta: serial 8/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Retirar' })).toHaveLength(1)
    expect(screen.getAllByRole('button', { name: 'Pausar' })).toHaveLength(1)
  })

  it('a kill switch has no "Retirar"', async () => {
    mocks.fetchReleases.mockResolvedValue({
      rows: [row(9, { withdrawn_at: null, is_kill: true })],
      error: null,
    })
    render(<CarReleasesAdmin />)
    expect(await screen.findByText('Kill switch')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retirar' })).toBeNull()
  })

  it('shows no "Retirar" on a database from before migration 0088', async () => {
    mocks.fetchReleases.mockResolvedValue({ rows: [row(9)], error: null })
    render(<CarReleasesAdmin />)
    expect(await screen.findByRole('button', { name: 'Pausar' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retirar' })).toBeNull()
    expect(screen.queryByText('Retirada')).toBeNull()
  })
})

describe('CarReleasesAdmin promote a beta (specs/car-release-promote.md)', () => {
  const nl = String.fromCharCode(10)
  const BASE = 'https://github.com/fedeazzato/vigo-releases/releases/download/r20/'
  const FILES = [
    'app com.vigo.carga 41 0.41 app/Carga',
    `file Carga.apk 1000 ${'a'.repeat(64)} Carga-0.41.apk`,
  ]
  const text = (serial: number, files: string[], rollout = 100) =>
    [
      'vigo-update 1',
      `serial ${serial}`,
      'issued 1795000000',
      'expires 1797600000',
      'kill 0',
      `rollout ${rollout} r${serial}`,
      ...files,
      `source ${BASE}`,
      'end',
      '',
    ].join(nl)
  const BETA = {
    id: 'id19',
    serial: 19,
    channel: 'beta',
    manifest: text(19, FILES),
    is_kill: false,
    rollout_percent: 100,
    rollout_cap: null,
    note: null,
    created_at: new Date(Date.now() - 9 * 86400_000).toISOString(),
    expires_at: new Date(Date.now() + 81 * 86400_000 - 3600_000).toISOString(),
    withdrawn_at: null,
  }
  const car = (id: string, serial: number | null, extra: Record<string, unknown> = {}) => ({
    vehicle_id: id,
    members: id,
    beta: true,
    installed: {},
    phase: 'IDLE',
    serial,
    checked_at: new Date().toISOString(),
    reported_at: new Date().toISOString(),
    ...extra,
  })

  beforeEach(() => {
    cleanup()
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchRollbackNotices.mockResolvedValue([])
    mocks.fetchBetaRequests.mockResolvedValue({ rows: [], error: null })
    mocks.fetchReleases.mockResolvedValue({ rows: [BETA], error: null })
    mocks.fetchCarUpdates.mockResolvedValue({
      rows: [car('Ana', 19), car('Beto', 19), car('Caro', 19), car('Dani', 18)],
      error: null,
    })
    mocks.verifyManifestSignature.mockResolvedValue(true)
    mocks.publishRelease.mockResolvedValue(null)
  })

  async function open(paste: string) {
    render(<CarReleasesAdmin />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pasar a estable…' }))
    expect(screen.getByRole('heading', { name: /Pasar la versión 19 a estable/ })).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Manifiesto firmado/), { target: { value: paste } })
    fireEvent.change(screen.getByLabelText(/^Firma/), { target: { value: 'c2ln' } })
    fireEvent.change(screen.getByLabelText(/Carpeta de descarga/), { target: { value: BASE } })
  }

  it('shows the beta record on the beta row', async () => {
    render(<CarReleasesAdmin />)
    expect(
      await screen.findByText(/3 de 4 autos beta la tienen · 0 vueltas atrás · 1 todavía no la tomó/)
    ).toBeTruthy()
    expect(screen.getByText(/Publicada hace 9 días · vence en 81 días/)).toBeTruthy()
  })

  it('same files: says so and publishes on stable with a 10 % start', async () => {
    await open(text(20, FILES))
    expect(screen.getByText('Son los mismos archivos que la beta 19')).toBeTruthy()
    expect(screen.getByText(/1 de 1 con el mismo tamaño y la misma huella/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '10 %' }).checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Publicar como estable' }))
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({
      channel: 'stable',
      cap: 10,
      downloadBase: BASE,
    })
  })

  it('«Todos» publishes without a limit', async () => {
    await open(text(20, FILES))
    fireEvent.click(screen.getByRole('radio', { name: 'Todos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Publicar como estable' }))
    await waitFor(() => expect(mocks.publishRelease).toHaveBeenCalledTimes(1))
    expect(mocks.publishRelease.mock.calls[0][0]).toMatchObject({ channel: 'stable', cap: null })
  })

  it('different files: never called a promotion, and nothing can be published', async () => {
    await open(text(20, [FILES[0], FILES[1].replace('1000', '1001')]))
    expect(screen.getByText('No es una promoción')).toBeTruthy()
    expect(screen.getByText('Carga 0.41: Carga.apk cambia de tamaño.')).toBeTruthy()
    expect(screen.queryByText(/Son los mismos archivos/)).toBeNull()
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar como estable' })
    expect(button.disabled).toBe(true)
  })

  it('a manifest signed under 100 % says so and offers no start above it', async () => {
    await open(text(20, FILES, 25))
    expect(screen.getByText(/El manifiesto firma 25 %/)).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '50 %' }).disabled).toBe(true)
    expect(screen.getByRole<HTMLInputElement>('radio', { name: '25 %' }).disabled).toBe(false)
  })

  it('a recent rollback must be confirmed before publishing', async () => {
    mocks.fetchCarUpdates.mockResolvedValue({
      rows: [car('Ana', 19, { phase: 'ROLLING_BACK' })],
      error: null,
    })
    await open(text(20, FILES))
    expect(screen.getByText(/Hubo una vuelta atrás de la beta 19/)).toBeTruthy()
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Publicar como estable' })
    expect(button.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox', { name: /Lo revisé/ }))
    expect(button.disabled).toBe(false)
  })

  it('Cancelar brings back the general form', async () => {
    await open(text(20, FILES))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.getByRole('heading', { name: 'Publicar una versión' })).toBeTruthy()
  })

  it('a limited release offers to raise its limit without signing', async () => {
    mocks.fetchReleases.mockResolvedValue({
      rows: [{ ...BETA, channel: 'stable', serial: 20, id: 'id20', rollout_cap: 10 }],
      error: null,
    })
    render(<CarReleasesAdmin />)
    expect(await screen.findByRole('button', { name: 'Subir a 25 %' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Subir a 50 %' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sin límite' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Limitar a 10 %' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Pasar a estable…' })).toBeNull()
  })
})
