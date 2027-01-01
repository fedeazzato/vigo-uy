// specs/car-navigate-b2.md R6: the shared-link parser. EVERY example below is SYNTHETIC: built from the URL shapes documented in the
// research on #256 (Google Maps URLs, Waze deep links, RFC 5870), with made-up tokens and Montevideo coordinates. None is a capture
// from a phone yet; replace or add real captures (Google Maps, Waze, WhatsApp on Android) when one exists, and mark them «captured».
import { describe, it, expect } from 'vitest'
import { decodeGeohash, decodePlusCode, findLinks, parseDms, parsePlace, sharedText, type ParsedPlace } from './placeLink'

// Plaza Independencia, Montevideo (a public square)
const LAT = -34.9064
const LON = -56.1999

// Test-only encoders, to build a geohash and a Plus Code for a known point (the decoders are checked against published values too).
function encodeGeohash(lat: number, lon: number, len = 9): string {
  const B = '0123456789bcdefghjkmnpqrstuvwxyz'
  const la = [-90, 90]
  const lo = [-180, 180]
  let even = true
  let bit = 0
  let ch = 0
  let out = ''
  while (out.length < len) {
    const r = even ? lo : la
    const v = even ? lon : lat
    const mid = (r[0] + r[1]) / 2
    if (v >= mid) {
      ch = (ch << 1) | 1
      r[0] = mid
    } else {
      ch <<= 1
      r[1] = mid
    }
    even = !even
    if (++bit === 5) {
      out += B[ch]
      bit = 0
      ch = 0
    }
  }
  return out
}

function encodePlusCode(lat: number, lon: number): string {
  const A = '23456789CFGHJMPQRVWX'
  let la = lat + 90
  let lo = lon + 180
  let res = 20
  let out = ''
  for (let i = 0; i < 5; i++) {
    const a = Math.floor(la / res)
    const b = Math.floor(lo / res)
    out += A[a] + A[b]
    la -= a * res
    lo -= b * res
    res /= 20
    if (i === 3) out += '+'
  }
  return out
}

function near(p: ParsedPlace, lat: number, lon: number, tol = 0.0005) {
  expect(p.kind).toBe('point')
  if (p.kind !== 'point') return
  expect(Math.abs(p.lat - lat)).toBeLessThan(tol)
  expect(Math.abs(p.lon - lon)).toBeLessThan(tol)
}

describe('decoders', () => {
  it('geohash: the published example and a round trip', () => {
    const p = decodeGeohash('u4pruydqqvj')! // Wikipedia's example: 57.64911, 10.40744
    expect(p.lat).toBeCloseTo(57.64911, 4)
    expect(p.lon).toBeCloseTo(10.40744, 4)
    const q = decodeGeohash(encodeGeohash(LAT, LON))!
    expect(Math.abs(q.lat - LAT)).toBeLessThan(0.0001)
    expect(Math.abs(q.lon - LON)).toBeLessThan(0.0001)
    expect(decodeGeohash('ai')).toBeNull()
    expect(decodeGeohash('6abc')).toBeNull() // «a» is not in the alphabet
  })

  it('Plus Code: the published example, a round trip, a grid digit, padding', () => {
    const p = decodePlusCode('849VCWC8+R9')! // the OLC documentation's example: 37.4220625, -122.0840625
    expect(p.lat).toBeCloseTo(37.4220625, 6)
    expect(p.lon).toBeCloseTo(-122.0840625, 6)
    const code = encodePlusCode(LAT, LON)
    const q = decodePlusCode(code)!
    expect(Math.abs(q.lat - LAT)).toBeLessThan(0.0002)
    expect(Math.abs(q.lon - LON)).toBeLessThan(0.0002)
    const g = decodePlusCode(`${code}X`)! // one more digit narrows the cell
    expect(Math.abs(g.lat - LAT)).toBeLessThan(0.0002)
    expect(decodePlusCode('849VCW00+')!.lat).toBeCloseTo(37.425, 6) // a 0.05° cell: its centre
    expect(decodePlusCode('CWC8+R9')).toBeNull() // short code: needs a locality
  })

  it('degrees, minutes, seconds', () => {
    const p = parseDms(`34°54'20"S 56°11'29"W`)!
    expect(p.lat).toBeCloseTo(-34.90556, 4)
    expect(p.lon).toBeCloseTo(-56.19139, 4)
    expect(parseDms('34° 54′ 20″ S, 56° 11′ 29″ O')!.lon).toBeCloseTo(-56.19139, 4) // O = oeste
    expect(parseDms(`56°11'29"W 34°54'20"S`)!.lat).toBeCloseTo(-34.90556, 4) // longitude first
    expect(parseDms(`34°54.333'S 56°11.483'W`)!.lat).toBeCloseTo(-34.90555, 4) // minutes only
    expect(parseDms(`34°54'20"S 35°11'29"N`)).toBeNull() // two latitudes
  })
})

