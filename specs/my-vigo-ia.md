# WikiVigo «Mi Vigo»: information architecture (UX audit 2026-12-02, decision: option A)

Audit of the web app section `#/mi-vigo` of `vigo-uy` (WikiVigo), 2026-12-02, design sub-agent. **Research and design only**: no repository file was changed, nothing was committed, deployed or installed, no real account was used, the car was not touched.

This file is meant to be turned into issues and a spec in the public `vigo-uy` repository. It contains **no private data**: every figure comes from the public source or from a throwaway harness with fictional fixtures, and nothing here describes the car's internals beyond what the site already publishes.

**Evidence tags** (as in `docs/METHODOLOGY.md` §3, plus one): `[code]` read in source (`path:line` in `vigo-uy` `main` at `f2c3fb3`); `[measured]` rendered in the throwaway harness (see §0), fictional data, 390x844; `[inferred]` reasoned from the above; `[unverified]` not checked. `[car]` is not used: the car was not involved.

**Images:** the audit's screenshots and mock-ups are kept on the lead's laptop, not in this repository (nothing of the car in a public repo). Their names are cited in the text (`00`-`05`).

---|---|
| `00_current_mivigo_full_390_contactsheet.png` | **Real site** (fictional data), owner with a connected car, the whole «Mi auto» page cut into columns of 2 screens |
| `00_current_mivigo_full_390_fullpage.png`, `00_current_mivigo_empty_390_fullpage.png` | Same, raw full-page captures (the fixed bottom bar shows up mid-page: capture artifact, not a bug) |
| `01_recommended_A_mobile_390.png` | Mock-up, recommended option A, 5 phone frames |
| `02_recommended_A_desktop_1280.png`, `03_recommended_A_desktop_drilldown_1280.png` | Mock-up, option A, desktop |
| `04_alternative_C_mobile_390.png`, `05_alternative_C_desktop_1280.png` | Mock-up, alternative C |
| `data/measure_390x844.json`, `harness/` | Raw measurements and the harness scripts |

---

## 0. Method and limits

- **Harness** (outside the repo, `harness/`): the unmodified app built with `npx vite build --outDir <scratch>` and the public flags `VITE_CAR_REMOTE=1 VITE_CAR_LOCATION=1 VITE_VAULT_INBOX=1`, pointed at a local mock of the Supabase REST API with **fictional fixtures** (people «Ana» and «Beto», `example.invalid` e-mail, a city center as the only location). A fake session sits in the harness browser's `localStorage`. Headless Edge was driven over the DevTools protocol at 390x844 (mobile emulation) and 1280 px. The repository stayed clean (`git status` only shows the `.vite/` folder that was already untracked).
- **Scenarios**: `full` (creator, car connected and online, data, drafts, diagnostics), `view` (a member with the view-only role), `empty` (new account, no car, placeholder name «Miembro 1234»), `signedout`, `beta` (car in beta, to reach the installer features page).
- **What the numbers are**: element heights in CSS px at 390 wide, with fixture data of a typical size. Real accounts vary (a long member list, more drafts). «Screens» = px / 844. «Scroll» = how far the top of the card sits below the sticky header, in usable viewports (716 px = 844 − 56 header − 72 bottom bar).
- **Not verified**: whether production is built with the three flags on `[unverified]`; the light theme (only dark was rendered; tokens are shared, so heights hold); iOS Safari / Android Chrome; a real screen reader; the 1920x970 car-screen mode (`index.css` «Car screen» block); pages with fixtures too thin to be representative (`/mi-vigo/registros`: an insurance fetch error in the fixture shortens it; `diagnosticos`, `configuracion`, `notificaciones`: shown as «≈1 screen», the floor).

---

## 1. Inventory

### 1.1 What the lead asked about, in short

Mi Vigo is **one route family**: `MyVigoLayout` (title + two tabs «Mi auto» / «Mis registros», `src/pages/MyVigoLayout.tsx:11`) wrapping `MyVigoPage` (`src/pages/MyVigoPage.tsx`, 285 lines, **19 top-level cards and 6 section headers in one column**), plus **eleven sub-routes that sit outside the layout** (no header, no tabs: `src/App.tsx:86-103`). The signed-in «Mi auto» page is **8,424 px tall = 10.0 phone screens** `[measured]` (view-only member: 6,876 px = 8.1; new account with no car: 3,585 px = 4.2; signed out: 1,072 px = 1.3).

### 1.2 «Mi auto» (`/mi-vigo`), top to bottom (scenario `full`, 390 px)

Who: **G** guest (signed out), **O** owner (vehicle creator), **C** member with control, **V** member view-only, **M** moderator (no extra cards here). Source: **USER** typed or chosen by the person, **CAR** read from the connected screen, **ACCT** the account, **MIX** both.

