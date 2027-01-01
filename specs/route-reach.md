# «¿Llego a…?»: the Edge Function `route-reach` (#302)

## Context

The owner asks the car «¿llego a Punta del Este?» and hears whether the battery is enough, with a prudent margin, and where to charge if it
is not. The road, the charging stations and the planner are WikiVigo's, so WikiVigo answers; the car only says the town, where it is
(rounded) and its battery. Migrations **0156** (live) and **0157** (#313: our own town list), function `route-reach`. **Nothing is applied or
deployed until the lead says so.**

## Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | One planner, `_shared/routePlan.ts`, for the site and the function. | Two planners would give two answers. |
| D2 | The position is rounded to 3 decimals (about 100 m) by the car and again by the function. It goes in the body of a POST. | No address or access log holds it. |
| D3 | Nothing of a question is kept: not the town, not the road (it would say where a car was). | Our own list needs no cache (#313). |
| D4 | The limits count the whole application, not each client. | That is how the map services' rules are written. |
| D5 | Only the car asks: a request with an `Origin` is refused. | The site has its own planner. |
| D6 | Stations are read with the public key. | The same rows are hidden as for any visitor. |
| D7 | A name that is not a town («lo de…», «mi casa») is «unknown» and is not even looked up. | Privacy; the car asks for the city. |
| D8 | Towns come from a list of our own, and Nominatim is not asked any more, not even for what the list lacks (#313). | It refuses requests from the function's server, and its rules are not to be worked around. As a second step it would turn every unknown town into an error instead of «unknown». Without it no outside service hears which town was asked by name. |
| D9 | The list is GeoNames (CC BY 4.0), not an OpenStreetMap extract (ODbL). | See «The town list». |

## Protocol v1

`POST {SUPABASE_URL}/functions/v1/route-reach`, `verify_jwt = false`:

`{"v": 1, "place": "las piedras", "region": "Artigas"?, "lat": -34.901, "lng": -56.165, "soc": 62, "kwh": 44.94, "town": 12.3?, "road": 18.1?}`

- `region`: the answer to «¿de Canelones o de Artigas?». Said inside `place` («las piedras de artigas») it works too, for departments and countries.
- `kwh`: the car's battery. `town`, `road`: its own average kWh/100 km, when it has enough trips.

Answers (200), all with `"v": 1`:

| `status` | Fields |
|---|---|
| `reach` | `answer` (`enough`, `tight`, `not_enough`), `place`, `km`, `arrival` (battery on arrival after the margin, rounded down to a multiple of 5), `stop` (`{name, km}` or null), `attribution` (with «GeoNames» when the town came from the list) |
| `several` | `place`, `regions`: more than one town with that name, best known first |
| `unknown` | no such town |
| `no_route` | `place`: no road joins them, or it is over 1,500 km away in a straight line |

Errors `{"v": 1, "error": …}`: `bad_request` 400, `origin` 403, `method` 405, `rate_limited` 429 (`retry_after`), `server` 500 (also when the
stations cannot be read: «no charger» is never said without having looked), `upstream` 502, `busy` 503 (no turn with the map services).

`GET` answers `{"v": 1, "ok": true}` when the function and its migration are live. The car offers the question only then.

## The answer (`_shared/reach.ts`)

- Town (the map's speed under 60 km/h): the car's own average, 15 kWh/100 km without one. Road: 17, or the car's own figure when higher.
- Margin: everything uses 25 % more, and the battery has one point less.
- `enough`: no stop needed with a 15 % reserve. `tight`: it arrives, with less. `not_enough`: it does not arrive.
- `stop`: the first stop of the plan; with no station within the reserve, one within the battery; then one around the start. Never a station
  reported out of service (specs/station-alerts.md), never one out of reach.

## The place (`_shared/reachPlaces.ts`)

1. The curated towns (`cityCoordinates.ts`) and the names people say («Colonia», «San José»). Las Piedras, La Paloma and La Paz have a
   namesake in Uruguay: both are offered.
2. The town list in the database (`route_reach_find`, then `pickTowns`): a town's own name before the other names it goes by.
   - In Uruguay one name in two departments is always asked. Two hamlets with one name in one department count as one: the bigger, or any.
   - Abroad a town with less than a fifth of the biggest one's people is not meant.
   - Uruguay comes before its neighbours, except that a hamlet there does not hide a city of 10,000 people abroad («Colón»): it asks.
   - «José Batlle» finds «José Batlle y Ordóñez»: in Uruguay a name may go on, when only one does.
   - At most five are offered.
3. Anything else is «unknown». Nobody else is asked.

## The town list (migration 0157, `scripts/geonames-towns.mjs`)

| | GeoNames | OpenStreetMap extract |
|---|---|---|
| Licence | CC BY 4.0: credit, and say what was changed | ODbL: credit, and a database made from it must be offered under ODbL |
| Download | 16 MB for the five countries, plain text | the countries' extracts in a binary format, much bigger, with a tool of their own |
| Uruguay | 1,089 settlements, hamlets included; Villa Serrana, Cabo Polonio and Aguas Dulces are there | not compared; probably more hamlets |
| Abroad | population of each town, to tell the known one | population on part of them |

Taken: 3,478 towns, about 290 kB. All the settlements of Uruguay and its hot springs; within 900 km of the middle of Uruguay, towns of 1,000
people and seats of a department; further away, cities of 50,000. Lago Merín is missing in GeoNames and was added from Wikidata (CC0).

Known limits: a small town abroad is «unknown»; the population is missing (0) for most hamlets; GeoNames may place a hamlet in the
department next to its own (one such, La Charqueada, is corrected from Wikidata).

To refresh it: download the files again, run the script, and put its output in a **new** migration (it replaces every row).

## Limits and rules of the services (migration 0156)

| What | Limit | Rule |
|---|---|---|
| A client (keyed hash of the address, kept one day) | 20 questions in 10 minutes | ours |
| FOSSGIS's OSRM | 10 a minute, one every 1.1 s, 1,000 a day | <https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/> |
| OSRM's demo server, when FOSSGIS's does not answer or has no turn | one every 1.1 s, 1,000 a day | <https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy> |

A 429 or 403 leaves that service alone for 15 minutes. `User-Agent: WikiVigo/1 (route-reach)`. The whole answer takes at most about 7 s. The
log says one word about the outcome and, when a map service fails, its name and the code it gave («fossgis 429»); never what was asked.

What 0156 made for Nominatim (the table `route_reach_places`, `route_reach_remember`, the row `nominatim`) stays unused, so that the function of
before #313 works until the new one is deployed, and again if it has to go back.

## Owner steps (each needs the lead's OK)

1. `npx supabase db push` (0156 is applied; 0157 is next: check its number against `main` first). The function in use keeps working.
2. `npx supabase functions deploy route-reach --no-verify-jwt`. No new secret.
3. `curl {SUPABASE_URL}/functions/v1/route-reach` answers `{"v":1,"ok":true}`. From then on, cars with the new apps offer the question.

Rollback of #313: deploy the function of the commit before it; 0157 may stay. Of everything: `npx supabase functions delete route-reach`; the cars
stop offering it within a day, and the tables may stay.

## Test plan

- `_shared/reach.test.ts`, `osrm.test.ts`, `routeReach.test.ts` (part of `npm test`).
- `scripts/db-checks/route_reach.mjs` (by hand, PGlite): limits, turns, privileges, and real names looked up in the list with the function's code.
- No test or script asks a map service.

## Acceptance criteria

- [x] Montevideo to Punta del Este with a full E2: enough.
- [x] Nothing of the question is stored or logged.
- [x] The services' limits hold for all the users together.
- [x] A town outside the built-in ones gets an answer, and a made-up one «unknown», with no geocoder (checked on a local database).
- [ ] The same from the live function («Villa Serrana», «Gualeguaychú», «las piedras», a made-up town).
- [ ] Deployed and answering a car.