describe('parsePlace: Google Maps', () => {
  it('the Maps app share: a name, then a short link (expanded by place-link)', () => {
    expect(parsePlace('Plaza Independencia\nhttps://maps.app.goo.gl/AbCdEf123456')).toEqual({
      kind: 'short',
      url: 'https://maps.app.goo.gl/AbCdEf123456',
      label: 'Plaza Independencia',
    })
    expect(parsePlace('https://maps.app.goo.gl/AbCdEf123456?g_st=iw')).toMatchObject({ kind: 'short', label: null })
    expect(parsePlace('https://goo.gl/maps/Old123Abc')).toMatchObject({ kind: 'short' })
  })

  it('a place URL: the pin «!3d!4d», not the view «@», and the name from the path', () => {
    const url =
      'https://www.google.com/maps/place/Plaza+Independencia,+Montevideo/@-34.9101,-56.2101,15z/data=!3m1!4b1!4m6!3m5!1s0x959f802b6753b221:0x3257eb39860f05a6!8m2!3d-34.9064!4d-56.1999!16s%2Fm%2F0abc12?entry=ttu'
    const p = parsePlace(url)
    near(p, LAT, LON, 1e-9)
    expect(p).toMatchObject({ label: 'Plaza Independencia, Montevideo' })
  })

  it('a country domain and accents in the name', () => {
    const p = parsePlace('https://www.google.com.uy/maps/place/Teatro+Sol%C3%ADs/@-34.9,-56.2,17z/data=!4m2!3d-34.9071!4d-56.2005')
    near(p, -34.9071, -56.2005, 1e-9)
    expect(p).toMatchObject({ label: 'Teatro Solís' })
  })

  it('only the view «@» (a shared map position)', () => {
    near(parsePlace('https://www.google.com/maps/@-34.9064,-56.1999,15z'), LAT, LON, 1e-9)
  })

  it('Maps URLs API: search and directions', () => {
    near(parsePlace('https://www.google.com/maps/search/?api=1&query=-34.9064,-56.1999'), LAT, LON, 1e-9)
    near(parsePlace('https://www.google.com/maps/dir/?api=1&destination=-34.9064%2C-56.1999&travelmode=driving'), LAT, LON, 1e-9)
    expect(parsePlace('https://www.google.com/maps/search/?api=1&query=Mercado+del+Puerto+Montevideo')).toEqual({
      kind: 'query',
      text: 'Mercado del Puerto Montevideo',
    })
  })

  it('directions in the path: the last stop', () => {
    near(parsePlace('https://www.google.com/maps/dir/-34.9100,-56.1500/-34.9064,-56.1999/@-34.90,-56.17,14z/data=!4m2!4m1!3e0'), LAT, LON, 1e-9)
  })

  it('legacy maps.google.com: q, ll, a name with ftid', () => {
    near(parsePlace('https://maps.google.com/?q=-34.9064,-56.1999'), LAT, LON, 1e-9)
    near(parsePlace('https://maps.google.com/maps?ll=-34.9064,-56.1999&z=16'), LAT, LON, 1e-9)
    near(parsePlace('https://maps.google.com/?q=loc:-34.9064,-56.1999'), LAT, LON, 1e-9)
    expect(parsePlace('https://maps.google.com/?q=Mercado+del+Puerto&ftid=0x959f8020a2b3c4d5:0x1a2b3c4d5e6f7a8b')).toEqual({
      kind: 'query',
      text: 'Mercado del Puerto',
    })
  })

  it('/maps/search/<coordinates> and a place name without coordinates', () => {
    near(parsePlace('https://www.google.com/maps/search/-34.9064,+-56.1999'), LAT, LON, 1e-9)
    expect(parsePlace('https://www.google.com/maps/place/Rambla+de+Pocitos')).toEqual({ kind: 'query', text: 'Rambla de Pocitos' })
  })

  it('a link inside a message', () => {
    near(parsePlace('Nos vemos acá https://www.google.com/maps/search/?api=1&query=-34.9064,-56.1999.'), LAT, LON, 1e-9)
  })
})

