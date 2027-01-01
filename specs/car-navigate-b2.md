# B2 "Enviar al auto": send a destination from WikiVigo to the car

**Status:** spec 2026-11-22, built offline on branch `wave2-features` (vigo-wiki + vigo-hack). **Migrations 0054 and 0055 NOT applied,
`car-device` NOT deployed** (owner OK required). Web button behind the E3 flag `VITE_CAR_REMOTE=1` (still off in production).

## Context

`vigo-hack/wikivigo/PLAN.md` B2. An owner sees a station, a place or a stop of a trip on WikiVigo and wants the car to navigate there.
The E3 remote-order channel (`car-remote-e3.md`, migration 0052, applied) already carries signed orders from the web to the car while it
is awake and online: Mi Vigo polls every 10 s while ACC is on or charging, Copiloto executes. B2 is one more order kind, `navigate`.

## R1. Order kind `navigate` (migration `0055_car_navigate.sql`)

- `car_orders.kind` adds `navigate`; `args` exactly `{"lat": <number -90..90>, "lon": <number -180..180>, "label": <text 1..80>}`.
  The table check pins the shape (`car_navigate_args_ok`, internal), `create_car_order` validates and normalizes: unknown keys, text
  coordinates, (0, 0) and an empty label → `bad_request`; lat/lon rounded to 6 decimals; label through `car_clean_text(label, 80)`.
