import { useState } from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { FieldMessage, FormError, Segmented } from '../components/UI'
import { fieldErrorId, focusField, useFieldErrors } from './fieldErrors'

function Harness() {
  const [error, setError] = useState<string | null>(null)
  const fields = useFieldErrors(setError)
  const [model, setModel] = useState<'E2' | 'E2+' | null>(null)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        fields.clear()
        setError(null)
        const data = new FormData(e.currentTarget)
        if (!data.get('km')) fields.fail('km', 'Escribí el kilometraje.')
        else if (!data.get('cost')) fields.fail('cost', 'Escribí el costo.')
        else if (!model) fields.fail('model', 'Elegí el modelo.')
      }}
      onChange={fields.onFormChange}
    >
      {error && <FormError scroll={!fields.invalid}>{error}</FormError>}
      <label htmlFor="km">Km</label>
      <input id="km" name="km" {...fields.attrs('km')} />
      <FieldMessage id="km" invalid={fields.invalid} />
      <label htmlFor="cost">Costo</label>
      <input id="cost" name="cost" {...fields.attrs('cost')} />
      <FieldMessage id="cost" invalid={fields.invalid} />
      <Segmented
        id="model"
        {...fields.attrs('model')}
        label="Modelo"
        options={[
          { value: 'E2', label: 'E2' },
          { value: 'E2+', label: 'E2+' },
        ]}
        value={model}
        onChange={(m) => {
          setModel(m)
          fields.clear()
        }}
      />
      <FieldMessage id="model" invalid={fields.invalid} />
      <button type="submit">Guardar</button>
    </form>
  )
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))
}

describe('useFieldErrors (site UX audit SF-12)', () => {
  it('marks the first invalid field, ties its message to it and focuses it', () => {
    render(<Harness />)
    submit()
    const km = screen.getByLabelText('Km')
    expect(km.getAttribute('aria-invalid')).toBe('true')
    expect(km.getAttribute('aria-describedby')).toBe(fieldErrorId('km'))
    expect(document.getElementById(fieldErrorId('km'))?.textContent).toBe('Escribí el kilometraje.')
    expect(document.activeElement).toBe(km)
    // the banner still says it, as an alert
    expect(screen.getByRole('alert').textContent).toContain('Escribí el kilometraje.')
    // only the failing field is marked
    expect(screen.getByLabelText('Costo').hasAttribute('aria-invalid')).toBe(false)
    expect(screen.getByLabelText('Costo').hasAttribute('aria-describedby')).toBe(false)
  })

  it('editing the invalid field clears its mark; the next failure moves to the next field', () => {
    render(<Harness />)
    submit()
    const km = screen.getByLabelText('Km')
    fireEvent.change(km, { target: { value: '123' } })
    expect(km.hasAttribute('aria-invalid')).toBe(false)
    expect(document.getElementById(fieldErrorId('km'))).toBeNull()

    submit()
    const cost = screen.getByLabelText('Costo')
    expect(cost.getAttribute('aria-invalid')).toBe('true')
    expect(document.activeElement).toBe(cost)
  })

  it('focuses a radiogroup through its current button', () => {
    render(<Harness />)
    fireEvent.change(screen.getByLabelText('Km'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Costo'), { target: { value: '2' } })
    submit()
    const group = screen.getByRole('radiogroup', { name: 'Modelo' })
    expect(group.getAttribute('aria-invalid')).toBe('true')
    expect(group.getAttribute('aria-describedby')).toBe(fieldErrorId('model'))
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'E2' }))

    fireEvent.click(screen.getByRole('radio', { name: 'E2+' }))
    expect(group.hasAttribute('aria-invalid')).toBe(false)
  })

  it('focusField says whether there was anything to focus', () => {
    render(<input id="here" aria-label="here" />)
    expect(focusField('here')).toBe(true)
    expect(focusField('nowhere')).toBe(false)
  })
})
