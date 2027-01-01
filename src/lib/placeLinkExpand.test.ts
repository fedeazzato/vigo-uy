// specs/car-navigate-b2.md R6: resolving a shared or typed text, with the expander and the search injected. Synthetic examples
// (see placeLink.test.ts).
import { describe, it, expect, vi } from 'vitest'
import { resolvePlace, type ResolveDeps } from './placeLinkExpand'
import type { FoundPlace } from './nominatimGeocoding'

const SHORT = 'https://maps.app.goo.gl/AbCdEf123456'
const EXPANDED =
  'https://www.google.com/maps/place/Plaza+Independencia/@-34.91,-56.21,15z/data=!4m6!3m5!1s0x0:0x0!8m2!3d-34.9064!4d-56.1999'
const RESULT: FoundPlace = { lat: -34.9, lon: -56.1, label: 'Tres Cruces', detail: 'Tres Cruces, Montevideo, Uruguay' }

function deps(expanded: string | null = EXPANDED, found: FoundPlace[] = [RESULT]) {
  return {
    expand: vi.fn<ResolveDeps['expand']>(() => Promise.resolve(expanded)),
    search: vi.fn<ResolveDeps['search']>(() => Promise.resolve(found)),
  }
}

describe('resolvePlace', () => {
  it('a full link is found in the browser, with no network', async () => {
    const d = deps()
    expect(await resolvePlace(EXPANDED, d)).toEqual({
      kind: 'found',
      place: { lat: -34.9064, lon: -56.1999, label: 'Plaza Independencia', detail: 'Plaza Independencia' },
    })
    expect(d.expand).not.toHaveBeenCalled()
    expect(d.search).not.toHaveBeenCalled()
  })

  it('a short link goes through place-link and is parsed again', async () => {
    const d = deps()
    const r = await resolvePlace(`Plaza Independencia\n${SHORT}`, d)
    expect(d.expand).toHaveBeenCalledWith(SHORT)
    expect(r).toMatchObject({ kind: 'found', place: { lat: -34.9064, lon: -56.1999, label: 'Plaza Independencia' } })
  })

  it('#291: an Apple Maps short link goes through place-link too; one without a place is not recognized', async () => {
    const short = 'https://maps.apple/p/AbCdEf123456'
    const d = deps('https://maps.apple.com/place?address=Montevideo&coordinate=-34.906400,-56.199900&name=Plaza%20Independencia&map=explore')
    expect(await resolvePlace(short, d)).toMatchObject({ kind: 'found', place: { lat: -34.9064, lon: -56.1999, label: 'Plaza Independencia' } })
    expect(d.expand).toHaveBeenCalledWith(short)
    expect(await resolvePlace(short, deps('https://maps.apple.com/place?place-id=I0123456789ABCDEF'))).toEqual({ kind: 'none', query: '' })
    expect(await resolvePlace(short, deps(null))).toEqual({ kind: 'none', query: '' })
  })

  it('a short link whose target has only a name: the shared name labels it, or the name is searched', async () => {
    const coords = deps('https://www.google.com/maps/@-34.9064,-56.1999,15z')
    expect(await resolvePlace(`Mi lugar\n${SHORT}`, coords)).toMatchObject({ kind: 'found', place: { label: 'Mi lugar' } })
    const named = deps('https://maps.google.com/?q=Tres+Cruces&ftid=0x1:0x2')
    expect(await resolvePlace(SHORT, named)).toEqual({ kind: 'choose', places: [RESULT] })
    expect(named.search).toHaveBeenCalledWith('Tres Cruces')
  })

  it('a short link that cannot be expanded (function missing, refused, timeout): not recognized, the name kept for the search', async () => {
    expect(await resolvePlace(`Plaza Independencia\n${SHORT}`, deps(null))).toEqual({ kind: 'none', query: 'Plaza Independencia' })
    expect(await resolvePlace(SHORT, deps(null))).toEqual({ kind: 'none', query: '' })
  })

  it('words go to the search: results to pick from, or not recognized with the words', async () => {
    expect(await resolvePlace('Tres Cruces', deps())).toEqual({ kind: 'choose', places: [RESULT] })
    expect(await resolvePlace('Lugar inexistente', deps(null, []))).toEqual({ kind: 'none', query: 'Lugar inexistente' })
  })

  it('coordinates without a name get the fallback label', async () => {
    expect(await resolvePlace('-34.9064, -56.1999', deps())).toMatchObject({
      kind: 'found',
      place: { label: 'Lugar compartido' },
    })
  })
})
