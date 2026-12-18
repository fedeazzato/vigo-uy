import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import SetupCard from './SetupCard'
import { buildSetup, type SetupInput } from '../lib/setupProgress'
import type { SetupProgress } from '../lib/useSetupProgress'

const TZ = 'America/Montevideo'
const NOW = Date.parse('2026-12-17T12:00:00Z')

function view(over: Partial<SetupInput> = {}) {
  return buildSetup({
    displayName: 'Ana',
    server: { installer: { allowed: true, cars: 1 }, consent: null },
    devices: [],
    keys: 0,
    role: 'owner',
    now: NOW,
    timeZone: TZ,
    ...over,
  })
}

function progress(over: Partial<SetupProgress> = {}): SetupProgress {
  return { view: null, loading: false, error: false, remembered: false, retry: vi.fn(), ...over }
}

function show(p: SetupProgress, props: { detailed?: boolean; certain?: boolean; family?: boolean } = {}) {
  return render(
    <MemoryRouter>
      <SetupCard progress={p} {...props} />
    </MemoryRouter>
  )
}

describe('SetupCard (specs/setup-checklist.md R3)', () => {
  it('in progress: the count, five steps in order, the done ones checked, the next in words', () => {
    show(progress({ view: view() }))
    expect(screen.getByRole('heading', { name: 'Empezar con tu Vigo' })).toBeTruthy()
    expect(screen.getByText('2 de 5 pasos')).toBeTruthy()
    const items = screen.getAllByRole('listitem')
    expect(items.map((li) => li.textContent?.split('(')[0].replace(/^\d/, ''))).toEqual([
      'Tu cuenta ',
      'Activar el instalador ',
      'Instalar las mejoras en el auto ',
      'Conectar la pantalla ',
      'Guardar la clave de privacidad ',
    ])
    expect(items[0].textContent).toMatch(/\(hecho\)/)
    expect(items[2].textContent).toMatch(/\(siguiente paso\)/)
    expect(items[3].textContent).toMatch(/\(pendiente\)/)
    expect(screen.getByRole('link', { name: /Instalar las mejoras/ }).getAttribute('href')).toBe('/mi-vigo/preparar')
    // done steps are not links
    expect(screen.queryByRole('link', { name: /Tu cuenta/ })).toBeNull()
  })

  it('loading: a skeleton only where the card is certain (or on the page); otherwise nothing', () => {
    const { container, unmount } = show(progress({ loading: true }))
    expect(container.textContent).toBe('')
    unmount()
    show(progress({ loading: true }), { certain: true })
    expect(screen.getByRole('status').textContent).toMatch(/Cargando/)
  })

  it('waiting: until when, and the code path as a text button', () => {
    const waiting = view({ server: { installer: { allowed: true, cars: 1 }, consent: { expiresAt: '2026-12-18T17:30:00Z', used: false } } })
    show(progress({ view: waiting }))
    expect(screen.getByText(/Esperando al auto, hasta el viernes 18 a las 14:30/)).toBeTruthy()
    expect(screen.getByRole('link', { name: '¿No se conecta? Usar el código de la pantalla' }).getAttribute('href')).toBe('/mi-vigo/vincular')
  })

  it('expired: a warning above the card and the connect step opens the code path', () => {
    const v = view({ server: { installer: { allowed: true, cars: 1 }, consent: { expiresAt: '2026-12-16T17:30:00Z', used: false } } })
    const { container } = show(progress({ view: v }))
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/La pantalla no se conectó sola\. El permiso que diste al activar el instalador venció el miércoles 16/)
    expect(alert.compareDocumentPosition(screen.getByRole('heading', { name: 'Empezar con tu Vigo' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('link', { name: /Conectar la pantalla/ }).getAttribute('href')).toBe('/mi-vigo/vincular')
    expect(container.textContent).not.toMatch(/¿No se conecta\?/)
  })

  it('error: a danger alert and «Reintentar», no step at all', () => {
    const retry = vi.fn()
    show(progress({ error: true, retry }))
    expect(screen.getByRole('alert').textContent).toMatch(/No pudimos cargar tu progreso/)
    expect(screen.queryByRole('listitem')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(retry).toHaveBeenCalledOnce()
  })

  it('a view-only member: steps 2-4 say who does them and are not links', () => {
    show(progress({ view: view({ role: 'view', server: { installer: { allowed: false, cars: 0 }, consent: null } }) }))
    expect(screen.getAllByText('Lo hace quien administra la familia')).toHaveLength(3)
    expect(screen.queryByRole('link', { name: /Preparar mi Vigo|Instalar|Conectar/ })).toBeNull()
  })

  it('done: nothing on the hub; «Listo» with the five ticks on the page', () => {
    const v = view({ devices: [{ revoked_at: null }], keys: 1 })
    const { container, unmount } = show(progress({ view: v }), { family: true })
    expect(container.textContent).toBe('')
    unmount()
    show(progress({ view: v }), { detailed: true })
    expect(screen.getByText('Listo: tu Vigo está preparado.')).toBeTruthy()
    expect(screen.getAllByText(/\(hecho\)/)).toHaveLength(5)
  })

  it('remembered as done: nothing', () => {
    const { container } = show(progress({ remembered: true }), { certain: true })
    expect(container.textContent).toBe('')
  })

  it('the page adds one sentence per open step and drops the «Ver los pasos» link', () => {
    show(progress({ view: view() }), { detailed: true })
    expect(screen.getByText(/Seguí la guía de «Preparar mi Vigo»/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Ver los pasos en detalle' })).toBeNull()
  })

  it('«Sumar a tu familia» only when asked, and not counted', () => {
    show(progress({ view: view() }), { family: true })
    expect(screen.getByRole('heading', { name: 'Sumar a tu familia' })).toBeTruthy()
    expect(screen.getByText('2 de 5 pasos')).toBeTruthy()
  })
})
