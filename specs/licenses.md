# Licenses: an activation is a renewable license

**Status:** the six steps are built (2026-12-24: issue #267, migration `0145_licenses.sql`; issue #268, migration `0146_license_call.sql` and the
`license` action of `car-device`; 2026-12-25: issue #269, migration `0147_license_codes.sql`, `installer-activation` and its page; issue #270, migration `0148_license_link.sql`,
«Linking and unlinking a car»; issue #271, migration `0149_license_moderation.sql`, «The owner's view» and «Moderation»; issue #272, migration
`0150_car_pin_confirm.sql`, which has a spec of its own: `car-pin-confirm.md`), **applied, deployed and
the installation codes switched on on 2026-12-25** (`codes_on`); the renewal call is on since 2026-12-28 (`calls_on`). The steps are issues #267 to #272. Decided by the project lead on 2026-12-24; the full design is in the private car repository (vigo-hack#2000). This repository is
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
- **An account taken off the allow list:** its licenses are suspended. A suspended license is frozen: not renewed, left, claimed or used
  elsewhere; unlinking its car takes it off that car, still suspended. Lifting it lets it go on as if nothing had happened. «Desactivar ahora» is a separate action. Licenses that already belong to
  somebody else are not touched. Back on the list, those licenses return; one that a moderator suspended on its own stays suspended.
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
| `free`, `leaving` | The holder leaves it on the car it was taken from (not while it is on another car, nor when that car has another license) | `waiting` | `license_leave_taken` |
| `in_use` | Taken along | `leaving` | `license_unlink(…, 'take')` |
| `in_use` | Left on the car | `waiting` | `license_unlink(…, 'leave')` |
| `in_use`, suspended | The car is unlinked, whatever was chosen | `leaving`, still suspended | `license_unlink` |
| `leaving` | The car confirms | `free` | `license_confirm` |
| `leaving` | The end day has passed | `free` | nobody: `license_state` |
| `leaving` | The holder links (or activates) the same car again | `in_use` | `license_link`, `license_activate` |
| `waiting` | Any account links the car, or asks for its installation code | `in_use`, held by it | `license_link`, `license_activate` |
| `in_use` | Another account's question: leave / take / 7 days without an answer | `in_use` held by the other account / `leaving` / `leaving` | `license_claim_answer`, `license_state` |
| `leaving` | The old screen calls after those 7 days, and no other license is on the car | `in_use` | `license_renew` |
| none | A moderator grants a license, or adds an account to the list | `free`, or `in_use` on the linked car it was granted for | `admin_license_grant`, `admin_installer_activation_add` |
| `in_use`; `leaving` after a question nobody answered | A moderator gives it back to its holder | `leaving` | `admin_license_return` |
| `in_use`; `leaving` after a question nobody answered | A moderator gives it to the other account that has the car linked | `in_use` held by it, not suspended | `admin_license_give` |
| `free`, `in_use`, `leaving`, received with a car and not on another one since | A moderator moves it back | `waiting` on that car, not suspended | `admin_license_move_back` |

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
| `{"ok":true,"license":"none","reason":…}` | Nothing to renew: `no_license`, `suspended`, `held` (another account's license is on the car, #270), or `slot_leaving` with `day` (the first day the account's license is free) |
| `{"ok":false,"error":…}` | **Nothing learned:** the car changes nothing and tries again |

Errors: those of every device call, and two of this one: `not_ready` (503: switched off) and `other_car` (409).
**A refusal is never signed and never blocks a car early**; only the notice does.

**The signed notice** is 95 bytes in base32, in groups of four like a code (152 characters):

```
payload = version 0x01 | key_id | reason | car_hash (10) | day (uint16) | nonce (16)      31 bytes, big endian
signed  = ASCII("vigo-activation-v1/deactivated") || 0x00 || payload                      ECDSA P-256, SHA-256, raw r||s
reason  = 1 taken along · 2 moved to another car · 3 withdrawn by a moderator
```