describe('parsePlace: Waze', () => {
  it('the app share: a phrase and /ul/h<geohash>', () => {
    const p = parsePlace(`Usá Waze para llegar a Plaza Independencia: https://waze.com/ul/h${encodeGeohash(LAT, LON)}`)
    near(p, LAT, LON)
    expect(p).toMatchObject({ label: 'Plaza Independencia' })
  })

  it('web links: ll, ul.waze.com with a place id, live-map directions', () => {
    near(parsePlace('https://waze.com/ul?ll=-34.9064,-56.1999&navigate=yes'), LAT, LON, 1e-9)
    near(
      parsePlace('https://ul.waze.com/ul?place=ChIJAbCdEfGhIjKlMnOp&ll=-34.90640000%2C-56.19990000&navigate=yes&utm_campaign=default&utm_source=waze_website'),
      LAT,
      LON,
      1e-9
    )
    near(parsePlace('https://www.waze.com/live-map/directions?to=ll.-34.9064%2C-56.1999'), LAT, LON, 1e-9)
    expect(parsePlace('https://waze.com/ul?q=Tres+Cruces')).toEqual({ kind: 'query', text: 'Tres Cruces' })
  })
})

// #291. The shapes: Apple's «Adopting unified Maps URLs» (documented), its older «Map Links» page and public examples of shared links.
describe('parsePlace: Apple Maps', () => {
  it('a short link (expanded by place-link), and only that host', () => {
    expect(parsePlace('Plaza Independencia\nhttps://maps.apple/p/AbCdEf123456')).toEqual({
      kind: 'short',
      url: 'https://maps.apple/p/AbCdEf123456',
      label: 'Plaza Independencia',
    })
    for (const u of ['https://maps.apple/', 'http://maps.apple/p/AbC', 'https://x.maps.apple/p/AbC', 'https://maps.apple.evil.example/p/AbC']) {
      expect(parsePlace(u), u).toEqual({ kind: 'none' })
    }
  })

  it('a place: its coordinates and its name, else its address', () => {
    const url = 'https://maps.apple.com/place?address=Plaza%20Independencia,%20Montevideo,%20Uruguay&coordinate=-34.906400,-56.199900'
    expect(parsePlace(`${url}&name=Plaza%20Independencia&map=explore`)).toEqual({ kind: 'point', lat: LAT, lon: LON, label: 'Plaza Independencia' })
    expect(parsePlace(url)).toMatchObject({ kind: 'point', label: 'Plaza Independencia, Montevideo, Uruguay' })
    expect(parsePlace('https://maps.apple.com/place?coordinate=-34.9064%2C-56.1999')).toEqual({ kind: 'point', lat: LAT, lon: LON, label: null })
    near(parsePlace('https://maps.apple.com/look-around?coordinate=-34.9064,-56.1999'), LAT, LON, 1e-9)
  })

  it('a place with only an address goes to the search', () => {
    expect(parsePlace('https://maps.apple.com/place?address=Mercado%20del%20Puerto%0AMontevideo')).toEqual({
      kind: 'query',
      text: 'Mercado del Puerto Montevideo',
    })
  })

  it('directions: where they end, never where they start or stop on the way', () => {
    near(
      parsePlace('https://maps.apple.com/directions?source=-34.9100,-56.1500&waypoint=-34.9200,-56.1600&destination=-34.9064,-56.1999&mode=driving'),
      LAT,
      LON,
      1e-9
    )
    expect(parsePlace('https://maps.apple.com/directions?source=-34.91,-56.15&destination=Teatro%20Sol%C3%ADs,%20Montevideo')).toEqual({
      kind: 'query',
      text: 'Teatro Solís, Montevideo',
    })
    near(parsePlace('http://maps.apple.com/?saddr=-34.91,-56.15&daddr=-34.9064,-56.1999&dirflg=d'), LAT, LON, 1e-9)
  })

  it('a search: the words, not the centre of the map', () => {
    expect(parsePlace('https://maps.apple.com/search?query=Tres+Cruces&center=-34.89,-56.16&span=0.05,0.05')).toEqual({
      kind: 'query',
      text: 'Tres Cruces',
    })
  })

  it('the view of the map (/frame), when there is nothing else', () => {
    near(parsePlace('https://maps.apple.com/frame?center=-34.9064,-56.1999&distance=10000'), LAT, LON, 1e-9)
  })

  it('the links before iOS 18.4: ll with the name in q, and q alone', () => {
    expect(
      parsePlace('https://maps.apple.com/?address=Plaza%20Independencia,%20Montevideo&auid=1234567890&ll=-34.906400,-56.199900&lsp=9902&q=Plaza%20Independencia&t=m')
    ).toEqual({ kind: 'point', lat: LAT, lon: LON, label: 'Plaza Independencia' })
    near(parsePlace('https://maps.apple.com/?q=-34.9064,-56.1999'), LAT, LON, 1e-9)
    expect(parsePlace('https://maps.apple.com/?q=Mercado+del+Puerto&sll=-34.9,-56.2&z=10')).toEqual({ kind: 'query', text: 'Mercado del Puerto' })
  })

  it('no place in it, or a look-alike host: not recognized', () => {
    for (const u of [
      'https://maps.apple.com/place?place-id=I0123456789ABCDEF',
      'https://maps.apple.com/guides',
      'https://maps.apple.com/?ll=0.0,0.0',
      'https://maps.apple.com.evil.example/?ll=-34.9064,-56.1999',
      'https://www.apple.com/maps/?ll=-34.9064,-56.1999',
    ]) {
      expect(parsePlace(u), u).toEqual({ kind: 'none' })
    }
  })
})

