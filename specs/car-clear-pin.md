# «Quitar el PIN»: the family the car is linked to clears the previous owner's PIN

Issue #220. Study `specs/ux-account-car-lifecycle.md` (decision Q8 of 2026-12-16, «Yes, new family only»), refined by the lead on #220 on
2026-12-18: **«Any time, PIN predates the link»**. Car side: the private car repository (vigo-hack#1463). Part of the «selling a car» set
with #210 («Liberar el auto», `specs/selling-a-car.md`), #211 and #212 (the buyer's guide points here).

Status: migration `0112_car_clear_pin.sql` **applied 2026-12-18** (lead's OK); `car-device` **not deployed** (it must accept the two new
codes before a car can answer them); the button is behind `VITE_CAR_CLEAR_PIN=1`, **off** until the car release that runs the order
(lead's OK needed for each remaining step, see Delivery).

## Context

A buyer who gets a car with the seller's owner PIN cannot use what the PIN guards (leaving guest mode, incognito, among others) until the
seller helps (study §2.4, finding F4). Remote orders already exist (E3, `specs/car-remote-e3.md`): a fixed list of kinds that a member with
control queues from «Tu auto ahora» and the linked car picks up while it is awake and online. This adds one kind.

## Decisions

- **D1. Who:** the family's administrator and members with control, as every remote order (0070's `car_role_guard` trigger, `can_control_car`).
  A «view» member does not see the button, and the server refuses the order.
- **D2. When:** the site offers it **any time** a screen is linked (no window on the site or on the server).
- **D3. The car is the judge:** it clears the PIN **only while that PIN was set before the car was linked to the family it is linked to
  now**; a PIN chosen after the current link stays. **Once used, the car asks for a new PIN at once.**
- **D4. What the site says:** the order and its result show like every other order («Quitar el PIN» · Hecha / Falló: reason).

## Requirements

### R1. Migration `0112_car_clear_pin.sql` (range 0110–0119)

- `car_orders.kind` check and `create_car_order` accept `clear_pin`; its args are exactly `{}` (0055's args check already asks `{}` of every
  kind it does not name; `create_car_order` refuses any key with `bad_request`).
- `car_orders.result_code` check and `car_order_result` accept two new car codes, `pin_current` and `no_pin` (R2).
- Everything else of 0055's functions is unchanged (rate limit, superseding, expiry, the 2-minute window to be picked up).
- Carries the fix of #224 (0070's `car_role_guard` read `new.revoked_at` on `car_orders`, so every signed-in order raised), with the
  body of 0110 byte for byte, so 0110 (PR #226) and 0112 can be applied in either order.
- No anon surface; privileges restated.

### R2. The car contract (car repository; listed so the contract is complete)

The car receives `{"kind":"clear_pin","args":{}}` through the existing orders poll, with the sender's name as for every order, and answers
through `order_result`:

| Case | state | code |
|---|---|---|
| The PIN was set before the current link: it is cleared, and the car asks for a new PIN at once | `done` | `ok` |
| The PIN was set during the current link (it is this family's): kept | `failed` | `pin_current` |
| The car has no PIN | `failed` | `no_pin` |
| Every existing failure (remote orders off, too many orders, the order arrived late, …) | `failed` | as in `car-remote-e3.md` R3 |

The driver sees on the screen that a remote order ran, as for every order. How the car knows when its PIN was set is the car's business
and is not described here. `car-device` (`_shared/carDevice.ts` `ORDER_RESULT_CODES`) accepts the two new codes.

### R3. Web («Tu auto ahora», `CarRemoteCard`)

- Under «Límite de carga», one row: «PIN del auto», the note «Si el auto quedó con el PIN de quien lo tenía antes, quitalo desde acá. El
  auto enseguida te pide uno nuevo.» and the secondary button **«Quitar el PIN»**. Control members only; only with `VITE_CAR_CLEAR_PIN=1`.
- The button asks first: «¿Quitar el PIN del auto? El auto lo quita solo si el PIN se eligió antes de conectarlo a tu familia, y enseguida
  pide uno nuevo.» with the confirm button «Quitar el PIN».
- In «Ver últimas órdenes»: «Quitar el PIN»; the refusals in words: `pin_current` «el PIN se eligió después de conectar el auto a tu
  familia; se cambia desde el auto», `no_pin` «el auto no tiene PIN».
- Before the migration is applied, the server answers `bad_request` («Esa orden no es válida.»); the flag keeps the button hidden until then.

## Files

- `supabase/migrations/0112_car_clear_pin.sql`, `scripts/db-checks/car_clear_pin.mjs`, `src/carClearPinMigration.test.ts`
- `supabase/functions/_shared/carDevice.ts` (+ test)
- `src/lib/carRemote.ts`, `src/lib/carClearPinFlag.ts`, `src/vite-env.d.ts`, `src/components/CarRemoteCard.tsx` (+ css, + test)
- `specs/car-remote-e3.md` (R3 codes, kinds)
- `src/lib/database.types.ts`: no change (`kind` and `result_code` are plain text there).

## Acceptance criteria

- [ ] Only control members see «Quitar el PIN», with a confirmation (component test).
- [ ] The server queues `clear_pin` with `{}` for the administrator and control members, refuses a «view» member and any args (PGlite).
- [ ] The car's `ok`, `pin_current` and `no_pin` are stored and shown in words; an unknown code is refused (PGlite, component test).
- [ ] The older kinds and codes keep working (PGlite).

## Test plan

- `node scripts/db-checks/car_clear_pin.mjs` (PGlite, 24 checks: roles, args, superseding, cancel, the poll handing the order, the three
  answers, the table checks, privileges).
- `src/carClearPinMigration.test.ts`: the kind lists of the table and the function match; the car codes match `ORDER_RESULT_CODES`; every
  refusal has words; the #224 fix is in; nothing granted to anon.
- `CarRemoteCard.test.tsx`: hidden with the flag off; confirmation then `clear_pin`; not offered to «view»; the refusal in words.
- `carDevice.test.ts`: the two codes parse.
- Car test: in the car repository issue.

## Delivery

1. Lead's OK → `npx supabase db push` (0112), deploy `car-device`, `npm run gen:types` (no diff expected).
2. The car release that runs `clear_pin` (car repository).
3. Then `VITE_CAR_CLEAR_PIN=1` in `.env.production` and a site deploy.
