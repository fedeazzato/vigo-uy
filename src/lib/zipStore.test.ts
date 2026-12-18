import { describe, it, expect } from 'vitest'
import { crc32, zipStore } from './zipStore'

// Reads an archive back the way an unzip tool does: from the end of central directory, through the central directory, to each local
// header and its data. Checks every signature, size and CRC on the way.
function unzip(bytes: Uint8Array): { name: string; text: string; flags: number }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let p = view.getUint32(end + 16, true)
  expect(p + view.getUint32(end + 12, true)).toBe(end)
  const decoder = new TextDecoder('utf-8', { ignoreBOM: true }) // keep the BOM: it is part of the CSV files
  const out = []
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50)
    const crc = view.getUint32(p + 16, true)
    const size = view.getUint32(p + 20, true)
    const nameLength = view.getUint16(p + 28, true)
    const offset = view.getUint32(p + 42, true)
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLength))
    expect(view.getUint32(offset, true)).toBe(0x04034b50)
    expect(view.getUint16(offset + 8, true)).toBe(0) // stored
    const localName = view.getUint16(offset + 26, true)
    const data = bytes.subarray(offset + 30 + localName, offset + 30 + localName + size)
    expect(crc32(data)).toBe(crc)
    out.push({ name, text: decoder.decode(data), flags: view.getUint16(offset + 6, true) })
    p += 46 + nameLength
  }
  return out
}

describe('crc32', () => {
  it('gives the standard check value of "123456789" and 0 for nothing', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })
})

describe('zipStore', () => {
  it('writes the files in order, with UTF-8 names and contents that read back unchanged', () => {
    const files = unzip(
      zipStore([
        { name: 'datos.json', data: '{"a":1}' },
        { name: 'viajes-del-auto.csv', data: '\ufeffInicio,Fin\r\nÁrbol,ñandú' },
      ])
    )
    expect(files.map((f) => f.name)).toEqual(['datos.json', 'viajes-del-auto.csv'])
    expect(files[1].text).toBe('\ufeffInicio,Fin\r\nÁrbol,ñandú')
    expect(files.every((f) => f.flags === 0x0800)).toBe(true)
  })

  it('handles an empty file, an empty archive and bytes', () => {
    expect(unzip(zipStore([{ name: 'vacío.csv', data: '' }]))[0]).toMatchObject({ name: 'vacío.csv', text: '' })
    expect(zipStore([])).toHaveLength(22)
    expect(unzip(zipStore([{ name: 'b', data: new Uint8Array([104, 105]) }]))[0].text).toBe('hi')
  })

  it('stores the local date and time in MS-DOS form', () => {
    const bytes = zipStore([{ name: 'a', data: 'x' }], new Date(2026, 11, 18, 14, 30, 20))
    const view = new DataView(bytes.buffer)
    expect(view.getUint16(10, true)).toBe((14 << 11) | (30 << 5) | 10)
    expect(view.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (12 << 5) | 18)
  })

  it('carries a large file (a 5 000-row JSON) whole', () => {
    const big = JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ id: i, note: `viaje ${i}, "comillas"` })))
    const [file] = unzip(zipStore([{ name: 'datos.json', data: big }]))
    expect(JSON.parse(file.text)).toHaveLength(5000)
  })
})
