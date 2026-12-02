import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

vi.mock('../lib/vehicleConfig', async (orig) => ({
  ...(await orig<typeof import('../lib/vehicleConfig')>()),
  fetchSnapshots: vi.fn().mockResolvedValue([]),
}))

import VehicleConfigPage from './VehicleConfigPage'

describe('VehicleConfigPage header (specs/my-vigo-ia.md W7)', () => {
  it('has the shared header: «‹ Pantalla y mejoras» and one h1 «Configuración del auto»', async () => {
    render(
      <MemoryRouter>
        <VehicleConfigPage />
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: '‹ Pantalla y mejoras' }).getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByRole('heading', { level: 1, name: 'Configuración del auto' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(await screen.findByText('Subir el archivo del instalador')).toBeTruthy()
  })
})
