# WikiVigo site-wide UX audit: every route, phone and desktop, light and dark (issue #90)

Audit of the whole `vigo-uy` site (WikiVigo), 2026-12-03, design sub-agent, on `main` at `a3fe98c`. **Research only**: no source file changed (only this document, its emoji appendix and four small images were added), nothing was deployed, no real account was used, the car was not touched. Request: the lead's two remarks of 2026-12-03 («on the desktop it shows underlines in buttons on mouse over. Is that expected?» and «a full site UX audit… mobile and desktop… several emojis in different views», issue #90).

This is the second audit. The first one covered Mi Vigo only (`specs/my-vigo-ia.md`) and its work items (W1-W7) shipped. This one reuses its method (a rendering harness with fictional data, measured numbers, findings ranked High / Medium / Low, independently deliverable work items, decisions for the lead with defaults) and its evidence tags. **Numbering:** findings are `SF-n` (site finding, ranked), work items are `SW-n`, so they cannot be confused with the Mi Vigo audit's `F-n` / `W-n`.

**Evidence tags** (as in `docs/METHODOLOGY.md` §3): `[code]` read in source (`path:line` on `main` at `a3fe98c`); `[measured]` rendered in the harness (§0), fictional data; `[doc]` documentation; `[inferred]` reasoned from the above; `[unverified]` not checked. `[car]` is not used.

**Files of this audit:** this document; `specs/site-ux-audit-emoji.md` (the full emoji inventory, line by line); `specs/audit-images/` (three renders of the site, with fictional data, listed in §0.3).

**In short**

1. **The hover underline is not intended** and its cause is one global rule: `a:hover { text-decoration: underline }` (`src/index.css:211`) is more specific than any class that says `text-decoration: none`, so every link styled as a row, tab or chip underlines on hover unless its class repeats the override. Seven components repeat it; nine classes do not, among them the Mi Vigo hub rows, the Mi Vigo and Cuidar tabs, the area chips and the to-do rows (§2). Overriding that one rule in the harness (`a:hover { text-decoration: none }`) removed the underline from all five controls tested that have no hover rule of their own.
2. **There are 230 emoji used as icons in 50 source files** (plus 85 in 8 curated data files), 108 different ones, in page titles, card titles, form labels, buttons, notices and status marks. One concept has several emoji and one emoji has several concepts (§3). Seventeen new glyphs cover them; the other concepts already have one.
3. The site is otherwise in good shape on a phone: no horizontal overflow on any of the 50 routes rendered at 390 px, exactly one `h1` and a `main` landmark on every route, no skipped heading level, one visible focus ring everywhere, only 14 kinds of control under 44 px (§4).
4. What hurts most after the two asked-for items: **no skip link** (19 Tab stops of sidebar before the content on every desktop page), **one document title for every page**, **the 700 px breakpoint** (a tablet at 768 px gets the desktop sidebar and 528 px of content, and `/ficha-tecnica` overflows sideways there), **`/costos` on a phone** (the label column is squeezed to ~70 px and the values are clipped), and **1920 px screens**, where the content keeps its 980 px column and 42 % of the content area is empty.

---

## 0. Method and limits

### 0.1 Harness

