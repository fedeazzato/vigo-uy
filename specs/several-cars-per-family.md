# Several cars in one family: the design (#230)

**Status:** design, 2026-12-18, issue #230; the lead answered every question of section 6 with its recommended default (#230, 2026-12-18).
**S1 is live** (issue #233; migration 0151 applied on 2026-12-26 with the lead's OK; it works with the licenses, 0145 to 0150): sections 3.5 to 3.7. The rest is design. The lead chose design C of the research
(`specs/research-several-cars-per-family.md`, #219, PR #223): a real car record inside the family, with status, location, orders, car
data, diagnostics, the beta flag and the Bóveda's routing keyed per car, and a car picker in Mi Vigo. This document defines the car record
and how a connected screen maps to it (section 2), the migration plan table by table with its way back (section 3), the deliverable steps
in a safe order with one issue each (section 4), how the work running now fits (section 5), and the questions for the lead (section 6).

**Evidence tags** (`CLAUDE.md`, «Check facts and say how you know them»): `[code]` read in source on `main` at `0243dd7` (`path:line`),
or on an open pull request's branch where named; `[doc]` documentation; `[inferred]`; `[estimate]` a size with its basis; `[unverified]`.
No car, account or live database was used; which migrations are live was not checked. Migration paths are shortened to their file name
(all under `supabase/migrations/`).

**Public repository.** Nothing here goes beyond what the migrations and specs already publish: the screen, its key, the request code it
reports (as a hash), the orders, the Bóveda.

---

## 1. Principles

1. **The family stays the security boundary; the car is a sub-key.** Every car table keeps its `vehicle_id` (the family) and every RLS
   policy stays as it is (`vehicle_id = current_user_vehicle_id()`). `car_id` only selects *which* car inside the family. This is what
   makes C cheaper than its research estimate on the risky side: no policy is rewritten, so no step can leak one family's rows to another
   `[inferred]` from the research's 3.4 («Member readers»: the RLS policies use `current_user_vehicle_id()`).
2. **No car-side change.** The Edge Function passes only the device id and the timestamp to every signed call
   (`supabase/functions/_shared/carDevice.ts:1682`; `supabase/functions/car-device/index.ts:22-38` has no family) `[code]`. The guard
   resolves the screen in SQL (`0052_car_remote.sql:37-43,124`) `[code]`, so the server can resolve the car the same way. Every signed
   RPC keeps its name, arguments and reply.
3. **One car keeps behaving exactly as today.** Every member RPC gains an optional `p_car`; with it null, the family's only active car is
   meant. With two active cars and no `p_car`, an action on a car is **refused** (`choose_car`), never guessed. Reads without `p_car`
   return the newest row, as today.
4. **A car cannot leave its family.** `car_id` and `vehicle_id` are tied by a composite foreign key, so a row can never name a car of
   another family. A sold car that comes back is a new record in the new family (section 2.5).
5. **Nothing is dropped until the end.** Every step adds; the way back of each step restores the previous function definitions and drops
   only what the step added.

## 2. The car record

### 2.1 Table

```sql
-- proposal; the step's migration is the reference
create table public.cars (
  id          uuid primary key default gen_random_uuid(),
  vehicle_id  uuid not null references public.vehicles (id) on delete cascade,   -- the family
  name        text check (name is null or char_length(name) between 1 and 30),  -- chosen by the family (Q2); null = «Tu Vigo»
  car_hash    bytea check (car_hash is null or octet_length(car_hash) = 10),     -- the request-code hash, when known
  created_at  timestamptz not null default now(),
  created_by  uuid references auth.users (id) on delete set null,
  released_at timestamptz,                                                       -- step S9 («Liberar el auto» of one car)
  unique (id, vehicle_id)                                                        -- target of the composite keys
);
create unique index cars_family_hash_idx on public.cars (vehicle_id, car_hash) where car_hash is not null;
```

- **Read**: members of the family read `id, vehicle_id, name, created_at, released_at` (column grant, like `car_devices`,
  `0045_car_link.sql:112`) `[code]`. `car_hash` is granted to no client role, as `car_devices.act_car_hash` is not
  (`0097_installer_activation_car_code.sql:31-32`) `[code]`. Nothing of `cars` is anon-reachable.
- **Write**: only SECURITY DEFINER functions: the claim, the silent link, the poll's code store, `rename_car`, `move_car_screen` (S3) and
  the release (S9). `rename_car` needs control (`can_control_car`, `0070_family_car_roles.sql:48-112`) `[code]`.
- **Every family has at least one car.** An `after insert` trigger on `vehicles` creates it, so `handle_new_user`
  (`0018_neutral_display_names.sql:27`), `reset_my_vehicle` and `remove_vehicle_member` (`0015_vehicle_identity.sql:97,155`), which
  insert families, need no change `[code]`. The backfill gives every existing family its car (3.1).
- **Two hashes, one meaning.** `car_hash` is the same 10-byte hash that `car_devices.act_car_hash` (`0097_installer_activation_car_code.sql:28-29`),
  the pairing request (`0102_car_pairing_same_car.sql:11-12`), the link consent (`0103_car_link_consent.sql:37`) and the installer
  allowance (`installer_activation_cars`, `0096_installer_activation.sql:46-65`) already carry `[code]`. It is the only server-side
  notion of «the same car» (research, section 2).

### 2.2 How a connected screen maps to a car

`car_devices` gains `car_id uuid not null`, with `foreign key (car_id, vehicle_id) references cars (id, vehicle_id)`. A screen belongs
to exactly one car. The rules, in the order they apply:

| When | Request carries a hash H | The family's active cars | The screen goes to |
|---|---|---|---|
| Claim (`claim_car_pairing`) or silent link (`request_car_pairing` with a consent) | yes | a car with `car_hash = H` | that car |
| | yes | exactly one car, `car_hash` null | that car, and `car_hash := H` (adopted) |
| | yes | no car with H, and none to adopt | **a new car** with `car_hash = H` (Q1) |
| | no (an older screen app) | exactly one | that car |
| | no | several | the claim page asks (`p_car`); the silent link always carries a hash (`0103_car_link_consent.sql:201`) `[code]` |
| Poll (`car_act_store`) reports H for the first time | — | the screen's car has `car_hash` null and no other car of the family has H | `car_hash := H` on the screen's car |
| | — | anything else | nothing moves; `act_car_hash` is stored as today (`0101_car_activation_flags.sql:125`) `[code]` |

- «Active car» = `released_at is null`. A released car is found again by its hash only in the same family (2.5).
- The poll never moves a screen between cars: a request code is not a secret, and a signed screen reporting another car's code could
  otherwise route that car's orders to itself `[inferred]`. Moving a screen is a person's action (`move_car_screen`, S3, control only).
- The new `p_car` of `claim_car_pairing` is checked against the claimer's family; a car of another family is «No autorizado.».

### 2.3 The screens cap

Today: 3 active screens per family (`0102_car_pairing_same_car.sql:125,191-196`; the silent link's copy `0103_car_link_consent.sql:221-225`)
`[code]`. It exists so reinstalls do not pile up (`0102_car_pairing_same_car.sql:6-7`) `[code]`. With C: **3 active screens per car**,
and the «same car replaces its old screens» rule (`0102_car_pairing_same_car.sql:182-189`) is unchanged: it already matches by hash
inside the family `[code]`. A **car cap per family** is added so the per-car cap cannot be multiplied freely: proposed 3 active cars
(Q3). The cap sentence names the car when there are several («Este Vigo ya tiene 3 pantallas conectadas…»).

### 2.4 The installer allowance and the silent link

- **The allowance does not change.** It is per account and counts distinct car hashes (`0096_installer_activation.sql:49,196-197`)
  `[code]`. An owner of two cars needs `max_cars = 2`, set by a moderator, in every design (research 4). The 30-day slot release of
  #211 matches released cars by hash (PR #229, `0111_installer_slot_release.sql:97-115` on its branch) `[code]`, so a per-car release
  (S9) frees exactly that car's slot.
- **The silent link keeps its contract.** The consent stays `(user_id, car_hash) → vehicle_id` (`0103_car_link_consent.sql:35-43`)
  `[code]`; when the car's pairing request consumes it (`0103_car_link_consent.sql:201-238`) `[code]`, the screen is placed by the table
  of 2.2 (find the car by hash, adopt, or create). No new column: the hash already names the car.

### 2.5 Selling, re-linking and a replaced head unit

- **Selling one car** (S9): `release_my_car(p_car)` releases that car's screens, orders and locations and sets `cars.released_at`. The
  record stays, so the family's history (trips, odometer, diagnostics) keeps its car. The picker hides released cars.
- **The same car linked again into the same family** (by hash): the released record is reactivated (`released_at := null`).
- **The car linked into another family** (the buyer): a new record there. The two records never share rows.
- **A replaced head unit or a reinstall with a new request code** looks like a new car (the allowance counts it as one too,
  `0096_installer_activation.sql:196-197`) `[code]`. The person fixes it with «Mover la pantalla a otro auto» (S3) and removes the empty
  car with «Quitar este auto» (S9). Q1 asks whether the claim page should ask «¿Es otro Vigo?» up front instead.

### 2.6 The guard

`car_device_accept` gains `out accepted_car uuid` (= the screen's `car_id`, read from the row it already locks,
`0052_car_remote.sql:65`) `[code]`. Changing its out parameters needs a drop and a create in one transaction, the pattern 0052 used
itself (`0052_car_remote.sql:30-35`) `[code]`. Callers read it as a record (`select * into g from public.car_device_accept(...)`, for
instance `0097_installer_activation_car_code.sql:373`) `[code]`, so callers that ignore `accepted_car` keep working unchanged. The
grants are restated.

## 3. Migration plan, table by table

Each row says the step that changes it, the backfill, and the way back. «Primary car» of a family = its car whose screens are the oldest
active ones, or its only car. Migration numbers are not reserved here: 0110 and 0111 are taken by open pull requests (#226, #229), and
#213, #214, #216, #217 and #220 may take more; each step takes the next free number and re-checks it against `main` after each merge
(`CLAUDE.md`, Project methodology).

### 3.1 Backfill (S1)

1. Create one car per family (every `vehicles` row, with or without screens).
2. For each family, the distinct `act_car_hash` of its **active** screens: none → the car keeps `car_hash` null; one → that hash; **two
   or more** (two cars already merged today, research section 1) → one more car per extra hash, so each hash has its own car. Revoked
   screens have no hash (`car_devices_forget_act`, `0097_installer_activation_car_code.sql:39-55`) `[code]` and go to the primary car.
3. `car_devices.car_id`: by hash, else the primary car.
4. History rows that name their screen (`device_id`) take the screen's car; the rest take the primary car (3.2, column «Backfill»).
5. The migration's last statement reports how many families got more than one car (`raise notice`), so the lead sees it on `db push`.
   Whether any family has two hashes today was not checked `[unverified]`.

### 3.2 Tables

| Table | Today (`path:line`) | Change | Step | Backfill | Way back |
|---|---|---|---|---|---|
| `cars` | — | new (2.1) | S1 | 3.1 | drop |
| `car_devices` | family (`0045_car_link.sql:47`) | + `car_id` not null, composite FK | S1 | 3.1 | drop column |
| `car_pairing_requests` | family once claimed (`0045_car_link.sql:79`) | none (the hash is already there) | — | — | — |
| `car_link_consents` | `(user_id, car_hash) → family` (`0103_car_link_consent.sql:35-43`) | none (2.4) | — | — | — |
| `car_orders` | family (`0052_car_remote.sql:255`); taken by any screen (`0097_installer_activation_car_code.sql:399-408`) | + `car_id` not null, set at creation; the poll takes only its car's orders | **S1** | screen's car if taken, else primary | drop column |
| `car_guest_requests` | family (`0085_car_guest_mode.sql:41`); handed to any screen (`0097_installer_activation_car_code.sql:430-435`) | + `car_id`, same rule | **S1** | as orders | drop column |
| `car_status` | **PK family** (`0048_car_status.sql:19`) | PK `car_id`; `vehicle_id` kept, indexed | S2 | screen's car if `device_id` known, else primary | keep the newest row per family, PK back to `vehicle_id` (lossy only for two-car families) |
| `car_location` | **PK family** (`0083_car_location.sql:18`) | PK `car_id` | S2 | as status | as status |
| `car_parking_spots` | `(vehicle_id, observed_at)` (`0083_car_location.sql:36-44`) | + `car_id` | S2 | primary | drop column |
| `car_guest_state` | **PK family** (`0085_car_guest_mode.sql:27`) | PK `car_id` | S2 | as status | as status |
| `car_odometer_log` | **PK `(vehicle_id, day)`** (`0061_car_data.sql:112-118`) | PK `(car_id, day)` | S4 | primary | keep the primary car's rows, PK back |
| `car_battery_samples`, `car_drive_samples`, `car_fault_events` | family, unique `(vehicle_id, client_id)` (`0061_car_data.sql:192-249`) | + `car_id`; unique `(car_id, client_id)` | S4 | screen's car (`device_id`) | drop column, unique back |
| `car_data_status` | **PK family** (`0095_car_data_manifests.sql:61`) | PK `car_id` | S4 | as status | as status |
| `car_trip_drafts`, `car_charge_drafts` | family (`0050_car_trip_drafts.sql:17,33`; `0060_car_charge_checkins.sql:46,64`) | + `car_id` | S4 | screen's car | drop column |
| `vehicle_data_sharing` | **PK family** (`0061_car_data.sql:27`) | **none** (per family, Q4) | — | — | — |
| `car_update_status` | **PK family** (`0059_car_updates.sql:73`) | PK `car_id` | S5 | screen's car (`device_id`, `0091_car_release_steps.sql:423-433`) | as status |
| `car_update_beta` | **PK family** (`0059_car_updates.sql:57`) | PK `car_id` (the beta flag is per car, #230) | S5 | copied to **every** car of the family | keep one row per family |
| `car_beta_requests` | family (`0084_car_beta_requests.sql:19`) | + `car_id` | S5 | primary | drop column |
| `car_diagnostics` (+ parts, `car_diagnostic_cars`) | family (`0051_car_diagnostics.sql:18`; `0097_installer_activation_car_code.sql:457-458`) | + `car_id` on `car_diagnostics` | S6 | screen's car | drop column |
| `trip_logs`, `service_entries`, `part_purchases`, `insurance_quotes` | family, forced by trigger (`0012_vehicles.sql:188-192,209-225`; `0016_part_purchases.sql:25`; `0043_insurance_quotes.sql:57`) | + optional `car_id` (null = not said) | S8 | null | drop column |
| `car_handovers` | family (PR #226, `0110_release_my_car.sql:54-61` on its branch) | + `car_id` | S9 | primary | drop column |
| `vault_inbox`, `vault_inbox_confirms`, `vault_restore_requests`, `vault_keys`, `vault_items` | the account and the screen (`0049_vault_inbox.sql:38-41`; `0093_vault_find_key.sql:156-160`; `0098_vault_restore.sql:23-27`; `0046_secret_vault.sql:17,43`) | **none** (research 3.2: already per screen; the car comes through the screen) | S7 (web only) | — | — |
| `car_activation_flags`, `installer_activation_*` | the screen; the account (`0101_car_activation_flags.sql:27-39`; `0096_installer_activation.sql:46-65`) | none (2.4) | — | — | — |
| `vehicles`, `vehicle_members`, `vehicle_invites` | the family (`0012_vehicles.sql:11-27`; `0082_family_invite_codes.sql:22-26`) | none; `vehicles.plate` may move to `cars` (Q6) | S3 | — | — |

### 3.3 Functions

Grouped as in the research (3.4). «Unchanged» means same name, arguments and reply.

| Group | What changes | Step |
|---|---|---|
| The guard `car_device_accept` | + `accepted_car` (2.6) | S1 |
| Linking: `claim_car_pairing`, `request_car_pairing` (its consent branch), `car_act_store` | place the screen by 2.2; cap per car and per family (2.3); `claim_car_pairing` + optional `p_car` (drop and create, as 0102 did for `request_car_pairing`, `0102_car_pairing_same_car.sql:42`) | S1 |
| Orders: `car_poll_orders`, `create_car_order`, `cancel_car_order`, `set_car_guest_mode`, `cancel_car_guest_request` | the poll filters orders and guest requests by `g.accepted_car`; creators take `p_car` (principle 3); the per-family advisory lock of `create_car_order` (`0055_car_navigate.sql:120`) is **kept per family**, because `release_my_car` takes the same one (PR #226, `0110_release_my_car.sql:111-112`) | S1 |
| Live state: `car_store_status`, `car_heartbeat`, `car_submit_status`, `car_submit_location`, `car_guest_store`, `car_order_result`; readers `get_car_location`, `get_car_guest_mode` | write `on conflict (car_id)` (the old `on conflict (vehicle_id)` at `0054_car_status_wave2.sql:110`, `0083_car_location.sql:140`, `0085_car_guest_mode.sql:172` would fail once the key changes, so they change **in the same migration** as the key); readers take `p_car` | S2 |
| Car data: `car_submit_data`, `car_status_log_odometer`, `car_data_candidates`, `car_submit_trip_draft`, `car_submit_charge_draft`, `confirm_car_charge_draft`, `delete_my_car_data`, `verified_km_leaderboard`, `consumption_atlas`, `battery_health_community`, `eco_league`, `fault_code_counts` | write by car; the odometer anomaly is judged per car (`0061_car_data.sql:150-155`), so a two-car family is no longer flagged for the other car's odometer; community views group by car (not the consumption and battery averages: a family counts as one, `community-averages.md` R4) | S4 |
| Updates and beta: `car_update_check`, `car_update_report`, `car_update_offered`, `my_car_beta`, `request_car_beta`, `leave_car_beta`, `car_update_notices`, `car_release_notes`, `admin_list_car_updates`, `admin_list_car_beta_requests`, `admin_decide_car_beta_request` | beta by `g.accepted_car` (`0091_car_release_steps.sql:409`); member functions take `p_car`; admin lists one row per car **with the same columns** (Moderación counts «N de M autos beta» from these rows, `src/lib/carReleases.ts:594-640`, `src/components/CarReleasesAdmin.tsx:80`) | S5 |
| Diagnostics and moderators: `car_submit_diag_part`, `can_read_car_diagnostic`, `car_diagnostic_vehicle_labels`, `admin_car_data_counts`, `admin_car_activation_flags` | store and show the car | S6 |
| Records: `set_vehicle_id_on_write` | unchanged (the family is still forced, `0012_vehicles.sql:209-225`); a new check refuses a `car_id` of another family (the composite key does it) | S8 |
| Release: `release_my_car` | + `p_car` (null = the only car) | S9 |
| Family management, invites, roles (`0070_family_car_roles.sql`, `0082_family_invite_codes.sql`, `0015_vehicle_identity.sql`) | **none**: roles stay per family (Q5) | — |
| Vault functions (`car_vault_recipient`, `0049_vault_inbox.sql:92-107`; `0093`, `0098`) | **none**: the recipient is the member who linked the screen `[code]` | — |

### 3.4 Way back

- Each step's pull request carries a `down` script in its spec (not a migration): restore the previous definition of every function it
  replaced (the bodies are in the earlier migrations), then drop what it added, in reverse order. The PGlite check of the step applies the
  migration, runs the way back, and applies the migration again (`scripts/db-checks/`, as `installer_reports.mjs` does for 0099,
  `CLAUDE.md` «Installer reports»).
- The only lossy way back is re-keying a singleton (status, location, guest state, update status, data status, odometer, beta) to the
  family again: a family with two cars keeps one row (the newest). It loses nothing for a family with one car.
- The web of each step reads the new columns with the missing-column fallback the site already uses for 0094 (`CLAUDE.md`, «the site
  reads them with a missing-column fallback»), so a step's web can ship before or after its migration, and its migration can be rolled
  back without breaking the deployed site `[inferred]`.

### 3.5 S1 as built (#233, migration 0151, applied 2026-12-26)

What the design left open or what changed while building it:

- **Which car, when none is named: the only *connected* one** (the only car with an active screen), not the only record. The record of a
  sold car, or of a replaced head unit whose old screen was disconnected, stays in the family until S9; counting it would refuse every order
  of a family that has one car. The cap of 3 cars counts connected cars for the same reason.
- `cancel_car_order(p_id)` takes no `p_car`: the order's id already names its car. `cancel_car_guest_request` with no `p_car` cancels the
  family's only waiting request and asks only when two cars have one.
- A car left without a screen loses its waiting guest mode request even when the family has another car connected (0085 did it only when the
  family had none left).
- Backfill: what was *waiting* (queued orders, pending requests) in a family that gets two cars is cancelled, not given to a guess.
- `create_car_order` looks again after waiting for the lock of «Liberar el auto»: before, an order sent at that moment stayed queued.
- The claim answers `{"error":"choose_car","cars":[{id,name,screens}]}` and keeps the code valid; the page asks and sends the same code again.
  The sentence for more than three cars: «Tu familia ya tiene 3 autos conectados. …».

Limits until the later steps:

- **A family with two cars connected cannot send orders or guest mode requests from the site until S3** (the picker): they are refused with a
  sentence, where today they reach whichever screen asks first. S1 and S3 should not be far apart.
- An owner of **one** car whose head unit was replaced, or whose request code changed, and who still has the old screen in the list, is seen
  as two cars: the sentence says to disconnect the screen that is no longer used.
- Two cars whose screens report **no** code (older screen apps) are still one car here, and an order may reach either, as today: nothing tells
  them apart. The second one that reports a code stays where it is until it is connected again or moved (S3).
- The status, the location and the guest mode state are still one per family (S2), and «Liberar el auto» still releases every car (S9).

How many families this touches (read-only, counts only; run on 2026-12-26 before applying: no family had two codes, and the
migration then reported no family with more than one car):

```sql
select count(*) filter (where codes > 1) as families_with_two_codes,          -- get more than one car
       count(*) filter (where codes <= 1 and screens > 1 and uncoded > 0) as families_that_cannot_be_told_apart,
       count(*) as families_with_a_screen
  from (select count(distinct act_car_hash) as codes, count(*) as screens, count(*) filter (where act_car_hash is null) as uncoded
          from public.car_devices where revoked_at is null group by vehicle_id) f;
```

### 3.6 S1 and the licenses (0145 to 0149, `licenses.md`)

The licenses were built and switched on before S1 is applied. They know a car by the hash of its request code, the same one as `cars.car_hash`,
and move with triggers on `car_devices`. `[code]`: a script listed what every migration from 0142 to 0150 creates, drops, alters and inserts;
0145 and 0148 were read in full, the others where they touch `car_devices` or a function of this step.

- **Nothing of theirs is replaced, and no function of S1 is replaced by them.** They insert no screen. The only two functions that insert one are
  those of S1, so every screen gets its car. Every way to unlink one (`revoke_car_device`, `unpair`, the choice sent by the car, «Liberar el auto»,
  the last person of a family leaving) sets `revoked_at` and leaves `car_id` as it is: a disconnected screen stays in its car's history.
- **A screen that reports another code.** The licenses count it as another car. S1 leaves the screen in its record (2.2: a code moves nothing). When
  the first car is then connected again, it does not go into that same record, or an order could reach either: the record keeps its screen and
  takes the code the screen reports, and the car being connected gets a record of its own. The same rule separates two cars whose screens reported
  their code late, when either is connected again.
- **A poll that stores a code never waits for the family** (`car_act_store`): it holds its screen and the license of its car, and a claim holds the
  family and waits for that license. When the family is busy nothing is stored, and the next poll does it. Without this the two block each other
  and the database refuses one (seen in `car_record_concurrent.mjs` with the licenses on).
- A disconnected screen goes to the car whose code it had, while 0142 keeps it (30 days).
- **What does not change:** how many licenses an account has; one license per car; a car without a license is connected all the same; a car left with
  its license gives it to the next family that connects it; a car that was reset and is connected again is the same record, with its license.
- **Until S9**, «Liberar el auto» applies one choice about the license to every car of the family, and `my_car_license()` answers about one of
  them; the installer's «el auto conectado» is the screen seen last. All three are so today: S1 does not make them worse, and S9 (with `p_car`) and S3
  should name the car.

**Should `cars` and the licenses share a key?** Recommended: **no foreign key; the hash stays the link**, as `(vehicle_id, car_hash)`. A license
follows the physical car through families, and through moments when no family has it (waiting on the car, leaving it, activated and not linked);
`cars` is that car inside one family, and its hash may be unknown. A `car_id` in `licenses` would be empty in those states and would have to
be moved at every sale. To show a car's name next to its license (S3), join by the code its connected screen reports and the family. If a
shared key is ever needed, it is a table of physical cars above both, not a column in one of them.

### 3.7 S1: the way back

Not a migration: to run by hand, in one transaction, only if 0151 has to be undone. Each `-- @run <file> <function>` line stands for that
function's definition in that earlier migration, to be pasted in its place. `scripts/db-checks/car_record.mjs` runs exactly this text and
compares the result with a database that never had 0151. What is lost: the names and records of the cars (nothing before S3 names them),
and, in a family with two cars, the older of two waiting guest mode requests.

<!-- way back S1 -->
```sql
drop trigger vehicle_first_car on public.vehicles;
drop function public.vehicle_first_car();
drop function public.car_device_accept(uuid, bigint, text);
drop function public.claim_car_pairing(text, text, uuid);
drop function public.create_car_order(text, jsonb, uuid);
drop function public.set_car_guest_mode(boolean, uuid);
drop function public.cancel_car_guest_request(uuid);
-- @run 0052_car_remote.sql car_device_accept
-- @run 0103_car_link_consent.sql request_car_pairing
-- @run 0102_car_pairing_same_car.sql claim_car_pairing
-- @run 0101_car_activation_flags.sql car_act_store
-- @run 0112_car_clear_pin.sql create_car_order
-- @run 0097_installer_activation_car_code.sql car_poll_orders
-- @run 0085_car_guest_mode.sql car_guest_store
-- @run 0085_car_guest_mode.sql set_car_guest_mode
-- @run 0085_car_guest_mode.sql cancel_car_guest_request
-- @run 0085_car_guest_mode.sql car_guest_forget_unlinked
revoke execute on function public.car_device_accept(uuid, bigint, text) from public, anon, authenticated, service_role;
revoke execute on function public.claim_car_pairing(text, text) from public, anon;
grant execute on function public.claim_car_pairing(text, text) to authenticated;
revoke execute on function public.create_car_order(text, jsonb) from public, anon;
grant execute on function public.create_car_order(text, jsonb) to authenticated;
revoke execute on function public.set_car_guest_mode(boolean) from public, anon;
grant execute on function public.set_car_guest_mode(boolean) to authenticated;
revoke execute on function public.cancel_car_guest_request() from public, anon;
grant execute on function public.cancel_car_guest_request() to authenticated;

-- one waiting request per family again: the newest stays
update public.car_guest_requests r set state = 'superseded', finished_at = now()
 where r.state = 'pending' and exists (
   select 1 from public.car_guest_requests n
    where n.vehicle_id = r.vehicle_id and n.state = 'pending' and (n.created_at, n.id) > (r.created_at, r.id));
drop index public.car_guest_requests_one_pending_idx;
create unique index car_guest_requests_one_pending_idx on public.car_guest_requests (vehicle_id) where state = 'pending';

alter table public.car_devices drop column car_id;
alter table public.car_orders drop column car_id;
alter table public.car_guest_requests drop column car_id;
drop function public.car_connected(uuid, uuid);
drop function public.car_place_screen(uuid, bytea, uuid, uuid);
drop table public.cars;
```

## 4. Steps

Safe order: the wrong-car order first, then the state the car writes on the road, then the picker, then the rest. Every step is one
issue, one pull request, at most one migration (lead's OK before `db push`), its PGlite check, and its unit and component tests.

| Step | Issue | What | Depends on | Priority | Size `[estimate]` |
|---|---|---|---|---|---|
| **S1** | #233 | **The car record and per-car orders**: `cars`, the backfill, screen → car (2.2), the caps, the guard's `accepted_car`, orders and guest requests per car, `choose_car` refusal; web: the error's wording, `car_id` read on `car_devices`, the claim page's car question when the server asks | #210 merged (PR #226: 0110 fixes `car_role_guard` on `car_orders`, `0110_release_my_car.sql:23-50` on its branch, and takes the same advisory lock) | **High** | migration ~350-450 lines (basis: 0102, 233 lines, rewrote the claim; 0097's poll section ~100; plus the table, trigger and backfill) |
| **S2** | #234 | **Live state per car**: status, location, parking spots, guest state; their writers and readers; `carLinkStore` keeps one status per car; with one car nothing visible changes | S1 | High | ~300-400 lines (basis: the writers in 0054, 0083, 0085) |
| **S3** | #235 | **The car picker and names in Mi Vigo**: the picker in `MyVigoLayout`, the selected car in the store, `rename_car`, `move_car_screen`, the hub and the areas per car, the car's own model and color, the plate (Q6), the data export's `cars` | S2 | High | migration ~100; web ~15-20 files (basis: 13 `useCarLink` users, research 2) |
| **S4** | #236 | **Car data per car**: odometer, samples, faults, drafts, data status, community views | S3 | Medium | ~400-500 lines (basis: 0061, 530 lines) |
| **S5** | #237 | **Updates and beta per car** | S3 | Medium | ~250-350 lines (basis: 0059 and 0091's member and car functions) |
| **S6** | #238 | **Diagnostics and moderators' views per car** | S1 | Low | ~150 lines |
| **S7** | #239 | **The Bóveda names the car**: inbox, confirmation and restore cards say which car (through the screen); no vault table or function changes | S3 | Medium | web only, ~5 files |
| **S8** | #240 | **Records per car**: optional `car_id` on trips, services, parts, insurance; «¿Con qué auto?» in the four entry forms when the family has two cars | S3 | Low | ~80 lines; 4 forms |
| **S9** | #241 | **Selling one car of several**: `release_my_car(p_car)`, `cars.released_at`, `car_handovers.car_id`; the selling pages pick the car | S3, #210, #211, #212 | Medium | ~150 lines; the #212 pages |

Total `[estimate]`: 9 work items, ~1,800-2,300 migration lines, in the research's range (7-10, 1,500-2,500).

### 4.1 What each step must prove

- **S1**: two screens of two cars in one family (two hashes): an order created for car A is taken only by A's screen; with no `p_car`
  and two cars the order is refused `choose_car`; with one car every existing call behaves as before (the existing PGlite checks of
  0045, 0052, 0097, 0102, 0103 pass unchanged); the backfill places screens by hash; the silent link and the claim place a new hash by
  2.2; a car of another family in `p_car` is refused; the way back restores the old behaviour.
- **S2**: car A's status never overwrites car B's; `get_car_location(p_car)` returns only that car's; a family with one car reads the
  same row as before.
- **S3**: the picker is absent with one car; with two it switches every area; the selected car survives a reload; a view-only member can
  switch but not rename or move.
- **S4-S9**: the acceptance criteria of their issue.

## 5. Work running now

Read 2026-12-18: issues #210-#218 and #220, open pull requests #226, #228, #229, and #227 (merged today) `[doc]`.

| Work | What it touches | Fit with C |
|---|---|---|
| **#210** «Liberar el auto» server (PR #226, draft, 0110) | every active screen, consent, order, guest request and location of the **family** (`0110_release_my_car.sql:115-139` on its branch) | **S1 waits for it** (it fixes `car_role_guard` on `car_orders` and takes the per-family order lock S1 keeps). No change to #210: with one car per family, «the family's screens» is «the car». S9 adds `p_car` later. |
| **#211** slot waiting period (PR #229, draft, 0111) | `installer_activation_cars.released_at`, matched by the released screens' hashes (`0111_installer_slot_release.sql:97-115` on its branch) | No change: it matches by hash, so a per-car release frees exactly that car's slot. S9 waits for it. |
| **#212** selling pages | Pantalla y mejoras › «Vender o entregar el auto» | No change now; **S9 changes it** (which car, its name). Its texts can say «el auto» as planned. |
| **#220** «Quitar el PIN» (no PR yet) | a new order kind, offered while the family's screen is «newly linked» | **Change proposed**: compute «newly linked» from the screens of the car (their `car_devices.created_at`) in one SQL function, not from a family-wide date, so S1 only re-points that function to `cars`. If #220 lands first, S1 carries the new kind; if S1 lands first, #220 creates its order with `p_car`. |
| **#213** «Pasar la administración» (no PR yet) | `vehicles.created_by`, `join_vehicle_by_code`, `reset_my_vehicle` | No conflict: roles and administration stay per family (Q5). |
| **#214** invite link (no PR yet) | `vehicle_invites`, the join page | No conflict: an invite joins the family, with every car. The join page may later say «2 autos» (S3). |
| **#215** «Descargar mis datos» (PR #228, draft) | reads the family's car tables, ordered by `vehicle_id` (`src/lib/accountExport.ts:41-60` on its branch) | No change now. **S1 adds `cars`** to its table list and S2/S4/S5 order those singletons by `car_id`. |
| **#216** «Borrar mi cuenta» (no PR yet) | the audit of every `auth.users` reference | Whichever lands second adds `cars.created_by` (`on delete set null`) to the audit. No wait. |
| **#217** «Empezar con tu Vigo» (no PR yet) | `my_link_consent()`, «Conectar la pantalla», the Bóveda's key | **Change proposed**: `my_link_consent()` returns the newest open consent, since an account can already hold one per car hash (PK `(user_id, car_hash)`, `0103_car_link_consent.sql:43`). The checklist stays account-wide («your first Vigo»); no wait. |
| **#218** promote a beta (PR #227, merged) | `admin_list_car_updates` rows | No change: S5 keeps the columns; its rows become one per car, which makes «N de M autos beta» count cars. |

## 6. Questions for the lead

Each has a recommended default; the steps can start with the defaults and only the named step changes if the lead decides otherwise.

| # | Question | Recommended default | Step |
|---|---|---|---|
| Q1 | A screen with a new request code in a family that already has a car: a new car at once, or ask «¿Es otro Vigo o cambiaste la pantalla de este?» on the claim page? | **New car at once**, as the installer allowance already counts it; a replaced head unit is fixed afterwards with «Mover la pantalla a otro auto». The silent link has nobody to ask anyway. | S1, S3 |
| Q2 | Names: does each car get a name, and what is shown before one is given? | Optional name, 30 characters, set by members with control («Ponerle nombre»); before that «Tu Vigo» with one car, and «Vigo 1», «Vigo 2» (in linking order) with several. | S3 |
| Q3 | A cap on cars per family? | **3 active cars**, like the screens cap. | S1 |
| Q4 | Data sharing (`vehicle_data_sharing`): per family or per car? | **Per family** (one switch for the family's cars, as today). The beta flag is per car, as decided in #230. | S4 |
| Q5 | Roles («Solo ve» / «Controla»): per family or per car? | **Per family** (research Q2). | — |
| Q6 | The private plate (`vehicles.plate`, `0015_vehicle_identity.sql:16`): move it to the car? | **Yes, to `cars`**, shown in «Tu Vigo» for the selected car. | S3 |
| Q7 | Model and color: per account (today, `CLAUDE.md` «User preferences») or per car? | **The car's own report per car** (it already comes per screen, `src/lib/vehicleFacts.ts:59-65`); the account's own choice stays for the site's look. | S3 |
| Q8 | The picker's look (mock-ups below). | **A: a row under the Mi Vigo title, only with two or more cars.** | S3 |
| Q9 | Where the selected car is kept. | **On the device** (`localStorage`, next to `vigo-prefs`), falling back to the newest active car; not in the account. | S3 |

### 6.1 Mock-ups (not built; text only, for discussion)

**A (recommended)**, a phone at 360 px: one row under the title, shown only with two or more cars. Tapping it opens a short list.

```
 Mi Vigo
 [ Mi auto ] [ Mis registros ]
 ┌──────────────────────────────────────┐
 │ (car)  Vigo de Ana            ⌄      │   ← the selected car; 44 px row
 └──────────────────────────────────────┘
   Tu auto ahora · Para hacer · …          ← the hub, for that car
```

**B**: chips under the title, one per car, the selected one with the selected fill (`--fill-selected`). Clear with two cars, crowded
with three on a phone.

```
 Mi Vigo
 [ Mi auto ] [ Mis registros ]
 ( Vigo de Ana )  ( Vigo de Luis )
```

**C**: no picker in the layout; each area page has its own car selector. Rejected as default: Back and the hub would disagree about the
car.

## 7. What was not checked

- Live data: whether any family has active screens with two request codes today, how many accounts have `max_cars > 1`
  `[unverified]`.
- Which migrations are applied on the live project.
- The car repository: only that the Edge Function passes the device id (principle 2).
- The open pull requests' migrations were read on their branches at the time of writing; they may change before they merge.
