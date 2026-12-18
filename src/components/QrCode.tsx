import { qrPath } from '../lib/qrPath'
import styles from './QrCode.module.css'

interface Props {
  /** What the code holds (a link). */
  value: string
  /** What a screen reader hears instead of the picture. */
  label: string
}

// A QR code drawn as SVG, dark on light in both themes (cameras read it that way), with the four-module quiet zone the standard
// asks for. Used by the family invite (issue #214).
export default function QrCode({ value, label }: Props) {
  const { size, d } = qrPath(value)
  const quiet = 4
  const box = size + quiet * 2
  return (
    <svg
      className={styles.qr}
      viewBox={`${-quiet} ${-quiet} ${box} ${box}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect className={styles.light} x={-quiet} y={-quiet} width={box} height={box} />
      <path className={styles.dark} d={d} />
    </svg>
  )
}
