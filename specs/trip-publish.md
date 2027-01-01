# Publish a trip sent from the car, and choose what to hide (#292)

**Status:** Approved by the lead on 2027-01-01 (mock-ups and the three recommendations, quoted in #292). Parts 1 to 3 are built (migration 0154); the migration is not applied
and nothing is deployed: both need the lead's OK.
Extends [car-trip-drafts.md](car-trip-drafts.md) (replaces its D6 for drafts of the car) and [trip-map.md](trip-map.md).

## Request

Lead, 2027-01-01 (#292):

- «yes to one-tap publishing, no to WhatsApp for now. also the 1km trim should be a choice when sharing, it could be from start [or] from end
  only, or both, and the 1km should also be changeable by the user, cause if they live in the countryside in the middle of nowhere, 1 km could
  be enough to find their house.»
- «also remember that a trip in Wiki Vigo has charging stops, so the share function should have to allow choosing several consecutive trips with
  possibly charging stops in between».

- «yes to the sharing trip question. it would also be useful to know what percentage of each individual trip was with the AC on, and the average
  temperature, for comparison with other users doing similar trips.»

So the main case is a **journey**: several consecutive drives with the charging stops between them, published as one trip.

## What exists today

| Fact | Source |
|---|---|
| The car can already send up to 20 drives as one draft. In Carga › Viajes: press and hold a drive, tap the others, then the share icon. | `[code]` vigo-hack `MainActivity.selectionBar`, `TripShare.MAX_TRIPS` |
| It is hard to find: a one-line hint is the only sign. The list does not show the charges, and nothing proposes the drives of one journey. The share icon of a drive's own screen sends that drive alone. | `[code]` `MainActivity.viajes`, `recordButtons` |
| Charges that start between the start of the first drive and the end of the last one go along. One before the first drive or after the last is left out, which is right: it is not part of the journey. | `[code]` `TripShare.build` |
| Nothing checks that the drives are consecutive. With a drive deleted or not chosen in between, its distance is missing, the line jumps straight over the gap, and a charge made in the gap still goes along. | `[code]` `TripShare.build` |
| An overnight stop is accepted. The draft's «Duración» then includes the night. | `[code]` `TripShare.build`, `carTripDrafts.describeDraft` |
| Distance and energy are the sums of the drives, so energy charged at a stop is never counted as used. If one drive has no energy figure, the journey has none. | `[code]` `TripShare.build` |
| The draft does not say where one drive ends and the next begins: only how many there are. | `[code]` migration 0050 |
| The owner completes the trip in the form. The published trip has no route and no consumption. | `[code]` `draftToTripState`, `trip_logs` |
| A trip's `select *` feeds the community pages, up to 500 rows at a time. | `[code]` `communityData.ts`, `routePlanData.ts` |

## The flow

1. **In the car:** share from a drive. Carga opens the list with the drives of the same journey already chosen and the charges between them in
   view. The driver taps a drive to take it out or add it, and shares (part 4).
2. **On WikiVigo:** Mi Vigo › Datos › Borradores del auto. Each draft's main button is «Revisar y publicar».
3. **The preview** has «Publicar viaje» in the first screen, then «Así lo ven los demás» (map, cities, distance, consumption, stops), «Qué se
   esconde», «Qué incluye» (only the owner sees it) and the notes.
4. **«Publicar viaje»** publishes what the preview shows. Nothing else is asked when nothing is missing.
5. Afterwards the trip is under Mi actividad, where the owner can edit it, change what is hidden, make it private or delete it.

«Usar para registrar el viaje» goes away. It appears only on the trip's own page, and only while the database does not have the migration. The normal trip form stays for trips written by hand.

### Fields

| Field | Filled from | If it is missing |
|---|---|---|
| Origin, destination | The nearest town of our own city list to each end of the journey. The comparison happens in our code: **the ends are never sent to a map or search service**. | Left blank (no route, or outside the list, for example abroad: nothing is proposed outside Uruguay). The owner types it, and «Publicar» waits for it. |
| Date | The first drive | Always there |
| Model | The owner's choice in Mi Vigo, or the one the car reports | One tap: E2 or E2+ |
| Distance | Sum of the drives included | Always there |
| Consumption (kWh/100 km) | Energy of the drives included over their distance. Energy charged is not part of it. | Not shown if any included drive has no figure. Never estimated. |
| Climate control, per drive | Share of the drive's time with it on. It is the whole system (heating, cooling or fan), so the site says «climatizador», never «aire». | Not shown for that drive. Never 0 % for «unknown». |
| Outside temperature, per drive | The drive's average. When the car only has the start and the end, their mean, shown as «≈ 24 °C (aproximada)». | Not shown for that drive |
| Consumption, per drive | The drive's energy over its distance, from 5 km on | Not shown for that drive |
| Climate control and temperature of the journey | The drives' figures weighted by driving time; approximate if any of them is | Not shown unless **every** included drive has the figure |
| Battery at start and end | First and last drive included | Not shown |
| Average speed | Distance over driving time, stops left out | Not shown |
| Stops | Each charge between two drives: station within 300 m, battery before and after, minutes | See below |
| Route | The draft's, cut by the rules below | Today's map: cities and stations joined by road |
| Rating, notes | Empty, optional | |

### Leaving things out

**Consumption per drive is published** (recommended: without it, two drives with different climate or temperature cannot be compared). It is safe
because neither the drive's distance nor its energy is published, and the battery next to a hidden place is rounded (H7): what it adds to the
journey's own consumption is smaller than that rounding. Climate share and temperature say nothing about a place beyond the town and the date.

- **A drive:** its distance, energy and line go. If it was the first or the last, the journey's end moves and the hiding applies to the **new** end.
  A drive taken out of the middle leaves a gap in the line, never a straight jump, and the trip says «Falta un tramo».
- **A stop:** it disappears from the list. If its place was hidden, it **stays hidden on the map**.
- A trip shows at most 20 stops (the limit of `trip_logs`), although a draft can hold 30. Over 20, the preview asks the owner to take some out.

### Special cases

- **No route:** nothing to cut, so «Qué se esconde» is not shown. The owner types the two cities. A charge then has no location: the stop is
  published without its place until the owner picks the station.
- **No station within 300 m of a charge:** the stop is published as «Parada sin mostrar el lugar», its surroundings are hidden, and the owner can
  pick a station or show it.
- **A short trip that ends up fully hidden:** it is published without a route, and the preview says so.
- **A return trip:** start and end are the same place, so hiding one hides both. The screen says so.
- **A draft from a car that does not send the drives yet:** everything works except taking out a drive. Overnight stops without a charge are not
  recognised, and the screen asks the owner to look at the map.

## What is hidden

### The choice

- Three kinds of switch: «Esconder la salida», «Esconder la llegada», and one per stop that may be a home.
- One distance for all: **1, 2, 5 or 10 km, «como mínimo»**. 5 and 10 are for the countryside.
- **Default: both ends, 1 km.** When an end is outside every town of our list, the default is 5 km and the screen says why.
- **A stop is hidden by default** when it has no known station, or when the car stood 3 hours or more at a
  place more than 100 m from one. The same goes for a stay of 3 hours or more without a charge, and for the two sides of a missing drive.
- Turning everything off is possible and asks once: «Se va a ver exactamente de dónde saliste y a dónde llegaste. ¿Publicar igual?» (question 1).
- The map has two views: «Lo ven todos», exactly what will be published, and «Lo ves vos», with the hidden stretch dashed and the area shaded.

### The rules

| # | Rule | What it solves |
|---|---|---|
| H1 | Everything inside an **area** around the place is hidden, not the first kilometres of the line. | A road that passes near the house again, on this journey or another, does not show it. |
| H2 | The area is **not centred on the place**. Its radius is twice the chosen distance plus 330 m, and its centre is moved at random by up to the chosen distance. | At least the chosen distance is hidden on every side, and the area itself does not point at the house. |
| H3 | A place has **one area, kept for every trip** of the family. Another end within 300 m uses the same one. | Publishing many trips from home gives away no more than one. |
| H4 | A hidden place is hidden in **every** later trip, also when it is a stop or the car only passes by. | The owner decides once. Trips already published that pass by a newly hidden place are cut again. |
| H5 | The areas of the four distances are drawn together, once, each containing the smaller ones. A larger distance re-cuts the trips already published from there. A smaller one does not apply while a published trip uses the place. A place can be forgotten in «Lugares escondidos» (Mi Vigo › Datos) once none does. | An older trip does not undo a newer choice, nor the other way round. |
| H6 | The line is cut with room to spare, every stretch that touches an area is dropped whole, and points are rounded to about 10 m. | The cut is not a precise mark. |
| H7 | With anything hidden, the distance is rounded («≈ 495 km»): to 5, 10, 20 or 50 km for a choice of 1, 2, 5 or 10 km. The battery at a hidden place goes to the nearest 5 % (1 or 2 km), 10 % (5 km) or is not shown (10 km). A drive's consumption goes to the nearest 0,5 and every climate share to the nearest 5 %. | The numbers do not say how long the hidden part is. |
| H8 | Never published: times of day, the journey's duration, each drive's distance, the total energy, coordinates of a charge, the distance chosen to hide. | |
| H9 | A stop inside a hidden area is published without its place. | |
| H10 | For a hidden end in a **small town** (a list in the code), the proposed name is the area's main town: «Zona de Minas». The owner can write another. | The name does not narrow it down to a few houses. |
| H11 | The notes carry a reminder: «No escribas direcciones ni nombres». A trip has no photos today; if it ever does, their location data is removed first. | |

### What remains, in the owner's words

This text goes in the screen's «¿Qué tan escondido queda?»:

> Nadie ve la parte escondida, ni tu casa marcada. Pero se sabe en qué zona empieza o termina el viaje, qué día fue y tu nombre en WikiVigo.
> Si en esa zona hay muy pocas casas, elegí 10 km o no publiques el recorrido. Publicalo cuando ya hayas vuelto. Quien te conoce puede
> reconocer el viaje igual, y si alguien guardó una copia, cambiarlo después no la borra.

The owner can always publish **without the route** («Publicar sin el recorrido», under «Qué se esconde»).

## Data model

One migration, `0154_trip_publish.sql`. **It needs the lead's OK to be applied.**

| Object | Content | Who reads it |
|---|---|---|
| `trip_routes` (new) | `trip_id` (key, deleted with the trip), the **cut** route as a list of lines, whether start and end are hidden, how many stops are | Whoever can read that trip in `trip_logs`: same policy, by reference. Hidden by a moderator, private or from a banned author = not readable. |
| `trip_hidden_places` (new) | family's vehicle, the place, its area, the distance | The family's members. Nobody else, moderators included. |
| `trip_logs` (columns) | `consumption_kwh_100km`, `distance_approx`, `climate_pct`, `outside_temp_c`, `outside_temp_approx`, `drives` (per drive: consumption, climate share, temperature, and after how many stops it comes; nothing else) | As today |
| `trip_hidden_uses` (new) | Which published trips use which hidden place, for H5 | The family's members |
| `car_trip_drafts` (columns) | `drives`, `trip_id`, `choice` (what was hidden or left out) | The family's members, as today |

- The cut route is stored on its own, not in `trip_logs`, so the community pages do not download every route. A trip's card asks for its own when it comes into view; the map inside
  the card does not move with the finger, and «Ver en mapa» opens the one that does.
- **The full route never leaves `car_trip_drafts`.** A published trip carries no reference to its draft.
- Deleting the published trip returns its draft to the list, so no full route stays behind without the owner seeing it.
- It is kept after publishing so the owner can change what is hidden. «Borrar el recorrido completo» deletes the draft: the published trip stays,
  and from then on its hidden part can only grow.
- `tripConsumption` (route planner) uses `consumption_kwh_100km` when present. The battery energy still does **not** go into a stop's `energy_kwh`.

### Functions (signed-in members only; security definer, fixed `search_path`)

| Function | Does |
|---|---|
| `trip_publish_preview(draft, choice)` | Returns exactly what would be published, and a fingerprint of it. Creates the area of a new place the first time, so that trying options never draws another for the same distance. |
| `trip_publish(draft, choice, fields, fingerprint)` | In one transaction: computes it again, refuses if the fingerprint differs, writes `trip_logs` and `trip_routes`, marks the draft `used`. On a draft already published, updates the same trip. |
| `trip_hidden_place_forget(place)` | Forgets a place that no published trip uses. |

Whatever a choice does not say stays hidden: showing a place is always written in it. A place seen only in a preview is kept as pending, does not
touch other trips, and goes away if nothing is published with it.

**The cut is made in the database, in one place.** The preview shows the server's answer, so what the owner saw and what is stored cannot differ.
There is no insert or update permission on `trip_routes` and `trip_hidden_places`. The daily limit and the ban check of `trip_logs` still apply.

### What others can read, by any call

The row of `trip_logs` and its `trip_routes`: all of it already cut and rounded. The draft, the full route, the hidden places and the choice return
no rows to anyone outside the family, signed in or not. A person who leaves the family stops reading them; one who joins starts to, as with today's
drafts, so the family page says it.

Both new tables and the new columns are added to the data export and to the account deletion checks.

## Contract of `drives` (car to server)

An optional key of the draft of [car-trip-drafts.md](car-trip-drafts.md), beside `route` and `charges`. Without it a draft is accepted as today.

```json
"drives": [
  {"started_at": 1794654600000, "ended_at": 1794663420000, "driving_s": 8820, "distance_km": 192, "points": 410,
   "energy_kwh": 31.1, "start_soc": 98, "end_soc": 38, "climate_pct": 82, "temp_c": 27},
  {"started_at": 1794667500000, "ended_at": 1794675540000, "driving_s": 8040, "distance_km": 183.3, "points": 365,
   "energy_kwh": 29.7, "start_soc": 92, "end_soc": 35, "climate_pct": 100, "temp_c": 31, "temp_approx": true}
]
```

| Key | Type and limits | Needed | Meaning |
|---|---|---|---|
| `started_at`, `ended_at` | integer, Unix ms, `ended_at >= started_at` | yes | Same clock as the draft's |
| `driving_s` | integer, 1 to 604800 | yes | The drive's time with data, short halts with the car on included. The base of `climate_pct`, the speed and every weighting. |
| `distance_km` | number, 0 to 5000, one decimal | yes | |
| `points` | integer, 0 to 2000 | yes | How many of the next points of `route` are this drive's. 0 = it has no route. |
| `energy_kwh` | number, 0 to 1000, two decimals | no | Used by this drive. Never includes energy charged. |
| `start_soc`, `end_soc` | integer, 0 to 100 | no | |
| `climate_pct` | integer, 0 to 100 | no | Share of `driving_s` with the climate control on. **Left out when the signal was never received in the drive**: 0 means «off all the time». |
| `temp_c` | integer, -40 to 70 | no | Average outside temperature, °C |
| `temp_approx` | `true` | no | Only with `temp_c`, when it is the mean of the first and last values, or the only one there is. Never sent as `false`. |

Rules for the whole list; a draft that breaks one is refused (`bad_request`):

1. One item per drive: as many as `trip_count` (1 to 20), oldest first. Each starts at or after the end of the one before, and all lie inside the
   draft's `started_at` to `ended_at`.
2. `points` add up to exactly the length of `route`. So the route is simplified **drive by drive**, each keeping its own first and last point, and
   repeated points are removed only inside a drive.
3. The distances add up to the draft's `distance_km`, within 0.1 km per drive (rounding).
4. No other key. Absent means unknown: never `null`, never a placeholder.

**Size:** an item takes at most about 210 bytes, so 20 take about 4.3 KB. The draft's own limit does not change (30,000 bytes, 1200 points): the car
simplifies the route a little more when needed, as it does today.

**Order of release:** the server refuses unknown keys, so the car sends `drives` only in a release made **after** the migration and `car-device` are
live. Every older draft keeps working.

## The car's part (`vigo-hack`, its own issue)

1. **Send the drives**, as in the contract above. The car starts keeping a real average of the outside temperature; drives recorded before that send
   the mean of start and end with `temp_approx`.
2. **Propose the journey (recommended).** Sharing from a drive, or choosing the first one in the list, preselects its neighbours when:
   - there is no missing distance between them, and recording was not paused;
   - the stop between them had a charge or lasted under 1 hour, and in any case under 12 hours;
   - together they make 50 km or more, so that a day of errands is not proposed.

   The charges appear as rows between the drives. The driver corrects the choice with a tap. Longer stays are added by hand.
3. **A gap is said:** if the chosen drives are not consecutive, the confirmation reads «Falta un viaje en el medio».

**Option kept open: join on the phone.** «Juntar con el anterior» on two drafts that follow each other. It helps whoever already sent them one by
one, but it needs the joining twice (route, energy, charges) and the charge between two separate drafts was never sent. That is why the car's
proposal comes first.

## Parts to build, in order

| Part | Where | Delivery |
|---|---|---|
| 1. Migration, functions and their SQL checks; `car-device` accepts `drives` | `vigo-uy` | Migration and Edge Function: lead's OK |
| 2. Preview, hiding screen and one-tap publishing | `vigo-uy` | Web deploy |
| 3. The published trip: route on its map, consumption, what was hidden; «Lugares escondidos» | `vigo-uy` | Web deploy, together with part 2 |
| 4. Carga sends `drives`, proposes the journey and shows the charges in the list | `vigo-hack` | Over-the-air release |

Parts 1 to 3 already serve journeys chosen by hand in the car.

## Tests

- **SQL, all migrations in memory** (`scripts/db-checks/trip_publish.mjs`, as the existing checks):
  - the cut: both ends, one end, a loop, the route passing by home again, a long straight stretch across an area with no point inside it, a trip
    shorter than the area, start and end in the same place, a hidden stop, a first or last drive taken out, a drive taken out of the middle;
  - no published point is ever closer to a hidden place than the chosen distance, over many random places and areas;
  - a second trip from the same place uses the same area; a larger distance re-cuts the earlier trips;
  - anonymous, signed-in stranger, moderator and former member: no row of drafts or hidden places; a private, hidden or banned author's trip gives no
    route;
  - direct writes refused; a wrong fingerprint refused; publishing twice updates one trip.
- **Unit:** nearest town and «Zona de…», the default distance, the missing fields, consumption without the energy charged, drafts without `drives`.
- **Page:** one tap with a complete draft; «Publicar» waits for a missing city; the confirmation when nothing is hidden; no request to a map search
  service carries an end of the journey.
- **Browser:** the screens at 390 px and desktop, light and dark, against the approved mock-ups.
- **Car** (`vigo-hack`): the proposal (charge, short stop, overnight, gap, pause, errands), the payload under its size limit with 20 drives.

## Acceptance criteria

- [ ] A journey of several drives with charges between them is published as one trip, with one tap, from its draft.
- [ ] The owner chooses start, end or both and the distance, and sees the result on the map before publishing.
- [ ] A stop that is a home can be hidden, and is by default.
- [ ] No one outside the family can read the hidden part, by any call.
- [ ] Consumption and distance are those of the whole journey.
- [ ] Mock-ups approved by the lead before the build.

## Out of scope

A WhatsApp link («no to WhatsApp for now»). Photos in trips. Trips written by hand: they have no route, and nothing changes for them.

## Decisions (lead, 2027-01-01)

1. A trip can be published with nothing hidden, after one confirmation. The default stays both ends, 1 km.
2. WikiVigo remembers the hidden places, for the family only.
3. The car proposes the journey first. Joining drafts on the phone stays an option for later.
4. Each drive shows its climate share and average temperature, in the preview and in the published trip.

Defaults that apply without another answer: steps of 1, 2, 5 and 10 km, rounded numbers (H7), consumption per drive published, and the full route kept
with the draft until the owner deletes it.