The nonce is the one of the request it answers. A verifier judges in this order: `format`, `version`, `key`, `tampered`, `other_car`, `nonce`. Reason 2
is pinned and nothing gives it: a moderator who gives a license to another account leaves it on the same car, and a license reaches another car only by
leaving its own first (reason 1).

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

### The choice (step 4, #270)

A `choice` on this call **unlinks the screen** and moves the license, in one transaction: no separate `unpair` is needed. The answer is that of an
unlinked screen: the signed notice after `take`, `waiting` after `leave`. The same choice sent again, or a different one on a screen that is already
unlinked, changes nothing: the first one stays. With `calls_on` off it is still `not_ready`, and the car keeps it.

## Linking and unlinking a car (step 4, #270)

Migration 0148. All of it asks for `codes_on` first; until then nothing below happens and every answer is the one of before.

### Linking

- Two triggers on `car_devices` call `license_link`: when a screen is added, and when it reports its car's code for the first time or anew. So every
  path that links is covered, and the pairing functions are not replaced.
- **A link never fails because of a license.** `car_devices.license_link` says what is pending: null (settled), `due` (not tried), `refused` (there was
  none to use). Those are tried again at the car's renewal calls; what was taken along is never put back by a call.
- A screen that was linked before the switch and whose car never had a license gets one at its next call, if its account has a free one.

### Unlinking

| How | The license |
|---|---|
| From the car, with a choice (the renewal call) | As chosen |
| «Liberar el auto», with a choice (`release_my_car_with_license`) | As chosen |
| Anything else: an installed car that knows nothing of licenses, `unpair`, «Desconectar» on the site, an old copy of the site, the last person of a family leaves | **Taken along**: back to its holder |

- **The holder is told** when somebody else did it (or the car did, and nobody knows who): `license_returned` «La licencia volvió a tu cuenta», or
  `license_left` «Tu licencia quedó en el auto». When the family already gets «Tu auto se desconectó», that notice's page tells the holder, and
  there is no second notice.
- **It may then be left on the car** (`leave_license_on_car`), while it is not on another car and that car has no other license, for as long as the
  car is the last one it was on.
