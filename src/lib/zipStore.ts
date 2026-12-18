// A minimal ZIP writer (specs/account-data-export.md E3): «stored» entries only (no compression), UTF-8 names, no ZIP64 (each file and
// the whole archive must stay under 4 GiB, far above an account's data). Enough for «Descargar mis datos» to hand over one file that
// every phone and computer opens, without a dependency. Format: PKWARE APPNOTE 6.3.x, sections 4.3.7 (local header), 4.3.12 (central
// directory) and 4.3.16 (end of central directory).

export interface ZipEntry {
  name: string
  /** Text is written as UTF-8. */
  data: string | Uint8Array
}

let crcTable: Uint32Array | null = null

/** CRC-32 (IEEE 802.3, the one ZIP uses). */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** MS-DOS time and date of a local time (two seconds of resolution, years 1980..2107). */
function dosDateTime(when: Date): { time: number; date: number } {
  const year = Math.min(Math.max(when.getFullYear(), 1980), 2107)
  return {
    time: (when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate(),
  }
}

const UTF8_FLAG = 0x0800

/** The archive's bytes. Entry names keep their order. */
export function zipStore(entries: ZipEntry[], when: Date = new Date()): Uint8Array {
  const encoder = new TextEncoder()
  const { time, date } = dosDateTime(when)
  const files = entries.map((e) => {
    const name = encoder.encode(e.name)
    const data = typeof e.data === 'string' ? encoder.encode(e.data) : e.data
    return { name, data, crc: crc32(data) }
  })
  const localSize = files.reduce((sum, f) => sum + 30 + f.name.length + f.data.length, 0)
  const centralSize = files.reduce((sum, f) => sum + 46 + f.name.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)
  let p = 0
  const u16 = (v: number) => {
    view.setUint16(p, v, true)
    p += 2
  }
  const u32 = (v: number) => {
    view.setUint32(p, v >>> 0, true)
    p += 4
  }
  const bytes = (b: Uint8Array) => {
    out.set(b, p)
    p += b.length
  }

  const offsets: number[] = []
  for (const f of files) {
    offsets.push(p)
    u32(0x04034b50)
    u16(20) // version needed: 2.0
    u16(UTF8_FLAG)
    u16(0) // stored
    u16(time)
    u16(date)
    u32(f.crc)
    u32(f.data.length)
    u32(f.data.length)
    u16(f.name.length)
    u16(0) // no extra field
    bytes(f.name)
    bytes(f.data)
  }
  const centralStart = p
  files.forEach((f, i) => {
    u32(0x02014b50)
    u16(20) // made by: 2.0, MS-DOS attributes
    u16(20)
    u16(UTF8_FLAG)
    u16(0)
    u16(time)
    u16(date)
    u32(f.crc)
    u32(f.data.length)
    u32(f.data.length)
    u16(f.name.length)
    u16(0) // extra
    u16(0) // comment
    u16(0) // disk
    u16(0) // internal attributes
    u32(0) // external attributes
    u32(offsets[i])
    bytes(f.name)
  })
  const centralLength = p - centralStart
  u32(0x06054b50)
  u16(0)
  u16(0)
  u16(files.length)
  u16(files.length)
  u32(centralLength)
  u32(centralStart)
  u16(0) // no comment
  return out
}