| # | Card / section | What it shows or does | Who | Source | Height px (screens) | Scroll to reach (usable viewports) |
|---|---|---|---|---|---|---|
| 1 | «Tu Vigo es E2+ Blanco» strip + «Limpiar» | Echo of the model and color chosen below; `Limpiar` clears both | G O C V | USER | 48 (0.06) | 0.3 |
| 2 | **Modelo** + **Color** cards (+ car picture) | Two model buttons with nominal battery, six color swatches, picture of the chosen color. Mirrored to `profiles.model/color` (`ProfilePrefsSync.tsx`); also filters Ficha técnica, Carga, Costos | G O C V | USER (device-local + ACCT) | 636 (0.75) | 0.4 |
| 3 | Section «🚗 Tu auto» + privacy sentence | Header + «Lo que tu auto manda es privado…» (signed in only) | O C V | – | 91 (0.11) | 1.3 |
| 4 | **Tu auto ahora** (`CarStatusCard`) | Online dot, battery, range, cable, time to full, limit, last data, **remote buttons** (open/close windows, stop charging, charge-limit stepper), «Ver últimas órdenes» (folded), updater line + Google update notices | O C (buttons); V (status, notice instead of buttons) | CAR + actions | 806 (0.96); V: 625 | 1.4 |
| 5 | **Modo invitado** (`CarGuestCard`) | Explainer, state, on/off button, cancel request | O C, only if the car reported support | CAR + action | 421 (0.5) | 2.5 |
| 6 | **Dónde está tu auto** (`CarLocationCard`, flag) | Map, last point, «Cómo llegar», folded 7-day parking list | O C, only if the owner turned it on in the car | CAR | 763 (0.9) | 3.2 |
| 7 | **Enviar un destino al auto** (`SendPlaceCard`, flag) | Place search and send to the car's navigation | O C **and V** (see F-9) | USER → CAR | 183 (0.2) | 4.3 |
| 8 | **Próximo service** | Next service of the importer's schedule from the car's odometer + the service entries the owner logged; «Registrar service» | O C V, only after the car reported an odometer | MIX | 280 (0.33) | 4.6 |
| 9 | **Borradores del auto** | Count of trips and charges waiting for review; link to `/mi-vigo/borradores` | O C V, only if pending | CAR | 175 (0.2) | 4.9 |
| 10 | Section «📊 Datos y estadísticas» | Header | O C V | – | 24 | 5.2 |
| 11 | **Datos del auto** (`CarDataCard`) | Verified km, battery health with chart, monthly consumption table, dashboard warnings, **5 community-sharing switches**, **4 «Eliminar mis datos» buttons** | O C V, only if the car sent data | CAR | 1,489 (1.8) | 5.3 |
| 12 | Section «🔧 Configuración y service» | Header | O C V | – | 24 | 7.3 |
| 13 | **Pantalla del auto conectada** (`CarDevicesCard`) | Connected screens (name, since, app version, last seen, **Desconectar**), link to connect another; with none: how to connect + button | O C V (revoke is refused for V by the server, the button is shown) | USER (name) + CAR | 191 (0.23) | **7.4** |
| 14 | «🧩 Tu pantalla: versión 1.4.2 — ¿hay una más nueva?» | One line, software version | O C V, only if reported | CAR | 21 | 7.4 |
| 15 | **Mejoras de la comunidad** | Marketing paragraph (8 features in one sentence) + 3 links: Qué agrega el instalador (beta and moderators only), Preparar mi Vigo, Novedades de las mejoras | O C V | static | 385 (0.46) | 7.5 |
| 16 | **Probar versiones beta** (`CarBetaCard`) | Ask / leave / cancel the beta request | O C, with a connected screen | ACCT + CAR | 194 (0.23) | 8.2 |
| 17 | **¿Vas al service?** | 2 steps in the installer, link «Ver qué cambió en el auto» (`/mi-vigo/configuracion`) | O C V | static | 229 (0.27) | 8.5 |
| 18 | **Bóveda** (entry card) | Two sentences + «Abrir la bóveda» (`/mi-vigo/boveda`) | O C V | ACCT | 194 (0.23) | **8.9** |
| 19 | Section «👤 Tu cuenta» + banned / placeholder-name alerts | Header; «Elegí cómo querés aparecer…» for default names | O C V | ACCT | 24 (+85) | 9.2 |
| 20 | **Mi perfil** (`ProfileCard`) | Public display name, city | O C V | ACCT | 310 (0.37) | 9.3 |
| 21 | **Acceso rápido** (`PasskeyCard`) | Create a login passkey on this device; «Ahora no» hides it **for good on this device** | O C V, if the browser supports passkeys and not dismissed | ACCT | 162 (0.19) | 9.7 |
| 22 | **Mi vehículo** (`VehicleCard`) | Members + per-member permission select + «Quitar», **plate**, one-time family invite (create, copy, share), «¿Te pasaron un código?» (join another vehicle), «Volver a mi propio vehículo» | O (all controls) C V (own role only) | USER + ACCT | 712 (0.84) | **10.0** |
| 23 | «Más detalles (para curiosos)» → **Diagnósticos del auto** | Folded; link to `/mi-vigo/diagnosticos` | O C V (moderators see every vehicle's), only if any exist | CAR | 42 (+~175 open) | 11.1 |
| 24 | Section «🏁 Tus mejores viajes» + card | Three longest trips of the vehicle | any signed-in user with trips (rendered even when signed out: the fetch only runs signed in) | USER | 294 (0.35) | 11.2 |

`[measured]` heights and tops from `data/measure_390x844.json`; roles and conditions `[code]` (`MyVigoPage.tsx:169-282` and each card's own guard).

### 1.3 «Mis registros» and the sub-routes

| Route | Card / content | Who | Source | Height at 390 | Taps to get there from the phone's bottom bar |
|---|---|---|---|---|---|
| `/mi-vigo/registros` (tab «Mis registros», requires login) | Four sections: Costos de service, Repuestos y accesorios, Viajes, Seguros; CSV export, edit, delete, follow | signed in | USER | ≥ 1,561 px (understated, see §0) | 2 (Mi Vigo, tab) |
| `/mi-vigo/vincular` (+`?c=CODE`, the car's QR) | Form: code, optional screen name; after success the **Bóveda checklist** (passkey → backup passphrase → dashcam words, each skippable) | signed in | USER → CAR | ≈1 screen; with checklist more | 1 + scroll 7.4 viewports to the card, then 1 tap |
| `/mi-vigo/boveda` (+ `/agregar`, `/agregar/auto`, `/agregar/palabras` since #97) | 4 cards (before #97; the car card became the car way's screen): **Llaves de acceso** (vault passkeys, add/remove), **Claves de privacidad** (up to 6, reveal/copy/delete; was «Claves de la dashcam»), **Recibir la clave desde el auto** (flag; was «…la frase…»), **Clave de respaldo de ajustes** | signed in | ACCT (end-to-end encrypted) | 2,276 px (2.7) | 1 + scroll 8.9, then 1 tap |
| `/mi-vigo/borradores` | Trip drafts (map-less cards), charge drafts; confirm / discard | signed in | CAR | 1,438 (1.7) with 3 drafts | scroll 4.9, 1 tap |
| `/mi-vigo/diagnosticos` | List of diagnostics sent from the car, note, per-app logs | members; moderators see all | CAR | ≈1 screen (thin fixture) | open «Más detalles» (scroll 11.1) + 2 taps |
| `/mi-vigo/configuracion` | Upload the installer's configuration file, compare two copies | signed in, own copies only | USER | ≈1 screen (thin fixture) | scroll 8.5 + 1 tap |
| `/mi-vigo/preparar` | Long safety text + 5 numbered steps for the cable install | signed in | static | 2,296 (2.7) | scroll 7.5 + 1 tap |
| `/mi-vigo/preparar/archivos-google` | Which Google files to download, 6 cards | signed in | static | 2,654 (3.1) | + 1 tap |
| `/mi-vigo/preparar/que-agrega` | Installer features (public route; content for beta members and moderators, others see «Muy pronto») | gated | static | 9,302 (11.0) in beta | scroll 7.5 + 1 tap (link only shown if allowed) |
| `/notificaciones` | Notices list | signed in | ACCT | ≈1 screen | 1 tap (bell in the header; not part of Mi Vigo) |
| `/novedades` | Release notes, community table of screen software versions | public | CAR/static | – | scroll 7.5 + 2 taps |
| `/moderacion` | Moderation (approves beta requests, users, catalog) | M | – | – | header shield icon |
| `/perfil`, `/mi-actividad` | Redirects to `/mi-vigo`, `/mi-vigo/registros` | – | – | – | – |

Other Mi Vigo-related surface: the car-color tint on the phone header's car button and the `vigoTag` in the desktop sidebar (model + color echo, `Layout.tsx`), the bell with unread dot, the model filter that Ficha técnica / Carga / Costos / Rutas apply from the chosen model (`ChargingPage.tsx:62`, `FichaTecnicaPage.tsx:36`, `CostsPage.tsx:80`) `[code]`.

### 1.4 Costs on a phone, summarized `[measured]`

| | Value |
|---|---|
| Signed-in «Mi auto» height | 8,424 px, **10.0 screens** (view-only 8.1, no car 4.2, signed out 1.3) |
| Distance to **Familia** (members, invite, plate) | ≈ 10 usable viewports of scrolling, 0 taps (it is the last card) |
| Distance to **Bóveda** | ≈ 8.9 viewports, then 1 tap |
| Distance to **connect the screen** (the first thing a new owner must do) | ≈ 7.4 viewports for an owner who already linked, **1.4 for a new account** (the pickers come first) |
| Interactive elements on the page | 94 (links, buttons, inputs, summaries) |
| Requests in the first 3 s | **38** (`car_devices` ×6, `car_status` ×5, `my_car_beta` ×2, `my_car_role` ×2, `vehicles` ×2, …) |
| Requests while the page stays open | ≈ **37 per 30 s** (`car_devices` and `car_status` ≈ every 2.3 s, `car_orders` every 3 s) |
| Tap targets under the site's own 44 px rule | 26 real ones (see F-12) |

---

## 2. Findings, ranked

Severity: **High** hurts most owners every visit or touches security; **Medium** hurts some owners or costs time; **Low** polish.

### High

**F-1. One endless column, no overview, no way to jump** (hurts: every owner, every visit; worst on a phone). 24 blocks in one column, 10 screens, no table of contents, no sticky navigation, no summary of state. The only structure is six section headers, and the car's *own* Settings app uses the opposite pattern: a list of categories that opens a page (the site mirrors the car's «tab rail + content pane» frame in `Layout`, per `specs/stock-head-unit-look.md` R5, but Mi Vigo itself is not organized that way). `[measured]` `[code]` `MyVigoPage.tsx:84-283`. The previous audit (`specs/site-audit-2026-11.md` §4) grouped the cards under headers, which is the right first step; what is left is that the groups are still all expanded on one page.

**F-2. The same fact appears several times with unclear relations** (hurts: everyone; this is the lead's main complaint). `[code]` + `[measured]`:

| Fact | Where it appears | Sources | Problem |
|---|---|---|---|
| Model / color | Pickers (636 px), strip «Tu Vigo es E2+ Blanco», desktop sidebar tag, header button tint, saved on each trip (`TripCard`), `profiles.model/color` **and** unused `vehicles.model/color` columns (`database.types.ts:2547`) | USER (device + account) | Three renderings of one choice; per **account**, so two family members of one car can pick different models (`ProfilePrefsSync.tsx`). **The site read no model from the car until #82** (`specs/car-model-color.md`: the screen reports its model and color in the heartbeat, `car_devices.reported_*`, migration 0094); the «user-entered vs car-read model» conflict the design below makes room for is shown from then on. |
| Battery capacity | Model button «51,87 kWh» (nominal, from the chosen model) vs «≈ 51,1 kWh útiles» (estimated from the car's charges) in Datos del auto | USER-derived vs CAR-derived | Never related; the second silently depends on the first being the model the owner actually has. |
| Odometer | «Kilómetros verificados 17.520 km» (signed readings, Datos), «Odómetro del auto: 18.420 km» (Próximo service note), km typed in each service entry and trip | CAR, CAR, USER | Three numbers under three names, different timestamps. |
| Online / last seen | «Tu auto ahora» dot line, «Última conexión» in Pantalla conectada, «el auto lo informó hace 5 min» in Modo invitado, «hace 1 h» in Dónde está, «Último dato» | CAR (different devices or events) | Five time statements, no hint which is which. |
| Software | «Tu pantalla: versión 1.4.2», «Mi Vigo 2.38» (device row), «Actualizaciones: Al día (versión 12)» | CAR (three different things) | Three version numbers, three names, no explanation that they are different. |
| Charge limit | Status line «Límite de carga 80 %» and the stepper below it | CAR value + user intent | Move the stepper without «Aplicar» and the card shows two limits (`CarRemoteCard.tsx:86`, `CarStatusCard.tsx:89-92`). |
| Privacy sentence | «Lo que tu auto manda es privado…», «Nada se publica hasta que lo confirmes» (Borradores), Modo invitado footer, location privacy note, Datos «Compartir» | – | The prior audit's «say it once» is not what ships: at least 4 variants. |

**F-3. Two unrelated things both called «llave de acceso», both with 🔑** (hurts: owners who use the passkey, security). «Acceso rápido» creates a **login** passkey (Supabase, `AuthContext.registerPasskey`); the Bóveda's «Llaves de acceso» enrolls a **separate** WebAuthn credential used only to derive the vault key (`CLAUDE.md`: «the passkey is a key-derivation device, **not** a login»). Same word, same icon, ≈ 8 viewports apart on the same page. A non-technical owner will think they are one thing, or that adding one protects the other. `[code]` `PasskeyCard.tsx:61`, `VaultPage.tsx` (`KeysCard`) `[inferred]` for the confusion. **Fixed in W4 (§13).**

**F-4. There is no sign-out and no account identity on a phone** (hurts: anyone on a shared phone, security). «Cerrar sesión» and the e-mail exist only in the desktop sidebar, which is `display: none` at ≤ 700 px. `[code]` `Layout.tsx:202`, `Layout.module.css:386`; `[measured]` no such control in the 390 px DOM. Mi Vigo is the account page («Mi Vigo is also the account page», `CLAUDE.md`) yet the only sign-out is somewhere else and absent on mobile.

**F-5. Security-sensitive actions are scattered among casual ones** (hurts: everyone; risk of a wrong tap). `[code]` + `[measured]`:
- Bóveda entry sits between «¿Vas al service?» and the profile (`MyVigoPage.tsx:217-236`).
- «Acceso rápido» (login) sits between the public profile and vehicle sharing.
- Destructive **«Eliminar mis datos»**: four adjacent 16 px text buttons (Cargas, Viajes, Avisos, Odómetro) with no danger styling inside a statistics card (`CarDataCard.tsx`); a confirm dialog exists, which is what saves it.
- **Five community-sharing switches** (publish km, battery, consumption…) sit inside the same card as the charts, away from any «privacidad» heading.
- «Desconectar» (revoke the car) is a red button in a casual card; «Sumarme» (leave your vehicle for someone else's) shares the card with the plate field; the permission `<select>` and «Quitar» are on the same row.

**F-6. A new owner finds the one thing they must do last** (hurts: onboarding, the project's stated goal of non-technical owners). With no car, the first 636 px are the model and color pickers; «Conectar la pantalla» is inside «Pantalla del auto conectada» at ≈ 1,111 px, under **three** headers, two of them empty (§F-7). The signed-in empty state has no «what to do first». `[measured]` (`empty` scenario).

### Medium

**F-7. Empty states: orphan headers and silent absence.** In `MyVigoPage.tsx:169-190` the section headers are unconditional; for an account with no car the page shows «🚗 Tu auto» + the privacy sentence with nothing under it, then «📊 Datos y estadísticas» directly followed by «🔧 Configuración y service». `[measured]`. Cards also disappear by role, flag or migration (`CarGuestCard`, `CarLocationCard`, `CarBetaCard`, drafts, data, firmware line) with **no explanation**: a view-only member sees a different page from the creator and cannot tell why `[inferred]`. Signed out, the page is only the pickers and a «Mis registros» tab that leads to the login: nothing says that signing in unlocks the car side `[measured]`.

**F-8. Five names for the same thing, and «vehículo» vs «auto» is a hidden distinction.** The page is «Mi Vigo», the tab «Mi auto», the section «Tu auto», the card «Mi vehículo», the strip «Tu Vigo es…». In the data model the **vehicle** is the shared entity (members, plate, trips) and the **car** is the physical screen; the UI uses both words for both. The earlier decision to say «Conectar la pantalla» vs «Sumar a tu familia» (audit §7 #3) fixed the verbs, not the nouns. `[code]`.

**F-9. Wrong controls for the wrong role.** `SendPlaceCard` and `SendToCarButton` have no `canControl` check (`SendPlaceCard.tsx`, `SendToCarButton.tsx`; compare `CarRemoteCard.tsx:110`), so a view-only member sees the destination form `[measured]` (card 7 in the `view` scenario) and would meet a server refusal `[inferred]` from `specs/family-car-roles.md` R4. «Desconectar» is also shown to view-only members.

**F-10. Landing and back-navigation are inconsistent.** After sign-in the app lands on `/mi-vigo/registros` (`LoginPage.tsx:36`, `useEntrySubmit.ts:38`, `RequireModerator.tsx:10`), i.e. the second tab, not the car page. The eleven sub-routes sit outside `MyVigoLayout`, so the Mi Vigo title and tabs disappear; their way back differs: «← Mi Vigo» (borradores, diagnósticos), «Volver a Mi Vigo» (Bóveda), nothing (vincular, configuración, preparar, archivos-google, que-agrega) `[measured]` (`titles.mjs`).

**F-11. Emoji as icons break «one icon per concept».** `CardTitle` takes an emoji (`UI.tsx:53-66`); on this page 🚗 means «Tu auto», «Borradores del auto» and «Mi vehículo» (and the page title); 📍 means «Dónde está tu auto», «Enviar un destino» and «Ciudad»; 🛠️ means «Mejoras de la comunidad» and «Próximo service»; 🔑 is the login passkey **and** the vault keys; 👤 is the account header and the profile; each section header repeats the card title under it («📊 Datos y estadísticas» / «📊 Datos del auto»; «🏁 Tus mejores viajes» / «🏁 Los viajes más largos…»; «👤 Tu cuenta» / «👤 Mi perfil»). The site has its own line icons (`Icon.tsx`) but only for chrome; `specs/stock-head-unit-look.md` open question 5 («replace emoji in titles in a follow-up?») is still open. `[code]`.

**F-12. Accessibility.**
- **No headings.** `CardTitle` and `SectionDivider` render `<div>`s (`UI.tsx:53`, `:330`); the page has one `<h1>` and, inside `CarDataCard`, `<h3>`s with no `<h2>` above. A screen-reader user cannot jump between cards `[code]` `[measured]`.
- **Touch targets.** 26 real controls are below the site's own 44 px rule (`index.css` header comment) `[measured]`: «Limpiar» 40×14, «Quitar» 32×14, the four «Eliminar mis datos» buttons 36-59×16, text links such as «Revisar borradores», «Ver diagnósticos», «Cómo llegar», «Conectar la pantalla», «¿hay una más nueva?» 14-17 px tall, the glossary link 15 px, text inputs 41 px, map zoom 30×30. Several are under the 24×24 px minimum of WCAG 2.2 AA (2.5.8) `[inferred]` (inline links in a sentence are exempt, standalone ones are not).
- **Contrast** of the tokens is enforced by `designTokens.test.ts` for the text/background pairs listed there; the 12 px underlined «Limpiar» / «Ocultar» use `--text-secondary` on the card color (a pair the test covers) `[code]`; nothing else was found failing `[unverified]` beyond that test.
- **Keyboard / focus** look sound: one accent focus ring everywhere, `Switch` and `Segmented` follow ARIA, dialogs trap focus (`confirmDialog`) `[code]`; not exercised with a real keyboard `[unverified]`.

**F-13. Load and cost of the long page.** 38 requests at first paint; the card components fetch the same rows independently (`car_devices` ×6, `car_status` ×5, `my_car_role` ×2, `my_car_beta` ×2, `vehicles` ×2), and four pollers run at once (3 s, 10 s, 60 s, 3-30 s) for cards that may be 8 screens below the fold, ≈ 37 requests per 30 s `[measured]`. Worth fixing as the page is split anyway (it also makes the summaries of a hub cheap).

### Low

- **F-14. «Acceso rápido» disappears for good** after «Ahora no» or success, on that device (`localStorage` `vigo-passkey-prompt-dismissed`, `PasskeyCard.tsx:6-30`); there is no place to see, add or remove login passkeys `[code]`. (Open issue #43 is about its creation error.)
- **F-15. «Mejoras de la comunidad»** is one 385 px paragraph with eight features; it is marketing inside the owner's control page, and its hint about «una computadora con Windows» matters only before installing `[code]`.
- **F-16. Redundant section headers** (see F-11): ~72 px of header per section that restate the card below.
- **F-17. «Tus mejores viajes»** is the only user-entered, non-car block at the very end and renders even for a signed-out visitor who has none (hidden when empty, so only a cosmetic point) `[code]`.

---

## 3. Proposed information architecture

### 3.0 Principles used (all from the project's own rules)

1. **Keep the head-unit design system**: same tokens, 4 px corners, flat cards, Roboto, amber accent, no shadows. The new pieces are built from existing primitives (`Card`, `Alert`, `Badge`, `PageTabs`, `StatGrid`, `Switch`) and rows modeled on the car's Settings list. The mock-ups were rendered with the real `src/index.css` tokens and the self-hosted Roboto.
2. **A fact is shown once, with its source** (3.1).
3. **Overview first, detail one tap away**; each row of the overview says its state in one line, so the first screen answers questions instead of listing links.
4. **Security gets its own place and its own words**; destructive and publishing controls are never inside a statistics or status card.
5. **One icon per concept** (own line glyphs; the 8 new ones are listed in §5, W6).
6. Plain Latin American Spanish; no feature disappears; existing deep links keep working.

### 3.1 How a car fact is shown once, with its source (applies to every option)

A `FactRow` (label, value, one source chip, one optional note) and three chips:

| Chip | Meaning | Style (existing tokens) |
|---|---|---|
| **Lo cargaste vos** | typed or chosen by the owner | outline in `--border-strong`, `--text-secondary` |
| **Lo informa tu auto** | read from the connected screen, with «hace N min» | `--fill-secondary`, text `--text-primary`, car glyph |
| **Estimado** | computed by the site from car data | dashed outline (same idea as the `external` badge) |

Do **not** reuse the amber outline: the `Badge` rules reserve it for community-submitted content (`CLAUDE.md`).

Cases for one fact (example: model, once the car reports it):
- Both agree: one row «Modelo: E2+ · Lo informa tu auto — coincide con lo que cargaste».
- They differ: the car's value is the value; one line «Cargaste E2. Tu auto dice E2+. **Usar el del auto**». Never overwrite silently.
- The car is silent: «Modelo: E2+ · Lo cargaste vos — tu auto todavía no lo informa».
- Derived values keep their basis: «Batería útil ≈ 51,1 kWh · Estimado» with «De fábrica el E2+ trae 51,87 kWh».
- One odometer («18.420 km · Lo informa tu auto · hace 1 min»); trips and services keep their own km under their own labels, and a note says so.
- One «en línea / visto hace…» per screen; one «Software» row that says «Pantalla 1.4.2 · Mi Vigo 2.38 · Mejoras: versión 12 (al día)».
- Model and color keep **one editor** («Don't add a second model/color editor elsewhere», `CLAUDE.md`): it moves to the **Tu Vigo** page, and a note says what the choice also does («Lo usamos para mostrarte la Ficha técnica, Carga y Costos de tu modelo»).

### 3.2 Option A (recommended): overview + drill-down

**Shape.** `/mi-vigo` becomes a **hub**; six **areas** are routes; the existing `PageTabs` («Mi auto» / «Mis registros») stay.

| Hub block | Content |
|---|---|
| **Identity** (`Tu Vigo`) | Color tile, «Vigo E2+ · Blanco», odometer with source chip, plate masked, «Editar» → `/mi-vigo/vehiculo`. Replaces the strip and the two pickers (−684 px) |
| **Tu auto ahora** | Compact: online dot, battery, range, cable, time to full. With no car: one card «Conectá la pantalla de tu auto» with the three things it unlocks and the button |
| **Para hacer** (max 3, then «Ver todo») | Drafts waiting, service due, update notice, banned / placeholder-name alert, «Activá la Bóveda», «Solo tenés una llave» |
| **Six rows** (mobile) / **tiles** (desktop) | state in one line each |

| Area (route) | Contains (current cards) | One-line state on the hub |
|---|---|---|
| **Controles** `/mi-vigo/controles` | Tu auto ahora with the remote buttons and orders, Modo invitado, Dónde está tu auto, Enviar un destino | «Ventanas, límite de carga, invitado, ubicación» |
| **Datos** `/mi-vigo/datos` | Datos del auto (km, battery, consumption, warnings), Próximo service, Tus mejores viajes, and **«Privacidad de mis datos»** (sharing switches + delete) as a folded, clearly separate section at the bottom | «Batería ≈ 51,1 kWh útiles» |
| **Pantalla y mejoras** `/mi-vigo/pantalla` | Pantalla conectada (+ Software row), Mejoras de la comunidad (short), Preparar mi Vigo, beta, ¿Vas al service? + configuración, Diagnósticos («para curiosos», folded) | «Pantalla 1.4.2 · mejoras al día» |
| **Familia** `/mi-vigo/familia` | Members, permissions, invite, join-with-code, leave | «2 integrantes · vos: creador» |
| **Bóveda** `/mi-vigo/boveda` (unchanged) | The existing page | «Sin activar» / «2 claves guardadas» |
| **Cuenta** `/mi-vigo/cuenta` | Perfil, Acceso rápido (login passkey, **renamed** to say it is for signing in), Notificaciones link, **Cerrar sesión**, e-mail | «Ana · Montevideo» |

**Security items.** Bóveda and Cuenta sit together under their own header «Personas y seguridad» (with Familia); the vault page keeps its flows byte-for-byte. «Acceso rápido» becomes «Entrar sin código» (login) and the vault's «Llaves de acceso» becomes «Dispositivos que abren la bóveda», each with a one-line «no es lo mismo que…» (F-3). The destructive and publishing controls move into labeled **«Privacidad»** and **«Desconectar y borrar»** sub-sections at the foot of their areas, styled with the danger variant.

**What the first phone screen answers** (frame 1 of `01_recommended_A_mobile_390.png`): *How is my car? Is it charging? Is there something I must do? Which car is this?* Identity, status and «Para hacer» fit in 844 px; the six rows are one short scroll below (frame 2).

**Phone vs desktop.** Phone: rows; each area page starts with «‹ Mi Vigo» (push navigation, so the browser Back button returns to the hub; `PageTabs` uses `replace`, so areas must not reuse it on mobile). Desktop ≥ 900 px: tiles in a 3×2 grid under the status, and every area page shows a row of area buttons (`PageTabs`-style, `Resumen · Controles · Datos · …`) to jump without going back (`03_recommended_A_desktop_drilldown_1280.png`).

**Estimated heights** `[inferred]` (from the measured cards): hub ≈ 1,350 px (1.6 screens); Controles ≈ 1,150 (1.4); Datos ≈ 1,000 with sharing folded; Pantalla ≈ 800; Familia ≈ 720; Cuenta ≈ 600. Longest path to any function: 2 taps and ≤ 1.5 screens of scroll (today: up to 10 screens of scroll).

**Cost to build:** **L** by files (≈ 15-20: a hub page, an area layout, five area pages that mostly *move* existing cards, `UI.tsx` additions `FactRow` / `SourceChip` / `AreaRow`, `App.tsx`, `MyVigoPage.test.tsx` rewritten, notification link targets, a spec). The card components themselves change little. Delivered as W3a-d (§5), each releasable.

### 3.3 Option B: tabs («Resumen · Auto · Familia · Cuenta»)

Replace the two-tab bar with one row of route tabs: **Resumen** (identity, status, to-do), **Auto** (controls, data, screen and upgrades), **Familia**, **Cuenta** (+ vault entry), and **Registros** — five tabs. Areas are shorter than today but each tab is still a long column («Auto» ≈ 5,000 px), and five tabs at 390 px do not fit: the row scrolls sideways, which `specs/B1-mobile-navigation.md` already found non-technical users do not discover. Security items live in **Cuenta**; the vault is a card in it that links to its page; first screen = **Resumen**.
**Cost: M** (≈ 8-10 files: `MyVigoLayout`, 4 page components, tests). **Trade-off:** least new vocabulary and a familiar pattern, but it fixes the *grouping* and not the *length* of the largest groups, and the mobile tab row is its weak point.

### 3.4 Option C (cheapest, mocked as the alternative): one page, jump chips, folded sections

Keep one page; add (1) a **compact identity card** replacing the pickers, (2) a **sticky row of jump chips** (`Auto · Datos · Pantalla · Familia · Seguridad`), (3) every card **folded to a row with a one-line state** (accordion), only the first open. Security items go in a «Seguridad» block at the end, the vault stays on its route. First screen: identity + chips + the first rows (`04_alternative_C_mobile_390.png`).
**Cost: S** (≈ 4-5 files: `MyVigoPage`, an `Accordion` primitive, chips, tests). **Trade-offs:** no new routes, so no bookmark risk; but `HashRouter` owns `location.hash`, so `#anchors` cannot be used for the chips: they must scroll with code; folding hides the live status behind a tap unless it is left open; the page is still ≈ 3.5-4 screens when everything is closed, 10 when open; the chips also overflow at 390 px (shown cut in the mock-up); deep links to «the vault card» do not exist. Reasonable as a **stopgap** (and its small fixes are W1 anyway), not as the end state.

### 3.5 Recommendation: A, with W1 shipped first

**Why A.** It is the only option that fixes *length*, *grouping* and *relations* together, and it is the pattern of the car's own Settings app (category list → page) that the site already mirrors in its chrome. Rows with a state line make the first screen an answer, not a list of links. It gives each security item a home and a name. It also lets the polling and the duplicate requests be reorganized **per area** (F-13).

**Trade-offs, honestly.** (1) Frequent actions cost one more tap than a short page would (Controles: 2 taps instead of 1.4 screens of scroll); mitigation: the hub status card is on the first screen, and a decision below lets two remote buttons live there. (2) More routes and more tests, and a rewritten `MyVigoPage.test.tsx`. (3) The hub needs cheap summaries: a shared car-link provider is a prerequisite (W5), otherwise the hub would add requests. (4) Vocabulary changes («Controles», «Pantalla y mejoras», «Cuenta») must be agreed (decision 2).
**What B and C cost relative to A:** B ≈ half the work for ≈ half the benefit; C ≈ one fifth, and the result is a nicer long page.

---

## 4. Mock-ups

Rendered offline in headless Edge from the real `src/index.css` tokens and self-hosted Roboto; the icons are drawn in the site's own line style (the eight new glyphs are proposals); the car picture is **not** used (a color tile with the site's car glyph stands in). Data is fictional.

- **Recommended A**: `01_recommended_A_mobile_390.png` (hub first screen, hub scrolled, «Tu Vigo» with sourced facts, «Controles», «Cuenta»), `02_recommended_A_desktop_1280.png` (hub), `03_recommended_A_desktop_drilldown_1280.png` (area page with area buttons).
- **Alternative C**: `04_alternative_C_mobile_390.png`, `05_alternative_C_desktop_1280.png`.
- **Today** (real site): `00_current_mivigo_full_390_contactsheet.png`.

---

## 5. Plan: independently deliverable work items

Order matters where noted. Every item follows the methodology (issue with type and priority, spec update, tests, PR). The suggested type / priority is in brackets. «Vault care» marks items that touch the vault or login flows.

**W0 [Task, High] Decisions.** The lead answers §7 (IA option, names, icons, landing). Nothing else starts before the IA answer, except W1.

**W1 [Bug, High] Safe fixes that do not depend on the IA** (one PR, or split by file):
- «Cerrar sesión» and the signed-in e-mail on phones (a block at the end of «Tu cuenta» now; moves with the area later). **Vault care: no** (touches `Layout` / `MyVigoPage` only).
- Hide section headers with nothing under them; the connect-the-screen card first when there is no car (F-6, F-7).
- `canControl` check on `SendPlaceCard` / `SendToCarButton` and on «Desconectar» (F-9).
- Real headings: `CardTitle` and `SectionDivider` render `<h2>`/`<h3>` (visual style unchanged), fix the `<h3>`-under-no-`<h2>` in `CarDataCard` (F-12).
- Touch targets to 44 px: `Limpiar`, `Quitar`, `Eliminar mis datos`, standalone links, inputs (F-12); danger style on the delete buttons.
- Signed-out Mi Vigo: one sentence + «Iniciar sesión» above the pickers (F-7).
*Acceptance:* sign-out reachable at 390 px; no empty header in `empty`; view-only member sees no destination form; every listed control ≥ 44 px (checked by a test or the harness); `npm run type-check`, `lint`, `test` green. *Risk:* low (`MyVigoPage.test.tsx` text queries). *Decision needed:* none. *Delivery:* web deploy.

**W2 [Feature, High] Facts with a source + «Tu Vigo»** (needs the §7 decisions 5 and 3 for icon style).
`FactRow` and `SourceChip` in `UI.tsx` (+ tests, + a `designTokens` pair if a new background is used); identity card at the top of Mi auto; `/mi-vigo/vehiculo` page with the model and color editor (same `UserPrefsContext` / `ProfilePrefsSync`, no second editor), plate, and the sourced facts of 3.1 (odometer once, battery nominal vs estimated, software row, online once); remove the strip. Update `CLAUDE.md`'s «Model/color are picked only in Mi Vigo» to name the page.
*Acceptance:* each fact in §F-2 appears once per page with a chip; no feature loses its data. *Risk:* medium (touches `ProfilePrefsSync` consumers and the sidebar tag). *Decision needed:* what wins when a model comes from the car (default: the car, with an explicit button) and per-account vs per-vehicle model (default: unchanged). *Vault care:* no.

**W5 [Task→Feature, Medium] Shared car-link data and polling.** A provider (`CarLinkProvider`) that reads `car_devices`, `car_status`, the role and the beta state **once** and polls only while an area that needs live data is mounted; cards consume it. *Prerequisite for W3.* *Acceptance:* first load ≤ 15 requests, steady state ≤ 8 per 30 s on the hub (measure with `harness/hits.mjs`); existing card tests green. *Risk:* medium (stale or missing live state; keep the 3 s order polling only on Controles). *Decision:* none.

**W5 delivered (issue #48), measured in the audit harness** (`harness/hits.mjs`, owner with a connected car, 390x844, fictional data, same machine, `main` after W2 against this branch): first 3 s **42 → 14 requests** (3 runs: 14, 14, 14), per 30 s while open **37 → 6** (`car_devices` 13 → 2, `car_status` 13 → 2, `car_orders` 10 → 1, guest mode 1 → 1; the location read, every 60 s, falls in half the windows). On `main` before W2 the first load was 40. `[measured]`
- `CarLinkProvider` (mounted by `MyVigoLayout`) → store `src/lib/carLinkStore.ts`: devices, status (one read with the 0054 columns: odometer, remote switch, firmware version; falls back to the base columns where 0054 is missing), role and beta, read once; devices + status re-read every **15 s** (was 10 s for the status card, 3 s for the remote card) only while a live consumer (`useCarLink({ live: true })`: «Tu auto ahora», the remote buttons) is mounted and the tab is visible, with an immediate read when the tab comes back after more than 15 s.
- Cards that now consume it instead of fetching: `CarStatusCard`, `CarRemoteCard` (orders only), `CarDevicesCard`, `CarBetaCard`, `CarLocationCard` (linked flag), `SendPlaceCard`, `ServiceReminderCard` (odometer; service entries stay its own read), `OwnFirmwareLine`, `VehicleCard` (role), `useVehicleFacts` (the plug point of W2: «Tu Vigo», the software line), `MyVigoPage` (has-a-car, kept from the first answer so the card does not jump) and `useInstallerFeaturesAccess` (beta, inside Mi Vigo only).
- Orders: 3 s only while an order is queued or taken (the shared status follows at the same pace), 30 s otherwise; sending or canceling returns to 3 s at once. This is the «keep the 3 s polling only where it matters» of the risk note, done per order state instead of per area, so it holds before the hub exists.
- First load of the long page cannot reach 15 by sharing alone (27 after it). `DeferUntilNear` mounts the cards far below the fold (drafts, data, vehicle and members, diagnostics, best trips) when the page is within 300 px of them, judged 1.2 s after the page mounted so the cards above have pushed them down first. The hub (W3a) makes it unnecessary and it can be removed with it.
- Left over: `car_update_status` is still read twice on load (the updater card and the facts' updater serial), one request that a shared updater read would save.
- Not changed: guest mode (3 s while a request is pending, 30 s idle) and location (60 s) keep their own RPC reads; `SendToCarButton` on the maps keeps its module caches.

**W3a [Feature, High] Hub + area shell + Controles + Datos** (after W2, W5). Routes `/mi-vigo/controles`, `/mi-vigo/datos`; `MyVigoHub`, `AreaPage` (back link on mobile, area buttons on desktop); «Para hacer» list; rows with state lines; sharing and delete moved into a labeled «Privacidad» section. Cards move unchanged. *Acceptance:* hub ≤ 2 screens at 390 px `[to measure]`; every card in §1.2 reachable in ≤ 2 taps; Back returns to the hub. *Risk:* medium-high (largest change; the notification link targets and tests). *Decision:* §7 (2).

**W3b [Feature, Medium] Pantalla y mejoras** (`/mi-vigo/pantalla`): devices, software row, short Mejoras, beta, service, config, diagnostics (folded). *Risk:* low. *Note:* the device-pairing route `/mi-vigo/vincular` and its `?c=` query **must not change** (the car prints the QR).

**W3c [Feature, Medium] Familia** (`/mi-vigo/familia`): members, permissions, invite, join, leave, plate stays in Tu Vigo. Danger sub-section («Dejar este vehículo»). *Risk:* medium: these are the data-moving actions (join moves the caller, remove ejects a member); keep every confirm dialog and test; **no change to RPCs or RLS**.

**W3d [Feature, Medium] Cuenta** (`/mi-vigo/cuenta`): profile, «Entrar sin código» (rename of Acceso rápido), notifications link, sign-out. Add a place to see/remove login passkeys only if the Supabase passkey API allows it `[unverified]`; otherwise copy only (F-14). **Vault care: login only; the Bóveda is untouched.**

**W4 [Task, High] Security wording and icons across Cuenta and Bóveda** (F-3): the two credentials get different names, icons and a «no es lo mismo que…» line; vault page layout and flows unchanged; back link consistent. *Acceptance:* no screen uses one icon or one name for both. **Vault care: high.** Copy and icons only, but `VaultPage.test.tsx`, `VaultChecklist.test.tsx` and `LinkCarPage.test.tsx` query these texts, and `specs/secret-vault.md` / `vault-onboarding.md` quote them: update in the same PR; no change to `src/lib/vault/`; re-run the whole vault suite. *Decision:* the new names (§7 (2)).

**W6 [Task, Medium] Line icons instead of emoji in Mi Vigo** (F-11), after the lead's OK on `stock-head-unit-look.md` open question 5. Add glyphs to `Icon.tsx`: `lock`, `key`, `screen`, `sliders`, `chart`, `pin`, `chevron`, `pencil` (drawn in the mock-ups; `check` and `back` optional). `CardTitle` accepts an `IconName`. One concept, one icon. *Risk:* low; update `designTokens`' contrast pairs if a tile background is new. **Done: §15.**

**W7 [Task, Low] Sub-page chrome**: one `AreaHeader` (back link, title) on `vincular`, `configuracion`, `preparar`, `archivos-google`, `que-agrega`, `borradores`, `diagnosticos`, `boveda` (F-10). Can run with W3a.

**W8 [Task, Medium] Docs and tests**: a spec `specs/my-vigo-ia.md` (this audit condensed, decisions quoted and dated), update `CLAUDE.md` (Mi Vigo structure), `specs/stock-head-unit-look.md` note, `MyVigoPage.test.tsx` and new tests per area, and the harness folded into a documented script if the lead wants it kept.

**Suggested order:** W0 → W1 → (W2 ∥ W5 ∥ W6) → W3a → (W3b, W3c, W3d, W7) → W4 → W8 (docs in each PR, not at the end).

### 5.1 Migration note: bookmarks and `HashRouter`

- **No existing URL changes meaning or disappears.** `#/mi-vigo` stays and becomes the hub (it is what bookmarks and the bottom bar point to). `#/mi-vigo/registros`, `/boveda`, `/vincular`, `/configuracion`, `/preparar/*`, `/borradores`, `/diagnosticos`, `/notificaciones`, `/perfil`, `/mi-actividad` stay as they are. New: `/vehiculo`, `/controles`, `/datos`, `/pantalla`, `/familia`, `/cuenta` (check that none collides with a future reserved word).
- **The car's QR** `#/mi-vigo/vincular?c=CODE` (and `RequireAuth` keeping `pathname + search` across the login) must not be touched: cars in the field cannot be updated at the same time as the site.
- **No in-page `#anchors`** (HashRouter owns the hash): any «jump» must scroll by code (Option C) or be a route (Option A).
- **Link targets to update**: `lib/notifications.ts:61-70` (car notices go to `/mi-vigo`: send them to the right area), `CarUpdateInfo.tsx`, `SendToCarButton.tsx:106` («Mi Vigo › Tu auto ahora» text), `VaultChecklist.tsx`, the post-login landing (`LoginPage.tsx:36`, `useEntrySubmit.ts:38`, `RequireModerator.tsx:10`: decision §7 (4)).
- **History**: `PageTabs` uses `replace`; area navigation must push so Back returns to the hub.
- **Old chunks**: the PWA service worker auto-updates and `specs/chunk-load-auto-reload.md` already reloads on a failed chunk; new lazy areas are new chunks, so a stale shell can request a missing one: that path is covered, but deploy the site in one go.
- **Public repo**: this audit's mock-ups and harness are in the private `vigo-hack` `diag_out/` (git-ignored); only text goes into issues, no picture of the car.

---

## 6. What was not done, and by whom

- No pull request, issue or spec was created in `vigo-uy`; this file is the input for them.
- No car, no real account, no production request. The harness listens only on `127.0.0.1`.

## 7. Decisions (lead, 2026-12-02)

1. **Information architecture: A** (hub + six areas), quoted: «i saw the audit, go with A». W1 ships first.
2. The other defaults of the audit apply because the lead did not change them (they can still be changed, one at a time):
   - area names «Controles · Datos · Pantalla y mejoras · Familia · Bóveda · Cuenta», and «Entrar sin código» for the login passkey;
   - line icons instead of emoji in Mi Vigo only (needs the lead's OK on `stock-head-unit-look.md` open question 5 before W6 starts);
   - landing after sign-in: the hub, except right after saving a record (back to Registros, as now);
   - model and color stay per account; when a car reports its model the car's value wins only through an explicit «Usar el del auto» button (**amended 2026-12-03**, lead: «agree, do it, and go with heartbeat» on the study of fedeazzato/vigo-hack#480: the button stays the only way to change a choice, with one added case, **the owner has not chosen**: then the car's model and color are applied once, never white, never when active screens disagree. The facts travel in the heartbeat, stored per screen. `specs/car-model-color.md`);
   - the hub is read-only (no quick remote buttons);
   - «vehículo» is dropped from visible text where it means the shared group.

## 8. W2 as built (issue #47)

What shipped, so the next work items know where the pieces are. Everything below is `[code]` on the W2 branch; at the time of W2 the site read no model from the car, so the car's model was designed for but never shown; #82 (`specs/car-model-color.md`) fills it in.

- **Primitives** (`UI.tsx`): `SourceChip` («Lo cargaste vos» outline, «Lo informa tu auto» filled with the car glyph and an optional «hace N min», «Estimado» dashed outline; the words always carry the meaning), `FactRow` (label, value, one chip, one note, an optional control) and `FactList` (a `<dl>`).
- **Facts** (`src/lib/vehicleFacts.ts`, `useVehicleFacts.ts`): `fetchVehicleFacts()` groups the per-card reads that existed (devices, status row, updater row, newest odometer day) behind one call with a 5 s share, so a shared car-link provider (#48) replaces one function; pure wording helpers (`softwareSummary`, `connectionView`, `batteryFact`, `compareModel`) are tested.
- **«Tu Vigo»** (`/mi-vigo/vehiculo`, public like Mi auto): `VehicleEditor` (the one model and color editor, same `UserPrefsContext` / `ProfilePrefsSync`; each model/color card carries its chip; a note says what the choice is used for and that it is per account), the sourced facts card (odometer, battery, software, connection) and the plate (`PlateField`, moved out of «Mi vehículo»; the same `vehicles.plate` update as before). With no screen linked it explains what appears once connected; a visitor can still pick on this device.
- **«Usar el del auto»**: `compareModel(chosen, reported)` returns `user-only | car-only | agree | differs | none`. The button appears for `differs` and `car-only` and is the only way the car's value reaches `setModel`; with `agree` one chip says «Lo informa tu auto». `VehicleFacts.reportedModel` is always `null` until a column exists.
- **«Mi auto»**: the strip and the two pickers are replaced by an identity card (`VehicleIdentityCard`: color tile, «Vigo E2+ Blanco» with its chip, the odometer once, «Editar»).
- **F-2 facts, once per page**: model and color (strip and pickers gone from Mi auto; the editor shows them once on Tu Vigo); battery (the model buttons no longer print the factory kWh; Tu Vigo shows one «Batería» row, the estimate with the factory figure as its basis, or the factory figure as the owner's choice; Datos del auto marks its estimate «Estimado»); odometer (identity card; «Kilómetros verificados» now shows the verified distance, «Próximo service» no longer prints the odometer); online / last seen («Tu auto ahora» carries the chip; the device row drops «Última conexión» unless several screens are linked); software («Software de tu auto» names «Pantalla · Mi Vigo · Mejoras» once; the device row and the updater line no longer print their version).
- **Not changed on purpose**: the charge-limit status vs stepper and the privacy sentences (F-2 rows 6-7) are not in W2's list of sourced facts (§5 W2 / §3.1); the desktop sidebar tag and header tint are site chrome that echoes the choice on every page; the time the guest-mode and location cards show date their own data, not the connection.

## 9. W3a as built (issue #49)

What shipped, so W3b-d know where the pieces are. `[code]` on the W3a branch unless marked.

- **Hub** (`/mi-vigo`, `src/pages/MyVigoHub.tsx`, the former `MyVigoPage`; public like before): the identity card («Tu Vigo», W2), the compact **«Tu auto ahora»** (`CarNowSummary`: online with its chip, battery, range, cable, time to full; read-only, no remote buttons, it links to Controles), **«Para hacer»** (`HubTodo`), and the **six rows** (`HubAreas` in `HubGroups.tsx`, `AreaRow` in `UI.tsx`, each with a one-line state). Signed out: the sign-in invitation and the identity card, nothing else. With no connected screen the «Pantalla del auto conectada» card (how to connect, button) takes the place of «Tu auto ahora», once.
- **«Para hacer»** (`src/lib/hubSummary.ts` `buildTodo`, pure and tested): at most three, then «Ver todo (N)»; only what the data supports, most useful first: drafts waiting (a count of `car_trip_drafts` + `car_charge_drafts` with `status = 'pending'`, one head request each), a service due or near (the same `nextService` as the Próximo service card, from the shared status odometer and the vehicle's service entries), the default «Miembro 1234» name (opens «Cuenta»), the vault not activated (a count of `vault_keys`, one head request that reads no column of the vault) or with a single key. An unknown count adds nothing and «No tenés nada pendiente.» shows only after every source answered. «No connected screen» is not an item: its card is already on top.
- **Row states** (`hubSummary.ts`, tested): Controles (remote switch the car reported, view-only role, or «Primero conectá la pantalla»), Datos (static: the area's contents; the battery estimate costs four reads, too many for a hub), Pantalla y mejoras (software summary of W2), Familia (the caller's role; a member count would be one more read), Bóveda («Sin activar» / «Activada · N llaves»), Cuenta (name · city).
- **Area shell** (`AreaPage`): under the Mi Vigo title and tabs of `MyVigoLayout` (so the shared car link survives hub → area → hub with no new read), a «‹ Mi Vigo» link (below 900 px) or the row of area buttons (from 900 px: Resumen, Controles, Datos, Pantalla y mejoras, Familia, Bóveda, Cuenta), then the area's title (h2) and its cards one level below (`HeadingLevel` 3). All plain `Link`s: they **push**, so Back returns to the hub (`PageTabs` replaces; it is not used for areas). The «Mi auto» tab stays current on the areas (`PageTabs` `active`). The three areas without a page yet go to `/mi-vigo` with `state.open`, which opens that group.
- **Controles** (`/mi-vigo/controles`, needs a session): `CarStatusCard` (with the remote buttons and the orders), `CarGuestCard`, `CarLocationCard` (flag), `SendPlaceCard` (flag), all unchanged; with no screen, the connect card.
- **Datos** (`/mi-vigo/datos`, needs a session): `CarDraftsCard`, `CarDataCard`, `ServiceReminderCard`, `BestTrips` (moved out of the page, «Tus viajes más largos»), and last **«Privacidad»** (`CarDataPrivacy`): the five sharing switches and the four delete buttons, taken out of the statistics card. One read (`useMyCarData`) serves both cards; the behavior of every switch and button is the old one (same RPCs, same confirm dialog). Both hide themselves while there is no car data; the page then says so.
- **Not yet moved (W3b-d; Familia moved in W3c, section 10)**: «Pantalla y mejoras», «Familia» and «Cuenta» have no page, so their cards are **unchanged and in the same order, but open in place under their row** (a button, `aria-expanded`); they mount only while open, so the closed hub reads and polls nothing for them. Each group in `HubGroups.tsx` goes when its page lands. `DeferUntilNear` (W5) had no user left and was deleted. The «Bóveda» entry card became the Bóveda row (the vault page is untouched).
- **Routes and links**: new `/mi-vigo/controles`, `/mi-vigo/datos`. No existing URL changed: `/mi-vigo/vincular?c=` and `RequireAuth` untouched (the route-table test checks the QR path and query survive the login detour), `/perfil` and `/mi-actividad` as before. Landing after sign-in (`LoginPage`) and the redirect of a non-moderator (`RequireModerator`) are the hub; saving a record still returns to `/mi-vigo/registros` (`useEntrySubmit`). Notices: `car_guest_mode` opens Controles; `SendToCarButton`'s «Seguí si el auto lo recibió» points to Controles.
- **Vocabulary**: «vehículo» dropped only where this change touched the text («Tus viajes más largos»); «Mi vehículo» (Familia) and the other cards keep theirs until W3c.
- **Not done in W3a**: the desktop tile grid of the hub (rows on every width), line icons (emoji for now, W6), «Pantalla y mejoras», «Familia» and «Cuenta» pages, the security renames (W4).

### 9.1 Every card of §1.2 is still reachable (checked in the W3a review)

Taps are counted from the hub; «hub» means it is on `/mi-vigo` itself. Tests: `MyVigoHub.test.tsx`, `AreaPages.test.tsx`, `App.miVigo.test.tsx`, the card tests.

| §1.2 | Card | Now |
|---|---|---|
| 1, 2 | Strip, model and color pickers | «Tu Vigo» card (hub) and its page `/mi-vigo/vehiculo` (W2); not a W3a change |
| 3 | Privacy sentence «Lo que tu auto manda es privado…» | First lines of «Privacidad» (Datos); the hub no longer has the «Tu auto» section it headed |
| 4 | Tu auto ahora | Hub (compact) and Controles (full, with the remote buttons and orders): 0 / 1 tap |
| 5, 6, 7 | Modo invitado, Dónde está tu auto, Enviar un destino | Controles: 1 tap |
| 8, 9 | Próximo service, Borradores del auto | Datos: 1 tap (and a «Para hacer» item when due or waiting) |
| 11 | Datos del auto | Datos: 1 tap; its sharing switches and delete buttons: «Privacidad», last card of Datos |
| 13 | Pantalla del auto conectada | Hub when there is no screen (first card, replaces «Tu auto ahora»); otherwise under «Pantalla y mejoras»: 1 tap |
| 14, 15, 16, 17, 23 | Software line, Mejoras de la comunidad (+ Preparar mi Vigo, Novedades, Qué agrega el instalador), beta, ¿Vas al service?, Diagnósticos | Under «Pantalla y mejoras» (opens in place): 1 tap |
| 18 | Bóveda | Row to `/mi-vigo/boveda`: 1 tap |
| 19 | Suspended-account and default-name alerts | Suspended: top of the hub. Default name: a «Para hacer» item that links to «Cuenta», and the same notice at the top of «Cuenta» (W3d) |
| 20, 21 | Mi perfil, Acceso rápido (now «Entrar sin código») | «Cuenta» page: 1 tap (W3d) |
| 22 | Mi vehículo (members, invite, join, leave) | Under «Familia»: 1 tap |
| 24 | Tus mejores viajes | Datos (`BestTrips`, now with its own test): 1 tap |
| – | Sesión iniciada, «Cerrar sesión» | «Cuenta» page: 1 tap (W3d) |

The old `MyVigoPage.test.tsx` (364 lines) is replaced, not dropped: its placeholder-name, Bóveda, Preparar, grouping, headings, sign-out, signed-out, «Qué agrega», car-link-reads and identity tests each have a counterpart in `MyVigoHub.test.tsx` (the «section order» test is replaced by the rows test: there are no sections any more).

### 9.2 Measured `[measured]` (audit harness, fictional data, 390x844, owner with a connected screen, build of the W3a branch)

- **Hub height**: 1,654 px = **1.96 screens** (the first build of the branch was 1,772 = 2.1: «Tu auto ahora» used the two-column stat grid, whose third figure went to a second row; `StatGrid` got a `compact` three-cell row, and the Datos row state lost a line). A new account (no screen): 1,381 px = 1.64; signed out: 905 = 1.07. The view-only role measures the same as the owner. Controles 2,785 px = 3.3 and Datos 3,046 = 3.6 (their cards are unchanged, so they are as long as the cards; the point of the areas is that none of it is on the hub). Height is `scrollHeight`, as in the audit, so it includes the padding under the bottom bar.
- **Requests** (`hits.mjs`): first 3 s **11** (PR #59: 14); steady state **4 per 30 s** (`car_devices` 2, `car_status` 2; PR #59: 6) while the page's timers run. `carLinkStore.ts` is not touched by this change. With a completely idle page the harness browser sometimes measured 0 in 30 s (6 of 8 runs): the cause is not verified (the browser throttling an idle page is suspected; with any 1 s timer running in the page every run polled at the expected pace). The first-load list: notifications, profiles, `my_car_role`, `my_car_beta`, `car_devices`, `car_status`, `car_update_status`, drafts (2 head counts), `vault_keys` (1 head count), `service_entries`.
- **Touch targets** on the hub: none below 44 px (the link to Controles under «Tu auto ahora» is on its own line at the touch size). Below 44 px on the areas: map attribution and zoom (Leaflet), the visually hidden switch inputs and the «kWh/100 km» unit label, all as before.
- **Review fixes** (found by reading the branch against §1.2 and by screenshots): the privacy sentence had been lost; at 1280 px the «‹ Mi Vigo» link showed beside the area buttons (the composed touch class out-ranked the media rule: `a.back`).

## 10. W3b as built (issue #50)

What shipped, so W3c-d know where the pieces are. `[code]` on the W3b branch unless marked.

- **Page** (`/mi-vigo/pantalla`, `src/pages/PantallaPage.tsx`, needs a session like the other areas; `AreaPage` shell, title «Pantalla y mejoras»): the cards of the hub's former «Pantalla y mejoras» group, **moved unchanged and in the same order**: `CarDevicesCard` («Pantalla del auto conectada»: connected screens, «Desconectar», the link to connect another), `OwnFirmwareLine` («Software de tu auto», one fact with its «Lo informa tu auto» chip), «Mejoras de la comunidad» (the paragraph, «Qué agrega el instalador» for beta testers and moderators only, «Preparar mi Vigo», «Novedades de las mejoras»), `CarBetaCard` («Probar versiones beta»), «¿Vas al service?» (+ «Ver qué cambió en el auto») and, folded under «Más detalles (para curiosos)», `CarDiagnosticsCard` (nothing at all while there are no diagnostics). Their styles went with them (`PantallaPage.module.css`).
- **Hub**: the row «Pantalla y mejoras» is now a link to the page (it no longer opens its cards in place); its one-line state is unchanged (`screenState`: the software summary, «Sin pantalla conectada» or «Pantalla, mejoras y service»). `HubGroupId` is now `'family' | 'account'`, and the hub no longer passes `hasCar` to `HubAreas` (only the group used it). The desktop area button goes to the page (`SCREEN_PATH` in `hubSummary.ts`, with the other area paths).
- **One difference from the old group**: the connected-screen card is always on this page. In the hub's group it was hidden when there was no screen, because the hub already showed it on top; the hub still does, and the page now shows it too (how to connect + the button), so the page is not empty for a new account.
- **Not touched** (as the issue says): `/mi-vigo/vincular` and its `?c=` query (the car prints the QR) and `RequireAuth`'s keeping of `pathname + search`; `/mi-vigo/preparar`, `/configuracion`, `/diagnosticos` and `/novedades` keep their routes and are still reached from the same links. No change to the vault, the login passkey, RPCs, RLS, migrations or Edge Functions.
- **§9.1 rows 13-17 and 23** (screen card, software line, Mejoras, beta, ¿Vas al service?, Diagnósticos) are now on `/mi-vigo/pantalla`: 1 tap from the hub, same as before, and no longer in place under a row.
- **Tests**: `AreaPages.test.tsx` («Pantalla y mejoras»: the cards in order, the software row, the links, the pairing link of the empty card, «Qué agrega el instalador» for a moderator only, diagnostics folded and absent when none), `App.miVigo.test.tsx` (the route, the current tab, the login detour keeps `/mi-vigo/pantalla`), `AreaPage.test.tsx` (the button's target), `MyVigoHub.test.tsx` (the row is a link; none of the page's cards is on the hub). The two hub tests about «Qué agrega el instalador» moved to the page test.
- **Measured** `[measured]` (audit harness, fictional data, 390x844, owner with a connected screen, build of the W3b branch, same machine): hub first 3 s **11** requests (W3a: 11), **4 per 30 s** (`car_devices` 2, `car_status` 2; unchanged, the hub mounts the same cards). The new page: first 3 s **8** (notifications, profiles, `my_car_role`, `my_car_beta`, `car_devices`, `car_status`, `car_diagnostics`, `car_update_status`) and **0 per 30 s** (no card on it is a live consumer of the car link). Height at 390 px: **1,820 px = 2.2 screens** (`scrollHeight`, with the padding under the bottom bar; the 800 px of §3.2 was an estimate and is low: the Mejoras paragraph and the cards are as long as they were); the hub is 1,654 px, as in W3a. The idle-page measurement caveat of §9.2 applies (a 1 s timer was kept running in the page for the 30 s window).
- **Not done**: line icons (emoji for now, W6); the sub-page chrome of `preparar`, `configuracion`, `diagnosticos` (W7, done: §14); touch targets of the page were not measured (the cards and their classes are unchanged).
## 11. W3d as built (issue #52)

«Cuenta» got its page. `[code]` on the W3d branch unless marked.

- **Page** (`/mi-vigo/cuenta`, `src/pages/CuentaPage.tsx`, needs a session like the other areas, same `AreaPage` shell): the default-name notice (with «Ocultar», local to the page), `ProfileCard`, **«Entrar sin código»** (`PasskeyCard`), **«Aparatos que entran sin código»** (`LoginPasskeysCard`, new, see below), **«Notificaciones»** (a card with the link to `/notificaciones`) and **«Sesión iniciada»** (the e-mail once, «Cerrar sesión»). The cards moved unchanged except for the passkey card's new name. The suspended-account notice stays at the top of the hub.
- **Hub**: the «Cuenta» row is a link to the page (its state line is unchanged: name · city). The in-place «Cuenta» group and its code are gone from `HubGroups.tsx` (`HubGroupId` is now just `'family'`, after W3b took `screen` out; only Familia still opens in place, until W3c); the default-name «Para hacer» item links to the page (`hubSummary.ts` `ACCOUNT_PATH`, `isPlaceholderName`, shared by the hub and the page). The desktop area button «Cuenta» goes to the page.
- **Rename**: «Acceso rápido» is **«Entrar sin código»** (decision §7 (2)). The card says it is only for signing in and that the Bóveda has its own keys (a one-line «no es lo mismo que…», F-3); the button text, the «Ahora no» that hides the card on this device (`vigo-passkey-prompt-dismissed`) and the already-registered message of #43 are unchanged. The glossary entry «Llave de acceso (passkey)» now points to «Mi Vigo › Cuenta › Entrar sin código». The vault page, its flows, its texts and `src/lib/vault/` are **not touched** (W4, #53, does the vault wording).
- **See and remove login passkeys (F-14), added** because the installed Supabase Auth client allows it: `auth.passkey.list()`, `.update()` and `.delete({ passkeyId })` exist in `@supabase/auth-js` 2.110.0, behind the same `experimental.passkey` flag the card already uses; they send the session's own JWT, so they act on the signed-in user's passkeys only (`[code]` `node_modules/@supabase/auth-js/dist/module/GoTrueClient.js` `_listPasskeys`, `_deletePasskey`; types `PasskeyListItem`, `PasskeyDeleteParams`). `AuthContext` gets `listPasskeys` and `deletePasskey`, both wrapped like `registerPasskey` (an error or a throw becomes an `{ error }`).
  - `LoginPasskeysCard` lists them (the name the device gave, or «Llave N», created and last-used dates) with «Quitar». It reads the list **once** when the page opens and shows **nothing** while the list is empty or cannot be read (passkeys not enabled for the project, #43): the owner never sees an error for something they did not ask for.
  - «Quitar» asks first: «¿Quitar «X»? Ese dispositivo deja de entrar sin código; seguís entrando con el código por email. La bóveda no cambia.» Canceling does nothing; a server refusal says so and keeps the key in the list. Renaming (`update`) is not offered: nothing needs it.
  - `[unverified]` against the live project: whether the server returns the list and accepts the delete (registering fails there today, #43, cause unknown). The tests use a stand-in; the harness cannot exercise it (its mock answers every `/auth/v1/` call with 400, which is the «cannot be read → nothing shown» path).
  - Cost: one `GET /auth/v1/passkeys` when Cuenta opens on a browser that supports passkeys. The hub gains no request.
- **Tests**: `CuentaPage.test.tsx` (order, e-mail once, sign-out, the name notice, nothing of the Bóveda), `LoginPasskeysCard.test.tsx` (list, hidden cases, confirmation text, cancel, refusal), `PasskeyCard.test.tsx` (new name, «Ahora no»), `AreaPage.test.tsx`, `MyVigoHub.test.tsx`, `HubTodo.test.tsx`, `hubSummary.test.ts`, `App.miVigo.test.tsx` (the route, its login detour).
- **Measured** `[measured]` (audit harness, fictional data, 390x844, owner with a connected screen): hub first 3 s **11** requests, **4 per 30 s** (as in §9.2); Cuenta, reached from the row: no request of its own beyond the hub's (the profile is already loaded), height 1,372 px = 1.6 screens, no control below 44 px (the harness counts `/rest/v1/` calls only, so the passkey list above is not in these numbers).
- **Every §1.2 item stays reachable** (rows 19-21 of §9.1 now read: suspended notice on the hub; default name: a «Para hacer» item and the same notice at the top of «Cuenta»; Mi perfil, Entrar sin código and Sesión iniciada: «Cuenta», 1 tap).

## 12. W3c as built (issue #51)

«Familia» got its page. Everything below is `[code]` on the W3c branch unless marked; the measurements are `[measured]` in the audit harness (fictional data, 390x844).

- **Page** (`/mi-vigo/familia`, `src/pages/FamiliaPage.tsx`, needs a session like Controles and Datos): the `AreaPage` shell, then `VehicleCard` (title «Mi vehículo»): members with their permission select and «Quitar» (creator only), «Sumar a tu familia» (the one-time invite: create, copy, share; creator and control only), «¿Te pasaron un código?» (join another vehicle) and, new, a labeled section of its own at the foot, **«Dejar este vehículo»** (a second card in the same component, so both share one read of the vehicle and its members). The plate stays in «Tu Vigo».
- **What moved and what did not**: the card is the one that was in the hub's open-in-place group, with the old «Volver a mi propio vehículo» button taken out of the members card into «Dejar este vehículo» (same button text, same confirm dialog, same `reset_my_vehicle`; the section explains in two sentences what leaving does and that another code can bring the person back, which is `[inferred]` from `reset_my_vehicle` and the invite flow, not new behavior). The creator has nothing to leave: no section, as before no button. The dialogs are untouched: «¿Quitar a … del vehículo? Va a quedar con un vehículo propio.», «Vas a dejar tu vehículo actual y sumarte al de otra persona. ¿Continuar?» and «Vas a dejar el vehículo compartido y volver a uno propio. ¿Continuar?». **No RPC, RLS or migration changed.** The view-only member sees what #46 left: no invite button (the «Pedile el código…» line), no permission select, no «Quitar», their own role as a tag.
- **Vocabulary**: the card keeps «Mi vehículo» and the dialogs keep «vehículo» (their texts are the data-moving confirmations and stay as they were); the area itself is «Familia». Dropping «vehículo» from the card title is left to the wording pass (W4/W8).
- **Hub**: the «Familia» row is a link to the page (the last in-place group is gone: `HubGroupId`, the toggle code of `HubGroups.tsx`, the button variant of `AreaRow`, the `onOpen` of `HubTodo` and the `state.open` of the desktop area buttons are removed, so all six rows and every «Para hacer» item are plain links); its state line is now «2 integrantes · vos: creador» (also «con control», «solo ver»; «1 integrante»). The count is `fetchMemberCount()`, one head request on `vehicle_members` (RLS returns exactly the caller's vehicle's rows) read with the other counts of `useHubSummary`; unknown (no answer, or no role yet) falls back to the old role-only line. The desktop area button «Familia» goes to the page too.
- **Requests**: the member count is one more first-load request (11 → 12), so the beta state is no longer read when the shared car link starts: `my_car_beta` is read, once, when a consumer asks (`useCarLink({ beta: true })`: `CarBetaCard` and the installer-features gate), through `carLinkStore.ensureBeta()`. The hub shows neither, so it never needed it; role, devices and status are read as before. Measured on the hub: first 3 s **11** requests (3 runs: 11, 11, 11; PR #60: 11), **4 per 30 s** with the page's timers running (`car_devices` 2, `car_status` 2; one run of the idle page measured 0, the throttling already noted in section 9.2); the first-load list is the one of 9.2 plus `vehicle_members`, minus `my_car_beta`.
- **Height and touch targets** (`[measured]`): Familia 1,102 px (1.3 screens) for the creator, 1,290 (1.5) for a member (the extra card), 1,041 for an account with only itself; no control under 44 px, no horizontal scroll; the hub is unchanged at 1,654 px.
- **Tests**: `FamiliaPage.test.tsx` (area shell, the creator's permission change and removal with the confirm declined and accepted, joining with the confirm declined and accepted, an invalid code, the leave section for a member and its absence for the creator, the view-only member), `App.miVigo.test.tsx` (the route and its login detour), `MyVigoHub.test.tsx` (the row, its state with and without the count, request counts), `hubSummary.test.ts`, `carLinkStore.test.ts` (beta read only on request), `AreaPage.test.tsx`; the invite tests of `VehicleCard.test.tsx` are unchanged.
- **Not tested**: the confirm dialogs and RPCs against the real database (the tests stand in for `supabase`; no real account was used), a real second member joining or being removed, screen readers, the light theme, the 1920x970 car-screen mode.

## 13. W4 as built (issue #53)

The two credentials stopped sharing a name and an icon (F-3). Copy and icons only: no change to `src/lib/vault/`, `webauthn.ts`, any vault flow, RPC, RLS, migration, Edge Function or login logic. `[code]` on the W4 branch.

| | Login passkey | Bóveda key |
|---|---|---|
| What it is | Signs in to the WikiVigo account with the device's fingerprint, face or PIN (Supabase Auth passkey) | Opens the Bóveda with its own fingerprint / face / screen-lock check (WebAuthn PRF key derivation; not a login) |
| Name | **Entrar sin código**; its list: **Aparatos que entran sin código**; a device without a name shows «Aparato N» | **Llave de la Bóveda**; its card: **Llaves de la Bóveda**; checklist step «1. Llave de la Bóveda» |
| Icon | 👆 (now the `fingerprint` glyph, §15) | 🗝️ (now the `key` glyph; the Bóveda itself was 🔐, now `lock`) |
| Where | Mi Vigo › Cuenta (two cards), the login page button and hint | Mi Vigo › Bóveda (first card), the checklist after pairing a car |
| «No es lo mismo que…» | «No es lo mismo que la llave de la Bóveda: esta solo sirve para entrar a tu cuenta y no abre tus secretos.» (the card) | «No es lo mismo que «Entrar sin código» (Mi Vigo › Cuenta): esa solo sirve para entrar a tu cuenta; esta solo abre la Bóveda. Tener una no activa la otra.» (the card and checklist step 1) |

- **One source**: `src/lib/credentials.ts` (`LOGIN_PASSKEY`, `VAULT_KEY`: names, icon, the «no es lo mismo» line). Every screen above takes them from it; `credentials.test.ts` checks that the names, list titles and icons differ (and the key's icon is not the Bóveda's 🔐), that each line names the other, that no source file hard-codes either icon, that the old shared «llave de acceso» / «Acceso rápido» appears in no card, button or page text outside the left-over places below, and that the glossary has one entry for each.
- **Words**: «llave de acceso» (and «passkey» in headings) is gone from both credentials' screens: the login button is «👆 Entrar sin código» (was «🔑 Iniciar sesión con llave de acceso»; the page title keeps its 🔑 «Iniciar sesión», which is the sign-in, not a credential), the card messages say «entrar sin código», and the vault intro says «llave de la Bóveda». The glossary's «Llave de acceso (passkey)» is now two entries, `entrar-sin-codigo` and `llave-de-la-boveda`, each saying it is not the other. «Llave» alone stays the Bóveda's word (a list item, «Tenés una sola llave», «Activada · 2 llaves»); the dashcam inbox's «Generar una llave nueva» is a third thing and is unchanged.
- **Back link**: the Bóveda page has the same «‹ Mi Vigo» link as the area pages, at the top, on every width (it has no area buttons); the footnote link «Volver a Mi Vigo» stays. Since W7 (§14) that link at the top is the page's shared `AreaHeader`, not a link of its own. Layout and flows are otherwise unchanged (one added hint line in the first card).
- **Left on purpose** `[code]`: (1) the error messages in `src/lib/vault/` (`webauthn.ts` `PRF_UNSUPPORTED_MESSAGE` and the `PRF_ERRORS` table, and three «Primero activá la bóveda con una llave de acceso.» in `vault.ts`) still say «llave de acceso»: the brief forbids touching that code and some tests pin the strings; they appear only on the Bóveda page and its checklist, never on a login screen. **Done in #66** (lead, 2026-12-02: «ok to both»): these messages now say «llave de la Bóveda» (`VAULT_KEY.nameInSentence` in `credentials.ts`; strings only, no logic, error code, RPC or WebAuthn call changed) and `credentials.test.ts` now also bans the old phrase in `src/lib/vault/`; `webauthn.test.ts` and `vault.test.ts` pin the new texts. (2) «Preparar el auto» mentions Google's own «llave de acceso» (the Waze sign-in on the car), a third credential. (3) Line icons for both are W6 (#54); the emoji are placeholders.
- **Tests**: `credentials.test.ts` (new), `VaultPage.test.tsx` (card name, icon, the «no es lo mismo» line, the back link, no «llave de acceso»), `VaultPage.inbox.test.tsx`, `VaultChecklist.test.tsx` (step name), `PasskeyCard.test.tsx` (icon, line, new messages), `LoginPasskeysCard.test.tsx` («Aparato N», the new texts), `GlossaryPage.test.tsx` (the two ids). `LinkCarPage.test.tsx` mocks the checklist and queries none of these texts, so it did not change.
- **Not tested** `[unverified]`: the screens in a real browser (no screenshot of the built pages); the live login passkey (#43).

## 14. W7 as built (issue #55)

One header for every Mi Vigo page under the hub (F-10). `[code]` on the W7 branch unless marked.

- **Component** (`src/components/AreaHeader.tsx`): a `<header>` with a «‹ parent» link, the title and an optional subtitle. It is the code `AreaPage` used to carry (back link, area buttons, title styles, now in `AreaHeader.module.css`), so there is **one** component: `AreaPage` is `AreaHeader as="h2" areas` plus its `HeadingLevel 3` children. Props: `title`, `subtitle`, `backTo` (default `/mi-vigo`), `backLabel` (default «Mi Vigo»), `as` (`h1` default, `h2` under the Mi Vigo title of `MyVigoLayout`), `areas` (the row of area buttons from 900 px, which replaces the back link there; area pages only).
- **Headings**: the pages outside `MyVigoLayout` keep **one `h1`**, their title (a leading emoji is hidden from screen readers, as `PageHeader` does; emoji stay until W6); the area pages keep Mi Vigo as `h1` and the area as `h2`. The title is 20 px / 500 like the area titles (it was 22 px with a divider in `PageHeader`).
- **Links are plain `Link`s (push)**, so the browser's Back button returns to where the owner came from, as on the areas. The back link is 44 px tall (the touch helper) on every width on a page without area buttons.
- **Where each page goes back to**:

| Page | Route (unchanged) | Back link |
|---|---|---|
| Conectar la pantalla | `/mi-vigo/vincular` (the car's `?c=` link) | ‹ Pantalla y mejoras |
| Configuración del auto | `/mi-vigo/configuracion` | ‹ Pantalla y mejoras |
| Preparar mi Vigo | `/mi-vigo/preparar` | ‹ Pantalla y mejoras |
| Archivos de Google | `/mi-vigo/preparar/archivos-google` | ‹ Preparar mi Vigo |
| Qué agrega el instalador (public) | `/mi-vigo/preparar/que-agrega` | ‹ Pantalla y mejoras |
| Borradores del auto | `/mi-vigo/borradores` | ‹ Datos |
| Diagnósticos del auto | `/mi-vigo/diagnosticos` | ‹ Pantalla y mejoras |
| Bóveda | `/mi-vigo/boveda` | ‹ Mi Vigo |
| Tu Vigo (it had its own back link) | `/mi-vigo/vehiculo` | ‹ Mi Vigo |

  The parents are the areas that link to each page (§9.1 and §10); the hub is the parent of the Bóveda and Tu Vigo, whose area *is* the page. The old «← Mi Vigo» of Borradores, Diagnósticos and Tu Vigo and the «Volver a Mi Vigo» of the Bóveda are replaced.
- **Not touched**: routes, `RequireAuth` (the car's QR path and query still survive the login detour), the vault page's flows, texts, RPCs, WebAuthn code and `src/lib/vault/` (only the header block changed: the separate «‹ Mi Vigo» link W4 had added above the title is replaced by the one in `AreaHeader`, and W4's hint line and every credential text are kept; the footnote still ends with «Volver a Mi Vigo»). The «Volver a Preparar mi Vigo» sentence at the end of «Archivos de Google» stays too. A second back link at the foot of a long page is a convenience, not chrome.
- **Tests**: `AreaHeader.test.tsx` (default and given parent, h1/h2, emoji hidden, area buttons, the 900 px rule), `AreaPage.test.tsx`, and a header test in each page's test file (back link name and target, exactly one `h1`): `LinkCarPage`, `VehicleConfigPage` (new file), `PrepareCarPage`, `GoogleFilesPage`, `InstallerFeaturesPage`, `CarDraftsPage`, `CarDiagnosticsPage`, `VaultPage`, `VehiclePage`. `touchTargets.test.ts` now reads `AreaHeader.module.css` (the class moved) and drops the two `.back` classes that were deleted.
- **Measured** `[measured]` (audit harness, fictional data, 390x844, owner with a connected screen, build of the W7 branch): every page above has exactly one `h1`, a back link 44 px tall at the same position (top 81 px), and no horizontal scroll. At 1280 px an area page hides the link and shows the area buttons as before; a page of its own keeps the link. Page heights are the pages' own (the header is one line taller or shorter than before by a few px).
- **After the merge of W4 (#53) and W3c (#51)**: `AreaHeader`'s area buttons point «Familia» at `/mi-vigo/familia` (no more in-place group); the vault page ends with exactly one header (the `AreaHeader`), and W4's own test of the back link passes against it. The `.back` class W4 added to `VaultPage.module.css` is removed.
- **Not done**: line icons (W6). (The vault's own messages were done in #66, see §13.)

## 15. W6 as built (issue #54)

Line glyphs instead of emoji in Mi Vigo. **Decision (lead, 2026-12-02, «make all the WikiVigo improvements»):** yes to line icons in Mi Vigo only; this is the OK that `specs/stock-head-unit-look.md` open question 5 asked for (recorded there). The rest of the site (Inicio, Rutas, Costos, Comunidad, the login page, the notifications list...) keeps its emoji: the title components accept both. Every glyph is our own drawing in `Icon.tsx`'s style (24 grid, 2 px round strokes, `currentColor`); nothing is copied from the head unit. No vault flow, RPC, RLS, migration, Edge Function or WebAuthn code changed. `[code]` on the W6 branch.

- **API.** `src/components/iconGlyphs.tsx` holds the registry (`GLYPHS`, `IconName`, `isIconName`); `Icon.tsx` is the component (decorative: `aria-hidden`; with a `label` it becomes `role="img"`; every svg carries `data-icon="<name>"` so tests can say which glyph). `CardTitle icon` takes an `IconName` (any other string is still printed as an emoji, for the pages outside Mi Vigo) and `step={n}` draws a step number in a ring; `PageHeader`, `AreaHeader` and `SectionDivider` take `icon`; `AreaRow` takes an `IconName` and draws a `chevron`; the «‹» of the back link is the `back` glyph. Color is `--text-secondary` (the car's gray icons); no tile or background was added, so `designTokens.test.ts` has no new pair (text-secondary on surface, surface-secondary and fill-secondary is already checked). Touch targets are unchanged (`AreaRow` 56 px, the back link 44 px).
- **Glyphs added (26):** `lock key fingerprint screen sliders chart pin chevron back pencil check battery flask guest exit palette plate video download upload save link pulse clock undo refresh`. The eight of the audit's mock-ups are the first eight of the list (`fingerprint` is new: the login passkey needed a glyph that is not the key).
- **Vocabulary of the vault (fedeazzato/vigo-hack#501):** «clave de privacidad» is the owner's key and «las 24 palabras» its words; «Bóveda» (capital B) is the place; «Llave de la Bóveda» opens it; «Entrar sin código» signs in; «Clave de respaldo de ajustes» is the settings passphrase. «Frase», «clave de la dashcam» and «llave» for the car's sending permission are gone (the permission is «Permitir que el auto envíe la clave» / «Renovar el permiso»). Full table: `vault-keys.md`.
- **One concept, one glyph:**

| Concept | Glyph | Where |
|---|---|---|
| Mi Vigo, the vehicle itself | `car` | page title; «Mi vehículo»; «Modelo»; the owner line in the moderators' diagnostics |
| The live state of the car | `battery` | «Tu auto ahora» (hub and Controles) |
| Controles / Datos / Familia / Cuenta | `sliders` / `chart` / `community` / `user` | hub rows; «Datos del auto» also `chart`, «Mi perfil» also `user` |
| The car's screen | `screen` | «Pantalla y mejoras» row; «Pantalla del auto conectada» |
| The Bóveda | `lock` | hub row, page title, the checklist's title |
| The Bóveda key (WebAuthn PRF) | `key` | `VAULT_KEY.icon` |
| The owner's privacy key (the Bóveda card «Claves de privacidad») | `privacyKey` | one concept, one glyph (#501); it was `video`, which no longer fits a key that protects routes as well as video |
| The login passkey | `fingerprint` | `LOGIN_PASSKEY.icon` (the login page keeps `LOGIN_PASSKEY.emoji`) |
| Privacidad | `shield` | «Privacidad» (it is not the Bóveda) |
| Where the car is / sending it a destination | `pin` / `route` | one concept each (they shared 📍, with «Ciudad», which is `home`) |
| Service | `maintenance` | «Próximo service», «¿Vas al service?» |
| Drafts the car sent | `activity` | «Borradores del auto» (title and card) |
| Diagnostics, beta, guest mode | `pulse`, `flask`, `guest` | their cards and pages |
| Steps of «Preparar mi Vigo» and «Archivos de Google» | a number in a ring | `CardTitle step` |
| Rank of «Tus viajes más largos» | the rank in a ring | replaces 🥇🥈🥉 |
| An order's state (control remoto) | `clock` `refresh` `info` `success` `warning` `danger` `close` | queued, received, no answer, done, failed, expired, cancelled |

  `credentials.test.ts` keeps the two credentials and the Bóveda on three different glyphs and checks that no source hard-codes the credential glyphs. The two credentials stay different concepts: the key never appears on a login screen, the fingerprint never on the Bóveda.
- **Left on purpose** `[code]`: (1) the login page's «👆 Entrar sin código» button (outside Mi Vigo; it reads `LOGIN_PASSKEY.emoji`). (2) The notifications list, `FirmwareCard` (Novedades), `TripCard`, `ServiceEntryCard`, `SendToCarButton`, `CommunityCarData` and the rest of the shared components keep their emoji: pages outside Mi Vigo show them. (3) «★» (ratings) and «↗» (external link) on «Mis registros», and the «→» and «✓» of texts: typography, not icons. (3b) The record cards of «Mis registros» (`TripCard`, `ServiceEntryCard`, `ContentReactions`, `FollowButton`) are shared with the community pages and keep their small in-text emoji (the 👍 is a reaction, content); the measured scan of the rendered Mi Vigo pages found only those, plus the © of the map attribution. (4) The 🟠 of the charge popup on the drafts map became a CSS dot in the marker's accent color.
- **Tests.** `Icon.test.tsx` (every new glyph renders as a decorative 24-grid line glyph in `currentColor`, the size rule, the `label` case, no two names share a drawing), `UI.test.tsx` (the glyph, step and emoji cases of `CardTitle`, `PageHeader`, `SectionDivider`, `AreaRow`), `miVigoIcons.test.ts` (scanned the Mi Vigo sources for any emoji and checked that every glyph name they use exists; replaced by the site-wide `siteIcons.test.ts`, SW-3d), `credentials.test.ts`, and the page tests that queried the emoji or the «‹» (they query the glyph by `data-icon` and the link by its text).

## 16. «Empezar con tu Vigo» as built (issue #217)

The setup checklist of the study `ux-account-car-lifecycle.md` §3.2 (Q14, lead 2026-12-16; page yes, Cuenta link no, lead 2026-12-18).
Full spec: `setup-checklist.md`. `[code]` on `feat/217-empezar`.

- **Hub:** `SetupCard` is the first card while any of the five steps is open (name, installer, install, screen, privacy key) and cannot be
  dismissed; it replaces `CarDevicesCard` on the hub (the list of screens stays on «Pantalla y mejoras», §10). With no screen the hub shows
  no «Tu auto ahora», as before. While the card shows, «Para hacer» drops the default name and «Activá la Bóveda» (the card's steps 1 and 5).
- **Page:** `/mi-vigo/empezar` (`SetupPage`, `AreaHeader` back to the hub, glyph `flag`), linked from the card's «Ver los pasos en detalle».
- **Requests (W5):** one new read on the hub, `my_setup_progress()` (migration 0140); the saved-key count (a head request) only when the
  Bóveda has a passkey; once all five are done the hub remembers it on the device (`vigo-setup-done`) and reads neither again.
