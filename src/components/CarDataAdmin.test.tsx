// specs/car-data-manifests.md: Moderation › Versiones del auto › Archivos de datos.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const mocks = vi.hoisted(() => ({
  fetchDataManifests: vi.fn(),
  fetchDataCounts: vi.fn(),
  publishDataManifest: vi.fn(),
  withdrawDataManifest: vi.fn(),
  verifyManifestSignature: vi.fn(),
  confirmDialog: vi.fn(),
}))

vi.mock('../lib/confirmDialog', () => ({ confirmDialog: mocks.confirmDialog }))
vi.mock('../lib/carDataManifests', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carDataManifests')>()),
  fetchDataManifests: mocks.fetchDataManifests,
  fetchDataCounts: mocks.fetchDataCounts,
  publishDataManifest: mocks.publishDataManifest,
  withdrawDataManifest: mocks.withdrawDataManifest,
}))
vi.mock('../lib/carReleases', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carReleases')>()),
  verifyManifestSignature: mocks.verifyManifestSignature,
}))

import CarDataAdmin from './CarDataAdmin'

const nl = String.fromCharCode(10)
const H = 'a'.repeat(64)
const manifest = (kill = 0) =>
  [
    'vigo-data 1',
    'serial 3',
    'issued 1795000000',
    'expires 1797600000',
    `kill ${kill}`,
    'rollout 100 d3',
    'kit kit-a 2',
    `file dir/one.bin 1000 ${H} ${'b'.repeat(64)} recipe some-recipe a=1`,
    'end',
    '',
  ].join(nl)

const row = (serial: number, o: Record<string, unknown> = {}) => ({
  id: `id${serial}`,
  channel: 'beta',
  serial,
  manifest: manifest(),
  signature: 'c2ln',
  is_kill: false,
  rollout_percent: 100,
  rollout_salt: 'd3',
  expires_at: new Date(Date.now() + 30 * 86400_000).toISOString(),
  note: 'prueba',
  created_by: null,
  created_at: '2026-12-03T12:00:00Z',
  withdrawn_at: null,
  withdrawn_by: null,
  ...o,
})

describe('CarDataAdmin', () => {
  beforeEach(() => {
    for (const m of Object.values(mocks)) m.mockReset()
    mocks.fetchDataManifests.mockResolvedValue({ rows: [], error: null, missing: false })
    mocks.fetchDataCounts.mockResolvedValue({ cars: 4, withData: 1 })
    mocks.verifyManifestSignature.mockResolvedValue(true)
    mocks.publishDataManifest.mockResolvedValue(null)
    mocks.withdrawDataManifest.mockResolvedValue(null)
    mocks.confirmDialog.mockResolvedValue(true)
  })

  it('shows nothing before migration 0095 (the table is missing)', async () => {
    mocks.fetchDataManifests.mockResolvedValue({ rows: [], error: null, missing: true })
    const { container } = render(<CarDataAdmin />)
    await waitFor(() => expect(mocks.fetchDataManifests).toHaveBeenCalled())
    await waitFor(() => expect(container.textContent).toBe(''))
  })

  it('counts the cars with and without data, and says there is nothing published yet', async () => {
    render(<CarDataAdmin />)
    expect(await screen.findByText(/Autos que admiten datos: 1 de 4 \(sin datos: 3\)/)).toBeTruthy()
    expect(screen.getByText('Todavía no se publicó ningún manifiesto de datos.')).toBeTruthy()
  })

  it('lists a manifest with its kits; Retirar asks first, then withdraws and reloads', async () => {
    mocks.fetchDataManifests.mockResolvedValue({ rows: [row(3)], error: null, missing: false })
    render(<CarDataAdmin />)
    expect(await screen.findByText(/Datos, serial 3/)).toBeTruthy()
    expect(screen.getByText(/kit-a · Rollout firmado 100 %/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retirar' }))
    await waitFor(() => expect(mocks.withdrawDataManifest).toHaveBeenCalledWith('id3'))
    expect(mocks.confirmDialog.mock.calls[0][0]).toMatch(/Retirar el manifiesto de datos 3/)
    await waitFor(() => expect(mocks.fetchDataManifests).toHaveBeenCalledTimes(2))
  })

  it('does not withdraw when the question is declined; a kill manifest and a withdrawn one have no Retirar', async () => {
    mocks.confirmDialog.mockResolvedValue(false)
    mocks.fetchDataManifests.mockResolvedValue({
      rows: [row(5, { is_kill: true }), row(4, { withdrawn_at: '2026-12-04T00:00:00Z' }), row(3)],
      error: null,
      missing: false,
    })
    render(<CarDataAdmin />)
    await screen.findByText(/Datos, serial 5/)
    expect(screen.getAllByRole('button', { name: 'Retirar' })).toHaveLength(1)
    expect(screen.getByText('Kill switch')).toBeTruthy()
    expect(screen.getByText('Retirado')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retirar' }))
    await waitFor(() => expect(mocks.confirmDialog).toHaveBeenCalled())
    expect(mocks.withdrawDataManifest).not.toHaveBeenCalled()
  })

  async function fill(text: string, sig = 'c2ln') {
    render(<CarDataAdmin />)
    await screen.findByText('Todavía no se publicó ningún manifiesto de datos.')
    fireEvent.change(screen.getByLabelText(/Manifiesto de datos firmado/), { target: { value: text } })
    fireEvent.change(screen.getByLabelText(/Firma del manifiesto de datos/), { target: { value: sig } })
  }

  it('verifies the signature and publishes with the chosen channel', async () => {
    await fill(manifest())
    expect(screen.getByText(/Serial 3 · rollout 100 % · kit-a \(1 archivo\)/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Canal del manifiesto de datos/), { target: { value: 'stable' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verificar firma y publicar datos' }))
    await waitFor(() => expect(mocks.publishDataManifest).toHaveBeenCalledTimes(1))
    expect(mocks.publishDataManifest.mock.calls[0][0]).toMatchObject({ channel: 'stable', manifest: manifest() })
  })

  it('a wrong signature publishes nothing', async () => {
    mocks.verifyManifestSignature.mockResolvedValue(false)
    await fill(manifest())
    fireEvent.click(screen.getByRole('button', { name: 'Verificar firma y publicar datos' }))
    expect(await screen.findByText(/La firma no corresponde/)).toBeTruthy()
    expect(mocks.publishDataManifest).not.toHaveBeenCalled()
  })

  it('a malformed text is explained and cannot be published', async () => {
    await fill(manifest().replace('rollout 100 d3\n', ''))
    expect(screen.getByText(/faltan serial, issued, expires, kill o rollout/)).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Verificar firma y publicar datos' }).disabled).toBe(true)
  })

  it('a kill manifest says so on the button', async () => {
    await fill(manifest(1))
    expect(screen.getByRole('button', { name: 'Publicar kill switch de datos' })).toBeTruthy()
  })

  it("shows the server's refusal", async () => {
    mocks.publishDataManifest.mockResolvedValue('el serial 3 no es mayor que el último manifiesto de datos publicado')
    await fill(manifest())
    fireEvent.click(screen.getByRole('button', { name: 'Verificar firma y publicar datos' }))
    expect(await screen.findByText(/no es mayor que el último/)).toBeTruthy()
  })
})
