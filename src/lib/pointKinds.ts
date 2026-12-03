// The three kinds of point on a planned or logged trip, with the design token of their dot and the WORD that names them
// (site-ux-audit §3.2 #5: a colour alone says nothing to a reader who cannot tell purple from blue).
// `PointDot` draws them in the page; the Leaflet markers of `TripMap` and the planner use the same colors.
export type PointKind = 'origin' | 'charge' | 'destination'

/** The marker and dot colors: the chart series for the two ends, the accent for a charging stop. */
export const POINT_COLOR: Record<PointKind, string> = {
  origin: 'var(--chart-1)',
  charge: 'var(--accent)',
  destination: 'var(--chart-2)',
}

export const POINT_WORD: Record<PointKind, string> = {
  origin: 'Origen',
  charge: 'Carga',
  destination: 'Destino',
}
