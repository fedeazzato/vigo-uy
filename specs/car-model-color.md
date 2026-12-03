# The car reports its model and color (#82)

**Status:** implemented on the branch of #82; migration `0094` **not applied**, `car-device` **not deployed**, site **not deployed**.
The pull request is held for those owner steps. Car side: fedeazzato/vigo-hack#480 (study and car work). The site reads the new columns
with a fallback, so merging this before the migration is safe.

This repository is public: this document holds the **contract** only. The car reports **a trim number and a paint index**; how the
car knows them is not described here.

## Context

An owner picks a model (E2 / E2+) and a color on «Tu Vigo». A connected screen can tell the site both, so a new owner does not have to
enter them. Decisions of the lead (2026-12-03, quoted: «agree, do it, and go with heartbeat»):

1. The facts travel **in the heartbeat**, stored **per screen** on `car_devices` (not in the status snapshot): they need neither
   «Compartir estado del auto» nor a finished trip, and an old server ignores unknown heartbeat keys.
2. The site applies the car's model (and color) **once, only while the owner has none**. Afterwards only the explicit «Usar el del auto»
   button changes a choice. This widens decision 7.2 of `my-vigo-ia.md` by one case, «the owner has not chosen».
3. **White (paint index 1) is never applied silently**: it is also what a car nobody set reports.
4. The car's yellow paint arrives as **Beige** (the site's name for it).
5. A trim the site does not know is stored as a number and shows nothing but one line; nothing is applied.
6. Mi Vigo's screen says that model and color are reported (car side).

## Wire contract (heartbeat, optional keys)

Four optional top-level keys of the signed `heartbeat` body, none ever `null` (a key is left out when unknown):

| Key | Type | Meaning |
|---|---|---|
| `model` | `"E2"` or `"E2+"` | the site's model |
| `trim` | integer 0-15 | the trim number the car reports |
| `color` | `"Blanco"`, `"Verde"`, `"Gris"`, `"Beige"`, `"Negro"` or `"Naranja"` | the site's color name |
| `color_index` | integer 0-99 | the paint index the car reports |

- **Lenient, unlike `status`:** a key of the wrong type or outside its range is **dropped**, never a 400 (a refused heartbeat leaves the
  link's «last sync» unchanged, so these facts must not decide whether the link works). `parseCarProfile` in `_shared/carDevice.ts`;
  `p_profile` is sent to the database only when something survived. Unknown keys are ignored, as before. A body without these keys
  parses and is called exactly as it was.
- Nothing identifies the owner or the car: a trim number and a paint color.

## Migration `0094_car_reported_model_color.sql`

- `car_devices` gets `reported_model` (`E2` / `E2+`), `reported_trim` (0-15), `reported_color` (the six names),
  `reported_color_index` (0-99) and `reported_at`; `authenticated` gets `select` on those five columns (the public key and the
  counters stay out of the grant list). Members of the vehicle read them through the table's existing row policy; there is no anon
  access and no aggregate.
- `car_heartbeat(p_device_id, p_ts, p_app_version, p_profile jsonb default null)` replaces the three-argument function (a drop and a
  create, not an overload: two overloads with defaults make a named call ambiguous). Same guard and reply; `service_role` only.
  Validation repeats the Edge Function's, and **any invalid value becomes null for its field; the heartbeat never fails because of it**.
- A field the call does not carry keeps its stored value. Two pairs go together: a call that carries a **trim** replaces the stored model
  with the model it carries (or none), and a call that carries a **color index** replaces the stored color name with the one it carries
  (or none), so a car that moves to a trim or a paint the site has no name for does not leave the old name behind.
  `reported_at = now()` when any field was stored.
- **Order:** none is required. An old server ignores the keys; a new server with an old car simply never receives them; the site falls
  back to the base columns while the migration is missing. Owner steps: `npx supabase db push`, deploy `car-device`, `npm run gen:types`
  (the types in `database.types.ts` were edited by hand to match until then), then the site.

## What the site does

- **Read** (`selectCarDevices`, `src/lib/carLink.ts`): the five columns come in the same request as the others; a missing-column error
  (42703) switches them off for the session and the read repeats with the base columns, as the status read does for 0054. Any other
  failure keeps asking for them. The car link store, the facts read and the apply-once read all use it.
- **`reportedFromDevices`** (`src/lib/vehicleFacts.ts`): per pair (model + trim, color + paint index) the value of the **newest
  `reported_at` among the active (not revoked) screens**. If two active screens report different values for a pair, the newest is
  named and the pair is marked as a conflict. `VehicleFacts` gets `reportedModel`, `reportedColor` and `reported` (the numbers, when,
  conflicts).
- **«Tu Vigo»** (`VehicleEditor`): the model and the color card both show «Lo informa tu auto · hace N min» when the value agrees with
  the owner's, «Cargaste X. Tu auto dice Y» with the existing **«Usar el del auto»** button when it differs or the owner has none.
  Disagreeing screens add «Tus pantallas no coinciden: mostramos lo último que informó una.» and still wait for the button. A
  white report says it may be the factory color. A trim the site has no model for says «Tu auto informa un modelo que el sitio no
  conoce todavía.» (no number); a paint the site has no name for says «Tu auto informa un color que el sitio no tiene (azul).» for
  the one named paint and «…un color que no conocemos.» for any other; neither says «todavía no lo informa».
- **Apply once** (`ProfilePrefsSync`): after the profile has been loaded and hydrated, and again each time the tab becomes visible, the
  report is read. The model is applied when the owner has no model on this device **and** none on the account; the color likewise,
  **except** white (index 1 or the name `Blanco`) and **except** when the active screens disagree (`autoModel`, `autoColor`). The
  setters then mirror it to `profiles` like any choice. «Limpiar» goes back to «no choice», so the next read can apply it again.
  Per account, as before: nothing is written to `vehicles.model` / `vehicles.color`.

## Acceptance (tests)

`carDevice.test.ts` (old body still parses, the pinned heartbeat body unchanged, wrong types dropped, nothing left sends no
`p_profile`); `vehicleFacts.test.ts` (agree, differ, car only, two screens agreeing and disagreeing, a revoked screen, unknown trim,
unknown paint, white, Beige); `vehicleFactsFetch.test.ts` and `carLink.test.ts` (the read and its missing-column fallback);
`VehicleEditor.test.tsx` (the lines and buttons for model and color); `ProfilePrefsSync.test.tsx` (applied once, never over a choice
on the device or the account, never white, never on an unknown trim, never on disagreeing screens, «Limpiar» re-enables).

## Not covered

- The migration was not run: the SQL is reviewed but not executed against a database (no local Postgres in this repository's test
  setup). Verify with a heartbeat carrying valid, partly invalid and no profile after applying it.
- Nothing was seen on a real car; the car part is in fedeazzato/vigo-hack#480.
- The screens (UI) were not looked at in a browser.
