// Issue #48: many cards under one CarLinkProvider read the car link once; a new user gets a new read; a card on its own still works.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { noCar, oneCar } from '../test/carLinkFixtures'

const mocks = vi.hoisted(() => ({
  fetchCarDevices: vi.fn(),
  fetchCarStatus: vi.fn(),
  fetchMyCarRole: vi.fn(),
  fetchCarBeta: vi.fn(),
}))
const auth = vi.hoisted((): { user: { id: string } | null } => ({ user: { id: 'u1' } }))

vi.mock('./AuthContext', () => ({ useAuth: () => auth }))
vi.mock('../lib/carLink', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carLink')>()),
  fetchCarDevices: mocks.fetchCarDevices,
}))
vi.mock('../lib/carStatus', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carStatus')>()),
  fetchCarStatus: mocks.fetchCarStatus,
}))
vi.mock('../lib/carRole', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carRole')>()),
  fetchMyCarRole: mocks.fetchMyCarRole,
}))
vi.mock('../lib/carBeta', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/carBeta')>()),
  fetchCarBeta: mocks.fetchCarBeta,
}))

import { CarLinkProvider, useCarLink, type UseCarLinkOptions } from './CarLinkContext'
import { CAR_LINK_POLL_MS } from '../lib/carLinkStore'

function Probe({ name, ...options }: UseCarLinkOptions & { name: string }) {
  const link = useCarLink(options)
  return (
    <p data-testid={name}>
      {String(link.hasCar)}|{link.role ?? 'norole'}|{link.status?.soc ?? 'nostatus'}|{link.lastSeenAt ?? 'never'}
    </p>
  )
}

beforeEach(() => {
  auth.user = { id: 'u1' }
  mocks.fetchCarDevices.mockReset().mockResolvedValue(oneCar('2026-11-30T10:00:00Z'))
  mocks.fetchCarStatus.mockReset().mockResolvedValue({ vehicle_id: 'v1', soc: 77 })
  mocks.fetchMyCarRole.mockReset().mockResolvedValue('control')
  mocks.fetchCarBeta.mockReset().mockResolvedValue({ allowed: true, beta: false, request: null })
})
afterEach(() => {
  vi.useRealTimers()
})

describe('CarLinkProvider + useCarLink', () => {
  it('many consumers share one read of devices, status, role and beta', async () => {
    render(
      <CarLinkProvider>
        <Probe name="a" live />
        <Probe name="b" live />
        <Probe name="c" />
        <Probe name="d" />
        <Probe name="e" beta />
        <Probe name="f" beta />
      </CarLinkProvider>
    )
    expect((await screen.findAllByText('true|control|77|2026-11-30T10:00:00Z')).length).toBe(6)
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarStatus).toHaveBeenCalledTimes(1)
    expect(mocks.fetchMyCarRole).toHaveBeenCalledTimes(1)
    expect(mocks.fetchCarBeta).toHaveBeenCalledTimes(1)
  })

  it('reads the beta state only when a consumer asks for it', async () => {
    render(
      <CarLinkProvider>
        <Probe name="a" live />
        <Probe name="b" />
      </CarLinkProvider>
    )
    expect((await screen.findAllByText('true|control|77|2026-11-30T10:00:00Z')).length).toBe(2)
    expect(mocks.fetchCarBeta).not.toHaveBeenCalled()
  })

  it('knows nothing (hasCar null) until the first read ends, and false for a vehicle without a screen', async () => {
    mocks.fetchCarDevices.mockResolvedValue(noCar())
    mocks.fetchCarStatus.mockResolvedValue(null)
    mocks.fetchMyCarRole.mockResolvedValue(null)
    render(
      <CarLinkProvider>
        <Probe name="a" />
      </CarLinkProvider>
    )
    expect(screen.getByTestId('a').textContent).toBe('null|norole|nostatus|never')
    expect(await screen.findByText('false|norole|nostatus|never')).toBeTruthy()
  })

  it('polls only while a live consumer is mounted', async () => {
    vi.useFakeTimers()
    const tree = (live: boolean) => (
      <CarLinkProvider>
        <Probe name="a" />
        {live && <Probe name="b" live />}
      </CarLinkProvider>
    )
    const { rerender } = render(tree(true))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS)
    })
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2)
    rerender(tree(false)) // the live consumer leaves: the other one needs no polling
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 3)
    })
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2)
  })

  it('enabled:false reads nothing (signed out)', async () => {
    vi.useFakeTimers()
    render(
      <CarLinkProvider>
        <Probe name="a" enabled={false} />
      </CarLinkProvider>
    )
    await act(async () => {
      await vi.advanceTimersByTimeAsync(CAR_LINK_POLL_MS * 2)
    })
    expect(mocks.fetchCarDevices).not.toHaveBeenCalled()
    expect(screen.getByTestId('a').textContent).toBe('null|norole|nostatus|never')
  })

  it('another user gets a read of their own, never the previous one', async () => {
    const tree = () => (
      <CarLinkProvider>
        <Probe name="a" />
      </CarLinkProvider>
    )
    const { rerender } = render(tree())
    expect(await screen.findByText(/^true\|control\|77/)).toBeTruthy()
    auth.user = { id: 'u2' }
    mocks.fetchCarDevices.mockResolvedValue(noCar())
    mocks.fetchCarStatus.mockResolvedValue(null)
    mocks.fetchMyCarRole.mockResolvedValue('view')
    rerender(tree())
    expect(await screen.findByText('false|view|nostatus|never')).toBeTruthy()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(2)
  })

  it('works on its own, without a provider (a card rendered alone reads for itself)', async () => {
    auth.user = null
    render(<Probe name="solo" />)
    expect(await screen.findByText('true|control|77|2026-11-30T10:00:00Z')).toBeTruthy()
    expect(mocks.fetchCarDevices).toHaveBeenCalledTimes(1)
  })
})
