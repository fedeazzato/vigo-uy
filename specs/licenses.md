# Licenses: an activation is a renewable license

**Status:** step 1 of 6 built 2026-12-24 (issue #267, migration `0145_licenses.sql`), **not applied**. Nothing uses it yet: the steps are issues
#267 to #272. Decided by the project lead on 2026-12-24; the full design is in the private car repository (vigo-hack#2000). This repository is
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

**The holder deletes the account** (`account_delete_prepare`):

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

## The conversion

`licenses_convert()` runs inside the migration.

| Exists | Becomes |
|---|---|
| An account of the allow list with `max_cars` = N | N licenses, or as many as it has counting cars if that is more. All suspended when the account is revoked |
| A counting car that is linked | `in_use` with that family (the account's own first), ending 30 days from that day |
| A counting car that is not linked | `in_use` with no family, ending 30 days from that day: it frees then if nobody links it |
| A car released less than 30 days ago | `leaving`, free on the day that was promised |
| One car in two accounts | The account whose family has the live screen, else the latest code. The other one gets a free license |
| A linked car that never had a code | Nothing; a moderator grants a license |

### Until step 3 (#269) switches

**Today's rules decide, unchanged:** `max_cars`, the set of cars and the 30 days of 0111. `licenses` is a copy, and it is out of date as soon as a car
is activated or released, or a moderator changes an account. That is harmless, because nothing reads it, and it is why no trigger was added to
the tables that production writes. **#269 calls `licenses_convert()` again in the transaction that switches**, and the copy is then exact; the 30
days of the end days start that day.

- It makes again every license that has no event. What a deleted account left (the only events possible before the switch) stays, except for a car
  that an account of the list has now: there the list decides.
- It refuses to run once a license has been used, so it can never undo a real change. Therefore **no state function may be called on the
  production project before the switch**.
- `account_delete_prepare` makes the copy again before it settles the licenses of an account of the list, so it settles its present cars.

## Files

`supabase/migrations/0145_licenses.sql` · `scripts/db-checks/licenses.mjs` · `scripts/db-checks/licenses_concurrent.mjs` ·
`src/licensesMigration.test.ts` · `src/lib/database.types.ts` (by hand until `npm run gen:types`).

## Acceptance criteria

- Every transition of the tables above and no other; a refused call changes nothing.
- Never one license on two cars, nor two in use on one car, also with two calls at once.
- A suspended license cannot be left, taken, claimed or renewed, and returns as it was.
- Each row of the conversion and of the deletion.
- The functions of today answer the same with and without 0145. No client role reads or writes the tables.

## Test plan

- `node scripts/db-checks/licenses.mjs` (PGlite, every migration): all of the above; the states against every call; time by moving the dates back.
  `EXTRA=<file>` adds a migration that is not merged yet: it passes with and without 0144 (several cars per family).
- `node scripts/db-checks/licenses_concurrent.mjs` (an empty local Postgres 17): the races, and no deadlock.
- `npm test`: the shape that keeps the tables private (`src/licensesMigration.test.ts`).

## Open points

- **Leaving a license on the car after it was taken along** (`leaving` to `waiting`, the button of «Tu auto se desconectó») is not in the design's
  table of transitions, so no function does it. Step 4 (#270) needs the lead's word.
- **The account is not deleted after all** (the Auth API failed after `account_delete_prepare`): from the switch on, its licenses have moved and stay
  moved. #269 or #271 decides whether to settle them in a later step instead.
