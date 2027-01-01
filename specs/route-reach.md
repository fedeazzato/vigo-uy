# «¿Llego a…?»: the Edge Function `route-reach` (#302)

## Context

The owner asks the car «¿llego a Punta del Este?» and hears whether the battery is enough, with a prudent margin, and where to charge if it
is not. The road, the charging stations and the planner are WikiVigo's, so WikiVigo answers; the car only says the town, where it is
(rounded) and its battery. Migration **0156**, function `route-reach`. **Nothing is applied or deployed until the lead says so.**

## Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | One planner, `_shared/routePlan.ts`, for the site and the function. | Two planners would give two answers. |
| D2 | The position is rounded to 3 decimals (about 100 m) by the car and again by the function. It goes in the body of a POST. | No address or access log holds it. |
| D3 | Only found towns are remembered, by a keyed hash of the text. Never a road: it would say where a car was. | The geocoder's policy asks for a cache; nothing of a person is needed for it. |
| D4 | The limits count the whole application, not each client. | That is how the map services' rules are written. |
| D5 | Only the car asks: a request with an `Origin` is refused. | The site has its own planner. |
| D6 | Stations are read with the public key. | The same rows are hidden as for any visitor. |
| D7 | A name that is not a town («lo de…», «mi casa») is «unknown» and is sent nowhere. | Privacy; the car asks for the city. |

## Protocol v1

`POST {SUPABASE_URL}/functions/v1/route-reach`, `verify_jwt = false`:

`{"v": 1, "place": "las piedras", "region": "Artigas"?, "lat": -34.901, "lng": -56.165, "soc": 62, "kwh": 44.94, "town": 12.3?, "road": 18.1?}`

- `region`: the answer to «¿de Canelones o de Artigas?». Said inside `place` («las piedras de artigas») it works too, for departments and countries.
- `kwh`: the car's battery. `town`, `road`: its own average kWh/100 km, when it has enough trips.

Answers (200), all with `"v": 1`:

| `status` | Fields |
|---|---|
| `reach` | `answer` (`enough`, `tight`, `not_enough`), `place`, `km`, `arrival` (battery on arrival after the margin, rounded down to a multiple of 5), `stop` (`{name, km}` or null), `attribution` |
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
2. Towns remembered by the database.
3. Nominatim, settlements only: Uruguay, then Argentina, Brazil, Paraguay and Chile. Only a town that carries the name asked. In Uruguay,
   one name in two departments is always asked; abroad, a clearly better known one wins.

## Limits and rules of the services (migration 0156)

| What | Limit | Rule |
|---|---|---|
| A client (keyed hash of the address, kept one day) | 20 questions in 10 minutes | ours |
| Nominatim | one every 1.1 s, 1,000 a day | <https://operations.osmfoundation.org/policies/nominatim/> |
| FOSSGIS's OSRM | 10 a minute, one every 1.1 s, 1,000 a day | <https://www.fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen/> |
| OSRM's demo server, when FOSSGIS's does not answer or has no turn | one every 1.1 s, 1,000 a day | <https://github.com/Project-OSRM/osrm-backend/wiki/Api-usage-policy> |

A 429 or 403 leaves that service alone for 15 minutes. `User-Agent: WikiVigo/1 (route-reach)`. The whole answer takes at most about 7 s. Towns are
remembered 90 days; «there is none», 7. The log line is one word about the outcome.

## Owner steps (each needs the lead's OK)

1. `npx supabase db push` (migration 0156; check its number against `main` first).
2. `npx supabase functions deploy route-reach --no-verify-jwt`. No new secret.
3. `curl {SUPABASE_URL}/functions/v1/route-reach` answers `{"v":1,"ok":true}`. From then on, cars with the new apps offer the question.

Rollback: `npx supabase functions delete route-reach`: the cars stop offering it within a day. The tables may stay.

## Test plan

- `_shared/reach.test.ts`, `osrm.test.ts`, `routeReach.test.ts` (part of `npm test`).
- `scripts/db-checks/route_reach.mjs` (by hand, PGlite): limits, turns, cache, privileges.

## Acceptance criteria

- [x] Montevideo to Punta del Este with a full E2: enough.
- [x] Nothing of the question is stored or logged, except the hash of a town's name.
- [x] The services' limits hold for all the users together.
- [ ] Deployed and answering a car.