- A screen that only takes the place of an older one of the same car and family unlinks nothing.
- Who: whoever may release the car today (`can_control_car`). From the car, whoever is in it (the PIN is the car's own rule; how a first or forgotten one is confirmed: `car-pin-confirm.md`).

### Another account links a car that nobody unlinked

- The holder gets `license_claim` «Otra cuenta se conectó a tu auto», once for each question, and its page `#/mi-vigo/licencia?l=<license>` asks
  «Otra cuenta se conectó a tu auto. ¿Lo vendiste?» with «Sí, dejar la licencia», «Sí, llevármela», «No fui yo» and the last day to answer. It never
  says which account.
- The rules are those of «The rules» above. Meanwhile the new account's car gets `none` / `held`.
- If the account that was waiting unlinks, the question ends. If it links again it is asked again, except after «No fui yo».

### What the site reads

| Function (signed-in only) | Answer |
|---|---|
| `my_car_license()` | `{licenses:false}`, or `{licenses:true, state, mine?}`: `on_car`, `suspended`, `taken`, `elsewhere`, `none` |
| `my_license_notice(p_license, p_device)` | `{licenses:false}`, or `{licenses:true, state, license?, until?}`: `claim`, `returned`, `elsewhere`, `in_use`, `left`, `none` |
| `answer_license_claim(p_license, p_answer)` | `{ok:true}`, or `bad_request`, `no_claim` |
| `leave_license_on_car(p_license)` | `{ok:true}`, or `none`, `suspended`, `in_use`, `car_taken` |
| `release_my_car_with_license(p_delete_data, p_license)` | `release_my_car`'s answer, plus `license`: `left`, `taken`, `none`, `in_use`, `car_taken`, `suspended` |

**No page mentions a license unless the answer says `licenses: true`**: a missing function, an error or an unexpected answer count as «no licenses»
(`src/lib/carLicense.ts`), and «Liberar el auto» then calls `release_my_car` as before. The site may be deployed before the migration.

| Where | Text |
|---|---|
| «Antes de liberarlo» | ¿Qué hacemos con la licencia? · «Me llevo la licencia»: Vuelve a tu cuenta para usarla en otro auto. En este auto, las mejoras de Vigo dejan de funcionar la próxima vez que se prenda. Lo de fábrica sigue igual. · «La dejo en el auto»: Las mejoras de Vigo siguen por un tiempo en este auto. Para que no se detengan, la próxima cuenta tiene que conectarse. La licencia deja de ser tuya. |
| The same, when somebody else of the family holds it | «La licencia vuelve a su dueño» instead of «Me llevo la licencia» |
| «Tu auto se desconectó», and the license's page | La licencia volvió a tu cuenta. · «Dejarla en el auto»: ¿Dejar la licencia en el auto? Para que las mejoras de Vigo funcionen en este auto, la próxima cuenta tiene que conectarse. La licencia deja de ser tuya. |
| It is on another car by now | Esta licencia ya está en otro auto. |

The «Instalador» line of «Antes de liberarlo» (the 30 days of 0111) is not shown once licenses are in use.

## The owner's view (step 5, #271)

Migration 0149. «Tus licencias» in Mi Vigo › Cuenta (`LicensesCard`), one line for each license the account holds, from `my_licenses()` (signed-in only, no
parameter: the person is the session's). The card is absent while licenses are not in use, when they cannot be read, and for an account that has none.

| License | Text |
|---|---|
| Free | Libre |
| On a car of the person's family | En uso en tu Vigo |
| On a car nobody has linked yet | En uso en un auto que todavía no conectaste |
| On a car of a family the person is not in | En uso en un auto que no es de tu familia |
| Being taken along | Se libera el {fecha} (the first day it can be used elsewhere) |
| Suspended | The same, with «Suspendida», and what that means |

It never says anything about another account: not who has the car, nor that somebody asked for it (that is the notice of «Another account links a car»).

**«Borrar mi cuenta»** adds what happens to the licenses, from `my_licenses_on_delete()` (counts only, by the rules of the table above): those that go are lines of
«Se borra para siempre»; for those on a car it says whether the car goes on, and with whom. Nothing is added while licenses are not in use.

**Wording:** the car itself is called Vigo, so no text says «usar Vigo» or that «Vigo» stops working. It is «las mejoras de Vigo», and «Lo de fábrica
sigue igual.»

## Moderation (step 5, #271)

Moderación › Instalador, card «Licencias» (`LicensesAdmin`), shown only while licenses are in use. `admin_license_list()` gives it whole: accounts by e-mail and name, cars
by the start of their hash, days, and each license's last ten events. That is what this page already showed; nothing says where a car is or what it does.

### What it lists

- **«Autos conectados sin licencia»**: the cars that a screen of a family reports and no license covers, with how many are linked, how many have one, and how
  many screens have not said yet which car they are in. **This is what to look at right after the switch.**
- **«Licencias para revisar»**, with why:

| Reason | When |
|---|---|
| `claim` | Another account linked the car and the holder has not answered yet |
| `unanswered` | The 7 days passed without an answer; the license is leaving the car |
| `refused` | «No fui yo». It stays listed while that answer stands |
| `conflict` | The old screen came back after the 7 days, with another license on the car |
| `other_account` | Another account has the car linked and nobody was asked (a suspended holder, for instance) |
| `holder_left` | The holder is not in the family that has the car |
| `not_reported` | No screen of the family says it is in that car |
| `not_renewed` | The car has not renewed for 3 days since it was linked, or its last code has ended (only with `calls_on`) |
| `many_moves` | It changed cars more than 4 times in 30 days. It blocks nothing |

- **«Todas las licencias»**, with a search by account or car.

### What a moderator can do

Every action checks the moderator, then the switch; locks the car and the license; asks first on the page, saying what it causes in the car; and is one or more
rows of `license_events` with the moderator's account. An action on a license that changed since the page was read is refused in words.

| Button | Function | What it does |
|---|---|---|
| «Dar una licencia», «Darle una licencia» | `admin_license_grant(p_user, p_car)` | One more license for an account of the list (its `max_cars` goes up with it). For a car that is linked, it goes on that car at once, and a free one of the account is used first |
| «Suspender» / «Levantar la suspensión» | `admin_license_suspend(p_license, p_on)` | Freezes one license: its car goes on until its last code ends. One whose account is suspended returns only with the account |
| «Desactivar ahora» | `admin_license_deactivate` | Separate from suspending, and only for a suspended license on a linked car: the car gets the signed notice (reason 3) at its next call, and it takes effect the next time the car starts, never while driving. With `calls_on` off, the page says that it arrives later |
| «Devolver a su cuenta» | `admin_license_return` | Takes the license off its car, back to its holder. Suspended, it stays suspended |
| «Dejarla a la otra cuenta» | `admin_license_give(p_license, p_account)` | To the account that has the car linked, also when the holder is suspended, never answers or said «No fui yo». The car goes on |
| «Volver a dejarla en el auto» | `admin_license_move_back` | A license that was received with a car goes back to waiting on it. Who left it is not kept, so it cannot go back to that account |

- The holder is told when a license leaves them, with the notices of «Unlinking»; not when it is suspended.
- Giving a suspended license, or moving it back, lifts the suspension: it was the old holder's. Both are written down.

### The allow list

| Action | Its licenses |
|---|---|
| Added | It gets as many as its `max_cars` (1 by default), less those it holds already |
| Suspended (= taken off the list) | All those it holds are suspended |
| Restored | Those that were suspended with it return |
| `max_cars` raised / lowered | The difference is added / nothing is taken away |

The page then shows how many licenses an account holds in place of «Máximo de autos», «Días de validez» and «Quitar» (a car), which no longer decide anything.
With `codes_on` off the three functions and the page do what they did before.

## Going live

Everything is merged and deployed switched off. Each step needs the lead's OK; stop at the first one that does not look as described.

0. **Before anything: the counts and the rehearsal.** Run `scripts/db-checks/licenses_before_switch.sql` in the project's SQL editor (Supabase dashboard > SQL
   Editor, paste the whole file, Run). It is one `select` that only counts, and it works on the database before 0145. `node
   scripts/db-checks/licenses_rehearsal.mjs` does the steps below on invented data and shows what each case ends as. *Look at:* the lines marked «yes»;
   above all 32 to 38 (linked cars that will have no license, and what each kind needs), 22 (linked cars of a suspended account: their license is
   suspended, and only «Todas las licencias» shows it), 21 and 42 (a license whose holder is not in the car's family, a car linked by two families)
   and 40 (screens that have not said which car they are in). Run it again right before step 3.
1. **The migrations:** `npx supabase db push` (0145 to 0150, those not applied yet), then `npm run gen:types`. *Look at:* `select codes_on, calls_on from
   public.license_settings;` gives false, false. The site mentions no license anywhere; a moderator sees Instalador as before.
2. **The Edge Functions:** `npx supabase functions deploy car-device --no-verify-jwt` and `npx supabase functions deploy
   installer-activation` (this one keeps the check of the session). `car-device` brings the renewal and the confirmation of a PIN (`car-pin-confirm.md`); the
   second one works from here on and waits for no switch. *Look at:* a linked car still
   shows as connected in Mi Vigo, and «Activar el instalador» gives a code as before.
3. **The switch**, once, in the SQL editor: `select public.license_codes_start();`. It returns how many licenses it made: the number of line 11 of step 0. *Look at*, as a moderator,
   Moderación › Instalador › «Licencias»:
   - «Autos conectados sin licencia (0)», and «N autos conectados, N con licencia» with the same number twice. For each car listed: «Darle una licencia», or, when
     its account is not on the list, add it in «Cuentas»; then «Darle una licencia» if the car is still listed.
   - The screens that have not reported their car: they are not in those numbers (line 40 of step 0). Look again when they have been online: one that was never
     activated is listed only then.
   - «Licencias para revisar»: settle what is there. «Tus licencias» appears in Cuenta.
4. **The renewals**, only when 3 is clean and the car side (vigo-hack#2000) is ready: `update public.license_settings set calls_on = true;`. *Look at*, after 3 days: no
   «El auto no renovó esta licencia» in «Licencias para revisar», except for cars that were not online or do not have the version that renews.

**Back:** `update public.license_settings set calls_on = false;` stops the renewals; `set codes_on = false` returns to the rules of before (see «The switch»: turning it on again needs
a migration). Codes already given stay valid until their end day.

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
- `calls_on` is separate (on since 2026-12-28).

**When to turn it on: with steps 4 and 5 (#270, #271) live, not before.** Without step 4, linking or releasing a car does not move its license, so an owner who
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

- Order: allow list, revoked, daily limit, the request code, then the license (`license_activate`). An account that is not on the list passes
  only for a car whose license waits for the next account or is its own in use (0148), with a daily limit of 10; an account taken off the list
  stays refused. The end day is written **before** the code is
  signed; `installer_activation_record` notes the code, and refuses one that ends after the license's end day.
- The same car again: the same license. If the signature fails the license stays on that car until its end day, and asking again gives the same one.
- The code carries the tag of the license, and the log of issued codes keeps it.

| Refusal (409) | Text |
|---|---|
| `no_license` | Tu cuenta no tiene una licencia libre para este auto. Si necesitás otra, escribinos. |
| `slot_leaving` | Tu cuenta no tiene una licencia libre para este auto. Se libera el {fecha}. *(«, o antes si el otro auto se conecta a internet.» only while `calls_on` is on and it is leaving another car)* |
| `waiting` (before 0148 only: with it, the code is given and the license becomes that account's) | Este auto ya tiene una licencia esperando: no hace falta pedir un código. Conectá el auto a tu Vigo desde Mi Vigo, en el auto, y la licencia pasa a tu cuenta. |
| `held` | Este auto todavía usa la licencia de otra cuenta. Si esa cuenta es tuya o de tu familia, pedí el código con ella. Si te vendieron el auto, pedile a quien te lo vendió que deje la licencia en el auto. |
| `revoked` (403) | A suspended license: the text of a suspended access |

### The page

- **The account is named before a code is asked for:** «Vas a usar una licencia de {correo}.» · «La cuenta tiene que ser la del dueño del auto.» · «Usar otra
  cuenta». An account that is not on the list, is suspended or has no license reads «Entraste como {correo}.» instead: nothing is promised.
  One that is not on the list also reads «Tu cuenta no está habilitada para pedir licencias nuevas. Si el auto ya tiene una licencia, podés pedir
  el código igual.» and may ask.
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
| A car that was released and is linked now, without a new code | Nothing: the license is leaving to the account that released it, or already free. A moderator grants one |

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

`scripts/db-checks/licenses_before_switch.sql` · `scripts/db-checks/licenses_rehearsal.mjs` (the files of #272 are in `car-pin-confirm.md`)

`supabase/migrations/0149_license_moderation.sql` · `src/lib/myLicenses.ts` · `src/components/LicensesCard.tsx` · `src/pages/CuentaPage.tsx` ·
`src/components/AccountDeletionCard.tsx` · `src/lib/licenseAdmin.ts` · `src/components/LicensesAdmin.tsx`, `InstallerActivationAdmin.tsx` ·
`scripts/db-checks/license_moderation.mjs` · `src/licenseModerationMigration.test.ts`

`supabase/migrations/0148_license_link.sql` · `src/lib/carLicense.ts` · `src/pages/CarLicensePage.tsx` · `src/components/LicenseReturned.tsx` ·
`src/pages/SellCarReviewPage.tsx`, `SellCarDonePage.tsx`, `CarDisconnectedPage.tsx` · `src/components/CarDevicesCard.tsx` ·
`src/lib/notifications.ts` · `scripts/db-checks/license_link.mjs` · `src/pages/CarLicense.test.tsx` · `src/licenseLinkMigration.test.ts`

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
- A suspended license cannot be left, claimed or renewed, and returns as it was; unlinking its car frees the car of it.
- Linking and unlinking: every path that links or unlinks a screen; a license never keeps either from happening; each notice once; switched off,
  the same answers, rows and notices as before, and no page mentions a license.
- Each row of the conversion and of the deletion.
- Moderation: each action in each state, refused to anybody who is not a moderator and while switched off, written down with who did it; each reason to look at a
  license; the allow list gives, suspends and returns licenses. The owner reads only their own.
- The functions of today answer the same with and without 0145. No client role reads or writes the tables.
- The renewal call: the byte layouts are pinned by the shared vectors; the end day is stored before the code is signed; repeated, late and too
  frequent calls change nothing; the answers of the other actions and «last seen» do not change; switched off, nothing is written.
- Installation codes: switched off, every answer is the one of before; each row of the table of orders; every refusal in words; the account named before
  a code is asked for, and nothing promised while the switch is off; a deletion that fails moves no license.

## Test plan

- `node scripts/db-checks/licenses_rehearsal.mjs` (PGlite): «Going live» from a database before 0145, one car or account for each case of the conversion, with
  the counts of `licenses_before_switch.sql` compared with what the switch did. It lists every car in use that ends without a license. `EXTRA` as below.
- `node scripts/db-checks/licenses.mjs` (PGlite, every migration): all of the above; the states against every call; time by moving the dates back.
  `EXTRA=<file>` adds a migration that is not merged yet: it passes with and without 0151 (several cars per family).
- `node scripts/db-checks/licenses_concurrent.mjs` (an empty local Postgres 17): the races, and no deadlock.
- `node scripts/db-checks/car_license.mjs` (PGlite, every migration, with the real handler and signed requests): the renewal call, switched off and
  on. `EXTRA` as above; `OLD=<a carDevice.ts of before>` compares the other actions with the handler of before.
- `node scripts/db-checks/license_codes.mjs` (PGlite, every migration, with the real handler): the codes before and after the switch, the switch itself,
  the far end day, a deletion that fails and one that does not. `EXTRA` as above; `OLD=<an installerActivation.ts of before>` also runs that function.
- `node scripts/db-checks/license_link.mjs` (PGlite, every migration, with the real handler): linking, unlinking with and without a choice, the
  question and its answers, the installation code of a car with a license, both switch positions. `EXTRA` and `OLD=<a carDevice.ts of before>` as above.
- `node scripts/db-checks/license_moderation.mjs` (PGlite, every migration): the owner's view, every action in every state, the reasons, the allow list, both switch
  positions. `EXTRA` as above. The races of two moderators, and of a moderator and a car, are in `licenses_concurrent.mjs`.
- `npm test`: «Tus licencias», the card «Licencias» with every question, and the allow list with licenses, switched off and without the migration (`LicensesCard.test.tsx`,
  `LicensesAdmin.test.tsx`, `AccountDeletionCard.test.tsx`); the shape of 0149 (`src/licenseModerationMigration.test.ts`).
- `npm test`: the license's page, «Liberar el auto», the page of a disconnected screen, and all of them switched off or without the migration
  (`CarLicense.test.tsx`); the shape of 0148 (`src/licenseLinkMigration.test.ts`).
- `npm test`: the page with the switch on, off and unreadable, and «Usar otra cuenta» back to the same activation (`ActivateInstallerPage.test.tsx`).
- `npm test`: the vectors, the request, each answer and the texts of the other actions (`carLicense.test.ts`); the shape that keeps the tables private
  and the switch off (`src/licensesMigration.test.ts`, `src/carLicenseMigration.test.ts`).

## Open points

- **The holder leaves a family whose car keeps the license:** the license stays on that car and the holder cannot take it back alone; a moderator can
  («Devolver a su cuenta»).
- **A car that was never unlinked and whose holder is suspended** gives its buyer nothing (`held`) until a moderator acts («Dejarla a la otra cuenta»).
- **Two cars in one family** read the same in «Tus licencias» («tu Vigo»): a car has no name of its own yet. How the car record (0151) and
  the licenses fit, and why they share the code and not a key: `several-cars-per-family.md` §3.6.
- **An account deleted in the same second it asks for a code:** the two may block each other; the database then refuses one, which does nothing and can
  be tried again.
