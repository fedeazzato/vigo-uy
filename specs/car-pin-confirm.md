# A new PIN is confirmed on the phone

**Status:** built (2026-12-25, issue #272, migration `0150_car_pin_confirm.sql`, the `pin_request` and `pin_poll` actions of `car-device`, the page
`#/mi-vigo/pin`); applied and deployed on 2026-12-25; no car asks for it yet. Step 6 of 6 of `licenses.md`, and independent of its two switches. Decided by
the project lead on 2026-12-24; the full design and the car's side are in the private car repository (vigo-hack#2000).

## The rules

- **On a linked car, choosing a first or a forgotten PIN is confirmed on the phone.** Changing a PIN by typing the current one needs no phone. A car
  that is not linked chooses its PIN freely, and a PIN that is already on the car stays as it is.
- The car shows a QR code. A person with control of that car opens it in WikiVigo and answers **«Aceptar»** or **«No fui yo»**; the car learns the
  answer. Without internet the car waits and says so.
- **Who may answer:** the administrator of the car's family, or a member with permission to control the car (`family-car-roles.md`), at the moment of the
  answer. Any other account is told that it cannot, and nothing about the car.
- A request takes one answer, ends after 10 minutes and belongs to one screen. A new one takes the place of the earlier one.
- There is no limit on how many times an owner may do it: only a rate limit that protects the server.
- **«No fui yo»** refuses the request and does nothing else: the car keeps what it had.
- **The PIN never leaves the car.** No call has a field for it, and a body with any other field is refused.
- Nobody is notified.

## The calls of the car

Signed by the screen's key, like every device call (`car-link-phase0.md`):

```
{ "v":1, "action":"pin_request", "device_id":"<uuid>", "ts":<ms>, "nonce":"<16 random bytes, base64>" }
{ "v":1, "action":"pin_poll",    "device_id":"<uuid>", "ts":<ms>, "nonce":"<the nonce of the request>" }
```

| Call | Answer (each also has `server_time`) |
|---|---|
| `pin_request` | `{"ok":true,"code":"<32 hex>","expires_in":600}`: the car shows `https://fedeazzato.github.io/vigo-uy/#/mi-vigo/pin?c=<code>` as a QR code |
| `pin_poll` | `{"ok":true,"state":"pending","expires_in":<s>}` · `{"ok":true,"state":"answered","answer":"<152 characters>"}` · `{"ok":true,"state":"expired"}` |

- **A new nonce for each request.** The nonce of the request that is open is refused (`bad_request`).
- Ask every 3 seconds or slower while the code is on the screen, and stop when it ends. The answer can be collected again until its request ends, and
  for at least 3 minutes after it was given.
- Errors: those of every device call. `no_request` (404): there is no request with that nonce; another one took its place or it was deleted.
  `revoked` (410): the screen was unlinked. **With an error the car has learned nothing**: it neither accepts nor refuses.
- Limits for each screen: 30 requests and 1200 polls an hour (`rate_limited`), its own strictly increasing time. The other actions' guard and
  `last_seen_at` do not move.

### The signed answer

The way the notice of the renewal is signed (`licenses.md`): 95 bytes in base32, in groups of four, with the key that signs the codes.

```
payload = version 0x01 | key_id | answer | screen (10) | day (uint16) | nonce (16)      31 bytes, big endian
signed  = ASCII("vigo-activation-v1/pin") || 0x00 || payload                            ECDSA P-256, SHA-256, raw r||s
answer  = 1 accepted · 2 refused
screen  = the first 10 bytes of SHA-256 over the 16 bytes of the device id
```

The nonce and the screen make it good for that request of that screen only. A verifier judges in this order: `format`, `version`, `key`, `tampered`,
`other_screen`, `nonce`; an `answer` other than 1 or 2 is `format`, never accepted. The day is for information: nothing is decided on it. **The car
forgets the nonce as soon as it used an answer, and when it closes the QR code**, so the same answer never works twice.

All bytes, the bodies, the QR address and the refusals are in `supabase/functions/_shared/fixtures/pinVectors.json`, **one file that the car's repository
copies unchanged**; `scripts/pin-vectors.mjs` makes it, with throwaway keys.

## The server

- `car_pin_requests`: **one row for each screen**, its last request. The code is kept as a SHA-256; who answered is not kept. No client grant. A row
  whose screen has made no call for an hour is deleted by the next request of another one (there is no scheduled job).
