import type { ReactNode } from 'react'

// Line icons drawn for WikiVigo in the head unit's icon style (thin rounded
// strokes in one color, gray -> white when selected): 24-unit grid, 2-unit
// stroke, round caps and joins, `currentColor`. Our own drawings, not copies
// of the car's (firmware) icons or of an icon font (specs/stock-head-unit-look.md R6).
export const GLYPHS = {
  home: (
    <>
      <path d="M4 11 12 4l8 7" />
      <path d="M6 9.5V20h12V9.5" />
      <path d="M10 20v-5h4v5" />
    </>
  ),
  community: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 19c0-3.3 2.7-5 6-5s6 1.7 6 5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17.5 14c2.2.2 3.5 1.6 3.5 4" />
    </>
  ),
  activity: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </>
  ),
  car: (
    <>
      <path d="M3 17v-4l2.2-5.1A1.5 1.5 0 0 1 6.6 7h10.8a1.5 1.5 0 0 1 1.4.9L21 13v4" />
      <path d="M3 13h18M3 17h2.5M9.5 17h5M18.5 17H21" />
      <circle cx="7.5" cy="17" r="2" />
      <circle cx="16.5" cy="17" r="2" />
    </>
  ),
  spec: (
    <>
      <rect x="5" y="4" width="14" height="17" rx="2" />
      <path d="M9 3h6v3H9z" />
      <path d="M9 11h6M9 15h6" />
    </>
  ),
  charge: <path d="M13 2 5 14h6l-1 8 8-12h-6l1-8z" />,
  route: (
    <>
      <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </>
  ),
  // Compass: the trip planner (the planner pages and the 404), distinct from Rutas' map.
  planner: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5z" />
    </>
  ),
  costs: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.8 9.4c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2s1.2 1.6 2.8 2 2.8.8 2.8 2-1.2 2-2.8 2c-1.3 0-2.4-.5-2.9-1.4M12 6.5V8M12 16v1.5" />
    </>
  ),
  maintenance: (
    <>
      <circle cx="16" cy="8" r="4" />
      <path d="M13.2 10.8 4.5 19.5" />
      <path d="M14.5 6.5 17.5 9.5" />
    </>
  ),
  parts: (
    <>
      <path d="m12 3 7.8 4.5v9L12 21l-7.8-4.5v-9z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  accessories: (
    <>
      <path d="M5 8h14l-1.2 13H6.2z" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
    </>
  ),
  tech: (
    <>
      <rect x="3" y="4" width="18" height="13" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  faq: (
    <>
      <path d="M4 5h16v11H9.5L4 20z" />
      <path d="M10 8.6a2 2 0 1 1 2.6 1.9c-.4.2-.6.5-.6 1M12 13.5v.01" />
    </>
  ),
  shield: <path d="M12 3 20 6v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z" />,
  bell: (
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="m20 20-4.6-4.6" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  guide: (
    <>
      <path d="M3 5.5c3-1.2 6-1 9 1 3-2 6-2.2 9-1v13c-3-1.2-6-1-9 1-3-2-6-2.2-9-1z" />
      <path d="M12 6.5v13" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />,
  chat: (
    <>
      <path d="M4 5h16v11H9.5L4 20z" />
      <path d="M8 9h8M8 12h5" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.9 3.6-6 8-6s8 2.1 8 6" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  warning: (
    <>
      <path d="M12 4 2.8 20h18.4z" />
      <path d="M12 10v4.5M12 17.2v.01" />
    </>
  ),
  danger: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7.5v5.5M12 16.2v.01" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.8v.01" />
    </>
  ),
  success: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.2 2.8 2.8L16 9.5" />
    </>
  ),
  // Mi Vigo glyphs (W6, #54): one concept, one glyph; each is drawn here, none is copied from the car or an icon font.
  // The Bóveda's lock; its key (the vault passkey) is `key`, the login passkey is `fingerprint`: never swap them (credentials.ts).
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 8-8M16 7l2.5 2.5M13.5 9.5 15.5 11.5" />
    </>
  ),
  license: (
    <>
      <path d="M12 17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4M7 8h10M7 12h4" />
      <circle cx="17" cy="14" r="3" />
      <path d="m15.5 16.8-.8 4.2 2.3-1.3 2.3 1.3-.8-4.2" />
    </>
  ),
  fingerprint: (
    <>
      <path d="M5.5 10a6.5 6.5 0 0 1 13 0v1.5" />
      <path d="M8.5 20c-.7-1.6-1-3.3-1-5v-4.5a4.5 4.5 0 0 1 9 0V14c0 1.9.4 3.5 1 5" />
      <path d="M12 9.5V14c0 2.2.5 4.2 1.5 6" />
    </>
  ),
  screen: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <path d="M6.5 10h5M6.5 14h3" />
      <circle cx="17" cy="12" r="2" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  chart: <path d="M4 20h16M7 17v-5M12 17V6M17 17v-8" />,
  pin: (
    <>
      <path d="M12 21s6-5.6 6-11a6 6 0 0 0-12 0c0 5.4 6 11 6 11z" />
      <circle cx="12" cy="10" r="2.2" />
    </>
  ),
  chevron: <path d="m9 5 7 7-7 7" />,
  back: <path d="m15 5-7 7 7 7" />,
  pencil: (
    <>
      <path d="M4 20l1.2-4.2L16.5 4.5a2 2 0 0 1 2.8 2.8L8 18.8z" />
      <path d="m14.5 6.5 3 3" />
    </>
  ),
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  battery: (
    <>
      <rect x="2.5" y="7.5" width="17" height="9" rx="2" />
      <path d="M21.5 10.5v3M6 12h5" />
    </>
  ),
  flask: (
    <>
      <path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" />
      <path d="M7.5 14h9" />
    </>
  ),
  guest: (
    <>
      <circle cx="7.5" cy="14.5" r="3" />
      <circle cx="16.5" cy="14.5" r="3" />
      <path d="M10.5 14.5h3M4.5 14.5 6 8h2.5M19.5 14.5 18 8h-2.5" />
    </>
  ),
  exit: (
    <>
      <path d="M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4" />
      <path d="m14 8 4 4-4 4M18 12H9" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-.6-.4-1-.7-1.5-.4-.5-.1-1.3.7-1.3H16a5 5 0 0 0 5-5c0-4.2-4-8.5-9-8.5z" />
      <path d="M7.5 12v.01M10 7.5v.01M15 7.5v.01" />
    </>
  ),
  plate: (
    <>
      <rect x="2.5" y="7" width="19" height="10" rx="2" />
      <path d="M7 12h3M14 12h3" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="m16 10 5-3v10l-5-3" />
    </>
  ),
  // The owner's privacy key (Bóveda card «Claves de privacidad»): a shield with a keyhole. Not `shield` (Datos › Privacidad), not `key` (llave de la Bóveda).
  privacyKey: (
    <>
      <path d="M12 3 20 6v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z" />
      <circle cx="12" cy="10.5" r="2" />
      <path d="M12 12.5V16" />
    </>
  ),
  download: <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" />,
  upload: <path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M5 20h14" />,
  save: (
    <>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </>
  ),
  link: (
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>
  ),
  pulse: <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  refresh: <path d="M20 11a8 8 0 0 0-14-4.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.5L20 15M20 20v-5h-5" />,
  // Site glyphs (SW-2 of the site UX audit, #94, specs/site-ux-audit.md §3.3): the 17 concepts that still drew an emoji. Same
  // style, our own drawings; none is used for two concepts and none looks like a neighbour: `plug` is the connector (the charger
  // is `charge`), `insurance` is a shield that is covered (`shield` is moderation and privacy), `bellOff` is `bell` struck out,
  // `document` has the folded corner (`spec` is the clipboard, `activity` the plain list), `code` is the brackets (`tech` is the
  // screen), `phone` is the handset (`tech` is the monitor).
  plug: (
    <>
      <path d="M9 3v4M15 3v4" />
      <path d="M6 7h12v4a6 6 0 0 1-12 0z" />
      <path d="M12 17v4" />
    </>
  ),
  network: (
    <>
      <circle cx="12" cy="5.5" r="2.5" />
      <circle cx="5.5" cy="18" r="2.5" />
      <circle cx="18.5" cy="18" r="2.5" />
      <path d="M10.6 8.2 6.9 15.3M13.4 8.2l3.7 7.1M8 18h8" />
    </>
  ),
  bellOff: (
    <>
      <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
      <path d="M4 4l16 16" />
    </>
  ),
  insurance: (
    <>
      <path d="M12 3 20 6v6c0 4.8-3.4 8-8 9-4.6-1-8-4.2-8-9V6z" />
      <path d="m8.5 12 2.5 2.5 4.5-4.5" />
    </>
  ),
  phone: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.5" />
      <path d="M12 18v.01" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="16" rx="2" />
      <path d="M4 10h16M8 3v4M16 3v4" />
    </>
  ),
  tip: (
    <>
      <path d="M9.5 17v-1.6c0-.8-.4-1.4-1-2A6 6 0 1 1 15.5 13.4c-.6.6-1 1.2-1 2V17z" />
      <path d="M10 20.5h4" />
    </>
  ),
  distance: (
    <g transform="rotate(-45 12 12)">
      <rect x="1.5" y="8.5" width="21" height="7" rx="1.5" />
      <path d="M7 8.5v3M12 8.5v4M17 8.5v3" />
    </g>
  ),
  code: <path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" />,
  cart: (
    <>
      <path d="M3 4h2.2l2.2 11h9.8l2.3-8.8H5.6" />
      <path d="M9.5 19.5v.01M16 19.5v.01" />
    </>
  ),
  package: (
    <>
      <path d="M3 4h18v3.5H3z" />
      <path d="M4.5 7.5V19a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V7.5" />
      <path d="M10 12h4" />
    </>
  ),
  document: (
    <>
      <path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  flag: <path d="M5 21V4M5 4.5h12.5l-2.5 4 2.5 4H5" />,
  thumbUp: (
    <>
      <path d="M3 10.5h4V20H3z" />
      <path d="M7 11l3.5-6.5c1.4 0 2.5 1.1 2.5 2.5V10h5.2a2 2 0 0 1 2 2.4l-1.3 6a2 2 0 0 1-2 1.6H7" />
    </>
  ),
  building: (
    <>
      <path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M3 21h18" />
      <path d="M9 8h.01M15 8h.01M9 12h.01M15 12h.01M10 21v-4h4v4" />
    </>
  ),
  camera: (
    <>
      <path d="M3 8a2 2 0 0 1 2-2h2.5L9 4h6l1.5 2H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <circle cx="12" cy="12.5" r="3.5" />
    </>
  ),
  star: <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.1 9.5l6.1-.9z" />,
  // Selling a car (specs/selling-a-car.md, #210): «Vender o entregar el auto», «Liberar el auto» and its notice. Two arrows that pass
  // each other (`refresh` turns in a circle, `undo` comes back, `exit` is leaving a group).
  handover: <path d="M4 8h14m-3-3 3 3-3 3M20 16H6m3-3-3 3 3 3" />,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof GLYPHS

export const ICON_NAMES = Object.keys(GLYPHS) as IconName[]

/** True when the string names a drawn glyph (title components also accept a plain emoji outside Mi Vigo, #54). */
export function isIconName(value: string): value is IconName {
  return Object.prototype.hasOwnProperty.call(GLYPHS, value)
}
