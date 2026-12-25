# Licenses: an activation is a renewable license

**Status:** steps 1 to 3 of 6 built (2026-12-24: issue #267, migration `0145_licenses.sql`; issue #268, migration `0146_license_call.sql` and the
`license` action of `car-device`; 2026-12-25: issue #269, migration `0147_license_codes.sql`, `installer-activation` and its page), **not applied, not
deployed, and switched off** (two switches: «Installation codes» and «The renewal call»). The steps are issues #267 to #272. Decided by the project lead on 2026-12-24; the full design is in the private car repository (vigo-hack#2000). This repository is
public: this document holds the product rules and the server side only.

## The rules

- **One license is one car in use.** An account holds one or more; the license belongs to the account that is signed in when the code is asked for.
- A code lasts 30 days and is renewed while the car is linked and online. **Taking a license along frees it when the old car confirms, or when its
  last code has ended**, whichever comes first. This replaces the 30 days that a released car keeps counting (`selling-a-car.md` R2) at step 3.
- **Unlinking a car** leaves the license on the car, for the next account that links it (on the allow list or not), or takes it along. A license
  that is taken always goes back to its holder, whoever of the family pressed.
- **Another account links a car that nobody unlinked:** the holder is asked and has 7 days. «Sí, dejar la licencia»: it goes to the new account.
  «Sí, llevármela»: it is taken along. «No fui yo»: nothing moves, that account cannot ask again, and a moderator sees it. No answer and no call
  from the old screen in 7 days: the license leaves the car. The old screen calls: within the 7 days, the question ends; after them, it takes the
  license back unless another license is on the car by then. The answer, or its absence, never frees the license early for a different car.
- **An account taken off the allow list:** its licenses are suspended. A suspended license is frozen: not renewed, left, taken, claimed or used
  elsewhere. Lifting it lets it go on as if nothing had happened. «Desactivar ahora» is a separate action. Licenses that already belong to
  somebody else are not touched.
- **The holder deletes the account:** see the table below.

## The states

| State | Meaning | Holder | Car |
|---|---|---|---|
| `free` | In an account | yes | no |
| `in_use` | On a car; the only state that is renewed | yes | yes |
| `leaving` | Taken along; the car has not confirmed and its last code still runs | yes (none after the account was deleted) | the old one |
| `waiting` | Left on a car | none | yes |

| From | Event | To | Function |
|---|---|---|---|
| `free` | The holder activates a car, or links one that has no license | `in_use` | `license_activate`, `license_link` |
| `in_use` | Taken along | `leaving` | `license_unlink(…, 'take')` |
| `in_use` | Left on the car | `waiting` | `license_unlink(…, 'leave')` |
| `leaving` | The car confirms | `free` | `license_confirm` |
| `leaving` | The end day has passed | `free` | nobody: `license_state` |
| `leaving` | The holder links (or activates) the same car again | `in_use` | `license_link`, `license_activate` |
| `waiting` | Any account links the car | `in_use`, held by it | `license_link` |
| `in_use` | Another account's question: leave / take / 7 days without an answer | `in_use` held by the other account / `leaving` / `leaving` | `license_claim_answer`, `license_state` |
| `leaving` | The old screen calls after those 7 days, and no other license is on the car | `in_use` | `license_renew` |

- **Whether a license is free is computed when it is read** (`license_state`); there is no scheduled job. The last day of a code counts. A license
  activated by the installer that nobody linked before its code ended is free too; it stays on the car until the holder uses it elsewhere, so
  linking the car brings it back.
- `license_link` looks for, in order: a license waiting on the car; the one in use on it (same family, same account, or never linked: the holder
  does not change); the account's own that was leaving this car; a free one of the account.
- **Renewal:** `license_renew` writes the end day before the code is signed, and `license_signed` notes the code afterwards. A failed signature
  holds the license a little too long, never frees it early. The end never goes back; the same day gives the same end. Only the day is kept.

**The holder deletes the account** (0147: a trigger on the deletion of the account, in the same transaction, so a deletion that fails or is undone
moves nothing; `account_delete_prepare` no longer touches a license. It is the same however the account is deleted):

| License | Becomes |
|---|---|
| `in_use`, the car stays with a family | held by the family's administrator |
| `in_use`, the holder was alone (or no screen was linked yet) | `waiting` on the car |
| `leaving` | kept without a holder until the last code ends or the car confirms, then deleted; until then the car gets no other license |
| `free`, or suspended in any state | deleted |

## The server

- `licenses`: one row per license. **At most one `in_use` or `waiting` license per car** (a unique index). A `leaving` one keeps its car and may
  stand next to the license of the account that has the car now.
- `license_events`: append only; license, day, kind, who, car hash. Renewals and the conversion are not events.
- Row level security with no policy and no client grant. The state functions run as the service role only; the helpers, the conversion and the
  deletion step are granted to nobody. Every function has a fixed `search_path`.
- **Two calls at once:** every call that can put a license on a car locks the car (an advisory lock on its hash) and then the rows involved, in
  the order of their id. Each call is one transaction.
- Answers: `{ok: true, license, state, holder, tag, issue_day, expiry_day}` or `{ok: false, error, day?}`. They are for the Edge Functions: the
  holder of a license is never shown to another account.

## The renewal call (step 2, #268)

The car asks for its next code about once a day: the action `license` of `car-device`, signed by the screen's key like every device call
(`car-link-phase0.md`). All bytes are pinned in `supabase/functions/_shared/fixtures/licenseVectors.json`, **one file that the car's repository copies
unchanged**; `scripts/license-vectors.mjs` makes it, with throwaway keys.

### Request

```
{ "v":1, "action":"license", "device_id":"<uuid>", "ts":<ms>, "nonce":"<16 random bytes, base64>", "car":"<request code>",
  "have":"<code_ref>"|null, "state":"active"|"expired"|"deactivated"|"none", "ack":"<nonce of the stored notice>"|null, "choice":"take"|"leave"|null }
```

`have`, `ack` and `choice` may be absent (= null). Any other key is refused. `have` and `state` are checked for shape only: nothing is decided on them
and they are not stored.

### Answers

Every answer also has `server_time`.

| Answer | Meaning |
|---|---|
| `{"ok":true,"license":"active","code":…}` | Renewed: an ordinary install code (same version, flags, key and domain), 30 days from today |
| `{"ok":true,"license":"deactivated","notice":…}` | The license left this car: the signed notice below. The car stores it and confirms with `ack` |
| `{"ok":true,"license":"waiting"}` | A license was left on this car, for the next account that links it |
| `{"ok":true,"license":"none","reason":…}` | Nothing to renew: `no_license`, `suspended`, or `slot_leaving` with `day` (the first day the account's license is free) |
| `{"ok":false,"error":…}` | **Nothing learned:** the car changes nothing and tries again |

Errors: those of every device call, and two of this one: `not_ready` (503: switched off, or a choice before step 4) and `other_car` (409).
**A refusal is never signed and never blocks a car early**; only the notice does.

**The signed notice** is 95 bytes in base32, in groups of four like a code (152 characters):

```
payload = version 0x01 | key_id | reason | car_hash (10) | day (uint16) | nonce (16)      31 bytes, big endian
signed  = ASCII("vigo-activation-v1/deactivated") || 0x00 || payload                      ECDSA P-256, SHA-256, raw r||s
reason  = 1 taken along · 2 moved to another car · 3 withdrawn by a moderator
```

The nonce is the one of the request it answers. A verifier judges in this order: `format`, `version`, `key`, `tampered`, `other_car`, `nonce`. Reason 2
is pinned for a move by a moderator (#271); nothing gives it yet.

### Rules

- **Its own guard:** its own last time (strictly increasing, within 5 minutes) and its own 30 calls per hour per screen. The other actions' guard and
  `last_seen_at` do not move, and their answers do not change.
- **An unlinked screen may make this call, and only this one, until it has confirmed the notice** (`license_ack_day`). From then on it gets
  `revoked`, as everywhere else. A screen that a later screen of the same family replaced on that car gets no notice.
- **The car's code must agree with what the server knows of that screen.** Known = what it reported while linked (when pairing or in its orders
  poll), kept 30 days after it is unlinked. If it differs: `other_car`, and nothing changes; the next orders poll puts the known one right. If the
  screen never reported one, the code of the call counts for that call and is not stored: refusing would leave that car without a renewal, and the
  license functions still give nothing of another family.
- **Order of a renewal:** `license_renew` stores the end day; the code is signed with the days the database answered; `license_signed` notes it; only
  then is it given. A failure in between gives an error and no code.
- **Order of a notice:** signed, then noted (`license_notices`, one row per screen: license, its last event, nonce, confirmed), then given.
- **The confirmation** frees the license (`license_confirm`) only when its nonce is the one of the last notice given to that screen and the license has
  not changed since (its last event is the same). If it changed and still is not this car's, the car gets a new notice; if the holder linked the car
  again, nothing moves. An `ack` this server does not know is ignored. **Any answer but `deactivated` to a call with an `ack` means that nothing is
  left to confirm**, and so does `revoked`: the car may delete its key.
- **A suspended license** is not renewed (`suspended`). After «Desactivar ahora» the car gets the notice with reason 3; confirming it does not move
  the license, and no second notice follows until a moderator lifts it and withdraws it again.
- **What is kept:** the licenses, their events and the notices keep the day at most. The guard needs the time of the last call and the hour it counts
  in; both are wiped after an hour, by the next call of any other screen (there is no scheduled job).

### The switch

`license_settings.calls_on`, **off by default**. While it is off `car_license_call` answers `not_ready` before it reads anything and writes nothing, so
applying 0146 and deploying the function changes nothing for a car and `licenses_convert()` can still run. **It goes on by hand, only once step 4
(#270) is live, and after `codes_on`** (never before: a renewal uses a license, and the switch of the codes then refuses to convert). Setting it back to
false stops the renewals; codes already given stay valid until their end day.

### The line with step 4 (#270)

A `choice` is parsed, checked and carried to `car_license_call`, which refuses it with `not_ready` (the block «THE LINE WITH #270»): the car keeps it and
sends it again. Who may choose, `license_unlink` from the car or the website, `license_link` when a screen is linked, and the notices to people are #270.

## Installation codes (step 3, #269)

The installer's code (`installer-activation.md`) comes from a license of the account that is signed in. Same version, flags, key and domain: the
installer sees an ordinary code and nothing in it changes.

### The switch

`license_settings.codes_on`, **off by default**. Applying 0147 switches nothing: `max_cars`, the set of cars and the 30 days of 0111 go on deciding.
It is turned on by hand, in the project's SQL editor, with the lead's OK:

```sql
select public.license_codes_start();   -- returns how many licenses it made; null if it was already on
```

- One transaction runs `licenses_convert()` and turns `codes_on` on. If anything fails, nothing changed. No role of the API may run it.
- Codes being given at that moment are safe: both steps of the function hold the settings row, so each one is before or after the switch. One that
  began before and is written after it is refused for a car without a license, and asking again uses one.
- **It works once.** From then on `licenses_used()` is true and the licenses are never made again from the installer's tables.
- Back: `update public.license_settings set codes_on = false;` returns to the rules of before (the set of cars is kept up to date meanwhile). Codes
  already given stay valid. Turning it on again afterwards needs a migration that says what to do with what changed in between.
- `calls_on` is separate and stays off.

**When to turn it on: with steps 4 and 5 (#270, #271), not before.** Until step 4, linking or releasing a car does not move its license, so an owner who
sells a car would not get the license back; until step 5, an account that a moderator adds, or whose `max_cars` is raised, gets no license.

### How the site and the server fit in any order

The site is deployed on merge; the migration and the function wait for the lead's OK. The database is the only place that knows the mode:

| Site | Migration 0147 | Function | Result |
|---|---|---|---|
| new | no | old or new | Today's page and codes |
| new | yes, off | old or new | Today's page and codes |
| new | yes, on | new | Licenses |
| any | yes, on | old | Codes of 30 days from a license; a refusal is the general error |
| old (a cached page) | yes, on | new | The same codes with today's texts; a refusal of a license is the general error |

- **The page learns it from `my_installer_activation()`**: `licenses: true`, only when `codes_on` is on. Absent, or when the status cannot be read, the page
  is today's and never mentions a license or 30 days. With it, `max_cars`, `cars_used` and `cars` are the account's licenses, those not free, and the cars
  they are on (`frees_at` on one that is leaving).
- A result is worded from the function's own answer (`license: true`), so a switch in between shows nothing false.
- `installer_activation_begin` and `_record` keep their names, arguments and fields. `begin` adds `license`, `issue_day` and `expiry_day`; its
  `validity_days` is 30 for the function of before.

### The rules

- Order: allow list, revoked, daily limit, the request code, then the license (`license_activate`). The end day is written **before** the code is
  signed; `installer_activation_record` notes the code, and refuses one that ends after the license's end day.
- The same car again: the same license. If the signature fails the license stays on that car until its end day, and asking again gives the same one.
- The code carries the tag of the license, and the log of issued codes keeps it.

| Refusal (409) | Text |
|---|---|
| `no_license` | Tu cuenta no tiene una licencia libre para este auto. Si necesitás otra, escribinos. |
| `slot_leaving` | Tu cuenta no tiene una licencia libre para este auto. Se libera el {fecha}. *(«, o antes si el otro auto se conecta a internet.» only while `calls_on` is on and it is leaving another car)* |
| `waiting` | Este auto ya tiene una licencia esperando: no hace falta pedir un código. Conectá el auto a tu Vigo desde Mi Vigo, en el auto, y la licencia pasa a tu cuenta. |
| `held` | Este auto todavía usa la licencia de otra cuenta. Si esa cuenta es tuya o de tu familia, pedí el código con ella. Si te vendieron el auto, pedile a quien te lo vendió que deje la licencia en el auto. |
| `revoked` (403) | A suspended license: the text of a suspended access |

### The page

- **The account is named before a code is asked for:** «Vas a usar una licencia de {correo}.» · «La cuenta tiene que ser la del dueño del auto.» · «Usar otra
  cuenta». An account that is not on the list, is suspended or has no license reads «Entraste como {correo}.» instead: nothing is promised.
- **«Usar otra cuenta»** closes the session of that browser only (`signOutHere`), asks for the login and comes back to the page, with the request code that was
  pasted (kept in `sessionStorage`, read once).

### The last code

`license_settings.last_code_day` (days since 1970-01-01 UTC, null by default): a far end day for every code given from then on, from the installer's page and
from the car's renewal alike (`license_code_days()`). It never shortens the 30 days, and an end already given is never shortened. The limit of 60 days
of 0096 still holds for codes without a license; with one, the limit is the end day of the license.

```sql
update public.license_settings set last_code_day = date '2040-12-31' - date '1970-01-01';   -- null: 30 days again
```

## The conversion

`licenses_convert()` runs inside migration 0145, and again when installation codes switch to licenses.

| Exists | Becomes |
|---|---|
| An account of the allow list with `max_cars` = N | N licenses, or as many as it has counting cars if that is more. All suspended when the account is revoked |
| A counting car that is linked | `in_use` with that family (the account's own first), ending 30 days from that day |
| A counting car that is not linked | `in_use` with no family, ending 30 days from that day: it frees then if nobody links it |
| A car released less than 30 days ago | `leaving`, free on the day that was promised |
| One car in two accounts | The account whose family has the live screen, else the latest code. The other one gets a free license |
| A linked car that never had a code | Nothing; a moderator grants a license |

### Until the switch

**Today's rules decide, unchanged:** `max_cars`, the set of cars and the 30 days of 0111. `licenses` is a copy, and it is out of date as soon as a car
is activated or released, or a moderator changes an account. That is harmless, because nothing reads it, and it is why no trigger was added to
the tables that production writes. **`license_codes_start()` calls `licenses_convert()` again in the transaction that switches**, and the copy is then exact; the 30
days of the end days start that day.

- It makes again every license that has no event. What a deleted account left (the only events possible before the switch) stays, except for a car
  that an account of the list has now: there the list decides.
- It refuses to run once a license has been used, so it can never undo a real change. Therefore **no state function may be called on the
  production project before the switch**.
- Deleting an account of the list makes the copy again before its licenses are settled, so its present cars are settled.

## Files

`supabase/migrations/0147_license_codes.sql` · `supabase/functions/_shared/installerActivation.ts` · `src/lib/installerActivation.ts` ·
`src/pages/ActivateInstallerPage.tsx` · `src/context/AuthContext.tsx` · `scripts/db-checks/license_codes.mjs` · `src/licenseCodesMigration.test.ts`

`supabase/migrations/0146_license_call.sql` · `supabase/functions/_shared/carLicense.ts` (+ `carDevice.ts`, `car-device/index.ts`) ·
`supabase/functions/_shared/fixtures/licenseVectors.json` · `scripts/license-vectors.mjs` · `scripts/db-checks/car_license.mjs` ·
`src/carLicenseMigration.test.ts`

`supabase/migrations/0145_licenses.sql` · `scripts/db-checks/licenses.mjs` · `scripts/db-checks/licenses_concurrent.mjs` ·
`src/licensesMigration.test.ts` · `src/lib/database.types.ts` (by hand until `npm run gen:types`).

## Acceptance criteria

- Every transition of the tables above and no other; a refused call changes nothing.
- Never one license on two cars, nor two in use on one car, also with two calls at once.
- A suspended license cannot be left, taken, claimed or renewed, and returns as it was.
- Each row of the conversion and of the deletion.
- The functions of today answer the same with and without 0145. No client role reads or writes the tables.
- The renewal call: the byte layouts are pinned by the shared vectors; the end day is stored before the code is signed; repeated, late and too
  frequent calls change nothing; the answers of the other actions and «last seen» do not change; switched off, nothing is written.
- Installation codes: switched off, every answer is the one of before; each row of the table of orders; every refusal in words; the account named before
  a code is asked for, and nothing promised while the switch is off; a deletion that fails moves no license.

## Test plan

- `node scripts/db-checks/licenses.mjs` (PGlite, every migration): all of the above; the states against every call; time by moving the dates back.
  `EXTRA=<file>` adds a migration that is not merged yet: it passes with and without 0144 (several cars per family).
- `node scripts/db-checks/licenses_concurrent.mjs` (an empty local Postgres 17): the races, and no deadlock.
- `node scripts/db-checks/car_license.mjs` (PGlite, every migration, with the real handler and signed requests): the renewal call, switched off and
  on. `EXTRA` as above; `OLD=<a carDevice.ts of before>` compares the other actions with the handler of before.
- `node scripts/db-checks/license_codes.mjs` (PGlite, every migration, with the real handler): the codes before and after the switch, the switch itself,
  the far end day, a deletion that fails and one that does not. `EXTRA` as above; `OLD=<an installerActivation.ts of before>` also runs that function.
- `npm test`: the page with the switch on, off and unreadable, and «Usar otra cuenta» back to the same activation (`ActivateInstallerPage.test.tsx`).
- `npm test`: the vectors, the request, each answer and the texts of the other actions (`carLicense.test.ts`); the shape that keeps the tables private
  and the switch off (`src/licensesMigration.test.ts`, `src/carLicenseMigration.test.ts`).

## Open points

- **A car whose license is held by another account** (its holder is being asked) gets `none` / `no_license`: the design names no reason of its own for
  it, and step 4 (#270) needs one for its text on the car.
- **Nothing calls `license_link` yet.** A renewal ties a license the installer activated, but does not use a free license of the account nor one that
  waits on the car: that belongs to linking the screen (#270).
- **Leaving a license on the car after it was taken along** (`leaving` to `waiting`, the button of «Tu auto se desconectó») is not in the design's
  table of transitions, so no function does it. Step 4 (#270) needs the lead's word.
- **A holder who is not on the allow list** (it linked a car with a waiting license) gets `not_allowed` when it asks for an installation code for that same
  car, because the list is asked first. It cannot happen before step 4.
- **An account deleted in the same second it asks for a code:** the two may block each other; the database then refuses one, which does nothing and can
  be tried again.
