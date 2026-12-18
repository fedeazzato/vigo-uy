# «Empezar con tu Vigo»: the setup checklist on the Mi Vigo hub (issue #217)

Status: **built on `feat/217-empezar`** (open questions decided 2026-12-18, see the end), migration 0140 **written, not applied** (needs the lead's explicit OK). The site works before it
(see «Before the migration»).

## Context

A new account opens Mi Vigo and sees one card, «Pantalla del auto conectada» with «Conectar la pantalla» (`MyVigoHub.tsx`, `CarDevicesCard`)
`[code]`. Nothing says that activating the installer, installing, connecting the screen and saving the privacy key are the way in, nor in what
order; after the install code the site says once that the screen will connect by itself until a date (0103, #202) and then nothing, neither
«waiting» nor «expired» `[code]`. The study `specs/ux-account-car-lifecycle.md` §3.2 (J1) proposed a checklist; the lead decided it.

**Decisions.**
- Q14 (lead, 2026-12-16): «Yes». Five steps ticked from real data, the next step's link, waiting and expired states, gone once all five are
  done. It replaces today's «Conectá la pantalla» card on the hub and **cannot be dismissed**.
- Lead, 2026-12-18 (#217): «Page yes, Cuenta link no»: a page `/mi-vigo/empezar` with the details (with `AreaHeader`); no link to it in Cuenta
  once the card is gone.

## Requirements

### R1. The steps and how each is known (only from data)

| # | Step | Done when | Source |
|---|---|---|---|
| 1 | Tu cuenta | the profile's name is not the sign-up placeholder | `isPlaceholderName(profile.display_name)` |
| 2 | Activar el instalador | an install code was issued to the account (`installer_activation_cars` has a row), **or** step 3 is done (a screen that connected was installed, by whoever activated it) | `my_setup_progress().installer` |
| 3 | Instalar las mejoras en el auto | a screen of the family ever connected (any `car_devices` row, active or not: only an installed screen asks for a code `[inferred]`), or the caller's consent was used | `useCarLink().devices`, `my_setup_progress().consent.used` |
| 4 | Conectar la pantalla | an active screen | `useCarLink().devices` |
| 5 | Guardar la clave de privacidad | the Bóveda holds at least one privacy key (`vault_items` of kind `dashcam_recovery`, a head count: no column is read) | own read, RLS own rows |
| – | Sumar a tu familia (optional, not counted) | shown under the card while it shows, to the creator or a member with control, when the family has one member | `useHubSummary().members` |

- Step 2 for an account **not on the allow list** (or revoked) reads «Preparar mi Vigo» and links the guide `/mi-vigo/preparar`; on the list
  it reads «Activar el instalador» and links `/mi-vigo/activar-instalador`.
- Step 5 cannot tell which screen a saved key belongs to: the car's key reference is known only to the car (`car_vault_key_status`, a function
  for the car). «At least one saved key» is the web's honest approximation `[inferred]`; matching the connected screen's key would need a new
  vault read path, which is the lead's decision (`src/test/vaultAccess.ts`), so it is not done here.
- A step whose source did not answer is **never** ticked; the card shows the error state instead (R3).

### R2. Next step, links

- Every open step the caller can do is a link to where it is done (1 → Cuenta, 2 → activation or guide, 3 → the guide, 4 → `/mi-vigo/vincular`,
  5 → the Bóveda). The **next** step (the first open one the caller can do) carries the accent number. Step 4 stays a link while step 3 is
  open: connecting with the code is what ticks both for a car installed by cable.
- Step 5 is not a link before step 4 is done («Después de conectar la pantalla»), unless a key is already saved.
- **View-only member** (`my_car_role` = `view`): steps 2-4, when open, read «Lo hace quien administra la familia» and are not links.

### R3. States

- **Loading:** a `Skeleton` card when the card is certain to show (no active screen); otherwise nothing until the data is in (an account
  that has finished must not see a card flash).
- **Waiting for the screen** (the caller's consent is unused and inside its window, no active screen): step 4 says «Esperando al auto, hasta
  el {día} {n} a las {hh:mm}. Prendé el auto con internet (el Wi-Fi de tu casa o el de tu teléfono).» and the card ends with the text button
  «¿No se conecta? Usar el código de la pantalla» → `/mi-vigo/vincular`.
- **Consent expired** (unused, past its end, no active screen): a warning alert above the card: «La pantalla no se conectó sola. El permiso
  que diste al activar el instalador venció el {día} {n}. Conectala con el código que muestra el auto.»; step 4 links the code path.
- **Error** (the progress read or the screens read failed): the card's title, a danger alert «No pudimos cargar tu progreso. Revisá la
  conexión de este teléfono.» and the button «Reintentar»; no step is shown.
- **Done:** all five ticked → the hub shows no card. The page says «Listo: tu Vigo está preparado.» with the five ticks.

### R4. Where

- **Hub** (`MyVigoHub`): the card is the first card (above «Tu Vigo»), replacing `CarDevicesCard` there (with no screen the hub showed
  `CarDevicesCard` instead of «Tu auto ahora»; the list of screens stays on «Pantalla y mejoras»). With a screen, «Tu auto ahora» still shows
  below. While the card shows, «Para hacer» drops the two items the card already covers (the default name, «Activá la Bóveda»).
- **Page** `/mi-vigo/empezar` (`SetupPage`, `AreaHeader` back to the hub, `h1`, glyph `flag`): the same steps with one more sentence each,
  the waiting / expired / error states, the family card. It reads fresh data every time (it ignores the hub's «done» memory, R5) and stays
  reachable after the end (from the card's «Ver los pasos» while it shows; no link in Cuenta, decided).

### R5. Cost (the hub's request budget, `my-vigo-ia.md` W5)

- One new read on the hub: `my_setup_progress()` (consent + installer status in one answer; it replaces a separate `my_installer_activation()`
  read). The screens and the role come from the shared car link; the name from `AuthContext`; the vault's passkey count from `useHubSummary`.
- The Bóveda's key count is read only when the vault has a passkey (`useHubSummary().vaultKeys` > 0, or unknown): an account without a Bóveda
  cannot have a key saved.
- When all five are done, the hub remembers it on this device for this account (`localStorage` key `vigo-setup-done`, a list of user ids) and
  reads none of the above again. The page clears that memory when it finds a step open again (a key removed, a screen disconnected), so the
  card comes back on the next hub visit. This is not a dismissal: only data sets it.

### R6. Server: `my_setup_progress()` (migration 0140)

`security definer`, `stable`, `authenticated` only (revoked from `public`, `anon`). For the caller only:
`{ installer: { allowed, cars }, consent: null | { expires_at, used } }` where `allowed` = on the allow list and not revoked, `cars` = the
number of cars the account got an install code for, and `consent` = the caller's newest consent **for the vehicle the caller is a member of
now** (a consent bound to a family the caller has left says nothing about this one). Never another account's row, never a car hash, a device
id or a vehicle id. Signed out: `null`. Reads 0096 and 0103 tables, no vault table.

### Before the migration

`fetchSetupProgress()` treats a missing function (`PGRST202`) as «not deployed»: it falls back to `my_installer_activation()` (0096, live) for
step 2 and has no consent (no waiting/expired state). Types: `src/lib/database.types.ts` is hand-edited for the function (regenerate after
`db push`).

## Files

- `supabase/migrations/0140_my_setup_progress.sql`, `src/lib/database.types.ts` (hand-edited), `scripts/db-checks/setup_progress.mjs` (PGlite).
- `src/lib/setupProgress.ts` (pure step logic, wording, fetchers, the done memory), `src/lib/useSetupProgress.ts` (the hook).
- `src/components/SetupCard.tsx` (+ css): the hub card and the page share it (`detailed`).
- `src/pages/SetupPage.tsx`, route in `src/App.tsx`.
- `src/pages/MyVigoHub.tsx`, `src/lib/hubSummary.ts` (`buildTodo` `setupShown`).

## Acceptance criteria

- [ ] Each step is ticked only from data; the next open step links where it is done.
- [ ] Waiting shows the consent's end; after it, the expired state opens the code path.
- [ ] Gone once all five are done; never dismissable; no Cuenta link.
- [ ] No extra request on the hub beyond the progress read (plus the key count while a Bóveda exists and setup is open; nothing once done).
- [ ] The site works before 0140 is applied.

## Test plan

- `setupProgress.test.ts`: every combination of the five sources (name, installer, devices, consent, keys) × role → done flags, the next
  step, links, waiting / expired; the date words; the parser of the RPC's answer; the fallback on `PGRST202`; the done memory.
- `SetupCard.test.tsx`: loading, in progress, waiting, expired, error + «Reintentar», view-only member, done (nothing on the hub; «Listo» on
  the page), the family card.
- `MyVigoHub.test.tsx`: the card replaces «Pantalla del auto conectada»; «Para hacer» drops the covered items; no setup read once done.
- `setupProgressMigration.test.ts`: the migration's shape (caller only, grants, no vault table, no ids out).
- `scripts/db-checks/setup_progress.mjs` (manual, PGlite): own row only, the vehicle filter, revoked allow list, signed out, privileges.
- Screenshots of the built hub and page at 360 px and 1280 px.

## Decisions on the open questions (lead, 2026-12-18, PR #231: «ok to all»)

The four defaults of the pull request are decided as built:

1. **Step 5 for a view-only member or a member who did not connect the screen** stays as the study has it: only steps 2-4 change for a
   view-only member. (The car sends its key to the account that connected it, F7, so such a member may keep the card until a key is saved,
   for example by typing the 24 words.)
2. **A consent given by another member**: the caller's own consent only; another member's consent shows nothing until the screen connects.
3. **Step 5 precision** (R1): «at least one key saved», not «the connected screen's key».
4. **The «done» memory on the device** (R5): kept. Only data sets it; a missing screen or the page clears it.