describe('parsePlace: geo:, coordinates, Plus Codes, addresses', () => {
  it('geo: URIs', () => {
    near(parsePlace('geo:-34.9064,-56.1999'), LAT, LON, 1e-9)
    near(parsePlace('geo:-34.9064,-56.1999;u=35'), LAT, LON, 1e-9)
    const p = parsePlace('geo:0,0?q=-34.9064,-56.1999(Plaza Independencia)')
    near(p, LAT, LON, 1e-9)
    expect(p).toMatchObject({ label: 'Plaza Independencia' })
    expect(parsePlace('geo:0,0?q=Av.+Italia+3000,+Montevideo')).toEqual({ kind: 'query', text: 'Av. Italia 3000, Montevideo' })
  })

  it('plain coordinates, also with spaces and a Unicode minus', () => {
    near(parsePlace('-34.9064, -56.1999'), LAT, LON, 1e-9)
    near(parsePlace('−34.9064,−56.1999'), LAT, LON, 1e-9)
    near(parsePlace('Estoy en -34.9064,-56.1999'), LAT, LON, 1e-9)
  })

  it('degrees, minutes, seconds in a text', () => {
    near(parsePlace(`34°54'23"S 56°11'60"W`), -34.90639, -56.2, 0.001)
  })

  it('a full Plus Code, with a name after it', () => {
    const code = encodePlusCode(LAT, LON)
    near(parsePlace(code), LAT, LON, 0.0002)
    const p = parsePlace(`${code} Plaza Independencia`)
    near(p, LAT, LON, 0.0002)
    expect(p).toMatchObject({ label: 'Plaza Independencia' })
  })

  it('an address or a name goes to the search; numbers without decimals are not coordinates', () => {
    expect(parsePlace('Av. Italia 3000, Montevideo')).toEqual({ kind: 'query', text: 'Av. Italia 3000, Montevideo' })
    expect(parsePlace('Calle 18, 25')).toEqual({ kind: 'query', text: 'Calle 18, 25' })
    expect(parsePlace('CWC8+R9 Montevideo')).toEqual({ kind: 'query', text: 'CWC8+R9 Montevideo' }) // short code: search
  })

  it('nothing usable', () => {
    expect(parsePlace('')).toEqual({ kind: 'none' })
    expect(parsePlace('ok')).toEqual({ kind: 'none' })
    expect(parsePlace('https://example.com/whatever')).toEqual({ kind: 'none' })
    expect(parsePlace('0.0, 0.0')).toEqual({ kind: 'none' })
    expect(parsePlace('-95.5, 10.5')).toEqual({ kind: 'none' })
  })

  it('a look-alike host is not a short link', () => {
    expect(parsePlace('https://maps.app.goo.gl.evil.example/AbCdEf')).toEqual({ kind: 'none' })
    expect(parsePlace('https://goo.gl/AbCdEf')).toEqual({ kind: 'none' })
  })
})

describe('shared fields', () => {
  it('joins title, text and url without repeats', () => {
    expect(sharedText({ title: 'Plaza', text: 'Plaza\nhttps://maps.app.goo.gl/x', url: '' })).toBe('Plaza\nhttps://maps.app.goo.gl/x')
    expect(sharedText({ title: '', text: '', url: 'https://maps.app.goo.gl/x' })).toBe('https://maps.app.goo.gl/x')
    expect(sharedText({})).toBe('')
  })

  it('finds links and trims closing punctuation', () => {
    expect(findLinks('Mirá (https://maps.app.goo.gl/x). Y geo:-34.9,-56.1')).toEqual(['https://maps.app.goo.gl/x', 'geo:-34.9,-56.1'])
  })
})
