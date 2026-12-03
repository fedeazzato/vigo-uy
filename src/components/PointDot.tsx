// A flat dot in the car's chart colors with its WORD next to it: the route legend and the map popups
// (site-ux-audit §3.2 #5). Kinds, colors and words are in `lib/pointKinds.ts`.
import { POINT_COLOR, POINT_WORD } from '../lib/pointKinds'
import type { PointKind } from '../lib/pointKinds'
import styles from './PointDot.module.css'

export default function PointDot({ kind }: { kind: PointKind }) {
  return (
    <span className={styles.point}>
      <span className={styles.dot} style={{ background: POINT_COLOR[kind] }} aria-hidden="true" />
      <span className={styles.word}>{POINT_WORD[kind]}</span>
    </span>
  )
}