- Same rate limits (6/min, 40/h per vehicle), and since 0153 (#290) **a waiting destination is replaced only
  by a newer destination** of the same car, and a waiting order of another kind only by a newer one that is not a destination. They say
  different things («go there», «close the windows»), so neither cancels the other: at most two wait, and the poll hands both over, the older
  first. The car runs them one after the other and answers each.
- **A destination waits up to 15 minutes for the car** (issue #290, migration `0153_destination_wait.sql`; lead, 2027-01-01: «15 min is
  the most it could make sense»); every other order keeps 2 minutes. `create_car_order` writes `expires_at`; the server decides with its
  own clock when the car asks (`car_poll_orders`), so nothing older is ever handed over. The car opens it as it opens any other, with no
  new question. An order already waiting when 0153 is applied keeps its time.
- New car result code `no_app` (Waze missing or the start refused): table check, `car_order_result`, Edge Function `ORDER_RESULT_CODES`.
- The inline checks of 0052 are dropped by their Postgres names: `car_orders_kind_check`, `car_orders_check` (the args check reads
  two columns, so Postgres named it after the table; verified on PGlite), `car_orders_result_code_check`.

## R2. Copiloto's switch on the web (`remote_on`, migration `0054_car_status_wave2.sql`)

- The status object (status call and the poll's `live`) accepts an optional `remote_on` boolean, stored in `car_status.remote_on`
  (a snapshot without it keeps the stored value).
- Mi Vigo sends it: in `live` (the switch as asked at the start of the awake period / every 60 s while off) and in E1 snapshots (last
  answer in this process).
- **Behavior change (owner may revisit):** with the switch OFF, Mi Vigo now polls once per 60-s off re-check (only while awake, no new
  process): the poll carries `remote_on:false` and any waiting order is answered `remote_off` at once (Copiloto is not called), instead
  of expiring as "not picked up". At most 60 polls/hour, under the 600/hour poll cap.
- The web shows "Los comandos remotos están apagados en el auto (Copiloto › Ajustes › Comandos remotos)…" in the send dialog when
  `remote_on = false`, and lets the owner "Enviar igual" (the value may be stale). Unknown (null, old apps, 0054 not applied) = no warning.

## R3. Result codes

E3's R3 plus `no_app`. On the page: "Waze no está instalado en el auto o no abrió el destino".

## R4. Car side (vigo-hack)

- **Mi Vigo** (`accounts_proxy`): `RemoteOrder` parses `navigate` (lat/lon JSON numbers, label re-cleaned to ≤ 80; anything else = kept
  with a problem and answered `car_error`); passes extras `lat`, `lon` (double) and `label` to Copiloto. The log says `navigate`, never
  the destination. `OrderResult` accepts `no_app`.
- **Copiloto** (`voice_es`, DECISIONS D27): `navigate` checks the "Comandos remotos" switch (`remote_off`) and the shared rate limit
  (`busy`), **not** P / speed 0: it only sets a destination, the driver sees the on-screen notice ("Orden remota de Fede: navegando a
  Tata Rivera con Waze") and the bell entry (E3 sender display), and Waze's own screen. It opens `waze://?ll=LAT,LON&navigate=yes`
  (6 decimals, `Locale.ROOT`) with `setPackage("com.waze")` and `NEW_TASK | CLEAR_TOP`, like the voice navigation and Cargadores. Not
  started → `no_app`. Never writes a vehicle property.
- Background activity start from the receiver relies on `START_ACTIVITIES_FROM_BACKGROUND` (already in the manifest): **to confirm on
  the car** (CAR_TEST B2).

## R5. Web

- `src/lib/carNavigate.ts`: `cleanLabel`, `validDestination`, `sendDestination` (→ `create_car_order('navigate', …)`), `fetchCarLink`
  (active device + `remote_on`, cached 60 s, tolerant of a missing column), the notice texts.
- `src/components/SendToCarButton.tsx`: "🚗 Enviar al auto" → confirmation ("Navegar a …", delivery notice "El auto lo recibe cuando está
  encendido (o cargando) y con internet. Si no lo recibe en 15 minutos, se cancela.", driving notice "Si el auto está en marcha, Waze cambia el destino
  en pantalla y el auto muestra quién lo mandó. Quien maneja no tiene que tocar nada.", remote-off warning) → "Destino enviado. Seguí si
  el auto lo recibió en Mi Vigo › Control remoto". Rendered only with the flag, signed in, and a linked car.
- Where: station popups of the stations map (`StationsMap`), point popups of a trip's map (`TripMap`: origin, destination, charge
  stops = "trip plans"), and the Mi Vigo card "Enviar un destino al auto" (`SendPlaceCard`: free-text place / address search through
  OpenStreetMap Nominatim, `searchPlaces`, up to 5 results).
- The "Control remoto" order list words a navigate order "Navegar a <label>". While it waits: "En cola: Esperando que el auto la reciba
  (hasta 15 minutos)" and «Cancelar»; afterwards "Vencida: el auto no la recibió en 15 minutos". The minutes come from the order's own
  times, so a 2-minute order says 2. The list is read every 3 s for the first 2 minutes and every 10 s while a destination still waits.

## R6. Shared links: «Compartir» from Google Maps or Waze, and pasted links (issue #256)

Research: https://github.com/fedeazzato/vigo-uy/issues/256#issuecomment-7900113103. Lead, 2026-12-20: «Build both, deploy the function»;
route `#/enviar`; the share menu name stays the manifest `short_name` («Vigo Wiki»).

- **Share target** (`vite.config.ts`): `share_target` GET to `./` with our own param names `compartido_titulo`, `compartido_texto`,
  `compartido_url`. Android shows the app in the share sheet only once it is **installed** (Chrome «Instalar app»); an app installed
  before gets it when Chrome updates its WebAPK from the new manifest (`[unverified]` when). iPhone has no share target: the paste
  fallback below. On Android the link arrives in `text` and `url` is empty `[doc]`, so the three fields are read together.
- **Capture** (`src/lib/sharedPlace.ts`, called by `src/main.tsx` before the router): the fields go to `sessionStorage`
  (`vigo-shared-place`, 2000 characters each) and the address becomes `/vigo-uy/#/enviar` with `history.replaceState`, so the link
  leaves the address bar and the history at once. The share is forgotten once it is sent (or when the tab closes).
- **Parser** (`src/lib/placeLink.ts`, pure), in this order: links (Google Maps: the place's pin `!3d…!4d…` before the view's
  `@lat,lon`; `destination` / `query` / `q` / `ll`; the last stop of `/maps/dir/`; `/maps/search/`; any `google.<country>` domain. Waze:
  `/ul/h<geohash>`, `ll=`, `live-map/directions?to=ll.`. Apple Maps, `maps.apple.com`
  (#291): `destination` / `daddr`; `coordinate` / `ll` with the name of `name` / `q` or the `address`; `address` / `query` / `q` as a search; the
  view's `center` last; a link with only a `place-id` is not recognized. `geo:` URIs, with `?q=lat,lon(Label)`), plain decimal coordinates (decimals
  required: «Calle 18, 25» is an address), degrees-minutes-seconds (N/S/E/W/O), a full Plus Code (Open Location Code, decoded offline),
  a short link (`maps.app.goo.gl`, `goo.gl/maps/`, `maps.apple/`), then the words as a search. (0, 0) and out-of-range points are refused, as
  `validDestination`. The label: the place name of the URL, the `(Label)` of a `geo:`, the text shared with the link, else «Lugar
  compartido»; always through `cleanLabel`. Short Plus Codes with a locality go to the search (not decoded).
- **Short links** (`src/lib/placeLinkExpand.ts`): the Edge Function `place-link` (`specs/place-link-function.md`) expands them and the
  URL it returns is parsed again. Any failure (not deployed, refused, timeout) is «not recognized», with the shared name in the search box.
- **Words** go to the existing Nominatim `searchPlaces` (R5): up to 5 results to pick from.
- **Page `#/enviar`** (`src/pages/SharedPlacePage.tsx`, public route, header «‹ Controles»). States (es-419,
  `SHARED_PLACE_TEXTS`):

  | State | Text |
  |---|---|
  | Resolving | «Buscando el lugar…» |
  | Found | a small map with the pin (`SharedPlaceMap`, lazy), the place, and the existing «Enviar al auto» (its confirmation «Navegar a …», delivery and driving notices, remote-off warning with «Enviar igual», and «Destino enviado. Seguí si el auto lo recibió en Mi Vigo › Controles.», all unchanged) |
  | Several matches | «Elegí el lugar:» and the results |
  | Not recognized | «No pude reconocer el lugar.» «Probá abrir el lugar en Google Maps, Waze o Apple Maps y copiar el enlace desde ahí, o buscá la dirección:» and the search box, prefilled with the words we got |
  | Signed out | «Iniciá sesión para enviar este lugar a tu auto.» and «Iniciar sesión» (back to `#/enviar`; the share waits) |
  | No linked car | «Para enviar lugares, primero vinculá tu auto.» and «Vincular tu auto» (`#/mi-vigo/vincular`) |
  | View-only member | the existing `VIEW_ONLY_NOTICE` (`src/lib/carRole.ts`) |
  | No share | «Buscá un lugar o una dirección, o pegá un enlace de Google Maps, Waze o Apple Maps.» and the search box |

  Nothing is resolved (no Nominatim, no function call) until the person is signed in with a car they may control.
- **Paste fallback**: the Mi Vigo card «Enviar un destino al auto» (`SendPlaceCard`) runs the same resolver on what is typed or pasted
  (placeholder «Lugar, dirección o enlace»; the text above it names Google Maps, Waze and Apple Maps), on an iPhone and a PC too, and says «En Android también podés
  compartir un lugar desde Google Maps o Waze a Vigo Wiki (con la app instalada). En iPhone, copiá el enlace del lugar y pegalo acá.» («Vigo Wiki» is the name the share sheet shows.)
- Not covered: WhatsApp location messages (`[unverified]` whether they can be shared as text; the path is to open the pin in Google
  Maps, then «Compartir»), live location, short Plus Codes.

## Non-goals

Route planning with stops, sending a whole trip, other navigation apps, location of the car, waking the car.

## Security notes

| Threat | Mitigation |
|---|---|
| A stolen session sends the car somewhere while driving | Same membership + rate limits as E3; the switch is default OFF; the notice and the bell entry name the sender; Waze shows the destination; nothing is driven or written to the car |
| Malformed destination reaches Waze | Server check + `create_car_order` validation; Mi Vigo and Copiloto re-validate; the URI is built from two doubles only (the label never enters the URI) |
| Location leak | Destinations are visible only to the vehicle's members (`car_orders` RLS); the car logs never contain them |

## Test plan

- Edge Function (`carDevice.test.ts`): `no_app` accepted; status keys (R2) incl. the cross-language pin `ORDERS_BODY_W2`.
- Web: `carNavigate.test.ts` (validation, RPC args, cache, missing column, list wording), `SendToCarButton.test.tsx` (hidden cases,
  confirm + send, remote-off warning, error), `nominatimGeocoding.test.ts` (`searchPlaces`).
- Web, R6: `placeLink.test.ts` (every format above; the examples are **synthetic**, built from the documented shapes, until real
  Android captures from Google Maps, Waze and WhatsApp exist), `placeLinkExpand.test.ts` (short link through the function, its failure,
  the search), `sharedPlace.test.ts` (capture, address rewrite, blocked storage, the manifest's param names), `SharedPlacePage.test.tsx`
  (every state), `SendPlaceCard.test.tsx`; the function: `specs/place-link-function.md`.
- Phone (R6): install the app from Chrome on Android, share a place from Google Maps and from Waze, and a link from WhatsApp; `#/enviar`
  finds it. Record the three shared fields as fixtures.
- #290: `scripts/db-checks/car_destination_wait.mjs` (PGlite, every migration: each kind is handed over 5 s before its limit and not 1 s
  after it, what replaces what, two handed over together, cancel, privileges), `destinationWaitMigration.test.ts` (0153 is 0151's function plus the two times),
  `carRemote.test.ts` and `CarRemoteCard.test.tsx` (words, reading pace, cancel). On a car: send with the car off, start it a few minutes
  later; and again after more than 15 minutes. With the car on: a destination and «Cerrar todas las ventanas» sent one after the other.
- SQL (PGlite harness, not in the repo, 37 assertions for 0054-0056): navigate validation and normalization, other kinds unchanged, client
  insert refused, check refuses bad args, poll hands args + sender, `no_app` result, privileges.
- vigo-hack: Mi Vigo `Wave2Tests` (navigate parse, remote-off executor, fallback), Copiloto `NavigateTests` (no gear/speed needed, switch,
  `no_app`, bad destination, rate limit, Waze URI).
- Car (NEXT_VISIT): with the car on and online, "Enviar al auto" on a station → Waze navigates within ~10 s, notice + bell entry; with the
  switch off → the page shows "Falló: los comandos remotos están apagados" within ~60 s.

## Production steps (owner OK required)

```
npx supabase db push --dry-run   # must list 0054, 0055, 0056
npx supabase db push
npx supabase functions deploy car-device --no-verify-jwt
npm run gen:types                # replaces the hand-written types
```
Then install the car apps (Mi Vigo, Copiloto, Carga). Mi Vigo falls back to sending status without the new keys if the server still
refuses them (one retry, remembered per process), so the order of the two steps is not critical, but deploy the server first.
