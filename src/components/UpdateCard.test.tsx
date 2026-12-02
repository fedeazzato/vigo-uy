import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Link, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import UpdateCard from './UpdateCard'
import { onNewVersion, resetUpdateState, trackTypedFields } from '../lib/pwaUpdate'
import { RELOAD_ATTEMPT_KEY } from '../lib/reloadGuard'

const reload = vi.fn()

function show() {
  return render(
    <MemoryRouter initialEntries={['/a']}>
      <Link to="/b">ir a b</Link>
      <UpdateCard />
      <Routes>
        <Route path="/a" element={<div role="dialog">cuadro</div>} />
        <Route path="/b" element={<p>otra</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('UpdateCard', () => {
  let stop: () => void
  beforeEach(() => {
    resetUpdateState()
    sessionStorage.clear()
    reload.mockClear()
    vi.stubGlobal('location', { ...window.location, reload })
    stop = trackTypedFields()
  })
  afterEach(() => {
    stop()
    resetUpdateState()
    vi.unstubAllGlobals()
  })

  it('shows nothing, but keeps an empty status region for screen readers, while no update waits', () => {
    show()
    expect(screen.getByRole('status').textContent).toBe('')
    expect(screen.queryByRole('button', { name: 'Actualizar' })).toBeNull()
  })

  it('shows the message and the button in the status region when an update is waiting', () => {
    show()
    act(() => onNewVersion({ reload, doc: document }))
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('Hay una versión nueva')
    expect(screen.getByRole('button', { name: 'Actualizar' })).toBeTruthy()
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not take focus when it appears', () => {
    show()
    const before = document.activeElement
    act(() => onNewVersion({ reload, doc: document }))
    expect(document.activeElement).toBe(before)
  })

  it('reloads when the owner presses «Actualizar», even right after another reload', () => {
    sessionStorage.setItem(RELOAD_ATTEMPT_KEY, String(Date.now()))
    show()
    act(() => onNewVersion({ reload, doc: document }))
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar' }))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('applies the update on the next page the owner opens, once nothing is open', () => {
    show()
    act(() => onNewVersion({ reload, doc: document })) // the dialog on /a keeps it waiting
    expect(reload).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('ir a b'))
    expect(screen.getByText('otra')).toBeTruthy()
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('does not apply on the first render', () => {
    document.body.innerHTML = '<div role="dialog"></div>'
    act(() => onNewVersion({ reload, doc: document }))
    document.body.innerHTML = ''
    show()
    expect(reload).not.toHaveBeenCalled()
  })
})
