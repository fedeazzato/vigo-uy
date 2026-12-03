import { useRef, useState } from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { useFocusTrap } from './useFocusTrap'

function Harness() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useFocusTrap(open, ref)
  return (
    <div>
      <button onClick={() => setOpen(true)}>Abrir</button>
      <button>Detrás</button>
      {open && (
        <div ref={ref} role="dialog" aria-label="Diálogo">
          <button onClick={() => setOpen(false)}>Cerrar</button>
          <a href="#x">Un link</a>
          <button disabled>Apagado</button>
          <input aria-label="Campo" />
        </div>
      )}
    </div>
  )
}

function tab(shift = false) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab', shiftKey: shift })
}

function openDialog() {
  render(<Harness />)
  const opener = screen.getByRole('button', { name: 'Abrir' })
  opener.focus()
  fireEvent.click(opener)
  return opener
}

describe('useFocusTrap (site UX audit SF-14, SW-13)', () => {
  it('moves the focus into the dialog when it opens', () => {
    openDialog()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cerrar' }))
  })

  it('wraps Tab at the last control and Shift+Tab at the first, skipping a disabled one', () => {
    openDialog()
    const first = screen.getByRole('button', { name: 'Cerrar' })
    const last = screen.getByLabelText('Campo')
    last.focus()
    tab()
    expect(document.activeElement).toBe(first)
    tab(true)
    expect(document.activeElement).toBe(last)
  })

  it('does not interfere in the middle of the dialog', () => {
    openDialog()
    const link = screen.getByRole('link', { name: 'Un link' })
    link.focus()
    const notHandled = fireEvent.keyDown(link, { key: 'Tab' })
    // not cancelled: the browser moves the focus by itself
    expect(notHandled).toBe(true)
  })

  it('pulls a focus that is outside the dialog back in', () => {
    openDialog()
    const behind = screen.getByRole('button', { name: 'Detrás' })
    behind.focus()
    tab()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cerrar' }))
    behind.focus()
    tab(true)
    expect(document.activeElement).toBe(screen.getByLabelText('Campo'))
  })

  it('gives the focus back to the button that opened it when it closes', () => {
    const opener = openDialog()
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('does nothing while closed', () => {
    render(<Harness />)
    const outside = screen.getByRole('button', { name: 'Detrás' })
    outside.focus()
    expect(fireEvent.keyDown(outside, { key: 'Tab' })).toBe(true)
    expect(document.activeElement).toBe(outside)
  })
})
