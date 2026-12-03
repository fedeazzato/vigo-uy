# Emoji → glyphs in the four entry forms and their cards (SW-3b of `specs/site-ux-audit.md`, issue #115)

Part of the conversion in `specs/site-ux-audit.md` §3 and §5; the concept → glyph table is §3.3 and the line-by-line inventory is `specs/site-ux-audit-emoji.md`. This document records what `SW-3b` did, where it chose, and how it stays fixed. `SW-3a` (wiki pages and data) and `SW-3c` (community views) are separate items with their own files.

## Scope

The four entry forms: `NewTripLogPage` (wizard on a phone, one form from 700 px, including the charging-stop card and the «agregar estación» block), `NewServiceEntryPage`, `NewInsuranceQuotePage`, `NewPartPurchasePage`; the shared `EntryFormShell` (`NotesField`, `RatingField`, the «Volver» link); and the cards that show their data: `TripCard` (summary, detail, full card), `ServiceEntryCard`, `InsuranceQuoteCard`, and the purchase list of `PurchaseCommunitySection` (the one line of a purchase's notes and rating, shown on the parts and accessories pages).

## What changed `[code]`

- **74 emoji replaced** (73 in the screen, 1 in a comment) in 9 files; **2 dropped with no glyph** (the labels «Categoría» and «¿Dónde?» of the purchase form: the inventory's «none»). Besides the emoji, the text characters that stood in for an icon on these screens became glyphs: **3 «←»** (`back`), **4 «▴ ▾»** (`chevron`, turned by CSS), **4 uses of «★»** (`star`).
- `LabelGlyph` (`src/components/LabelGlyph.tsx`): the glyph before a label or a line of a card, decorative (`aria-hidden`), 16 px in a form label, 14 px in the small stop-card labels and in the cards. A label's accessible name is now its words only («Fecha», not «calendar Fecha»).
- Titles use the `icon` prop of `PageHeader` (new `icon` prop on `EntryFormShell`, passed through; the title strings no longer start with an emoji). `StopField` and `RatingField` take an optional `icon`.
- **Ratings:** `StarRating` (the five buttons of the trip form) draws the `star` glyph, filled with the button's colour when chosen (CSS `fill: currentColor`; no new glyph, the decision `SW-2` left to this item). A read-only rating is `RatingStars` (`UI.tsx`): one filled star per point, named «3 de 5 estrellas» (`role="img"`), in the trip summary line, the full trip card and the purchase list.

## Concept → glyph used here (one concept, one glyph, the same in all four forms and the cards)

| Concept | Glyph | Where |
|---|---|---|
| a trip, «Ver en mapa», the map location | `route` | trip titles, «Ver en mapa», «Ubicación en el mapa» |
| a place: origin, city, zone | `pin` | Origen, Ciudad (×3), Zona de circulación |
| destination | `flag` | Destino |
| date | `calendar` | Fecha (×3), Fecha de contratación |
| distance, odometer | `distance` | Distancia, Kilometraje (×2), the distance of a trip card |
| the car | `car` | Modelo |
| battery | `battery` | Batería al salir / al llegar |
| duration, period | `clock` | Minutos cargando, Velocidad media del viaje, Período contratado |
| charger, charging energy, current | `charge` | Cargador, Energía cargada, Corriente, Paradas de carga, «Total en cargas» |
| connector type | `plug` | Conector |
| charging network | `network` | Red |
| search | `search` | Buscar cargador… |
| money | `costs` | Costo (×3), Precio, Deducible |
| notes, comment | `chat` | Notas / Nota (forms) and the note line of every card |
| a tip | `tip` | the trip's notes in the trip detail |
| rating | `star` | ¿Cómo estuvo el viaje?, the stars |
| service | `maintenance` | the service form's title and «Tipo de service», the visit line of the service card |
| a company (insurer, workshop) | `building` | Aseguradora, Taller |
| insurance | `insurance` | the insurance form's title |
| coverage | `document` | Nivel de cobertura |
| people | `community` | Conductores |
| age | `user` | Edad promedio |
| a purchase | `cart` | the purchase form's title |
| a part | `parts` | ¿Qué compraste? |
| a link | `link` | Link a la publicación |
| a photo | `camera` | Foto del producto |
| a warning | `warning` | the deductible hint |
| back, disclosure | `back`, `chevron` | «Volver», «Atrás», «Ver detalle», «Agregar detalles de batería y carga» |

Where this differs from §3.3 (the lead can change any of them):

1. **«Taller»** is `building` (a business, like «Aseguradora»), not `maintenance`: its neighbour «Tipo de service» already takes `maintenance`, and two adjacent labels with one glyph would say one concept.
2. **The distance of a trip card** (`TripCard`, was 📍) is `distance`, not `pin`: it is a number of kilometres, the same concept as «Distancia (km)» in the form.
3. **The visit line of the service card** (was ⚙️, mapped to `sliders`) is `maintenance`: it describes a service visit; `sliders` stays «settings, conditions».
4. **«Ubicación en el mapa»** follows the table (`route`, «ver en el mapa»), though a `pin` would also read; the lead may prefer it.

## Left on purpose

- **The add-on emoji of the insurance form** (🧊 🪟 🆘, labels «Incluye reparación de granizo…»): typed by a moderator in the `icon` field of the add-on (`InsuranceAddonsAdmin`), i.e. content, not interface: §3.3 «OK to keep» (a).
- **«↗»** after «Ver publicación» in `PurchaseCommunitySection`: §3.3 «OK to keep» (b).
- **Not in this item:** the reactions row (`ContentReactions`, `FollowButton`) and the emoji of `TripMap`'s popups, `LocationPicker`'s «Usar mi ubicación» and `PhotoPlaceholder` belong to `SW-3c` (community and map components), `DashboardPage`'s «✓» and «★» to Mi Vigo's own test.

## Test plan and what keeps it fixed

- `src/siteIcons.test.ts` (SW-3d) scans every source for emoji and for the marks «← ✓ ★ ▾ ▴ ↗» used as icons, with `↗` allowed after «Ver publicación», and checks that every glyph name passed exists. It replaced the stop-gap `entryFormsIcons.test.ts` that read only these ten sources.
- `src/components/EntryFormIcons.test.tsx`: `LabelGlyph` is decorative; `EntryFormShell` shows its title glyph and the back glyph and the «Notas» label is named by its words; `RatingStars` and `StarRating`; the glyphs of `InsuranceQuoteCard`, `ServiceEntryCard` and the trip summary (stars, turning chevron).
- The existing form tests query labels by their words now (the emoji prefix was removed from the strings).
- Picture: `specs/audit-images/sw3b-forms.png` (the trip form with the battery and charging details open at 1280 px, the insurance form at 390 px, the trip summaries at 390 px; the dark theme, the audit harness with fictional data; the pictograph boxes in other parts of a page are the sidebar and reactions of `SW-3a`/`SW-3c`).
