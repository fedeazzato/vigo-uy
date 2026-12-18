import qrcode from 'qrcode-generator'

/** The dark modules of a QR code for `value` (error correction M, the smallest version that fits) as one SVG path, and its size. */
export function qrPath(value: string): { size: number; d: string } {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const size = qr.getModuleCount()
  let d = ''
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) if (qr.isDark(row, col)) d += `M${col} ${row}h1v1h-1z`
  }
  return { size, d }
}
