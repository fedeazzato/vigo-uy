# Research: several cars in one family (#219)

**Decision (lead, 2026-12-18, #230):** design C. The design and its steps (#233-#241) are in `specs/several-cars-per-family.md`.

**Status:** research finding, 2026-12-18, issue #219. **No product code, no migration.** The lead decided in the lifecycle study
(`specs/ux-account-car-lifecycle.md`, Q12: «Not now, research issue») that one car per family stays; this document says what several cars
per family would take, compares designs with their cost, and recommends. Questions for the lead are in section 7, each with a recommended
default.

**Evidence tags** (`CLAUDE.md`, «Check facts and say how you know them»): `[code]` read in source on `main` at `d6b4a29` (`path:line`),
`[doc]` documentation, `[inferred]` reasoned from those, `[estimate]` a size with its basis, `[unverified]` not checked. No car, account or
live database was used; which migrations are live was not checked.

**Public repository.** Nothing here goes beyond what the migrations and specs already publish: the screen, its key, the request code it
reports (as a hash), the orders, the Bóveda.

---

## 1. Summary

- **The family is the car** `[code]`. Every call of a screen is accepted by `car_device_accept`, whose one answer is the screen's family
  (`supabase/migrations/0052_car_remote.sql:37-43,124`); every car table is keyed by that family, and the eight per-car singletons
  (status, location, guest mode, update status, data status, beta, sharing…) have the family as their **primary key** (section 3).
- **Two cars in one family are already possible today, and they do more than merge** `[code]`. Nothing stops a second car from being
  linked into a family that has the first: the cap counts screens, not cars (`0102_car_pairing_same_car.sql:125,191-196`), and the
  «same car» replacement only unlinks screens that report the **same** request code (`0102_car_pairing_same_car.sql:180-189`). Then:
  - **A remote order can reach the wrong car.** Orders are queued per family and the first screen that polls takes them
    (`0097_installer_activation_car_code.sql:399-408`): «Abrir las ventanas» meant for one car can open the other's `[inferred]`.
  - **Status, location and guest mode overwrite each other**: each is one row per family, upserted by whichever car wrote last
    (`0054_car_status_wave2.sql:110`, `0083_car_location.sql:140`, `0085_car_guest_mode.sql:172`) `[code]`.
  - **The odometer log flags an anomaly** the first day the lower odometer reports after the higher one
    (`0061_car_data.sql:115-116,150-155`), which keeps the family off the verified leaderboard (`0061_car_data.sql:183`) `[code]`.
  Whether a real family has two cars linked now was not checked `[unverified]`.
- **Three designs** (section 5): **A** keep one car per family and make it true (say it, and refuse or warn on a second car) — small;
  **B** let one account belong to several families, one car each — medium-large, car side untouched; **C** a real car object inside the
  family — large, touches nearly every car function.
- **Recommendation** (section 6): **A now** (it closes the wrong-car order, which exists today), and **B** if the lead later wants several
  cars, not C. B reuses everything the family already means (roles, invites, the Bóveda routing, the silent link), changes only the
  account-side functions, and the car never has to learn anything.

## 2. How the code ties a car to a family

- **One family per account**: `vehicle_members` has `unique (user_id)` (`0012_vehicles.sql:21-27`); `current_user_vehicle_id()` returns
  that one row (`0012_vehicles.sql:60-68`). It appears 47 times across the migrations `[code]` (count of `current_user_vehicle_id()`
  in `supabase/migrations/*.sql`), mostly in RLS policies and member RPCs.
- **A screen belongs to the family**, not to the person who linked it (`0045_car_link.sql:43-51`). Up to 3 active screens per family
  (`0102_car_pairing_same_car.sql:125`).
- **The screen's identity as a car** is the hash of the request code it reports, `car_devices.act_car_hash`
  (`0097_installer_activation_car_code.sql:28-34`). It is the only server-side notion of «the same car» `[code]`; it is null for a screen
  that never reported one `[inferred]` from the nullable column.
- **The Edge Function never names the family**: `supabase/functions/car-device/index.ts` verifies the signature and passes the device id;
  a search for `vehicle_id` in it finds nothing `[code]`. The family is resolved in SQL by `car_device_accept`.
- **The web reads one row**: `car_status` with `.maybeSingle()` (`src/lib/carStatus.ts:84`, `src/lib/carNavigate.ts:69`,
  `src/lib/carFirmware.ts:85`), `get_car_location` / `get_car_guest_mode` with no argument (`src/lib/carLocation.ts:81`,
  `src/lib/carGuest.ts:98`), `create_car_order` with no car (`src/lib/carRemote.ts:111`). The car's model and color are «the newest report
  among the active screens» (`src/lib/vehicleFacts.ts:59-65`). 13 `.tsx` files use `useCarLink` `[code]` (count, tests excluded).

## 3. Every family-keyed object and what would change

«Per car» means: the object would need a car key in design C; in design B it stays as it is (the family **is** the car). The last column
is what B needs instead.

### 3.1 Tables keyed by the family

| Table | Key today | Design C (car object) | Design B (several families) |
|---|---|---|---|
| `vehicles` | the family (`0012_vehicles.sql:11-19`) | unchanged; gains child `cars` | unchanged; one per car |
| `vehicle_members` | `(vehicle_id, user_id)`, **unique `user_id`** (`0012_vehicles.sql:21-27`) | unchanged (roles per family) or a per-car role table | **drop `unique (user_id)`**; the core change |
| `vehicle_invites` | family (`0082_family_invite_codes.sql:22-26`) | unchanged | unchanged; joining no longer moves you out (see `join_vehicle_by_code`) |
| `car_devices` | family (`0045_car_link.sql:47`) | + `car_id` (from `act_car_hash`, or chosen when linking) | unchanged |
| `car_pairing_requests` | family once claimed (`0045_car_link.sql:79`) | unchanged (the claim picks the car) | the claim names the family (one of the account's) |
| `car_link_consents` | `(user_id, car_hash)` → family (`0103_car_link_consent.sql:35-43`) | + car, or derived from the hash | the consent names the family |
| `car_status` | **PK family** (`0048_car_status.sql:19`) | PK `car_id` | unchanged |
| `car_location` | **PK family** (`0083_car_location.sql:18`) | PK `car_id` | unchanged |
| `car_parking_spots` | `(vehicle_id, observed_at)` (`0083_car_location.sql:36-44`) | + `car_id` | unchanged |
| `car_guest_state` | **PK family** (`0085_car_guest_mode.sql:27`) | PK `car_id` | unchanged |
| `car_guest_requests` | family (`0085_car_guest_mode.sql:41`) | + `car_id` | unchanged |
| `car_orders` | family; the taking screen is written afterwards (`0052_car_remote.sql:255,280`) | + `car_id`, set when created; `car_poll_orders` filters by it | unchanged |
| `car_update_status` | **PK family** (`0059_car_updates.sql:73`) | PK `car_id` | unchanged |
| `car_update_beta` | **PK family** (`0059_car_updates.sql:57`) | per car or per family (Q3) | unchanged |
| `car_beta_requests` | family (`0084_car_beta_requests.sql:19`) | follows `car_update_beta` | unchanged |
| `car_data_status` | **PK family** (`0095_car_data_manifests.sql:61`) | PK `car_id` | unchanged |
| `vehicle_data_sharing` | **PK family** (`0061_car_data.sql:27`) | per car or per family (Q3) | unchanged |
| `car_odometer_log` | **PK `(vehicle_id, day)`** (`0061_car_data.sql:112-118`) | PK `(car_id, day)` | unchanged |
| `car_battery_samples`, `car_drive_samples`, `car_fault_events` | family, unique `(vehicle_id, client_id)` (`0061_car_data.sql:192-249`) | + `car_id` (backfill from `device_id`) | unchanged |
| `car_trip_drafts`, `car_charge_drafts` | family (`0050_car_trip_drafts.sql:17,33`; `0060_car_charge_checkins.sql:46,64`) | + `car_id` | unchanged |
| `car_diagnostics` (+ `car_diagnostic_parts`, `car_diagnostic_cars`) | family (`0051_car_diagnostics.sql:18`; `0097_installer_activation_car_code.sql:457-458`) | + `car_id` (moderators' view only) | unchanged |
| `trip_logs`, `service_entries` | family, forced by trigger (`0012_vehicles.sql:188-192,209-225`) | optional `car_id` («which car») | the trigger cannot pick the family from the author any more: the client sends it, the server checks membership |
| `part_purchases`, `insurance_quotes` | family, same trigger (`0016_part_purchases.sql:25`; `0043_insurance_quotes.sql:57,140`) | optional | same as `trip_logs` |

### 3.2 Objects keyed by the screen or the account (no change in either design)

| Object | Key | Why it is fine |
|---|---|---|
| `vault_inbox`, `vault_inbox_confirms`, `vault_restore_requests` | the account + the screen (`0049_vault_inbox.sql:38-41`; `0093_vault_find_key.sql:156-160`; `0098_vault_restore.sql:23-27`) | **The Bóveda's key routing is already per screen**: the recipient is the member who linked that screen (`car_vault_recipient`, `0049_vault_inbox.sql:92-107`), and several sendings may wait (`0092_vault_keys_kept.sql:86` dropped the one-per-person unique; `0093_vault_find_key.sql:68-73` counts them) `[code]`. Two cars, two keys, each from its own screen. |
| `vault_keys`, `vault_items` | the account (`0046_secret_vault.sql:17,43`) | per person by design (`CLAUDE.md`, «Bóveda») |
| `car_activation_flags` | the screen (`0101_car_activation_flags.sql:27-39`) | per screen |
| `installer_activation_accounts`, `installer_activation_cars` | the account; `max_cars` default 1 (`0096_installer_activation.sql:46-65`) | **the installer allowance already counts cars**, not families (`0096_installer_activation.sql:196-197`); an owner of two cars needs `max_cars = 2` in every design |
| `vehicle_config_snapshots`, `notifications`, `content_follows` | the account (`0071_vehicle_config_snapshots.sql:14`; `0058_notifications.sql:25,59`) | a car notice names its car in the text (C) or its family (B) |

### 3.3 Views

| View | Today | What changes |
|---|---|---|
| `vehicle_km_leaderboard` | km per family from public trips (`0019_leaderboard_min_km.sql:11-30`) | C: a two-car family sums both cars (acceptable, or split by `car_id`). B: each car's family is its own row; a person in two families appears under both `[inferred]` |
| `community_totals`, `trip_stats_by_model`, `service_cost_stats_by_city` | per entry (`0016_part_purchases.sql:157`; `0017_data_sanity.sql:120,131`) | none |

### 3.4 Functions (latest definition)

Found by listing every `create … function` across the migrations, keeping the latest definition and its body, and keeping those that name
the family (`vehicle_members`, `vehicle_id`, `current_user_vehicle_id`, `accepted_vehicle`) or the screen `[code]`. 90 functions match;
they fall into five groups.

| Group | Functions | Design C | Design B |
|---|---|---|---|
| **The guard** | `car_device_accept` (`0052_car_remote.sql:37-126`) | returns the car too (`accepted_car`) | unchanged |
| **Screen writers** (signed calls) | `car_poll_orders` (`0097_installer_activation_car_code.sql:358-451`), `car_store_status` (`0054_car_status_wave2.sql:29-132`), `car_heartbeat` (`0094_car_reported_model_color.sql:47-112`), `car_submit_status` (`0052_car_remote.sql:233-249`), `car_submit_location` (`0083_car_location.sql:63-165`), `car_guest_store` (`0085_car_guest_mode.sql:113-207`), `car_update_check` / `car_update_report` / `car_update_offered` (`0091_car_release_steps.sql:385-466`; `0059_car_updates.sql:360-425`), `car_submit_data` (`0061_car_data.sql:287-384`), `car_data_candidates` (`0095_car_data_manifests.sql:264-297`), `car_submit_trip_draft` (`0050_car_trip_drafts.sql:72-183`), `car_submit_charge_draft` (`0060_car_charge_checkins.sql:98-216`), `car_submit_diag_part` (`0097_installer_activation_car_code.sql:474-561`), `car_order_result` (`0055_car_navigate.sql:145-193`), `car_status_log_odometer` (trigger, `0061_car_data.sql:136-158`) | every one writes by car; ~16 functions rewritten | unchanged |
| **Member readers and actions** (the web) | `create_car_order` (`0055_car_navigate.sql:61-141`), `cancel_car_order` (`0052_car_remote.sql:379-403`), `get_car_location` (`0083_car_location.sql:174-215`), `get_car_guest_mode` / `set_car_guest_mode` / `cancel_car_guest_request` (`0085_car_guest_mode.sql:217-338`), `my_car_beta` / `request_car_beta` / `leave_car_beta` (`0084_car_beta_requests.sql:52-160`), `car_update_notices` / `car_release_notes` (`0091_car_release_steps.sql:508-578`), `set_vehicle_data_sharing` / `vehicle_shares` / `delete_my_car_data` (`0061_car_data.sql:48-90,499-527`), `confirm_car_charge_draft` (`0060_car_charge_checkins.sql:225-268`), `can_read_car_diagnostic` (`0051_car_diagnostics.sql:52-61`), plus the RLS policies that use `current_user_vehicle_id()` | take `p_car` (still checked against the caller's family) | take `p_vehicle` (checked: the caller is a member); RLS `= current_user_vehicle_id()` becomes «a family I belong to» |
| **Family management** | `current_user_vehicle_id` (`0012_vehicles.sql:60-68`), `set_vehicle_id_on_write` (`0012_vehicles.sql:209-225`), `handle_new_user` (`0018_neutral_display_names.sql:15-36`), `reset_my_vehicle` / `remove_vehicle_member` (`0015_vehicle_identity.sql:71-162`), `create_family_invite` / `join_vehicle_by_code` (`0082_family_invite_codes.sql:84-205`), `my_car_role` / `can_control_car` / `set_vehicle_member_role` (`0070_family_car_roles.sql:48-112`), `car_role_guard` (`0081_fix_car_role_guard.sql:4-24`), `cleanup_orphan_vehicle` (`0016_part_purchases.sql:85-102`), `notify_vehicle_members` (`0058_notifications.sql:241-276`) | unchanged, unless roles go per car (Q2) | **all rewritten**: no single «my family»; joining adds instead of moving; leaving the last family must still leave you one (or none: Q4) |
| **Linking** | `claim_car_pairing` (`0102_car_pairing_same_car.sql:116-217`), `request_car_pairing` / `installer_link_consent` (`0103_car_link_consent.sql:62-250`), `revoke_car_device` / `poll_car_pairing` (`0045_car_link.sql:338-414`), `installer_activation_linked_hash` / `installer_activation_car_status` (`0097_installer_activation_car_code.sql:140-178`) | the claim finds or creates the car from `act_car_hash`; the cap becomes per car | the claim and the consent name the family; «Conectar la pantalla» asks which car when the account has several |
| **Moderators and community** | `admin_list_users` (`0016_part_purchases.sql:107-150`), `admin_list_car_beta_requests` / `admin_decide_car_beta_request` (`0084_car_beta_requests.sql:168-239`), `admin_list_car_updates` (`0091_car_release_steps.sql:475-500`), `admin_car_data_counts` (`0095_car_data_manifests.sql:307-326`), `admin_car_activation_flags` (`0101_car_activation_flags.sql:136-177`), `car_diagnostic_vehicle_labels` (`0053_car_diagnostic_vehicle_labels.sql:7-23`), `vehicle_member_names` / `car_vehicle_member_names` (`0061_car_data.sql:95-105`; `0045_car_link.sql:160-171`), `verified_km_leaderboard`, `consumption_atlas`, `battery_health_community`, `eco_league`, `fault_code_counts` (`0061_car_data.sql:168-185,392-486`) | group by car where they group by family | `admin_list_users` shows several families per person; the rest unchanged |

Not listed: the vault functions keyed by screen (`0093_vault_find_key.sql`, `0098_vault_restore.sql`) and `car_activation_check` /
`car_act_store` (`0101_car_activation_flags.sql:55-128`): they need no change in either design (3.2).

## 4. The caps, the allowance and the silent link

- **The screens cap** (3 per family, `0102_car_pairing_same_car.sql:125`) exists so that stale screens of reinstalls do not pile up
  (`0102_car_pairing_same_car.sql:7`). In C it would be per car (3 per car); in B it stays per family = per car. In A it stays, and the
  claim gains a «different car» check (5.A).
- **The installer allowance** is per account and counts distinct cars (`0096_installer_activation.sql:49,196-197`). No design changes
  it; a moderator raises `max_cars` for an owner of two cars. Today such an owner ends up with both cars in one family `[inferred]`.
- **The silent link** (0103) binds a consent `(user_id, car_hash)` to the family the account had when it gave the consent
  (`0103_car_link_consent.sql:35-43`). In B the consent must name a family (the activation page picks the car, or creates a new family for
  a new car: Q5); in C it creates or finds the car by the same hash.

## 5. Designs and their cost

Costs are `[estimate]`s in **work items** (an issue, a pull request) and **migration size**, with the basis named: comparable migrations
on `main` are 0070 family roles (152 lines), 0083 location (247), 0085 guest mode (489), 0061 car data (530), 0045 car link (590)
(`wc -l` of each). Lead review and the deploy are not counted. The car repository's share is named, in outline.

### A. One family, one car, made true (small)

What: keep the model and close the merge.

1. **Say it** on the screen card (`CarDevicesCard.tsx:49`, «Pantalla del auto conectada»): «Una familia, un auto. Para otro auto, usá
   otra cuenta.» (wording a proposal).
2. **Refuse or warn on a second car** in `claim_car_pairing` and the silent link: when the request carries a request-code hash and an
   active screen of the family reports a **different** one (`act_car_hash`, `0097_installer_activation_car_code.sql:28`), either refuse
   («Este auto no es el de tu familia…») or ask the person to confirm that the old car is gone, which unlinks the other car's screens
   (Q1). A screen with no hash cannot be told apart and is let through `[inferred]`.
3. **Pin each order to the screen that will run it**: not needed once a second car is refused; if the lead chooses «warn» instead, set
   `car_orders.device_id` at creation to the newest active screen, so another car's screen never takes it.

Cost `[estimate]`: one work item, one migration of ~80-150 lines (basis: 0102, 233 lines, rewrote the same claim function), one web
string and its test, one PGlite check (`scripts/db-checks/`). No car-side change. Risk: a reinstalled screen with a **new** request code
(a replaced head unit, study 3.7 row 4) would look like a second car; the «confirm the old car is gone» path covers it.

### B. Several families per account, one car each (medium-large)

What: an account can be a member of several families; each family still has one car. A second car is a second family with the same
people. Mi Vigo gets a car picker that is really a family picker.

- **Server**: drop `unique (user_id)` on `vehicle_members`; replace `current_user_vehicle_id()` by a membership test in the RLS policies
  (47 uses, mechanical); give every member RPC a `p_vehicle` (about 25 functions, section 3.4 «Member readers» and «Family management»);
  `set_vehicle_id_on_write` takes the family from the client and checks membership (this reverses `CLAUDE.md`'s «never send it from the
  client»: the trigger still refuses a family you are not in); `join_vehicle_by_code` adds instead of moving; «Crear otro Vigo» is a new
  RPC; the claim and the silent-link consent name the family.
- **Car side and screen writers**: **unchanged**. `car_device_accept` already answers with the screen's family, which is the car
  (`0052_car_remote.sql:124`).
- **Web**: a selected family in `CarLinkProvider` / `carLinkStore` and `UserPrefsContext` (model and color are per account today,
  `CLAUDE.md` «User preferences», so they become per family: Q6); every `src/lib/car*.ts` reader passes it; a picker in `MyVigoLayout`;
  the entry forms (trip, service, part, insurance) ask «¿Con qué auto?» when there are two; `FamiliaPage` per family.
- **Roles per car** come free: a person can be «control» in one family and «view» in the other.
- **Inviting** the same people to the second car is a second invite (acceptable, or «Sumar a toda la familia del otro auto»: later).

Cost `[estimate]`: 4-6 work items (server membership, linking and consent, web picker and readers, entry forms, Familia and Cuenta,
leaderboard wording); migrations ~600-900 lines (basis: about 30 functions rewritten at the size they have in 0070/0082/0085, plus 47
policy lines); web ~25-35 files (basis: 13 `useCarLink` users, 19 `src/lib/car*.ts` modules, 4 entry forms). No car repository work.
Risk: every RLS policy changes at once, so a missed one leaks a family's data to a member of another; the db-check harness must cover each
table `[inferred]`.

### C. A car object inside the family (large)

What: a `cars` table (id, family, label, the request-code hash when known); `car_devices.car_id`; the guard returns the car; every
per-car singleton re-keyed and every history table gains `car_id`.

- **Server**: the 8 per-family primary keys of 3.1 become per car (`car_status`, `car_location`, `car_guest_state`,
  `car_update_status`, `car_data_status`, `car_odometer_log`, and per Q3 `car_update_beta`, `vehicle_data_sharing`); ~12 history tables gain
  `car_id` with a backfill from `device_id`; ~16 screen writers and ~20 member functions rewritten; the claim decides «same car or new car»
  from `act_car_hash` (and asks when it is missing).
- **Web**: the same picker as B, but per car inside one family; Familia stays one page; roles per family unless a per-car role table is
  added (Q2).
- **Car side**: none needed if the server maps screen → car `[inferred]` from 2 (the Edge Function passes only the device id); the car
  would show its own label only if the lead wants it.

Cost `[estimate]`: 7-10 work items; migrations ~1,500-2,500 lines (basis: the singletons and writers came from 0048, 0052, 0054, 0059,
0061, 0083, 0085, 0091, 0095, together over 3,000 lines, and most of their functions would be rewritten); web as B plus every card that
reads a singleton. Risk: the guard and every signed writer change, the paths that touch the car on the road (orders, guest mode, location);
a backfill decides which existing rows belong to which car, and screens with no hash cannot be placed `[inferred]`.

### Side by side

| | A. One car, made true | B. Several families | C. Car object |
|---|---|---|---|
| Several cars per account | no (another account) | yes | yes |
| Wrong-car order closed | yes | yes (one car per family) | yes |
| Car tables and screen writers | 1 function | none | ~36 functions, 8 keys |
| Account-side functions | none | ~30 + 47 policy uses | ~20 |
| Car repository | none | none | none (optional label) |
| Roles per car | — | free | extra table |
| Work items `[estimate]` | 1 | 4-6 | 7-10 |
| Migration lines `[estimate]` | 80-150 | 600-900 | 1,500-2,500 |

## 6. Recommendation

1. **Do A now**, as its own work item (Medium, because of the wrong-car order): refuse a second car into a family, with the «the old car
   is gone» confirmation for a replaced head unit, and say «Una familia, un auto» on the screen card. It costs one migration and closes a
   safety problem that exists on `main` today (section 1).
2. **If several cars per account become a goal, choose B, not C.** B keeps the meaning the whole product already gives a family (the car,
   its people, its roles, its key routing, its notices), leaves every signed screen call and the car repository alone, and gives per-car
   roles for free. C is roughly twice B's size `[estimate]`, and most of its extra cost is in the functions that act on a car on the road.
3. **Measure demand before B**: the number of accounts with `max_cars > 1`, and families whose active screens report more than one request
   code, are both one query away (`installer_activation_accounts.max_cars`, `car_devices.act_car_hash`) `[inferred]`; they were not run.

## 7. Open questions for the lead

| # | Question | Recommended default |
|---|---|---|
| Q1 | A second car into a family: refuse, or confirm «el otro auto ya no está» (which unlinks the other car's screens)? | **Confirm**: it also covers a replaced head unit; refuse only when the person cancels |
| Q2 | Roles per car or per family? | **Per family** (with B that is per car anyway) |
| Q3 | Beta and data sharing: per car or per family? | **Per family** in C; nothing to decide in B |
| Q4 | B: can a person leave every family (no Vigo at all)? | **No**: leaving the last one gives a fresh family, as `remove_vehicle_member` does today (`0015_vehicle_identity.sql:113-160`) |
| Q5 | B: the installer activation for a second car: new family by default, or ask? | **Ask** «¿Es otro auto?» on the activation page when the account already has a car |
| Q6 | B: model and color per account (today) or per family? | **Per family**, the car's own report already is |
| Q7 | Priority of A | **Medium** (wrong-car order) |

## 8. What was not checked

- Live data: whether any family has screens that report two request codes, or any account has `max_cars > 1` `[unverified]`.
- Which migrations are applied on the live project.
- The car repository: only that the Edge Function passes the device id (2); nothing of the car's own code was read for this document.
- The function inventory of 3.4 comes from a script over the migration files (latest `create function` per name, its body searched for
  the family and screen names); a function redefined in a way the script missed could be absent from the list.
