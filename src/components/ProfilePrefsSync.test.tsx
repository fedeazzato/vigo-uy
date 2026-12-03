// The car's model and color are applied once, only while the owner has none (specs/car-model-color.md, #82).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import { UserPrefsProvider, useUserPrefs } from '../context/UserPrefsContext'
import { NO_REPORT, type ReportedCar } from '../lib/vehicleFacts'

interface State {
  profile: { id: string; model: string | null; color: string | null } | null
  report: unknown
  reads: number
  updates: unknown[]
}
const mocks = vi.hoisted((): State => ({ profile: null, report: null, reads: 0, updates: [] }))

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1' }, profile: mocks.profile, refreshProfile: () => Promise.resolve() }),
}))
vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: () => ({
      update: (v: unknown) => {
        mocks.updates.push(v)
        return { eq: () => Promise.resolve({ error: null }) }
      },
    }),
  },
}))
vi.mock('../lib/vehicleFacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/vehicleFacts')>()),
  fetchReportedCar: () => {
    mocks.reads++
    return Promise.resolve(mocks.report as ReportedCar)
  },
}))

import ProfilePrefsSync from './ProfilePrefsSync'

function Probe() {
  const { model, color, clear } = useUserPrefs()
  return (
    <>
      <p data-testid="prefs">{`${model ?? '-'}|${color ?? '-'}`}</p>
      <button onClick={clear}>limpiar</button>
    </>
  )
}

const car = (over: Partial<ReportedCar>): ReportedCar => ({ ...NO_REPORT, ...over })
const EP: Partial<ReportedCar> = { model: 'E2+', trim: 3, color: 'Verde', colorIndex: 8 }

function setup(prefs: { model?: string | null; color?: string | null } = {}, profile: { model?: string | null; color?: string | null } = {}) {
  localStorage.clear()
  localStorage.setItem('vigo-prefs', JSON.stringify({ model: null, color: null, theme: null, ...prefs }))
  mocks.profile = { id: 'p1', model: null, color: null, ...profile }
  render(
    <UserPrefsProvider>
      <ProfilePrefsSync />
      <Probe />
    </UserPrefsProvider>
  )
}
const prefs = () => screen.getByTestId('prefs').textContent
const settled = () => waitFor(() => expect(mocks.reads).toBeGreaterThan(0))

beforeEach(() => {
  mocks.reads = 0
  mocks.updates = []
  mocks.report = NO_REPORT
})

describe('ProfilePrefsSync: the car reports the model and color', () => {
  it('car only: applies the model and the color once, while the owner has none', async () => {
    mocks.report = car(EP)
    setup()
    await waitFor(() => expect(prefs()).toBe('E2+|Verde'))
    // …and the mirror pushes them to the account like any choice.
    await waitFor(() => expect(mocks.updates).toContainEqual({ model: 'E2+', color: 'Verde' }))
  })

  it('differs: never overwrites what the owner chose, on this device or on the account', async () => {
    mocks.report = car(EP)
    setup({ model: 'E2', color: 'Gris' })
    await settled()
    expect(prefs()).toBe('E2|Gris')
  })

  it('the account already has a choice that this device has not adopted yet: the car does not take its place', async () => {
    mocks.report = car(EP)
    setup({}, { model: 'E2', color: 'Gris' })
    await settled()
    await waitFor(() => expect(prefs()).toBe('E2|Gris')) // the account's choice, adopted by the sync
  })

  it('agree: nothing to do', async () => {
    mocks.report = car(EP)
    setup({ model: 'E2+', color: 'Verde' })
    await settled()
    expect(prefs()).toBe('E2+|Verde')
  })

  it('applies each one on its own: a model chosen, no color yet', async () => {
    mocks.report = car(EP)
    setup({ model: 'E2' })
    await waitFor(() => expect(prefs()).toBe('E2|Verde'))
  })

  it('white is never applied silently', async () => {
    mocks.report = car({ model: 'E2', trim: 2, color: 'Blanco', colorIndex: 1 })
    setup()
    await waitFor(() => expect(prefs()).toBe('E2|-'))
  })

  it('a trim the site does not know applies nothing', async () => {
    mocks.report = car({ trim: 4, color: 'Gris', colorIndex: 5 })
    setup()
    await waitFor(() => expect(prefs()).toBe('-|Gris'))
  })

  it('two screens that disagree: nothing is applied', async () => {
    mocks.report = car({ ...EP, modelConflict: true, colorConflict: true })
    setup()
    await settled()
    expect(prefs()).toBe('-|-')
  })

  it('nothing reported (an older car, or the migration not applied): nothing changes', async () => {
    setup()
    await settled()
    expect(prefs()).toBe('-|-')
  })

  it('«Limpiar» goes back to no choice, and the next read (coming back to the tab) applies it again', async () => {
    mocks.report = car(EP)
    setup()
    await waitFor(() => expect(prefs()).toBe('E2+|Verde'))
    await waitFor(() => expect(mocks.updates.length).toBeGreaterThan(0))
    mocks.profile = { id: 'p1', model: null, color: null }
    fireEvent.click(screen.getByText('limpiar'))
    await waitFor(() => expect(prefs()).toBe('-|-'))
    const reads = mocks.reads
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await waitFor(() => expect(mocks.reads).toBeGreaterThan(reads))
    await waitFor(() => expect(prefs()).toBe('E2+|Verde'))
  })
})
