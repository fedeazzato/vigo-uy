# The joke list as a static file

**Status:** built 2026-12-30 (#285), not deployed.

## Context

The car app tells a joke when asked. It brings its own list and works without internet. A copy of the list on this site lets the project add,
fix or remove a joke without a new release of the app (project lead, 2026-12-30).

## Requirements

- R1. `public/data/jokes.json`, served at `<site>/data/jokes.json`. A static file: no migration, no Edge Function, no account, nothing
  collected about who reads it.
- R2. Format 1:

  ```json
  {"format": 1, "updated": "2026-12-30", "jokes": [
  {"id": 1, "setup": "¿Qué hace una abeja en el gimnasio?", "punchline": "¡Zumba!"}
  ]}
  ```

  | Field | Rule |
  |---|---|
  | `updated` | `YYYY-MM-DD`, the day of the last change. A list older than the app's own is not used |
  | `id` | Whole number, 1 to 99999, unique, **never used again** for another joke: a removed joke leaves a gap |
  | `setup`, `punchline` | Up to 300 characters each, 45 words together; letters, digits, spaces and `. , ; : ¿ ? ¡ ! « » — -` only |

  20 to 1000 jokes, under 64 KB. The app takes the file whole or not at all, so one bad joke stops the update; the test guards that.
- R3. The app reads it at most once a week, over HTTPS, with no identifier.
- R4. The page shows nowhere on the site and is not part of the offline cache.

## Changing the list

Only traditional jokes that are told in many places, in short neutral words, that work when read aloud and are fit for children: nothing
about a people, a religion, a body, illness, death, alcohol, politics, real people or brands. No jokes written by an AI, none by a known
author. Change `updated` too.

## Files

`public/data/jokes.json`, `src/lib/jokesList.test.ts`.

## Acceptance criteria

- [ ] `GET <site>/data/jokes.json` answers 200 with the list, after a deploy.
- [x] The test fails for a broken file.

## Test plan

`src/lib/jokesList.test.ts` reads the file and checks R2, no joke twice and the size.
