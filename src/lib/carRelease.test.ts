// specs/selling-a-car.md R3 test plan: the release call and its answers, the handover choice, sharing the buyer's guide.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }))
vi.mock('./supabaseClient', () => ({ supabase: { rpc: rpcMock } }))

import {
  BUYER_CAR_STEPS,
  RELEASE_FACTS,
  RELEASE_MESSAGES,
  SELLER_CAR_STEPS,
  USED_CAR_GUIDE_PATH,
  parseHandover,
  parseReleaseAnswer,
  releaseMyCar,
  shareUsedCarGuide,
  usedCarGuideUrl,
} from './carRelease'

beforeEach(() => {
  rpcMock.mockReset()
})

describe('releaseMyCar', () => {
  it('calls release_my_car with the data option, unticked by default on the page', async () => {
    rpcMock.mockResolvedValue({ data: { ok: true, screens: 1, orders: 0, data_deleted: false }, error: null })
    expect(await releaseMyCar(false)).toEqual({ ok: true, screens: 1, dataDeleted: false })
    expect(rpcMock).toHaveBeenCalledWith('release_my_car', { p_delete_data: false })
    rpcMock.mockResolvedValue({ data: { ok: true, screens: 0, orders: 0, data_deleted: true }, error: null })
    expect(await releaseMyCar(true)).toEqual({ ok: true, screens: 0, dataDeleted: true })
    expect(rpcMock).toHaveBeenLastCalledWith('release_my_car', { p_delete_data: true })
  })

  it('says why it was refused, in words', async () => {
    rpcMock.mockResolvedValue({ data: { ok: false, reason: 'view_only' }, error: null })
    expect(await releaseMyCar(false)).toEqual({ ok: false, reason: 'view_only', message: RELEASE_MESSAGES.view_only })
    rpcMock.mockResolvedValue({ data: { ok: false, reason: 'no_vehicle' }, error: null })
    expect(await releaseMyCar(false)).toMatchObject({ reason: 'no_vehicle' })
  })

  it('before the migration is applied it says it is not available yet', async () => {
    rpcMock.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.release_my_car' } })
    expect(await releaseMyCar(false)).toEqual({ ok: false, reason: 'not_ready', message: RELEASE_MESSAGES.not_ready })
  })

  it('never throws: a network failure or an odd answer is a plain error', async () => {
    rpcMock.mockRejectedValue(new Error('Failed to fetch'))
    expect(await releaseMyCar(false)).toMatchObject({ ok: false, reason: 'error' })
    for (const odd of [null, 'x', [], { ok: true }, { ok: true, screens: -1 }, { ok: false, reason: 'other' }]) {
      expect(parseReleaseAnswer(odd), JSON.stringify(odd)).toMatchObject({ ok: false, reason: 'error' })
    }
  })
})

describe('the words', () => {
  it('reads the handover from the address, «con» by default', () => {
    expect(parseHandover('sin')).toBe('sin')
    expect(parseHandover('con')).toBe('con')
    expect(parseHandover(null)).toBe('con')
    expect(parseHandover('otra')).toBe('con')
  })

  it('says what goes and what stays, never «vehículo», never who connects next', () => {
    const all = [...RELEASE_FACTS.map((f) => `${f.title} ${f.text}`), ...SELLER_CAR_STEPS, ...BUYER_CAR_STEPS, ...Object.values(RELEASE_MESSAGES)].join(' ')
    expect(all).not.toMatch(/vehículo/i)
    expect(RELEASE_FACTS.map((f) => f.title)).toEqual(['Pantalla', 'Ubicación', 'Instalador', 'Tu historial', 'Tus claves de privacidad', 'Tu familia'])
    expect(all).not.toMatch(/nuevo dueño se llama|comprador es/i)
  })
})

describe('sharing the guide', () => {
  const original = { share: Object.getOwnPropertyDescriptor(navigator, 'share'), clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard') }
  afterEach(() => {
    for (const key of ['share', 'clipboard'] as const) {
      const d = original[key]
      if (d) Object.defineProperty(navigator, key, d)
      else Reflect.deleteProperty(navigator, key)
    }
  })

  it('builds the address from the site itself, the route in the hash', () => {
    expect(usedCarGuideUrl({ origin: 'https://example.org', pathname: '/vigo-uy/' })).toBe(`https://example.org/vigo-uy/#${USED_CAR_GUIDE_PATH}`)
  })

  it('uses the share sheet when there is one', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    expect(await shareUsedCarGuide('https://example.org/#/aprender/auto-usado')).toBe('shared')
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: 'https://example.org/#/aprender/auto-usado' }))
  })

  it('a cancelled share is not an error; without a share sheet it copies the address', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' })
    Object.defineProperty(navigator, 'share', { value: vi.fn().mockRejectedValue(abort), configurable: true })
    expect(await shareUsedCarGuide('u')).toBe('cancelled')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    expect(await shareUsedCarGuide('u')).toBe('copied')
    expect(writeText).toHaveBeenCalledWith('u')
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn().mockRejectedValue(new Error('no')) }, configurable: true })
    expect(await shareUsedCarGuide('u')).toBe('failed')
  })
})
