import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { UserPrefsProvider } from '../context/UserPrefsContext'
import NewPartPurchasePage from './NewPartPurchasePage'

// Validation errors stop before any request; the form only needs a client to exist.
vi.mock('../lib/supabaseClient', () => ({ supabase: { from: vi.fn() } }))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-1' }, profile: null, status: 'signedIn' }),
}))

function renderPurchaseForm() {
  return render(
    <MemoryRouter initialEntries={['/repuestos/nuevo']}>
      <UserPrefsProvider>
        <Routes>
          <Route path="/repuestos/nuevo" element={<NewPartPurchasePage />} />
        </Routes>
      </UserPrefsProvider>
    </MemoryRouter>
  )
}

describe('NewPartPurchasePage', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('hides the odometer field for accessory categories and updates the placeholder', () => {
    renderPurchaseForm()

    expect(screen.getByLabelText('📏 Kilometraje')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('🗂️ Categoría'), { target: { value: 'carlinkit' } })

    expect(screen.queryByLabelText('📏 Kilometraje')).toBeNull()
    expect(screen.getByPlaceholderText('Ej: Adaptador inalámbrico para Android Auto')).toBeTruthy()
  })

  it('prefills the store field from a recognized link', () => {
    renderPurchaseForm()

    fireEvent.change(screen.getByLabelText('🔗 Link a la publicación (opcional)'), {
      target: { value: 'https://www.amazon.com/dp/B08N5WRWNW' },
    })

    expect(screen.getByLabelText('🏪 ¿Dónde?').getAttribute('value')).toBe('Amazon')
  })
})

describe('NewPartPurchasePage field-level errors (site UX audit SF-12, SW-10)', () => {
  it('marks and focuses the price when it is not a number', () => {
    const { container } = renderPurchaseForm()
    fireEvent.change(container.querySelector('#purchase-item')!, { target: { value: 'Pastillas' } })
    fireEvent.change(container.querySelector('#purchase-store')!, { target: { value: 'Taller' } })
    fireEvent.change(container.querySelector('#purchase-price')!, { target: { value: 'mucho' } })
    fireEvent.submit(container.querySelector('form')!)

    const price = container.querySelector<HTMLInputElement>('#purchase-price')!
    expect(price.getAttribute('aria-invalid')).toBe('true')
    expect(document.getElementById(price.getAttribute('aria-describedby') ?? 'x')?.textContent).toBe(
      'Escribí el precio solo con números (por ejemplo 12000).'
    )
    expect(document.activeElement).toBe(price)
    // the other fields are not marked
    expect(container.querySelector('#purchase-store')!.hasAttribute('aria-invalid')).toBe(false)
  })

  it('points at «¿Qué compraste?» first when it is empty', () => {
    const { container } = renderPurchaseForm()
    fireEvent.change(container.querySelector('#purchase-price')!, { target: { value: '1000' } })
    fireEvent.submit(container.querySelector('form')!)
    expect(document.activeElement).toBe(container.querySelector('#purchase-item'))
  })
})
