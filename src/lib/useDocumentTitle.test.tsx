// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { MemoryRouter, useNavigate } from 'react-router'
import { describe, expect, it } from 'vitest'
import { useDocumentTitle } from './useDocumentTitle'

let go: (to: string) => void = () => {}

function Probe() {
  useDocumentTitle()
  const navigate = useNavigate()
  go = (to) => void navigate(to)
  return null
}

describe('useDocumentTitle', () => {
  it('sets the title of the first page and follows navigation', () => {
    render(
      <MemoryRouter initialEntries={['/costos']}>
        <Probe />
      </MemoryRouter>,
    )
    expect(document.title).toBe('Costos · WikiVigo')
    act(() => go('/carga'))
    expect(document.title).toBe('Carga · WikiVigo')
    act(() => go('/cuidar/mantenimiento'))
    expect(document.title).toBe('Mantenimiento · Cuidar tu Vigo · WikiVigo')
    act(() => go('/algo-que-no-existe'))
    expect(document.title).toBe('Página no encontrada · WikiVigo')
  })
})