- `car_pin_request`, `car_pin_poll`: service role only. `my_pin_request(p_code)`, `answer_pin_request(p_code, p_accept)`: signed-in only.
- `my_pin_request` answers `{state:'open', name, model, color}`, `{state:'not_yours'}` or `{state:'gone'}`; `answer_pin_request` answers `{ok:true}`,
  `gone` or `not_yours`. A code that does not exist, ended, was answered or was replaced is `gone`, whoever asks.
- Locks: the screen, then its request. Of two answers at once one counts; an answer that crosses a new request or an unlink never reaches the new
  request or the unlinked screen.
- The answer is signed when it is collected. If the signing secrets are missing, both actions answer `server` before anything is written.

## The page

`#/mi-vigo/pin?c=<code>` (`CarPinPage`). **The path is in every QR code: never change it.** Signed out, the login comes back to it.

| State | Text |
|---|---|
| Open | ¿Elegir un PIN nuevo en «{nombre}»? · {modelo} · {color} · Aceptá solo si estás frente al auto. · «Aceptar» · «No fui yo» · El PIN se elige en la pantalla del auto. WikiVigo no lo recibe. |
| Accepted | Listo. Elegí el PIN nuevo en la pantalla del auto. |
| Refused | Listo. El auto no va a cambiar el PIN. |
| Another account | Esta cuenta no puede confirmarlo · Solo puede hacerlo quien administra la familia del auto, o alguien de esa familia con permiso para controlarlo. · Entraste como {correo}. · «Usar otra cuenta» |
| Ended, answered or replaced | Este pedido ya no está vigente. Si todavía querés elegir un PIN nuevo, pedí otro código en la pantalla del auto. |
| It cannot be read | No pudimos leer el pedido del auto. Revisá tu conexión y probá de nuevo. · «Probar de nuevo» |
| The answer was not saved | No se pudo guardar tu respuesta. Revisá tu conexión y probá de nuevo. |

## In any order

The site is deployed on merge; the migration and the function wait for the lead's OK. **Nothing changes for the cars of today**: they never make these
calls, no table or function that exists is changed, and no page links here.

| Site | Migration 0150 | Function | A car with the new version |
|---|---|---|---|
| any | any | old | `bad_request`: it cannot confirm, and says so |
| any | no | new | `server`: the same |
| old | yes | new | The code opens a page that does not exist: deploy the site first |
| new | yes | new | It works, whatever `codes_on` and `calls_on` say |

With the site alone, the page (which nobody has a code for) reads «No pudimos leer el pedido del auto…».

**The car's version that asks for this goes out only after the three are live.**

## Files

`supabase/migrations/0150_car_pin_confirm.sql` · `supabase/functions/_shared/carPin.ts` (+ `carDevice.ts`, `car-device/index.ts`) ·
`supabase/functions/_shared/fixtures/pinVectors.json` · `scripts/pin-vectors.mjs` · `src/lib/carPin.ts` · `src/pages/CarPinPage.tsx` · `src/App.tsx` ·
`src/lib/routeTitles.ts` · `src/lib/database.types.ts` (by hand until `npm run gen:types`) · `scripts/db-checks/car_pin_confirm.mjs`,
`car_pin_concurrent.mjs`

## Acceptance criteria

- One answer for each request; never after it ended, was replaced or its screen was unlinked.
- Only an account with control of the car answers; any other one learns nothing about it.
- The answer is good for that request of that screen only: the byte layout and every refusal are pinned by the shared vectors.
- No PIN can be sent, and none is asked for on the site.
- The same with and without 0144 and 0145 to 0149, and with both switches in either position.

## Test plan

- `npm test`: `carPin.test.ts` (the vectors, the requests, each answer), `CarPin.test.tsx` (each state of the page), `carPinConfirmMigration.test.ts` (the
  shape: grants, hash, no name of the licenses).
- `node scripts/db-checks/car_pin_confirm.mjs` (PGlite, every migration, with the real handler and signed requests). `EXTRA=<file>` adds a migration that is not
  merged yet.
- `node scripts/db-checks/car_pin_concurrent.mjs` (an empty local Postgres 17): accept and refuse at once, accept while it ends or while the screen asks
  again, two requests at once, unlinking meanwhile.
- On the car, when its part exists: the whole flow with a real phone camera.

## Delivery

1. The site, on merge.
2. `npx supabase db push` (0150), then `npm run gen:types`.
3. `npx supabase functions deploy car-device --no-verify-jwt`.

Steps 2 and 3 need the lead's OK and fit in those of `licenses.md`, «Going live», or go on their own once 0145 to 0149 are applied. **Back:** deploy the
function of before; the table and its functions may stay, nothing else uses them.
