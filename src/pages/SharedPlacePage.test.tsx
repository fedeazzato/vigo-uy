// specs/car-navigate-b2.md R6: the #/enviar page's states. The resolver is mocked here (placeLink.test.ts and placeLinkExpand.test.ts
// cover it); the map and the send button are stand-ins (Leaflet does not run in jsdom; SendToCarButton has its own tests).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const mocks = vi.hoisted(() => ({
  status: 'signedIn',
  fetchCarLink: vi.fn(),
  fetchMyCarRoleCached: vi.fn(),
  resolvePlace: vi.fn(),
}))

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ status: mocks.status }) }))
vi.mock('../lib/carNavigate', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carNavigate')>()),
  fetchCarLink: mocks.fetchCarLink,
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRoleCached: mocks.fetchMyCarRoleCached,
}))
vi.mock('../lib/placeLinkExpand', () => ({ resolvePlace: mocks.resolvePlace }))
vi.mock('../components/SharedPlaceMap', () => ({ default: () => <div data-testid="map" /> }))
vi.mock('../components/SendToCarButton', () => ({
  default: ({ destination, onSent }: { destination: { label: string }; onSent?: () => void }) => (
    <button type="button" onClick={onSent}>
      Enviar al auto: {destination.label}
    </button>
  ),
}))

import SharedPlacePage from './SharedPlacePage'
import { VIEW_ONLY_NOTICE } from '../lib/carRole'
import { readShared, SHARED_PLACE_TEXTS as TEXTS } from '../lib/sharedPlace'

const PLACE = { lat: -34.9064, lon: -56.1999, label: 'Plaza Independencia', detail: 'Plaza Independencia' }
const SHARE = { title: '', text: 'Plaza Independencia\nhttps://maps.app.goo.gl/AbCdEf123456', url: '' }

const renderPage = () =>
  render(
    <MemoryRouter>
      <SharedPlacePage />
    </MemoryRouter>
  )

beforeEach(() => {
  mocks.status = 'signedIn'
  mocks.fetchCarLink.mockReset().mockResolvedValue({ hasCar: true, remoteOn: true })
  mocks.fetchMyCarRoleCached.mockReset().mockResolvedValue('owner')
  mocks.resolvePlace.mockReset().mockResolvedValue({ kind: 'found', place: PLACE })
  sessionStorage.clear()
  sessionStorage.setItem('vigo-shared-place', JSON.stringify(SHARE))
})

describe('SharedPlacePage', () => {
  it('finds the shared place, shows it on the map with the send button, and forgets the share once sent', async () => {
    renderPage()
    const send = await screen.findByRole('button', { name: 'Enviar al auto: Plaza Independencia' })
    expect(await screen.findByTestId('map')).toBeTruthy()
    expect(mocks.resolvePlace).toHaveBeenCalledWith(SHARE.text)
    fireEvent.click(send)
    expect(readShared()).toBeNull()
  })

  it('says it is looking while it resolves', async () => {
    mocks.resolvePlace.mockReturnValue(new Promise(() => undefined))
    renderPage()
    expect(await screen.findByText(TEXTS.resolving)).toBeTruthy()
  })

  it('lists the matches of an address to pick from', async () => {
    const other = { lat: -34.89, lon: -56.16, label: 'Tres Cruces', detail: 'Tres Cruces, Montevideo, Uruguay' }
    mocks.resolvePlace.mockResolvedValue({ kind: 'choose', places: [PLACE, other] })
    renderPage()
    expect(await screen.findByText(TEXTS.choose)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tres Cruces, Montevideo, Uruguay' }))
    expect(await screen.findByRole('button', { name: 'Enviar al auto: Tres Cruces' })).toBeTruthy()
  })

  it('not recognized: says so, gives the hint and prefills the search with the words it got', async () => {
    mocks.resolvePlace.mockResolvedValue({ kind: 'none', query: 'Plaza Independencia' })
    renderPage()
    expect(await screen.findByText(TEXTS.notRecognized)).toBeTruthy()
    expect(screen.getByText(TEXTS.notRecognizedHint)).toBeTruthy()
    const box = screen.getByLabelText<HTMLInputElement>('Lugar, dirección o enlace')
    expect(box.value).toBe('Plaza Independencia')
    mocks.resolvePlace.mockResolvedValue({ kind: 'found', place: PLACE })
    fireEvent.submit(box.closest('form')!)
    expect(await screen.findByRole('button', { name: 'Enviar al auto: Plaza Independencia' })).toBeTruthy()
    expect(mocks.resolvePlace).toHaveBeenLastCalledWith('Plaza Independencia')
  })

  it('signed out: asks to sign in, keeps the share, resolves nothing', async () => {
    mocks.status = 'signedOut'
    renderPage()
    expect(await screen.findByText(TEXTS.signedOut)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toBeTruthy()
    expect(mocks.resolvePlace).not.toHaveBeenCalled()
    expect(readShared()).toEqual(SHARE)
  })

  it('no linked car: says to link it first', async () => {
    mocks.fetchCarLink.mockResolvedValue({ hasCar: false, remoteOn: null })
    renderPage()
    expect(await screen.findByText(TEXTS.noCar)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Vincular tu auto' }).getAttribute('href')).toBe('/mi-vigo/vincular')
    expect(mocks.resolvePlace).not.toHaveBeenCalled()
  })

  it('a view-only member: says why there is no sending', async () => {
    mocks.fetchMyCarRoleCached.mockResolvedValue('view')
    renderPage()
    expect(await screen.findByText(VIEW_ONLY_NOTICE)).toBeTruthy()
    expect(mocks.resolvePlace).not.toHaveBeenCalled()
  })

  it('without a share: a plain search', async () => {
    sessionStorage.clear()
    renderPage()
    expect(await screen.findByText(TEXTS.empty)).toBeTruthy()
    expect(mocks.resolvePlace).not.toHaveBeenCalled()
  })
})
