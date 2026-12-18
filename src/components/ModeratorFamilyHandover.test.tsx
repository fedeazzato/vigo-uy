// A moderator hands a family's administration over on request (#213, lead's decision 2026-12-18): a reason first, a confirmation, then
// the same offer_family_admin() as the family's own.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({
  offer: vi.fn<(...a: unknown[]) => Promise<{ error: string | null }>>(),
  confirm: vi.fn<(m: string) => Promise<boolean>>(),
}))
vi.mock('../lib/familyAdmin', () => ({ offerFamilyAdmin: (...a: unknown[]) => h.offer(...a) }))
vi.mock('../lib/confirmDialog', () => ({ confirmDialog: (m: string) => h.confirm(m) }))

import ModeratorFamilyHandover from './ModeratorFamilyHandover'

beforeEach(() => {
  h.offer.mockReset()
  h.offer.mockResolvedValue({ error: null })
  h.confirm.mockReset()
  h.confirm.mockResolvedValue(true)
})

describe('ModeratorFamilyHandover', () => {
  it('needs a reason, asks first and sends it with the offer', async () => {
    render(<ModeratorFamilyHandover userId="u2" name="Beto" />)
    fireEvent.click(screen.getByRole('button', { name: 'Pasar la administración de su familia' }))
    const propose = screen.getByRole<HTMLButtonElement>('button', { name: 'Proponer' })
    expect(propose.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/Por qué pasás la administración/), {
      target: { value: 'Lo pidió Beto por correo' },
    })

    h.confirm.mockResolvedValueOnce(false)
    fireEvent.click(propose)
    await waitFor(() => expect(h.confirm).toHaveBeenCalled())
    expect(h.offer).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Proponer' }))
    await waitFor(() => expect(h.offer).toHaveBeenCalledWith('u2', 'Lo pidió Beto por correo'))
    expect(
      await screen.findByText('Le avisamos a Beto. Pasa a administrar la familia cuando acepte.')
    ).toBeTruthy()
  })

  it("shows the server's refusal", async () => {
    h.offer.mockResolvedValue({ error: 'Esa persona ya administra la familia.' })
    render(<ModeratorFamilyHandover userId="u2" name="Beto" />)
    fireEvent.click(screen.getByRole('button', { name: 'Pasar la administración de su familia' }))
    fireEvent.change(screen.getByLabelText(/Por qué pasás la administración/), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Proponer' }))
    expect(await screen.findByText('Esa persona ya administra la familia.')).toBeTruthy()
  })
})