**The harness is kept in `scripts/audit/`** (SW-14, issue #100): `bash scripts/audit/run.sh` builds the tree, serves it with the mock, renders the matrix below and prints the summary; its README says how to run it in WSL and how to add a route. The description that follows is what the audit used.

- **Build.** The unmodified app of `main` at `a3fe98c`, built with `vite build` and the public flags `VITE_CAR_REMOTE=1 VITE_CAR_LOCATION=1 VITE_VAULT_INBOX=1`, pointed at a local mock of the Supabase REST and Auth APIs with **fictional fixtures** (people «Ana», «Beto», «Carla (ejemplo)», `example.invalid` e-mail, «Ciudad A…D», one city-centre coordinate, a fake session in `localStorage`). Windows blocks the build tool natively (Application Control on rolldown), so the copy of the worktree, `npm ci`, the build and the browsers all ran **in WSL**.
- **Browser.** Playwright 1.49 with the Chromium headless shell 131, service workers blocked, `colorScheme` emulation for light and dark (the site follows the system until the owner picks), touch and mobile emulation at 390 px, `locale es-UY`.
- **Matrix.** Widths **390 / 768 / 1280 / 1920** × **light / dark** × every route (§1). Scenarios: `in` (signed in, a car connected and online, data), `out` (signed out), `new` (new account: placeholder name, no car, no data), `mod` (moderator) and `err` (every REST call answers 500). About 620 full renders, plus a second pass at 1280 and 1920 that hovered one control of each kind per page and pressed Tab through it.
- **Per page the harness measured:** headings and landmarks, controls under 43.5 px (CSS px), accessible names, text contrast over the first opaque background (WCAG ratios, large-text rule applied), text under 12 px, horizontal overflow, content box and longest line, strings with an emoji, document title, console errors, computed `text-decoration` before and during hover, focus ring and Tab order. The scripts are in the repository (`scripts/audit/`, SW-14), so the recipe above is a description, not a procedure to rebuild.

### 0.2 What this audit did not do

- **Real devices.** iOS Safari, Android Chrome and a real screen reader were not used `[unverified]`. Mobile is Chromium's emulation.
- **The car-screen mode** (`(min-width: 1900px) and (orientation: landscape) and (pointer: coarse)`, `index.css:298`) was not rendered: the 1920 px renders are a **mouse** desktop at 1920 x 1080, which keeps the normal layout by design `[code]`.
- **Emoji pictures.** The harness browser has no colour-emoji font: emoji render as blank space or an empty box, so **no picture in this audit shows an emoji view**, and the inventory comes from the source and the page text, not from pictures (the tofu in the sidebar of `mi-vigo-1920.jpg` is the missing font, not the site).
- **Contrast** covers text over flat fills only: text over gradients or images, hover and disabled states, and the 3:1 rule for icons and borders were not measured. `src/designTokens.test.ts` already guards the token pairs `[code]`.
- **Keyboard:** the Tab path was walked on every desktop route; screen-reader output was not heard.
- **Data volume.** Heights depend on the fixtures (a longer trip list makes a taller page).
- **The flags in production** (`VITE_CAR_REMOTE`, etc.) `[unverified]`, as in the first audit.

### 0.3 Images (renders of the site, fictional data, dark theme)

| File | What it shows |
|---|---|
| `specs/audit-images/hover-underline-1280.png` | Four controls with the pointer over them at 1280 px: the hub row «Controles» (title **and** its state line underlined), the tab «Mis registros», the area chip «Resumen», the to-do row |
| `specs/audit-images/mi-vigo-1920.jpg` | `/mi-vigo` at 1920 x 1080 (mouse desktop): the 980 px column in a 1680 px area |
| `specs/audit-images/costos-390.png` | `/costos` at 390 px: the squeezed label column and the clipped values (SF-8) |

---

## 1. Route inventory

`src/App.tsx` declares **45 pages and 7 redirects** `[code]`. 43 of the 45 pages were rendered; the two edit routes of the insurance and part forms (`/costos/seguro/:id/editar`, `/repuestos/:id/editar`) share their component with the new-entry route and were not rendered separately. Heights are the full page at 390 px, in screens of 844 px, with fixture data `[measured]`. «Strings with an emoji» counts the text strings of the page that carry an emoji at 1280 px, **minus the sidebar's «🔔 Notificaciones»** (on every desktop page); «Targets < 44 px» is the number of kinds of control below the site's 44 px rule at 390 px; the last column lists the controls that gain an underline when the pointer is over them (§2) `[measured]`.

| Route | Page component | Access | h at 390 | Strings with an emoji (1280) | Targets < 44 px at 390 | Hover-underlined controls (1280) |
|---|---|---|---|---|---|---|
| `/` | HomePage | public | 1.5 | 6 | 1 | communityLink |
| `/aprender` | GuidePage | public | 1.3 | 1 | 0 | — |
| `/aprender/glosario` | GlossaryPage | public | 3.2 | 1 | 1 | — |
| `/ficha-tecnica` | FichaTecnicaPage | public | 7.3 | 36 | 0 | — |
| `/carga` | ChargingPage | public | 6.8 | 19 | 3 | — |
| `/rutas` | RoutesPage | public | 6.2 | 41 | 4 | mapTrigger |
| `/rutas/planificar` | RoutePlannerPage | public | 1.2 | 1 | 3 | — |
| `/costos` | CostsPage | public | 4.5 | 21 | 3 | — |
| `/cuidar/mantenimiento` | CarePage + MantenimientoPage | public | 6.1 | 24 | 2 | pageTab |
| `/cuidar/repuestos` | CarePage + PartsPage | public | 3.4 | 13 | 0 | pageTab |
| `/cuidar/accesorios` | CarePage + AccessoriesPage | public | 4.4 | 10 | 0 | pageTab |
| `/tecnologia` | TechPage | public | 3.6 | 4 | 0 | — |
| `/faq` | FaqPage | public | 1.7 | 20 | 0 | — |
| `/novedades` | NovedadesPage | public | 1.1 | 2 | 0 | — |
| `/licencias` | LicencesPage | public | 10.3 | 11 | 1 | — |
| `/mi-vigo/preparar/que-agrega` | InstallerFeaturesPage | public (content gated) | 1.1 | 0 | 1 | back |
| `/mi-vigo/vehiculo` | VehiclePage | public | 2.3 | 0 | 1 | back |
| `/login` (signed out) | LoginPage | public | 1.1 | 2 | 1 | not scanned |
| `/comunidad` | CommunityFeedPage | public | 2.6 | 32 | 4 | — |
| `/mi-vigo` | MyVigoLayout + MyVigoHub | public | 1.8 | 0 | 0 | pageTab, areaRow, controlsLink |
| `*` (404) | NotFoundPage | public | 1.1 | 1 | 1 | — |
| `/mi-vigo/registros` | MyVigoLayout + DashboardPage | login | 2.2 | 12 | 5 | pageTab, addLink |
| `/mi-vigo/controles` | ControlesPage | login | 1.6 | 0 | 0 | pageTab, area |
| `/mi-vigo/datos` | DatosPage | login | 1.3 | 0 | 0 | pageTab, area |
| `/mi-vigo/pantalla` | PantallaPage | login | 1.8 | 0 | 0 | pageTab, area |
| `/mi-vigo/familia` | FamiliaPage | login | 1.3 | 0 | 0 | pageTab, area |
| `/mi-vigo/cuenta` | CuentaPage | login | 1.6 | 0 | 0 | pageTab, area |
| `/notificaciones` | NotificationsPage | login | 1.1 | 3 | 1 | — |
| `/mi-vigo/vincular` (and `?c=CODE`, the car's QR) | LinkCarPage | login | 1.1 | 0 | 1 | back |
| `/mi-vigo/boveda` | VaultPage | login | 2.6 | 0 | 1 | back |
| `/mi-vigo/boveda/auto?k=CODE` (the car's QR) | VaultCarPage | login | 1.1 | 0 | 0 | back |
| `/mi-vigo/configuracion` | VehicleConfigPage | login | 1.1 | 0 | 0 | back |
| `/mi-vigo/preparar` | PrepareCarPage | login | 2.8 | 0 | 1 | back |
| `/mi-vigo/preparar/archivos-google` | GoogleFilesPage | login | 3.3 | 0 | 1 | back |
| `/mi-vigo/borradores` | CarDraftsPage | login | 1.1 | 0 | 0 | back |
| `/mi-vigo/diagnosticos` | CarDiagnosticsPage | login | 1.1 | 0 | 0 | back |
| `/costos/nuevo`, `/costos/:id/editar` | NewServiceEntryPage | login | 1.4 | 8 | 1 | — |
| `/costos/seguro/nuevo` (`…/:id/editar`) | NewInsuranceQuotePage | login | 1.8 | 12 | 1 | — |
| `/viajes/nuevo`, `/viajes/:id/editar` | NewTripLogPage | login | 1.1 | 13 / 17 | 1 | addStopBtn (edit) |
| `/repuestos/nuevo` (`…/:id/editar`) | NewPartPurchasePage | login | 1.8 | 34 | 2 | — |
| `/moderacion` | ModerationPage | moderator | 2.4 | 1 | 1 | not scanned |

**Redirects** (7, all checked `[measured]`): `/guia → /aprender`, `/perfil → /mi-vigo`, `/mi-actividad → /mi-vigo/registros` (keeps `location.state`), `/mantenimiento`, `/repuestos`, `/accesorios → /cuidar/…`, `/cuidar → /cuidar/mantenimiento`.

**Gates.** Signed out, the 22 login-only routes all land on `/login` with the sentence «Para esa sección necesitás iniciar sesión. Es rápido: solo tu e-mail…» and the page they were headed to is remembered (`RequireAuth.tsx`, `state.from`, query string kept for the car's QR) `[code]` `[measured]`: a good pattern. Signed in, `/login` redirects to `/mi-vigo`. A signed-in **non-moderator on `/moderacion` is sent to `/mi-vigo` with no message** (`RequireModerator.tsx:10`) `[code]` (SF-17). Both gates render nothing while the session loads (`RequireAuth.tsx:8`, `RequireModerator.tsx:7`): a blank content area for as long as the session takes (SF-13).

**Rows worth a second look.** The long pages on a phone: `/licencias` 10.3 screens, `/ficha-tecnica` 7.3, `/carga` 6.8, `/rutas` 6.2, `/cuidar/mantenimiento` 6.1 `[measured]`. The Mi Vigo hub and its five areas are 1.3-1.8 screens each: the first audit's work paid off.

---

## 2. The lead's observation: underlines on buttons when the pointer is over them

**Answer: not expected.** Nothing in the car's look underlines a control on hover (`specs/stock-head-unit-look.md` R5 and the implementation note at line 114: buttons are pressed = 60 % alpha, hover = 85 %, rail rows hover with a fill) `[doc]`, and seven components already switch the underline off on purpose (D below). It is a bug in how one global rule interacts with the CSS Modules.

### 2.1 Cause

```
index.css:206   a        { color: var(--accent-text); text-decoration: none; }
index.css:211   a:hover  { text-decoration: underline; }          <- specificity (0,1,1)
UI.module.css:651 .areaRow { …; text-decoration: none; … }          <- specificity (0,1,0)
```

`[code]` A class selector (0,1,0) loses to `a:hover` (0,1,1). So a link styled as a row, tab or chip says `text-decoration: none` and still underlines on hover, unless **its own class also has a `:hover` rule that sets it to none again**. The ones that do (D) are correct; the ones that do not are the leaks (A). The underline is also drawn under **everything inside the anchor**: on the hub row the title and the state line («Comandos remotos activados») underline together (`hover-underline-1280.png`).

**Confirmed `[measured]`:** with the app's CSS as shipped, the pointer over the hub row, the tab «Mis registros», the Cuidar tab «Repuestos», the area chip and the to-do row changes `text-decoration-line` from `none` to `underline`; with **one rule added, `a:hover { text-decoration: none }`**, all five stay `none`. The sixth control tested («+ Nuevo service», `.addLink`) stayed underlined because it has its own explicit hover rule (B). (The «back link» probe matched another link first and is not counted.)

### 2.2 Every rule involved

**A. Leaks: anchors that look like buttons, rows, tabs or chips and have no hover override** (all measured underlining on hover at 1280 px):

| Class | File:line | Control | Where |
|---|---|---|---|
| `.pageTab` | `UI.module.css:627-639` | the tabs «Mi auto / Mis registros» and «Mantenimiento / Repuestos / Accesorios» (`PageTabs`) | `/mi-vigo`, `/mi-vigo/registros`, `/cuidar/*` (and the area pages, which sit inside the same layout) |
| `.areaRow` | `UI.module.css:651-670` | the hub rows (Controles, Datos, Pantalla y mejoras, Familia, Cuenta…) | `/mi-vigo` |
| `.area` | `AreaHeader.module.css:58-80` | the area chips (≥ 900 px) | the five area pages |
| `.back` | `AreaHeader.module.css:7-14` | «‹ Mi Vigo» and the other back links (via `touch.module.css .link`) | 11 routes |
| `.action` | `HubTodo.module.css:15-31` | the to-do rows | `/mi-vigo` |
| `.controlsLink` | `CarStatusCard.module.css:26` | «Ventanas y límite de carga: abrir Controles ›» | `/mi-vigo` |
| `.touchLink` | `accountCards.module.css:31`, `CarDevicesCard.module.css:69` | «Conectar la pantalla» | `/mi-vigo/pantalla` |
| `.communityLink` | `HomePage.module.css:22` | «Ver toda la comunidad →» | `/` |
| `.footerLink` | `Layout.module.css:208-222` | the sidebar footer: «Notificaciones», «Cerrar sesión» (a `<button>`), «Licencias», «Código en GitHub» (this one has an **explicit** hover underline, so it belongs to B as well) | every desktop page |

**B. Explicit `:hover { text-decoration: underline }` on a control** (someone wrote it on purpose, probably copying the link style):

| Class | File:line | Control |
|---|---|---|
| `.addLink` | `DashboardPage.module.css:33` | «+ Nuevo service», «Descargar planilla» (`/mi-vigo/registros`) |
| `.stationMapBtn` | `CommunityStations.module.css:180` | «🗺️ Ver en mapa» (station cards) |
| `.mapTrigger` | `TripCard.module.css:115` | «🗺️ Ver en mapa» (trip cards) |
| `.summaryToggle:hover .summaryHint` | `TripCard.module.css:240` | «Ver detalle ▾» |
| `.addStopBtn` | `NewTripLogPage.module.css:71` | «+ Agregar parada» |
| `.footerLink` | `Layout.module.css:219` | sidebar footer |

**C. Text buttons that are underlined at rest** (a second, different «link look»; 13 rules in 10 files; none are in the car's look): `ContentReactions.module.css:46` (`.commentsToggle` «💬 Comentarios») and `:89` (`.commentDelete`), `UI.module.css:610` (`.clearRating`), `VehicleEditor.module.css:142` (`.clearBtn`), `accountCards.module.css:68` (`.removeLink` «Quitar»), `CuentaPage.module.css:5` (`.dismissBtn`), `LoginPage.module.css:40` (`.linkBtn`), `NewTripLogPage.module.css:54` (`.removeStopBtn`), `:88` (`.addStationBtn`), `:217` (`.discardBtn`), `listPatterns.module.css:73` (`.actionLink` «Editar», «Eliminar»), `HubTodo.module.css:57` (`.all`), `VehiclePage.module.css:14` (`.inlineLink`).

**D. Already correct (`:hover` sets it back to none):** `buttons.module.css:31` (every car button, so `<Link className="primary">` is fine), `Layout.module.css:114` (rail rows), `:343` (Registrar sheet rows), `:446` (phone header buttons), `:492` (tab bar), `GuideLinks.module.css:37` (the guide cards), `HomePage.module.css:19` (`.communityCtaBtn`, whose comment says «links keep no underline on hover»). Seven patches in four files: the problem was seen and fixed one component at a time, and the new Mi Vigo components missed it.

**What is fine and should stay:** plain links inside sentences (anchors with no class: for example the 59 glossary and text links counted at 390 px on 14 routes) underline on hover, and that is the right behavior for them. Today they underline **only** on hover, which also means that a link inside a paragraph is told apart from the text by colour alone at rest (WCAG 1.4.1) `[inferred]`.

### 2.3 Intended behavior and recommended rule (one question for the lead first, §7)

| Kind of link | At rest | Pointer over it |
|---|---|---|
| Link **inside a sentence** (class-less `<a>` in `p`, `li`, `dd`, `td`) | accent colour **and a thin underline** | the line gets thicker |
| Row, tab, chip, card, back link, sidebar link, text button | no underline | the surface changes (the car's `--fill-hover`, or 85 % opacity for a filled button); **never** an underline |
| Filled buttons | as today | as today (85 %) |

**Recommended rule** (one change in `index.css`, then deleting the 6 explicit hover rules (B) and the 13 at-rest rules (C) above):

```css
a { color: var(--accent-text); text-decoration: none; }          /* no global :hover underline */
:where(p, li, dd, td, figcaption) a:not([class]) {               /* links in running text only */
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 0.18em;
}
:where(p, li, dd, td, figcaption) a:not([class]):hover { text-decoration-thickness: 2px; }
```

`:where()` adds no specificity, so a class can still turn it off. The text buttons of C become one shared look (`touch.module.css .textButton`: accent colour, no underline, `--fill-hover` on hover, the ring on focus). **A test to keep it so**, in the style of `touchTargets.test.ts` (it reads the style sheets as text): fail on a global `a:hover`, on `text-decoration: underline` outside the allow-listed running-text rule, and on any `:hover` rule that sets an underline (`SW-1`). jsdom cannot hover, so the stylesheet is the thing to test.

**As built (SW-1, issue #106, lead decision Q1 = a, 2026-12-03).** `a:hover` is gone; `index.css` underlines only `:where(p, li, dd, td, figcaption, span) a:not([class])` (1 px, 2 px under the pointer; `span` was added because four class-less links in the audit routes sit in a `span`: «Planificá tu viaje» on `/carga` and `/rutas`, «Aforo» on `/costos`, the issues link on `/licencias`). A link in a sentence that has a class for another reason takes `styles/textLink.module.css .inline` (the two «¿Hay una más nueva?» notes and «Conectar la pantalla»; the 13th at-rest rule, `VehiclePage .inlineLink`, moved there instead of being deleted). The other 12 at-rest rules (C) and the 6 hover rules (B) are deleted: the text buttons compose `touch.module.css .textButton` (accent colour, 14 px, no underline, `--fill-hover` under the pointer, 44 px), the sidebar footer links get the hover fill, and the trip row hint dims to 85 %. `src/linkUnderline.test.ts` fails on a global `a:hover` text decoration, on an underline outside those two places and on any `:hover` that sets one.

### 2.4 Focus, keyboard and the other states

- **Focus ring.** One rule, `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }` (`index.css:229`) `[code]`; the first 14 Tab stops of each of the 50 routes all showed a 2 px solid outline `[measured]`. Controls with their own ring: `.pageTab`, `.areaRow`, `.area`, `.action`, switches and segmented options (`UI.module.css`, `AreaHeader.module.css:75`, `HubTodo.module.css:35`) `[code]`. **Gap:** the site-search field has `outline: none` and no replacement on the field or its row (`SiteSearch.module.css:40`) `[code]`: the focused field shows only the caret (SF-14).
- **Skip link and order.** There is no skip link `[code]` (no «Saltar al contenido» anywhere). On a signed-in desktop page the keyboard crosses **19 stops before the first control of the content**: the search button (1), the four primary links, the nine guide links (14 in the sidebar nav), then «Notificaciones», «Cerrar sesión», the theme group (one stop), «Código en GitHub» and «Licencias». That count was **19 on each of the 46 routes whose content has a control** (the other three, `/ficha-tecnica`, `/tecnologia` and `/novedades`, have none; the `/login` run, which redirects when signed in, is not counted) `[measured]`; a moderator has one more `[code]`. On a phone the sidebar is `display: none`, so the cost is desktop and tablet only (SF-3).
- **Order inside the content.** Pressing Tab through the first 14 content stops of those routes, the order was the reading order: the controls of a two-column card grid are visited row by row, the heuristic's 1-2 «backward» steps per page were neighbours on the same row or the return to the sidebar footer, not out-of-order controls `[measured]`. No positive `tabindex` anywhere `[measured]`. A native date field takes four stops (day, month, year, picker) and its picker button shows no ring: that is the browser's control, not the site's `[measured]`.
- **Registrar sheet and search dialog.** Both are `role="dialog"`, close with Escape, and the sheet closes on the backdrop; **neither traps focus nor returns it to the button that opened it**, and neither sets `aria-modal` (`Layout.tsx:113-120, 322`; `SiteSearch.tsx:49, 99`) `[code]`; not exercised with a screen reader `[unverified]` (SF-14).
- **Hover, active, disabled.** Filled buttons: 85 % on hover, 60 % on press, 30 % disabled, `cursor: not-allowed` on the disabled ones (`buttons.module.css`) `[code]`, consistent on every button scanned `[measured]`. **No hover feedback at all** (cursor pointer, nothing changes): the trip card's expand row (`.summaryToggle`), the switch rows (`.switchRow`), the star-rating buttons, and «¿Hay una más nueva?» `[measured]`. Labels and links inside `label` elements that look clickable show the default cursor (`label._stationLabel`, `label._label`): fine, they are labels.
- **Tap/hover parity.** No content depends on hover: there are no `:hover` rules that show or hide anything and no mouse-enter handlers in `src` `[code]`; the only `title` attributes on controls (the phone header buttons) are doubled by `aria-label` `[code]`.

---

## 3. Emoji

Full line-by-line list: `specs/site-ux-audit-emoji.md`. Scan: every `.ts`, `.tsx`, `.css`, `.json` and `.html` file under `src/` (tests and the generated database types excluded), every grapheme that is an `Extended_Pictographic`, a regional-indicator pair or one of a short list of typographic marks, with the string it sits in `[code]`.

### 3.1 Numbers

| | Count |
|---|---|
| Emoji used as an icon or decoration in the interface (`.tsx`/`.ts`) | **230**, in **50 files** |
| Emoji in curated data files (`src/data/*.json`) | **85**, in **8 files** (`ficha-tecnica` 30, `tech-faq` 22, `parts` 11, `accessories` 8, `licences` 5, `installerFeatures` 4, `mantenimiento` 4, `charging` 1) |
| Different pictographs | **108** |
| Emoji only in code comments (not shown) | 3 |
| Typographic marks counted separately (`→ ← ↗ ★ ✓ ▾ ▴`) | 52 |
| Mi Vigo's hub and five area pages | **0** (the W6 scan test, today `siteIcons.test.ts`, keeps it so); the only emoji on them are the sidebar's |

By kind (an estimate from the shape of each line `[inferred]`): form labels and field names ≈ 83, other text (buttons, links, chips, status, popups) ≈ 59, card titles and `icon` fields ≈ 34, page titles ≈ 23, notices ≈ 10, section headings ≈ 10, strings in `lib/` ≈ 11 (the notification icons, the login passkey, the car-release admin texts).

Where they are most dense, at 1280 px, counting strings: `/rutas` 41, `/ficha-tecnica` 36, `/repuestos/nuevo` 34, `/comunidad` 32, `/cuidar/mantenimiento` 24, `/costos` 21, `/faq` 20, `/carga` 19 `[measured]`. **Every desktop page** also carries «🔔 Notificaciones» and two flags in the sidebar (`Layout.tsx:148, 194, 240`).

**Mi Vigo's neighbours that still have emoji** (the W6 test lists its sources, and these were not on the list): «Mis registros» (`/mi-vigo/registros`: `TripCard`, `ServiceEntryCard`, `ContentReactions`, `FollowButton`, 12 strings), the sidebar (`Layout.tsx`), `FirmwareCard.tsx:49` («🧩 Versiones de software de la pantalla», on `/novedades`), the login page (`LoginPage.tsx:175, 202`), `NotificationsPage` and `notifications.ts:38-48`.

### 3.2 Why this is a defect and not only taste

1. **Two icon systems.** `Icon.tsx` has 55 line glyphs in the car's style; the same site draws 108 different colour pictures next to them. The car is flat gray with one amber accent (`stock-head-unit-look.md`); a red 🔴 or a yellow 🛡️ is the loudest thing on the page `[inferred]`.
2. **One concept, several emoji; one emoji, several concepts** (`my-vigo-ia.md` F-11 «one icon per concept»): 📍 = a place, a city, an origin, «usar mi ubicación» and the distance of a route; 🌐 = the community **and** a charging network; 🛡️ = insurance **and** moderation; 🔌 = a connector, a charger, a station card, V2L, the networks admin, a charge-draft notification and an accessories category; 💬 = a note, a comment and a conversation; 🗺️ = a trip, the Rutas page and «Ver en el mapa»; ⚡ = charging, power, current and consumption; 🛠️ / 🔧 / 🧰 / 🔩 = service, maintenance, care, parts.
3. **Platform-dependent rendering.** The regional-indicator pair 🇺🇾 (`Layout.tsx:148, 240`, `charging.json`) has no glyph on Windows, where it shows as the letters «UY» `[inferred]` (known platform behavior, not tested here); in the harness it shows an empty box. Newer pictographs (🪫 🪞 🪑 in the data files) are missing on older Android and Windows 10 `[inferred]`.
4. **Screen readers read the picture's name.** Most emoji sit inside the text of the label or the heading, not in an `aria-hidden` span, so `<label>📅 Fecha</label>` is announced with the emoji's name `[inferred]` from how the accessible name is built; only `TripCard`, `RoutesPage` and the card titles hide them (`aria-hidden`).
5. **Colour carries the meaning** in the dashboard warning lights (`ficha-tecnica.json`: 🔴 danger, 🟡 warning, 🟢 ok, each next to a `severity` field) and in the route legend (🟣 origin, 🟠 charge stop, 🔵 destination, in text and in map popups): a colour-blind reader cannot tell them apart, and the word «Peligro / Atención» is only in `severity`, not shown next to the dot `[code]`.

### 3.3 Concept → proposed glyph (one concept, one icon)

Existing glyphs of `iconGlyphs.tsx` are reused whenever the concept already has one (the sheet, the rail and Mi Vigo already use them). **New glyphs: 17** (the set grows from 55 to 72), each named for its concept.

| Concept | Emoji today (count) | Glyph | New? |
|---|---|---|---|
| trip, Rutas, «ver en el mapa» | 🗺️ (17) | `route` (the folded map, as the rail and the Registrar sheet use it) | |
| warning | ⚠️ (15), 🚨 (1) | `warning` / `danger` | |
| a place: city, origin, «usar mi ubicación» | 📍 (14), 📌 (1) | `pin` | |
| connector type, V2L | 🔌 (3 «Conector», 1 V2L card) | **`plug`** | **new** |
| a charger, charging energy, a station card, a charge draft, «Redes de carga» | 🔌 (6, plus 4 in data files: accessories, maintenance, FAQ) | `charge` | |
| note, comment | 💬 (9) | `chat` | |
| the car | 🚗 (8), 🚙 (1) | `car` | |
| charging, power, current, consumption | ⚡ (8) | `charge` | |
| community | 🌐 (4 of 8: titles), 👥 (2) | `community` | |
| charging network (field «Red») | 🌐 (4 of 8) | **`network`** | **new** |
| service, maintenance, care | 🛠️ (7), 🔧 (3), 🧰 (1) | `maintenance` | |
| parts | 🔩 (3), the 11 category icons of `parts.json` | `parts` | |
| follow, notifications | 🔔 (7) | `bell` | |
| stop following | 🔕 (2) | **`bellOff`** | **new** |
| insurance (a policy) | 🛡️ (3 in code: `CostsPage`, the insurance form title ×2) | **`insurance`** (the sheet's «Un seguro» uses `shield` today) | **new** |
| moderation, privacy | 🛡️ (`ModerationPage`; 2 data items: the installer's safety item, a FAQ) | `shield` | |
| battery | 🔋 (6), 🪫 (1) | `battery` | |
| money: cost, price, deductible | 💰 (6), 💸 (2) | `costs` | |
| trip planner | 🧭 (5) | `planner` | |
| phone app | 📱 (5: Tecnología, a network's app) | `tech` for the page, **`phone`** for «the network's app» | **new** |
| date, interval | 📅 (5), 🗓️ (2) | **`calendar`** | **new** |
| tip, idea | 💡 (5), 🧠 (1) | **`tip`** | **new** |
| distance, odometer | 📏 (4), 📐 (1) | **`distance`** | **new** |
| duration, period, «ocupado», «vence» | ⏳ (4), ⏱️ (3) | `clock` | |
| beta | 🧪 (3) | `flask` | |
| software of the screen | 🧩 (`FirmwareCard`) | `screen` | |
| our own code (Licencias) | 🧩 (`LicencesPage`; 1 more is an accessories category in data) | **`code`** | **new** |
| purchase | 🛒 (3) | **`cart`** | **new** |
| a release, a version | 📦 (3) | **`package`** | **new** |
| a document: coverage, licences, legal | 📄 (3), 📜 (1), ⚖️ (1) | **`document`** | **new** |
| ranking, destination | 🏁 (3) | **`flag`** | **new** |
| «Me sirvió» | 👍 (2) | **`thumbUp`** | **new** |
| an insurer, a company | 🏢 (2) | **`building`** | **new** |
| a photo | 📷 (1), 🖼️ (1) | **`camera`** | **new** |
| a rating | ⭐ (1), `★` text (6) | **`star`** | **new** |
| home charging | 🏠 (1) | `home` | |
| settings, conditions | ⚙️ (3) | `sliders` | |
| search | 🔎 (2) | `search` | |
| edit, name | 📝 (2) | `pencil` | |
| spec sheet, annual fee | 📋 (2) | `spec` | |
| statistics | 📊 (2) | `chart` | |
| done, chosen | ✅ (2) | `success` | |
| info | ℹ️ (2) | `info` | |
| sign in | 🔑 (1: login title) | `user` (as the sheet's «Iniciá sesión para registrar»); `key` stays the Bóveda's | |
| login passkey («Entrar sin código») | 👆 (1) | `fingerprint` | |
| stop, kill switch | 🛑 (2) | `danger` | |
| guest mode | 🕶️ (1) | `guest` | |
| beta/rollback, refresh | ↩️ (1), 🔄 (1) | `undo`, `refresh` | |
| failed, did not work | ❌ (1) | `danger` | |
| the crash screen | 😵 (1) | `danger` | |

**Not an icon, so not a glyph:** the 🔴 🟡 🟢 of the warning lights and 🟣 🟠 🔵 of the route legend become a **status dot made with CSS** in `--danger` / `--warning` / `--success` and `--chart-1` / `--accent` / `--chart-2`, **with the word next to it** (the data already has `severity`); the medals 🥇 🥈 🥉 become a number badge; 🇺🇾 is deleted (the brand line already says «Uruguay»); the weather and food-like data emoji (🌧️ ❄️ 🌬️ 🐎 💯 🤖 🪑…) in `tech-faq.json`, `mantenimiento.json` and `parts.json` have no concept to draw and are dropped, **except** the 11 part categories, which take `parts` (or each its own glyph if the lead wants, §7).

**OK to keep:** (a) emoji that a person types into their own text (trip notes, comments, names, the moderators' insurance-add-on `icon` field `InsuranceAddonsAdmin.tsx:132`): content, not interface; (b) the typographic marks `→` between two places (`A → B` is stored text, `trip-title-arrow-separator.md`) and `↗` after an external link, as the Mi Vigo test already allows; (c) the arrows `←` of «← Volver» / «← Atrás» and the `✓` of «Copiado ✓» / «Viaje guardado ✓» and the `▾ ▴` of «Ver detalle ▾» are text standing in for an icon: **replace** them (`back`, `check`, `chevron`) in the same pass; Mi Vigo's back link already uses the `back` glyph.

### 3.4 How to keep it fixed

`miVigoIcons.test.ts` (W6) reads a hand-listed set of Mi Vigo sources. Once the rest is converted, the same test should scan **every** `.tsx` under `src/` with a short allow-list (the four allowed cases above, each with its reason), so a new emoji fails CI (`SW-3d`). The glyph names are checked against `ICON_NAMES` already. `CardTitle` and `PageHeader` accept an emoji string today (`UI.tsx:57`, «Any other string is an emoji»); once nothing passes one, narrowing the prop type to `IconName` makes the compiler enforce it. **Done by `SW-3d`: §13.**

---

## 4. Findings, ranked

Severity as in the first audit: **High** hurts most visitors every visit or blocks someone; **Medium** hurts some, or costs time; **Low** is polish.

### High

**SF-1. The global hover underline leaks into controls** (the lead's observation). §2. Nine classes (A) plus six explicit rules (B), on the hub of Mi Vigo, its tabs, the Cuidar tabs, the area chips, back links, to-do rows, the sidebar footer and several cards. `[code]` `[measured]`. **Fix:** one rule and one test (§2.3, `SW-1`).

**SF-2. 230 emoji used as icons next to a 55-glyph icon set** (the lead's second remark). §3. `[code]` `[measured]`. **Fix:** 17 new glyphs and a conversion in four independent steps (`SW-2`, `SW-3a-d`).

**SF-3. No skip link; 19 Tab stops before the content on every desktop page.** §2.4. `[code]` `[measured]`. 19 stops on each of 46 routes `[measured]`. One «Saltar al contenido» link, visible on focus, is the standard fix (WCAG 2.4.1) `[doc]`. Inside the content the order follows the page (§2.4). Also: the Registrar sheet and the search dialog neither trap nor return focus (SF-14).

### Medium

**SF-4. One document title for all 45 pages.** `index.html:11` sets «Wiki Vigo Uruguay ⚡» and nothing changes it per route (no `document.title` anywhere in `src`) `[code]`; every one of the 50 routes reported the same title `[measured]`. The tab, the browser history, the bookmark and the screen reader's page announcement cannot tell «Carga» from «Costos» (WCAG 2.4.2) `[doc]`; the emoji in the title is also an emoji (§3). **Fix:** one `useDocumentTitle` in `Layout` from the route's `h1` text, «Carga · Wiki Vigo Uruguay» (`SW-4`).

**SF-5. The 700 px breakpoint is too low for a tablet.** The desktop sidebar (240 px) appears at 701 px and the phone bars disappear (`Layout.module.css:381`); at **768 px the content is 528 px wide**, the nav list needs to scroll, and `/ficha-tecnica` **overflows sideways to 812 px** (`div._priceValue`, the price tile) `[measured]` (no route overflows at 390). The sidebar footer (account, theme, links, credit, ≈ 220 px) also leaves the nav list room for about nine of its thirteen rows at 800 px of height, so the list scrolls inside the sidebar at 1280 x 800 `[measured]`. **Fix:** switch the layout at 900 px (the area chips already wait for 900) and give the price tile `min-width: 0` (`SW-5`).

**SF-6. `/costos` on a phone: the label column is squeezed and the values are clipped.** In «Costo por kilómetro» and the charging-cost rows the description («Casa — valle (00–07 hs) — estimación con precios de UTE de noviembre 2026») gets a column of about 70 px beside a `nowrap` price; «/km» is cut by the card edge `[measured]` (`costos-390.png`). Same family, smaller: the three-tile stats grid breaks words («Desenchuf-ado», `/mi-vigo/controles`), and the header row of «Mis registros» wraps its two text buttons onto two 11-px lines `[measured]`. **Fix:** stack label above value below 480 px (`SW-5`).

**SF-7. At 1920 px 42 % of the content area is empty and some lines are too long.** The content stays at **980 px** from 1100 px up (`Layout.module.css:261`) in a 1680-px area: 350 px of nothing on each side, so the hub, Carga and Costos look like a phone column in a field `[measured]` (`mi-vigo-1920.jpg`). The 65-character cap applies to `main p` only (`index.css:283`): lists and table text reach **110-123 characters per line** on `/licencias`, `/mi-vigo/boveda`, `/mi-vigo/preparar`, `/mi-vigo/preparar/archivos-google` and `/mi-vigo/registros` `[measured]`. **Fix:** cap `li` too; decide whether wide screens get two columns (§7, `SW-8`). The car-screen mode is a separate, deliberate layout and is not touched.

**As built (SW-8, issue #109, Q6).** `index.css` caps `main p`, `main li:not([class])` and `main dd` at `65ch` from 1100 px (the class-less list items are the prose bullets; a list item with a class is a row or a card and keeps its width; there is no table with running text any more, so `td` is not capped). Longest line, rendered at 1280 and 1920 px (they are identical: the column stays 980 px): `/licencias` description values 138 → 72 and list items 91 → 63, `/mi-vigo/preparar` list items 143 → 65, `/mi-vigo/preparar/archivos-google` 115 → 68, the glossary definitions 130 → 72, the Vehículo notes 98 → 82. Not capped (not lists or tables, so outside this item): the text of alert banners (`/ficha-tecnica`, `/carga`, `/costos`, `/cuidar/*`, `/licencias`: 117-142 characters) and the 900-1100 px range, where `main p` is not capped either. No two-column hub.

**SF-8. Touch targets (44 px).** 14 kinds of control, 190 instances, under 44 px at 390 px; the first audit fixed Mi Vigo and the site-wide rule has no test beyond Mi Vigo's classes `[measured]` `[code]` (`touchTargets.test.ts` lists the Mi Vigo style sheets only):

| Control | Size | Routes | Under 24 px (WCAG 2.5.8)? |
|---|---|---|---|
| «👍 Me sirvió» (`.likeBtn`) | 79 x 36 | 8 | no |
| «💬 Comentarios» (`.commentsToggle`) | 91 x 15 | 8 | **yes (15)** |
| «Editar» / «Eliminar» (`.actionLink`) | 32 x 44 / wide x 44 | 2 | no (width 32) |
| «+ Nuevo service» (`.addLink`) | 75 x 21 | 2 | **yes (21)** |
| «Descargar planilla» | 109 x 16 | 2 | **yes (16)** |
| CLTC / NEDC / WLTP (`.segOption`) | 52 x 38 | 3 | no |
| the rating stars (`.starBtn`) | 23 x 26 | 1 | **yes (23)** |
| «← Volver», «← Atrás» (`.backBtn`) | 55 x 32 / 48 x 32 | 6 | no |
| «🗺️ Ver en mapa» (`.mapTrigger`) | 94 x 15 | 1 | **yes (15)** |
| «Ver toda la comunidad →» (`.communityLink`) | 132 x 15 | 1 | **yes (15)** |
| «¿Hay una más nueva?» (inline) | 298 x 35 | 1 | inline, exempt |
| inline links inside a sentence («Comunidad» in the glossary and tips) | 31 x 14 | 14 | inline, exempt |

`SW-6`: one shared text-button/link class with 44 px, and the test extended from «the Mi Vigo list» to «every class that is a button or a link».

**As built (SW-6, issue #107).** The 14 kinds are 44 px high: the text buttons and links through `touch.module.css .textButton` / `.link` (SW-1), and now `.likeBtn` («Me sirvió», «Seguir»), the segmented options (`.segOption`: the control keeps its 44 px height and look, the 3 px inset of the selected fill is now a transparent border of the thumb), `.starBtn` (a row of 44 px targets), `.backBtn`, `.communityLink` and «← Rutas» (new `.backLink`; a class-less link on its own line had taken the running-text underline). A rendered scan of the 50 routes at 390 px found 95 controls in 9 kinds under 44 px before and none after (the hidden skip link, the URL links inside the licence list and one link at the end of a sentence are not targets of this rule). `touchTargets.test.ts` now parses every `.tsx` and fails for any `<button>`, `<a>`, `<Link>` or `<NavLink>` with a module class under 44 px that is not in its short, justified `EXEMPT` list.

**Follow-up (the sidebar on a touch tablet, issue #138, found by re-running the harness on `main`).** The scan of SW-6 was a phone scan (390 px), where the sidebar is hidden. The sidebar shows from 901 px, chosen by width, so a tablet in landscape gets it with 42 px guide links and 27-36 px footer links `[measured]`; the exemption «a mouse pointer» in `touchTargets.test.ts` was an assumption `[inferred]`. Both are 44 px under `@media (min-width: 901px) and (max-width: 1899px) and (pointer: coarse)` (`Layout.module.css`); a mouse keeps the compact rail and the car-screen mode (≥ 1900 px, coarse) is not reached. The same change puts `white-space: nowrap` on `.footerLink`: «Cerrar sesión» wrapped onto two lines at 1280 px `[measured]`. `touchTargets.test.ts` reads the media block. Not verified: a real tablet (the check is a style-sheet test and a coarse-pointer emulation).

**SF-9. Contrast: one real failure in the light theme, and a lot of 11 px.** Text/background pairs measured over flat fills: **0 failures in dark; in light, one**: the selected area chip («Controles», `.area.areaActive`, `AreaHeader.module.css:58-82`) is `#614d40` on the tan `#c39f84` = **3.26:1** for 14 px text (needs 4.5:1), on 5 routes `[measured]`. The day-theme note in `stock-head-unit-look.md` already says text on the selected fill uses the darker `#47382f` (`--text-on-fill-selected`, 4.6:1); this chip does not use it `[code]`. Separately, **11-px text is used for the tab bar labels, every badge («Oficial», «Comunidad», «Advertencia», «Requiere service») and several hints** (250 tab-bar labels and about 110 badges across the 50 routes at 390) `[measured]`: it passes the ratio but is the smallest text on a phone (the car's own «hint» size is 11-12 px, R4 table) `[doc]`; decide the floor (§7).

**As built (SW-7, issue #108, lead default Q5).** The selected and the hovered area chip set `color: var(--text-on-fill-selected)`: 3.26:1 became 4.59:1 by day (measured in the harness; dark 7.85 became 10.86). `designTokens.test.ts` has a new «text on the selected fill» group: every rule that paints `--fill-selected` must set that text role (the pair itself was already in `TEXT_PAIRS`; the gap was that no test looked at the style sheets). `src/textSize.test.ts` enforces the floor: no `font-size` under 12 px except five labels listed with their reason (`.badge`, `.tabLabel`, `.bellCount`, `.typeChip`, `.bestTag`), none under 11 px at all. Moved from 11 / 10 px to 12 px (readable hints, notes and labels): price and charge notes, the leaderboard counts, the colour names under the swatches, the small form label, the sidebar credit and the diagnostics log. `.bestTag` went from 10 to 11 px.

**SF-10. Two competing «text button» looks.** 13 rules underline small buttons at rest (C in §2.2) while the rest of the site's text controls (rail, sheet, tab bar, hub rows) have none; the same «Editar» is an underlined link on the trip card and a filled button elsewhere. Part of `SW-1`.

**SF-11. A failed fetch is shown as an empty list.** `/novedades`: when the releases fetch fails (`notes === null`) the page says «Todavía no hay novedades. Cuando salga una versión nueva… la vas a ver acá.» (`NovedadesPage.tsx:62-64`) `[code]`, which is what the `err` scenario showed `[measured]`; the other pages tested in `err` do say «Algo falló de nuestro lado. Revisá tu conexión y probá de nuevo.» (`/comunidad`, `/notificaciones`, `/mi-vigo/registros`) `[measured]`. A wrong state is worse than a blank one. `SW-9`.

**SF-12. Forms: the error is far from the field.** The four entry forms (service, trip, part, insurance; 14 `noValidate` forms in all) show **one** `FormError` at the top (it scrolls into view and is `role="alert"`, which is right) but mark no field: `aria-invalid` / `aria-describedby` appear in 3 files only, and no field receives focus `[code]`. On a long form, the person reads «Escribí el costo solo con números» and has to find which box. Labels are all linked (`htmlFor`) and the keyboard types are right (`inputMode`, `autoComplete="email"` and `"one-time-code"` on the login) `[code]`. `SW-10`.

### Low

**SF-13. Loading and gate states are blank or generic.** Every lazy page shows the same four-bar skeleton (`Layout.tsx:312`), with `aria-busy` and no text; `RequireAuth` and `RequireModerator` return `null` while the session loads, so a deep link paints an empty content area first `[code]`. Pages that fetch (`Novedades`, drafts, Mi Vigo cards) use the same `Skeleton`, so none says what is loading `[code]`. `SW-9`.

**SF-14. Interaction polish.** The search field has no focus ring (§2.4); the Registrar sheet and the search dialog do not trap or restore focus; four controls have no hover feedback (§2.4). `SW-13`.

**SF-15. «Licencias» and «Código en GitHub» are not reachable from a phone.** They live only in the desktop sidebar footer (`Layout.tsx:225-236`, the sidebar is hidden at ≤ 700 px) and in a raw anchor inside the signed-in install guide (`PrepareCarPage.tsx:172`) `[code]`. The page carries the licence obligations of the bundled software (`LicencesPage`), so it should be one tap from the guide on a phone. `SW-12`.

**SF-16. Copy.** No «tú» forms were found in the interface (every imperative is voseo: «Iniciá», «Registrá», «Tocá», «Volvé»; the matches of a search for the tú forms were third-person verbs) `[code]`; the vault and passkey terms follow `specs/vault-keys.md` (the old «clave de la dashcam» survives only in `errors.ts:32-47`, which maps the database message to the new text, on purpose) `[code]`. What is inconsistent: **the product's name** is «Wiki Vigo» (sidebar, `Layout.tsx:147`), «Wiki Vigo Uruguay» (phone header, title, home) and «WikiVigo» (installer texts, Bóveda, the planner: `installerFeatures.json` 10, `VaultPage.tsx` 6, `RoutePlannerPage.tsx` 2, `ocmStations.ts` 4); the first audit's «Mi vehículo» vs «Tu Vigo» still shows in the messages of `errors.ts` (3), `carRemote.ts`, `carGuest.ts`, `VehicleCard.tsx`, `PlateField.tsx`; buttons say «Iniciar sesión» (infinitive) and sentences say «Iniciá sesión», which is the right split but is worth writing down. `SW-11`.

**SF-17. A non-moderator on `/moderacion` is redirected to `/mi-vigo` with no explanation** (`RequireModerator.tsx:10`) `[code]`; a moderator who lost the role, or a bookmark, lands on a page that does not say why. `SW-9`.

**SF-18. Cuidar tu Vigo repeats itself.** `h1` «Cuidar tu Vigo», then the tab bar, then an `h2` with the same words as the tab («Mantenimiento») and the page's own intro, on three tabs `[measured]`. Minor, but it costs the first screen on a phone. Part of `SW-5`.

**What is already good (kept out of the work list on purpose):** on all 50 routes exactly one `h1`, a `main` landmark, no skipped heading level, no unnamed control, no image without `alt` `[measured]`; no horizontal overflow at 390 px on any route; one focus ring; filled buttons with a coherent hover/press/disabled set; empty states that say what to do next (`Todavía no registraste nada. Sumá tu primer…`, `/mi-vigo/borradores`, `/notificaciones`) in the `new` scenario `[measured]`; the sign-in gate that explains itself and remembers the destination; no hover-only content; the form keyboards and autocomplete hints; the emoji-free Mi Vigo.

### 4.1 Light and dark

The two themes differ only by tokens: the layouts, heights and hover sets were identical at every width `[measured]`. The only light-only failure is SF-9. Emoji in light render as in dark. The Claro / Oscuro picker and the phone's one-tap toggle both work and were not otherwise tested.

### 4.2 Per-route findings, grouped

| Group | Routes | Findings |
|---|---|---|
| Home and guides | `/`, `/aprender`, `/aprender/glosario`, `/ficha-tecnica`, `/tecnologia`, `/faq`, `/licencias`, `/novedades` | SF-2 (titles and card titles), SF-4; `/ficha-tecnica` SF-5 (overflow at 768) and SF-2 (the warning lights, §3.2 #5); `/licencias` SF-7 (123 characters per line) and SF-15; `/novedades` SF-11; `/faq` has 22 question emoji that are decoration (§3.3) |
| Charging, routes, costs | `/carga`, `/rutas`, `/rutas/planificar`, `/costos` | SF-2 (`/rutas` 41, the legend dots), SF-6 (`/costos`), SF-8 (map trigger, 15 px), SF-1 (`mapTrigger`) |
| Cuidar | `/cuidar/*` (+3 redirects) | SF-1 (tabs), SF-18, SF-2 |
| Community and activity | `/comunidad`, `/mi-vigo/registros` | SF-2 (32 / 12 strings), SF-8 (likes, comments, the table's text buttons), SF-10, SF-1 (`addLink`), SF-7 (110 characters) |
| Mi Vigo hub and areas | `/mi-vigo`, `/controles`, `/datos`, `/pantalla`, `/familia`, `/cuenta` | SF-1 (the lead's case: rows, tabs, chips, to-do), SF-9 (the selected chip in light), SF-6 (a word breaks in a stat tile); otherwise the cleanest pages of the site |
| Mi Vigo tasks | `/vincular`, `/boveda`, `/boveda/auto`, `/configuracion`, `/preparar`, `/preparar/archivos-google`, `/borradores`, `/diagnosticos`, `/vehiculo`, `/preparar/que-agrega` | SF-1 (back link), SF-7 (123 characters on three), otherwise clean; the Bóveda copy follows `vault-keys.md` |
| Entry forms | `/costos/nuevo`, `/costos/seguro/nuevo`, `/viajes/nuevo`, `/repuestos/nuevo` and the edit routes | SF-2 (8-34 emoji each, almost all in labels), SF-12, SF-8 (the star rating) |
| Account | `/login`, `/notificaciones` | SF-2 (🔑, 👆, the empty-state sentence «🔔 Avisarme si falla»), SF-16 («Iniciar sesión» / «Iniciá sesión»); the OTP flow has the right input hints |
| System | `*` (404), the error boundary, the offline banner | SF-2 (🧭, 😵, 🔄 in the crash screens); the 404 says what to do and links home |
| Admin | `/moderacion` | SF-2 (the section headings and ⚠️), SF-17; the page has a good heading outline (`h1` + seven `h2`) |

---

## 5. Prioritized work list

**Status (2026-12-04):** every item below is merged. The re-check and what is left are in §19.

| Item | Issue | Pull request | As built |
|---|---|---|---|
| SW-1 | #106 | #117 | §2.3 |
| SW-2 | #94 | #111 | §8 |
| SW-3a | #114 | #120 | §11 |
| SW-3b | #115 | #127 | §14 |
| SW-3c | #113 | #126 | §12 |
| SW-3d | #130 | #133 | §13 |
| SW-4 | #96 | #112 | §9 |
| SW-5 | #98 | #118 | §10 |
| SW-6 | #107 | #129 | SF-8 |
| SW-7 | #108 | #122 | SF-9 |
| SW-8 | #109 | #132 | SF-7 |
| SW-9 | #101 | #116 | §15 |
| SW-10 | #102 | #123 | §16 |
| SW-11 | #103 | #128 | `CLAUDE.md` (names), `copy.test.ts` |
| SW-12 | #104 | #125 | §17 |
| SW-13 | #105 | #131 | §18 |
| SW-14 | #100 | #119 | §0.1, `scripts/audit/README.md` |

Every item is **issue-sized**, has a **severity** (the highest finding it fixes), the **area of the code** to name in the issue (this repository has no `area:*` labels; the methodology's labels would have to be created, or the area written in the body), and a **delivery** (all are web deploys, no migrations). Order = suggested order. Suggested issue type and Priority in brackets.

| # | Item | Fixes | Severity | Area | Size | Notes |
|---|---|---|---|---|---|---|
| **SW-1** | **One underline rule**: delete `a:hover { underline }`, add the running-text rule, remove the 6 explicit hover rules and the 13 at-rest rules, one shared text-button look, add the stylesheet test (§2.3) | SF-1, SF-10 | High | global CSS, `UI.module.css`, `touch.module.css`, ~12 module files | S-M | `Bug`, `High`. **Needs the answer of §7 Q1.** Verify with the harness hover scan (must list zero control classes) |
| **SW-2** | **Add the 17 glyphs** to `iconGlyphs.tsx` (§3.3) and widen `Icon.test.tsx` | SF-2 | Medium | `Icon.tsx` | S-M | `Feature`, `Medium`. Drawn in the existing 24-unit, 2-unit-stroke style; prerequisite of SW-3 |
| **SW-3a** | Emoji → glyphs in the public wiki pages: page titles, card titles, section headings, the `icon` fields of `src/data/*.json`, the sidebar bell and flags, `ErrorBoundary`, 404 | SF-2 | Medium | pages + `Layout` + data JSON | M | The curated JSON change is data, not code (`CONTENT-MIGRATION.md` tracker: check it) |
| **SW-3b** | Emoji → glyphs in the four entry forms and the cards that show their data (`TripCard`, `ServiceEntryCard`, `InsuranceQuoteCard`, `EntryFormShell`): labels get a glyph or none | SF-2 | Medium | forms | M | Labels without any icon are acceptable: the label is the icon's job |
| **SW-3c** | Emoji → glyphs in the community, station and reaction views (`CommunityStations`, `StationPickerModal`, `ContentReactions`, `FollowButton`, `notifications.ts`, `RoutePlannerPage` legend → CSS dots, `VehicleLeaderboard` medals → number badge, the car-release admin) | SF-2 | Medium | community components | M | The route legend and warning lights get **words** next to the dots (§3.2 #5) |
| **SW-3d** | Make the emoji scan test site-wide with the allow-list; narrow `CardTitle`/`PageHeader` `icon` to `IconName` | SF-2 | Medium | tests | S | Last, after a-c |
| **SW-4** | **Skip link and per-route document title** | SF-3, SF-4 | High / Medium | `Layout.tsx` | S | `Feature`, `High` for the skip link. A test per page title would be a list of 45; test the hook and the mapping source instead |
| **SW-5** | **Layout fixes**: move the sidebar breakpoint to 900 px (re-check the car-screen query and the 900 px area chips), `/ficha-tecnica` price tile overflow, `/costos` and tile rows stacking under 480 px, stat tiles no word-break, drop the repeated `h2` in Cuidar | SF-5, SF-6, SF-18 | Medium | `Layout.module.css`, `CostsPage`, `FichaTecnicaPage`, `StatGrid` | M | `Bug`, `Medium`. Needs §7 Q4. Re-run the 390 / 768 / 1280 renders |
| **SW-6** | **Touch targets site-wide**: shared 44 px text-button/link class for the 14 kinds; extend `touchTargets.test.ts` to every class that is a button or a link | SF-8 | Medium | module files | M | Rating stars become a 44 px row |
| **SW-7** | **Contrast**: selected area chip in light uses `--text-on-fill-selected`; decide and enforce the text-size floor | SF-9 | Medium | `AreaHeader.module.css`, tokens | S | Add the chip pair to `designTokens.test.ts`; the 11-px floor is §7 Q5 |
| **SW-8** | **Wide screens**: cap list/table line length at 65 characters; optional two-column hub | SF-7 | Medium | `index.css`, hub | S (cap) / M (columns) | Columns need §7 Q6 |
| **SW-9** | **States**: Novedades error ≠ empty; one `Skeleton` with a visible/announced «Cargando…»; a loading placeholder in `RequireAuth`/`RequireModerator`; a sentence for the non-moderator redirect | SF-11, SF-13, SF-17 | Medium | `NovedadesPage`, `UI.tsx`, gates | S-M | `Bug` for Novedades |
| **SW-10** | **Field-level form errors** in the four entry forms: `aria-invalid`, `aria-describedby`, focus the first invalid field | SF-12 | Medium | forms | M | Share one helper with `FormError` |
| **SW-11** | **Copy**: one spelling of the product's name; the leftover «vehículo» strings; write the infinitive/voseo rule in `CLAUDE.md` | SF-16 | Low | strings | S | Needs §7 Q7 |
| **SW-12** | **Licencias and the GitHub link reachable on a phone** | SF-15 | Low | `GuidePage` footer or Mi Vigo › Cuenta | S | Needs §7 Q8 |
| **SW-13** | **Interaction polish**: ring on the search field, focus trap and focus return for the Registrar sheet and the search dialog (`aria-modal`), hover feedback on the four controls | SF-14 | Low | `Layout`, `SiteSearch`, cards | M | Verify with a real keyboard and screen reader (not done here) |
| **SW-14** | **Keep the harness**: commit the mock and the capture scripts under `scripts/audit/` with a README, so the next audit starts from a command | all | Low | `scripts/` | S | `Task`, `Low`. **Done** (#100): `scripts/audit/` with its README; fictional data only, no screenshots or `node_modules` committed |

`SW-1` and `SW-4` are independent of everything else and can go first and in parallel; `SW-2` before `SW-3*`; `SW-3a-c` are independent of each other (different files) and can be built by three workers at once; `SW-5` and `SW-6` touch many module files and should be merged one at a time.

---

## 6. What was not done, and by whom

- Real-device and screen-reader checks (SF-3, SF-14 ask for them): the lead or a tester with a phone and VoiceOver / TalkBack.
- The car-screen layout at 1920 x 970 with `pointer: coarse`: not rendered here; check it on the head unit or a touch tablet after `SW-5`, because the sidebar breakpoint is touched.
- The live site was not browsed (production flags and real data volumes unknown).
- (At the time of the audit no issues were opened; each work item has its issue now, see the table at the head of §5.)

---

## 7. Decisions for the lead (one question first; the defaults apply to the rest unless you say otherwise)

**Q1 (first, it blocks `SW-1`): which links keep an underline?** See `specs/audit-images/hover-underline-1280.png` for what the hover does today.

- **(a) Recommended and the default:** only a link **inside a sentence** is underlined (thin at rest, thicker on hover). Rows, tabs, chips, cards, back links, sidebar links and text buttons are never underlined; they change surface on hover like the rest of the car's look. The 13 underlined text buttons lose their line and keep their accent colour.
- (b) Nothing is ever underlined, links in sentences included (closest to the car; the link is told apart by colour alone, which the web guidelines advise against, WCAG 1.4.1).
- (c) Keep today's behavior for text-like controls («Quitar», «Editar», «Ver en mapa») and fix only the rows, tabs and chips.

**Defaults that apply without an answer (each is a decision that is yours to change):**

| # | Decision | Default |
|---|---|---|
| Q2 | Emoji scope | Replace every emoji that is an icon or decoration, in code **and** in the curated data files (`icon` fields become glyph names; the question emoji of the FAQ and the weather / food-like data emoji are dropped, not replaced); keep emoji typed by people and the `A → B` and `↗` marks |
| Q3 | The 11 part categories of `parts.json` | All use the single `parts` glyph (one concept: parts). The alternative is one glyph each (tires, lights, mirror, window…), which is 8-11 more drawings |
| Q4 | Sidebar breakpoint | Move it from 700 to 900 px, so a tablet in portrait gets the phone layout |
| Q5 | Smallest text | 12 px for text the owner has to read (badges, tab labels may stay 11 px as they are labels of icons); the car's own hint size is 11-12 px |
| Q6 | Wide screens (≥ 1500 px) | Keep the 980 px reading column and cap list lines at 65 characters; **no** two-column layout now |
| Q7 | The product's name | «WikiVigo» in running text and installer texts; the header keeps «Wiki Vigo Uruguay» as the site's full name |
| Q8 | Licencias on a phone | A «Licencias y código fuente» link at the end of «Aprender» (not in the tab bar) |
| Q9 | Per-route document titles | «Carga · Wiki Vigo Uruguay» (page, then the site) and no emoji in the title |
| Q10 | Skip link | Yes, «Saltar al contenido», visible on keyboard focus only |

Nothing here is merged, deployed or opened as an issue; each answer changes one item of §5.

---

## 8. SW-2 as built (issue #94)

The 17 glyphs of §3.3 are in `src/components/iconGlyphs.tsx` (55 → 72), with the audit's names, and `Icon.test.tsx` covers them (24 grid, 2-unit round stroke, `currentColor`, decorative, something to draw, no two names with one drawing, 72 in all). **No emoji was replaced and no screen changed**: the glyphs are unused until `SW-3a-d`. Picture: `specs/audit-images/icon-glyphs-72.png` (all 72, light and dark, 24 px gray, 48 px, and 20 px on the selected-tab tile; the new ones are in bold with «nuevo»; rendered in the harness of §0 with the tokens of `index.css`).

| Glyph | Concept (one only) | Drawing | Told apart from |
|---|---|---|---|
| `plug` | connector type, V2L | two-pin plug with its cord | `charge` (the bolt: a charger, energy) |
| `network` | charging network (field «Red») | three linked nodes | `community` (people), `link` (chain) |
| `bellOff` | stop following | `bell` with a slash | `bell` |
| `insurance` | an insurance policy | shield with a check | `shield` (moderation, privacy), `privacyKey` (shield with a keyhole), `success` (circle) |
| `phone` | a network's phone app | upright handset | `tech` (the monitor) |
| `calendar` | date, interval | page with two rings and a header line | `clock` |
| `tip` | tip, idea | light bulb | `info` |
| `distance` | distance, odometer, dimensions | diagonal ruler | `plate` (flat plate), `chart` |
| `code` | our own code (Licencias) | `</>` | `tech`, `screen` |
| `cart` | purchase | cart with two wheels | `accessories` (the bag) |
| `package` | a release, a version | box with lid | `parts` (hexagon) |
| `document` | coverage, licences, legal | page with a folded corner | `spec` (clipboard), `activity` (plain list) |
| `flag` | ranking, destination | pennant on a pole | `pin` (a place) |
| `thumbUp` | «Me sirvió» | thumb and cuff | — |
| `building` | an insurer, a company | office block with windows and door | `home` |
| `camera` | a photo | camera body with lens | `video` |
| `star` | a rating | five-point outline star | — (a filled variant for a selected rating is `SW-3b`/`SW-6`'s to decide) |

**Reading size and contrast** `[measured]` in the picture: every new glyph is recognisable at 20 px on the selected tile and at 24 px in gray, in both themes. Glyphs take `currentColor`, so they sit in the text roles that `designTokens.test.ts` already guards (`--text-secondary` on `--surface`, `--text-title` on `--selected-bg`); **no new background was introduced and no pair was added**. The 3:1 rule for icons was not measured on the final screens (none uses them yet) `[unverified]`.

---

## 9. SW-4 as built (issue #96): skip link and document titles

- **Skip link** (Q10): `Layout.tsx` renders «Saltar al contenido» as the first element of the shell, a `<button>` (not a `#contenido` anchor: the app routes on the URL hash) in the car's primary button look, visible only while it has keyboard focus. It focuses `<main tabIndex={-1}>`, which has no focus ring of its own.
- **Titles** (Q9, changed by the lead on 2026-12-03): the format is **«Página · WikiVigo»**, not «Página · Wiki Vigo Uruguay»; no emoji; `index.html` says «WikiVigo» until the app starts. One mapping, `src/lib/routeTitles.ts`, one hook, `src/lib/useDocumentTitle.ts` (mounted in `Layout`). `routeTitles.test.ts` reads `App.tsx` and fails when a page route has no title (or a title has no route), so a new page needs one line there.

---

## 10. SW-5 as built (issue #98): layout fixes

- **Breakpoint** (Q4): the sidebar gives way to the phone header and tab bar at **900 px** (`@media (max-width: 900px)` in `Layout.module.css`; the sidebar shows from 901 px). Everything that sits above the tab bar moves with it: `OfflineBanner`, `UpdateCard` and the save toast of `DashboardPage`. The area buttons of Mi Vigo already waited for 900 px and stay. The car-screen query (`min-width: 1900px … pointer: coarse`) is untouched and its viewport is far above 900 px (rendered at 1920 x 970 with a touch screen: the rail stays). `MOBILE_QUERY` (the trip form's 3-step wizard) stays at 700 px: it is the form's own breakpoint, not the layout's. `layoutBreakpoint.test.ts` keeps the four rules in step.
- **Price rows** (`/ficha-tecnica`, `/costos`): a value wraps inside 60 % of its row (`min-width: 0`, no `nowrap`) instead of pushing the row wider than its card; under 480 px the label sits above its value on a full-width row.
- **Stat tiles**: the compact grid of the hub (`CarNowSummary`) stacks two and one under 480 px like the other grid, and its value no longer has `overflow-wrap: anywhere`, so «Desenchufado» keeps its whole line.
- **Cuidar tu Vigo** (SF-18): the three tab pages keep their `h2` in the outline and for screen readers (`PageHeader hideTitle`) but it is not drawn: it repeated the tab above it.

---

## 11. SW-3a as built (issue #114)

The public wiki pages, the curated data, the sidebar, the crash screen and the 404 wear line glyphs. **165 emoji removed** from 36 source and data files (in the files this item owns) `[measured]` with the scan of §3 (re-run on this branch): **102 became a glyph** of `iconGlyphs.tsx`, **27 became a CSS status dot** (the warning lights) and **36 were dropped** with nothing in their place (below). 20 emoji remain in files that `SW-3b` and `SW-3c` own (below).

**What changed**

| Place | Before | After |
|---|---|---|
| Page titles (`PageHeader`) | 21 titles started with an emoji | the `icon` prop (`charge`, `route`, `costs`, `faq`, `spec`, `guide`, `home`, `community`, `maintenance`, `parts`, `accessories`, `tech`, `bell`, `shield`, `user`, `document`, `info`, `planner`...) |
| Card titles, section headings | emoji strings | glyph names; a heading that is not a `CardTitle` (`CommunityCarData`, the community ranking) uses the new `InlineIcon` |
| Lines of text (tips, disclaimers, route distance, «Copiar enlace», the cost conditions) | emoji before the sentence | `InlineIcon` (16 px, `currentColor`, decorative) |
| `src/data/*.json` `icon` fields (56) | emoji | 32 glyph names (`IconName` in `types.ts`), 24 removed (below); `src/data/iconFields.test.ts` checks that every `icon` is a glyph and that no data file has an emoji |
| `ficha-tecnica.json` warning lights (27) | 🔴 🟡 🟢 | `icon` field removed; `StatusDot` (a CSS circle in `--danger` / `--warning` / `--success`) before the name, **with the severity word in the badge of the same row** (the data already had `severity`) |
| Sidebar | `🔔 Notificaciones`, `Uruguay 🇺🇾`, `Amantes de la Vigo 🇺🇾` | the `bell` glyph; both flags deleted (the brand line says «Uruguay») |
| `ErrorBoundary`, 404 | 🔄 😵 🧭 | `refresh`, `danger`, `planner` |
| `SiteSearch` result rows, `PhotoPlaceholder` | 🛠️ 🗺️ 🔩, 📷 | `maintenance`, `route`, `parts`; `camera` |
| «Copiar enlace» (FAQ) | `✓` and 🔗 | `check` and `link` glyphs |

**Decisions applied (the audit's defaults, §7 Q2 and Q3):** the 11 part categories all use `parts`; the FAQ question emoji are dropped (the `icon` field is removed from `FaqEntry` and from the 19 questions, and the empty `faqIcon` rule); the weather and food-like data emoji are dropped.

**Dropped, not replaced (36):** the 19 FAQ question emoji; the `icon` of «Otros accesorios» (✨), «Climatización» (❄️) and the three voice groups of Licencias (🗣️ 🎙️ 🎧: there is no glyph for voice); 🍃 (efficiency league heading), 🔥 (comparison with fuel), 🌡️ («Uso en condiciones severas»); the flags (3); the `⚠️` inside a text of `accessories.json` («Ojo:» in its place); `🚗` in a moderation line; the 🔔 inside two quoted button names of «Notificaciones», the `🧭` before the planner links of «Carga» and «Rutas» (the `Alert` already draws an info glyph). `CardTitle` shows a title with no glyph when the `icon` is absent, so these cards have a title with no picture next to cards that have one: if the lead wants each of them to have one, the candidates are `chat` (voice), `accessories` (Otros), `sliders` (conditions), `info` (Climatización); they were left out because the audit lists them as «none».

**Not touched, on purpose (other items):** `NewTripLogPage`, `NewServiceEntryPage`, `NewPartPurchasePage`, `NewInsuranceQuotePage`, `TripCard`, `ServiceEntryCard`, `InsuranceQuoteCard`, `EntryFormShell` (`SW-3b`); `CommunityStations`, `StationPickerModal`, `ContentReactions`, `FollowButton`, `notifications.ts` and the fallback bell at `NotificationsPage` line 81, the legend and the buttons of `RoutePlannerPage`, `TripMap`, `VehicleLeaderboard`, the admin components (`SW-3c`, #113). One line in `NewPartPurchasePage` changes (the category `<option>` printed `{c.icon} {c.title}`, which would now print a glyph name; an `<option>` holds text only, so `purchaseCatalog.ts` no longer carries the icon). **Not owned by any item yet**, for `SW-3d`: `LocationPicker` (📍), `PurchaseCommunitySection` (💬), `SendToCarButton` (🚗), `InsuranceProvidersAdmin` (🏢 ⚠️), the dead `LOGIN_PASSKEY.emoji` of `credentials.ts`, and the typographic marks (`→ ← ✓ ★ ▾ ▴`).

**Verified** in WSL: `npm run type-check`, `npm run lint`, `npx vitest run` (160 files, 1914 tests, after merging main with SW-4, SW-5 and SW-14), `npx vite build`; and 18 routes rendered with the audit harness at 390 and 1280 px, dark theme, fictional data: no emoji in the text of any page except the ones owned by `SW-3b`/`SW-3c`. Picture: `specs/audit-images/sw3a-emoji-wiki-390.png` (home, Carga, the warning lights, Accesorios, the 404 at 390 px). **Not verified:** light theme, 768 px, the screen reader announcement (decorative glyphs are `aria-hidden`; the dot is `aria-hidden` and the word is in the badge) `[unverified]`.

---

## 12. SW-3c as built (issue #113)

The community, station, reaction and admin views wear line glyphs from `iconGlyphs.tsx` (no new glyph was needed). **77 emoji removed** from 16 source files (counted against `main` after `SW-3a`, which had already converted `CommunityCarData`, `SiteSearch`, `PhotoPlaceholder`, `FirmwareCard` and the page titles): 64 became a glyph, 9 became a CSS dot with its word, 3 became a number badge, 1 was dropped (🛑 in «KILL SWITCH ·», the words stay). **2 left on purpose** (audit §3.3 «OK to keep»): the `🧊` placeholder of the moderators' add-on icon field (an example of what a person types) and the `↗` after «Ver publicación» (typography). `src/siteEmojiCommunity.test.ts` reads the converted files and fails on any other emoji, and on a glyph name that does not exist (`SW-3d` widens it to every file).

| View | Was | Is |
|---|---|---|
| `CommunityStations` (cards, filters, form) | 🗺️ 🌐 📍 🔌 ⚡ 📝 💬 📱 💡 ⚠️ ✅ ❌ ⏳ 🔔 🔕 | `route`, `network`, `pin`, `plug` (the connector), `charge` (power, current, a network's card), `pencil`, `chat`, `phone`, `tip`, `warning`, `success`, `danger`, `clock`, `bell`, `bellOff` |
| `StationPickerModal`, `LocationPicker` | 🗺️ 🌐 📍 ✅ | `route`, `network`, `pin`, `success` |
| `ContentReactions`, `FollowButton`, `PurchaseCommunitySection` | 👍 💬 🔔 🔕 | `thumbUp`, `chat`, `bell`, `bellOff` |
| `notifications.ts` (`NOTIFICATION_ICON` is now a record of `IconName`) | 11 emoji | `warning` `chat` `thumbUp` `car` `maintenance` `undo` `charge` `flask` `flask` `guest` `clock`; the fallback is `bell` |
| Route legend (`RoutePlannerPage`) and the map popups (`TripMap`) | 🟣 🟠 🔵 | `PointDot`: a flat CSS dot in `--chart-1` / `--accent` / `--chart-2` **and the word** «Origen» / «Carga» / «Destino» (`lib/pointKinds.ts` holds the tokens and words; the Leaflet markers use the same tokens) |
| `VehicleLeaderboard` | 🥇 🥈 🥉 | a 28 px number badge for every place; the first three on the selected fill |
| Admin: `CarReleasesAdmin`, `ChargingNetworksAdmin`, `InsuranceAddonsAdmin`, `InsuranceProvidersAdmin` | section titles and `⚠️` hints | `package`, `flask`, `car`, `charge`, `plus`, `building`, `warning` |
| `SendToCarButton` | 🚗 | `car` |

**Reactions: decided to convert.** The audit's default for this item was to keep a reaction's emoji when it is the content people pick. It is not: `content_reactions` holds one row per user and content item with no emoji or kind column (`supabase/migrations/0027_content_reactions.sql`), and the button is the fixed label «Me sirvió», for which SW-2 drew `thumbUp`. Nothing a person typed or chose is replaced `[code]`.

**Merged with `SW-3a`:** it landed first and converted the page titles, `SiteSearch`, `PhotoPlaceholder`, `CommunityCarData` and `FirmwareCard`; on conflict the `main` side was kept and this item's own glyph helpers were replaced by its `InlineIcon`. This item also converted the planner's «Copiar enlace» / «Guardar plan» buttons. `lib/credentials.ts` (`LOGIN_PASSKEY.emoji`, read only by the login page) is `SW-3a`/login's, not this item's.

Pictures (rendered in the harness of §0 with fictional data): `specs/audit-images/sw3c-stations-1280.png` (filters, cards, reports, follow), `sw3c-station-picker-390.png`, `sw3c-route-legend-390.png` (a map popup with the dot and its word) and `sw3c-notifications-390.png`.

---

## 13. SW-3d as built (issue #130)

**One test for the whole interface, and the compiler for the title components.** No new glyph was needed (the set stays at 72).

- `src/siteIcons.test.ts` reads **every** source under `src/` (`.ts .tsx .css .json .html`; not `*.test.*`, `src/test/` or `lib/database.types.ts`) and fails on an emoji (`Extended_Pictographic`, a regional-indicator flag, a keycap, a variation selector), on a typed mark that stands in for an icon (`← ✓ ✔ ✗ ✕ ★ ☆ ▴ ▾ ▸ ◂ ↗`) and on an `→` that starts or ends its text («Ver todo →»). An `→` between two things stays typography («Origen → Destino», «30% → 80%», the same in a comment), and so does the «›» of a menu path («Mi Vigo › Cuenta»). Comments are scanned too: an emoji in a comment fails as well. It replaces `miVigoIcons.test.ts`, `entryFormsIcons.test.ts` and `siteEmojiCommunity.test.ts` (their hand-listed sources, 8 + 10 + 21 files, are now all of `src/`) and the emoji check of `src/data/iconFields.test.ts` (that file keeps its check that every `icon` field is a glyph name). The glyph-name check of the old tests moved into it (`icon="…"` and `<Icon|InlineIcon|LabelGlyph name="…">` must exist). The test also plants strings to prove it catches what it should, and fails on an allow-list entry nothing uses any more.
- **The allow-list** is `ALLOWED` at the top of `siteIcons.test.ts`, four entries, each with its reason: the `↗` after «Ver publicación» (typography after a link that leaves the site, §3.3 (b)); `placeholder="🧊"` in `InsuranceAddonsAdmin` (the example of what a moderator types, §3.3 (a)); `©` in `data/licences.json` (a letter of the legal text); the `──▶` of an ASCII diagram in a comment of `lib/vault/envelope.ts`. There is no entry for «text inside user-content fixtures»: the fixtures live in tests and `src/test/`, which the scan does not read, and no source file has one.
- **`CardTitle` and `PageHeader` `icon` take only `IconName`** (`UI.tsx`): `CardTitle`'s `IconName | (string & {})` is now `IconName`, its emoji branch is gone, and so is `PageHeader`'s `LEADING_EMOJI` fallback (a title that started with an emoji). `tsc` refuses an emoji string at any call site; `siteIcons.test.ts` pins both prop types with `expectTypeOf`, and `UI.test.tsx` no longer tests the emoji path.
- **Converted** (what the audit listed as left for this item, re-scanned on `main` after `SW-3c`): `LocationPicker`, `SendToCarButton` and `InsuranceProvidersAdmin` had already been converted by `SW-3c` (#126). `LOGIN_PASSKEY.emoji` (👆) was **not dead**: `LoginPage` printed it on «Entrar sin código»; the button now draws `fingerprint` (`LOGIN_PASSKEY.icon`) and the field is deleted. The typed marks still used as icons: «Copiado ✓» (`VehicleCard`), «✓ km verificados por el auto» (`VehicleLeaderboard`) and the four «… guardado ✓» toasts (`DashboardPage`) draw `check`; the `'★'.repeat(rating)` of `DashboardPage` and `CommunityFeedPage` is `RatingStars` (as in the purchase list since `SW-3b`); «Ver toda la comunidad →» and «Ver todo en Aprender →» (`HomePage`) end in the `chevron`; `← Rutas` (`RoutePlannerPage`) is the `back` glyph. Emoji in two comments (`iconGlyphs.tsx`, the removed `UI.tsx` one) and the `←` / `✓` in two CSS comments were reworded so the scan can read comments too.
- **Rule written** in `CLAUDE.md` (one concept one glyph, no emoji and no typed mark as an icon, where `ALLOWED` is).

**Not covered by the scan** `[code]`: an emoji built at run time (`String.fromCodePoint`, an escape such as `"\u{1F697}"`), text typed by users (content), and an arrow kept inside quotes at the edge of a string (`'Ver todo →'`; the edge rule looks at the text on the line, not at its quotes). The first two are not interface strings in the repository today `[unverified]` beyond this scan.

**Verified** in WSL: `npm run type-check`, `npm run lint`, `npx vitest run` (177 files, 2043 tests, after merging main with SW-6, SW-7, SW-8, SW-11, SW-13 and the vault checklist), `npx vite build`; the new test was run against a planted emoji, a planted `✓` in a stylesheet and a planted «Ver todo →» and failed on each. **Not verified:** the converted lines were not rendered with the audit harness (the chevron on the Home links, the check in the copy button, the stars on the Dashboard and Community cards, the back glyph on the planner), so their size and alignment are unseen `[unverified]`.

---

## 14. SW-3b as built (issue #115)

The four entry forms (trip, service, insurance, purchase) and the cards that show their data wear line glyphs (PR #127). **74 emoji replaced** (73 on screen, 1 in a comment); 2 dropped where the concept has no glyph («Categoría», «¿Dónde?»). New `LabelGlyph` (the decorative glyph before a label or a card line, `aria-hidden`, so a label's accessible name is its words only) and `RatingStars` (read-only stars); the `StarRating` buttons draw the star filled when chosen (the choice SW-2 left to this item). Typed marks that stood in for icons on these screens became glyphs: 3 «←» → `back`, 4 «▴ ▾» → `chevron` (turned with CSS), 4 «★» → `star`. Left on purpose: the moderator-typed add-on emoji of the insurance form (content) and «↗» after «Ver publicación». Where the glyph differs from the §3.3 table (listed in `specs/site-emoji-forms.md`): «Taller» → `building`, a trip card's distance → `distance`, the service card's visit line → `maintenance`. Tests: the form tests query labels by their words; `EntryFormIcons.test.tsx`; the site-wide scan of SW-3d replaced the stop-gap `entryFormsIcons.test.ts`. Seen in the harness on 2026-12-04 (#139, #90): the back glyph, the label glyphs of the service form at 390 px, and the star ratings on the Mis registros and Comunidad cards render and align.

## 15. SW-9 as built (issue #101)

PR #116. **Novedades:** a failed read shows «No pudimos cargar las novedades. Revisá tu conexión y probá de nuevo.» with a «Reintentar» button; an empty list keeps «Todavía no hay novedades…» (SF-11). **`Skeleton`** (`UI.tsx`) is one component with a visible «Cargando…» (`role="status"`, optional `label`); `aria-busy`, which announced nothing, is gone (SF-13). **Gates:** `RequireAuth` and `RequireModerator` render the `Skeleton` while the session or profile loads instead of `null`; a signed-in non-moderator on `/moderacion` sees «Esta sección es solo para moderadores.» and an «Ir a Mi Vigo» link in place of the silent redirect, and the URL stays, so a bookmark explains itself (SF-17). A signed-out visitor still goes to `/login`. Tests: `NovedadesPage.test.tsx`, `RequireAuth.test.tsx`, `RequireModerator.test.tsx`, `UI.test.tsx`. Not verified: what a screen reader announces for the status `[inferred]`.

## 16. SW-10 as built (issue #102)

PR #123, SF-12. `src/lib/fieldErrors.ts` (`useFieldErrors(setError)` with `fail`, `clear`, `attrs`, `onFormChange`; `focusField`) is the one helper of the four entry forms; `FieldMessage` in `UI.tsx` is the message under the field and `FormError` keeps its `role="alert"` banner and takes `scroll` (off when a field takes the focus). The first failing field gets `aria-invalid`, `aria-describedby`, the danger border and the focus after the render; the mark clears when the field is edited and at the next submit. The message therefore appears twice (banner and under the field), by design. The trip form goes back to step 1 for a basics error and opens the folded battery section for a battery, speed or stop error. The convention is written in `CLAUDE.md`. Not verified: a real screen reader (the double announcement is `[inferred]`).

## 17. SW-12 as built (issue #104)

PR #125, SF-15, §7 Q8 default. `GuidePage` ends with a group «Sobre WikiVigo» with two cards: «Licencias y código fuente» (→ `/licencias`) and «Código en GitHub» (the repository, new tab, `rel="noopener noreferrer"`), shown at every width. `GuideLinkItem` gets an optional `href` for a card that leaves the site; `GUIDE_LINKS` (the home grid and the sidebar group) is unchanged, and so is the sidebar footer. Test: `GuidePage.test.tsx`.

## 18. SW-13 as built (issue #105)

PR #131, SF-14. The search field no longer says `outline: none`, so the global 2 px ring shows. `src/lib/useFocusTrap.ts`, used by the Registrar sheet and the search dialog: while open, Tab and Shift+Tab stay inside, the first control takes the focus (the search keeps its field), and on close the focus returns to the opener; both carry `aria-modal="true"`. Hover feedback with `--fill-hover` and no underline on the trip card's expand row, the switch rows and the rating stars (amber at 70 % as a preview); «¿Hay una más nueva?» needed none since SW-1 (a running-text link) and a test pins it. Checked with a real keyboard in Chromium (6 Tab and 3 Shift+Tab stayed inside both dialogs; Escape returned the focus). Not verified: a screen reader, iOS Safari / Android Chrome; the content behind the dialogs is not `inert` (outside the item).

---

## 19. Status on 2026-12-04, and what is left (issue #90)

**The work list of §5 is merged**; the table at the head of §5 gives each item's issue and pull request. The harness (`scripts/audit/`) was re-run on `main` at `1a8d350` (750 renders, fictional data, WSL):

| Check | Result |
|---|---|
| Render errors, horizontal overflow at 390 / 768 / 1280 / 1920, no `main`, `h1` count, skipped heading, unnamed controls, console errors | 0 |
| Text contrast under 4.5:1 over flat fills | 0 kinds (the audit found 1) |
| Underline on hover (104 renders): control classes / text-link classes | 0 / 0 (the audit found 9 + 6) |
| Emoji in rendered text | 1 text node: the `©` of the OpenStreetMap credit, allow-listed |
| Text under 12 px | only the five labels of `textSize.test.ts` |
| Touch targets under 44 px | the hidden skip link, and the desktop sidebar (R1 below) |

What the re-run and the first look at the filled views found, and where each went:

| # | Finding | Where |
|---|---|---|
| R1 | The sidebar (from 901 px) has 42 px guide links and 27-36 px footer links on a touch tablet in landscape; the exemption «a mouse pointer» was an assumption | #138, PR #141 (SF-8 follow-up) |
| R2 | «Cerrar sesión» wraps onto two lines in the sidebar footer at 1280 px | #138, PR #141 |
| R3 | The mock had no rows for 7 tables of the converted views, and 3 routes of the Bóveda flow were missing from `routes.json` | #139, PR #142 |
| R4 | Field boundaries are 1.06-1.5:1 (light) and 1.4-2.2:1 (dark), under the 3:1 of WCAG 1.4.11 `[doc]`: **decision for the lead** (options and a recommendation are on #90) | #90 |
| R5 | This document was stale | #140, this change |
| R7 | The labels of «Me sirvió» and «Dejar de seguir» broke onto two lines on a phone | #143, PR #144 |
| R6 | Not doable by an agent: real iOS Safari / Android Chrome, a screen reader (skip link, focus trap, field errors), the car-screen layout with a coarse pointer, the live site with production flags | open, for a person |

**Observations that are not work items** (no decision taken): at 1280 x 800 and at 1024 x 768 (touch) the sidebar footer takes about 235-280 px and the guide list scrolls inside the sidebar (about 6 of 13 rows visible at 768 px high); a saved plan's name under «Mis planes» (`/rutas/planificar`) is a class-less link in a list item and so takes the running-text underline at rest, which reads as a row, not as a sentence link; the 900-1100 px range has no 65-character cap on `main p` (SW-8 left it out). If the lead wants any of them changed, each is a small item of its own.
