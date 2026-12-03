import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import NewServiceEntryPage from './NewServiceEntryPage'

// Validation errors stop before any request; the form only needs a client to exist.
vi.mock('../lib/supabaseClient', () => ({ supabase: { from: vi.fn() } }))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, profile: null, status: 'signedIn' }),
}))

function renderForm() {
  return render(
    <MemoryRouter initialEntries={['/costos/nuevo']}>
      <Routes>
        <Route path="/costos/nuevo" element={<NewServiceEntryPage />} />
      </Routes>
    </MemoryRouter>
  )
}

function field(container: HTMLElement, id: string): HTMLInputElement {
  return container.querySelector<HTMLInputElement>(`#${id}`)!
}

describe('NewServiceEntryPage field-level errors (site UX audit SF-12, SW-10)', () => {
  beforeEach(() => localStorage.clear())

  it('marks and focuses the kilometraje when it is not a number', () => {
    const { container } = renderForm()
    fireEvent.change(field(container, 'service-km'), { target: { value: 'muchos' } })
    fireEvent.submit(container.querySelector('form')!)

    const km = field(container, 'service-km')
    expect(km.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(km.getAttribute('aria-describedby') ?? 'x')?.textContent).toBe(
      'Escribí el kilometraje solo con números (por ejemplo 45000).'
    )
    expect(document.activeElement).toBe(km)
    expect(field(container, 'service-cost').hasAttribute('aria-invalid')).toBe(false)

    // fixing the field clears the mark
    fireEvent.change(km, { target: { value: '45000' } })
    expect(km.hasAttribute('aria-invalid')).toBe(false)
  })

  it('goes to the cost, then to the first empty of taller and tipo', () => {
    const { container } = renderForm()
    fireEvent.change(field(container, 'service-km'), { target: { value: '45000' } })
    fireEvent.change(field(container, 'service-cost'), { target: { value: 'caro' } })
    fireEvent.submit(container.querySelector('form')!)
    expect(document.activeElement).toBe(field(container, 'service-cost'))

    fireEvent.change(field(container, 'service-cost'), { target: { value: '7500' } })
    fireEvent.submit(container.querySelector('form')!)
    expect(document.activeElement).toBe(field(container, 'service-dealer'))

    fireEvent.change(field(container, 'service-dealer'), { target: { value: 'Taller' } })
    fireEvent.submit(container.querySelector('form')!)
    expect(document.activeElement).toBe(field(container, 'service-type'))
  })
})
