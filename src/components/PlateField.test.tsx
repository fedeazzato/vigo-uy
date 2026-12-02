import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const db = vi.hoisted(() => ({
  update: vi.fn(),
  eq: vi.fn(),
  row: { id: 'v1', plate: null as string | null },
}))

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({ maybeSingle: () => Promise.resolve({ data: db.row, error: null }) }),
      update: (patch: unknown) => {
        db.update(patch)
        return { eq: (...a: unknown[]) => Promise.resolve(db.eq(...a) ?? { error: null }) }
      },
    }),
  },
}))

import PlateField from './PlateField'

describe('PlateField (moved from «Mi vehículo» to «Tu Vigo»)', () => {
  beforeEach(() => {
    db.update.mockReset()
    db.eq.mockReset()
    db.row = { id: 'v1', plate: null }
  })

  it("saves the typed plate on the caller's vehicle, and says it is the owner's own data", async () => {
    render(<PlateField />)
    const input = await screen.findByLabelText(/Número de matrícula/)
    expect(screen.getByText('Lo cargaste vos')).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Guardar' }).disabled).toBe(true)
    fireEvent.change(input, { target: { value: ' ABC 1234 ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(db.update).toHaveBeenCalledWith({ plate: 'ABC 1234' }))
    expect(db.eq).toHaveBeenCalledWith('id', 'v1')
    expect(await screen.findByText('Matrícula guardada.')).toBeTruthy()
  })

  it('clears the plate when the field is emptied', async () => {
    db.row = { id: 'v1', plate: 'ABC 1234' }
    render(<PlateField />)
    const input = await screen.findByDisplayValue('ABC 1234')
    fireEvent.change(input, { target: { value: '  ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(db.update).toHaveBeenCalledWith({ plate: null }))
  })

  it('shows the error and not the success message when saving fails', async () => {
    db.eq.mockReturnValue({ error: { message: 'boom' } })
    render(<PlateField />)
    fireEvent.change(await screen.findByLabelText(/Número de matrícula/), { target: { value: 'XYZ 1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByText('Matrícula guardada.')).toBeNull()
  })
})
