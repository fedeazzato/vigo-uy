# Site UX audit harness

Renders every route of the site in a real browser against a **mock backend with fictional data**, at four widths and in light and dark, and measures what a person would trip over: horizontal overflow, headings and landmarks, touch targets, accessible names, text contrast, tiny text, hover feedback and the keyboard path. It is the harness of `specs/site-ux-audit.md` (§0), kept so the next audit, and the verification of its work items (SW-1 hover underline, SW-5 and SW-6 targets, SW-13 keyboard), starts from one command.

It is a tool, not part of the site: it adds nothing to the site's `package.json`, build or deploy. **Nothing real goes in here** (the data is made up; the rules are in "Data").

## Run it

Windows blocks the site's build tool natively (Application Control on rolldown), so run it **in WSL** (or any Linux with Node 20+, `rsync` and `curl`):

```bash
# from the repository (or a worktree: the audit measures the tree it is run from)
bash scripts/audit/run.sh            # build, serve, scan everything, print the summary, stop the server
```

From Windows: `wsl.exe -- bash -c 'cd /mnt/c/<path to the checkout> && bash scripts/audit/run.sh'`. A full run is 600-700 renders and takes **3-10 minutes** (it depends on the machine; `-j N` sets how many scans run at once, default 4). The first run also installs Chromium and the dependencies of the site into `~/vigo-audit` (override with `AUDIT_WORK`).

Steps, each also a command (`bash scripts/audit/run.sh <step>`):

| Step | What it does |
|---|---|
| `build` | Copies the tree to `~/vigo-audit/src` (never `.env*`, `.git`, `node_modules`), `npm ci`, `vite build` with `VITE_SUPABASE_URL` pointing at the mock and the public flags `VITE_CAR_REMOTE=1 VITE_CAR_LOCATION=1 VITE_VAULT_INBOX=1`; picks two free ports |
| `up` | Starts `server.mjs` (the built site under `/vigo-uy/` plus the mock Supabase) in the background |
| `scan [--pass name] [-j N]` | Runs the passes of `matrix.json`, then the keyboard path; writes `~/vigo-audit/out/` |
| `report [--strict]` | Prints and saves `out/summary.txt`; `--strict` exits 1 on a hard failure |
| `down` | Stops the server (by pid file: it never kills other servers on the machine) |
| `routes` | Checks that `routes.json` lists every route of `src/App.tsx` |

Rerun only what you changed: after a code change `build` + `up` + `scan --pass main` + `report`; after a change of the harness `up` + `scan`. Always run `down` when you stop (or let `all` do it).

## What it checks

| Check | Where | Hard failure (`--strict`) |
|---|---|---|
| Horizontal overflow (`scrollWidth > innerWidth`) and the elements that cause it | every render | yes |
| `<main>` landmark, exactly one `h1`, no skipped heading level | every render | yes |
| Interactive elements under 44 x 44 px (inline links in running text excluded), grouped by class | every render | no, ranked list |
| Interactive elements and images without an accessible name / `alt` | every render | no |
| Text contrast under 4.5:1 (3:1 for large text) over flat fills only | every render | no |
| Text under 12 px, line length, emoji left in the page text | every render | no |
| Console errors (not in the `err` scenario, where they are the point) | every render | no |
| Hover: one control per class is hovered; **controls that look like buttons must not get a text underline** (SW-1 target: zero) | `deep` pass, 1280 and 1920 | no |
| Keyboard: Tab stops before the first control in `<main>`, backward jumps in the visual order, stops without a focus outline, positive `tabindex` | `focus.mjs`, 1280 signed in | no |
| Tables and RPCs the site read that the mock has no fixture for (it answers an empty list: the page shows its empty state) | `out/seen.json` | no |

The numbers of `specs/site-ux-audit.md` come from this output. A render error (a route that did not load) is also a hard failure.

### Matrix

`matrix.json` lists the passes (each is a scenario, a set of routes, widths, themes and what to record):

| Pass | Scenario | Routes | Widths x themes |
|---|---|---|---|
| `main` | `in`: signed in, a car connected and online, trips, services, stations | public, redirects, signed-in, 404 | 390 / 768 / 1280 / 1920 x light / dark, with screenshots |
| `deep` | `in` | same | 1280 / 1920 x dark, hover scan |
| `mod` | `mod`: the same user with the moderator flag | `/moderacion` | 390 / 1280 |
| `signed-out` | `out`: no session | public and signed-in routes (the sign-in wall) | 390 / 1280 |
| `new-account` | `new`: placeholder name, no car details, no data | the Mi Vigo routes (`tag:hub`) | 390 / 1280 dark |
| `errors` | `err`: every REST call answers 500 | a sample (`tag:err`) | 390 / 1280 dark |

Below 700 px the browser emulates a touch phone (`hasTouch`, `isMobile`); `colorScheme` emulates the system theme (the site follows it until the owner picks one); service workers are blocked; locale `es-UY`. Heights: 844 / 1024 / 800 / 1080.

## Output

`~/vigo-audit/out/`: `summary.txt`; `scan_<pass>_<width>_<theme>.json` (one object per route: every measurement, with the offending selectors); `focus.json`; `seen.json`; `<route>_<width>_<theme>_<scenario>.png` screenshots (full page on phones). None of it is committed (the folder is outside the repository; `scripts/audit/.gitignore` also ignores `out/` and `node_modules/`). Pictures that go into a spec are copied by hand into `specs/audit-images/`, after checking they show only fictional data.

## Add a route

1. Add the route to `routes.json`: `path` (a dynamic segment gets a fictional id such as `00000000-0000-4000-8000-00000000f001`), `kind` (`public`, `redirect`, `auth`, `mod`, `notfound`), optional `tags` (`hub` puts it in the `new-account` pass, `err` in `errors`), `wait` (ms to settle, default 1800), `expectErrors` (the mock has no row for that id, so the page shows its not-found state and the browser logs a 406), `interact` (JavaScript run in the page after the checks, to open a menu or a sheet first).
2. `bash scripts/audit/run.sh routes` compares `routes.json` with `src/App.tsx` and exits 1 when a route is missing.
3. If the page reads a table the mock does not know, the scan ends with it listed under «tables read without fixtures». Add rows in `lib/fixtures.mjs` (per scenario, in the shape of the Supabase row) or a value in `RPC`, then `up` again. Fictional data only.
4. A new **pass** (another scenario or width set) is an entry in `matrix.json`; a new **check** is a few lines in `lib/pagescan.mjs` (it runs inside the page, so keep it self-contained) plus a section in `summary.mjs`.

## Files

| File | Role |
|---|---|
| `run.sh` | The entry point (steps above) |
| `server.mjs` | Static server for the built site + the mock Supabase REST/Auth (`/__seen`, `/__scenario`) |
| `lib/fixtures.mjs`, `lib/session.mjs` | The fictional rows and the fake session |
| `lib/browser.mjs`, `lib/routes.mjs` | One way to open a context (scenario header, theme, width) and to select routes |
| `lib/pagescan.mjs`, `lib/hoverscan.mjs` | The in-page checks |
| `scan.mjs`, `focus.mjs`, `matrix.mjs` | Capture one pass, the keyboard path, the runner |
| `summary.mjs`, `check-routes.mjs` | The report, and the route list check |
| `routes.json`, `matrix.json` | What to visit, and the passes |

## Data

- The mock answers with made-up rows: people «Ana», «Beto», «Carla (ejemplo)», e-mail `example.invalid`, places «Ciudad A…D», one city-centre coordinate, zero-padded ids, an **unsigned** token the mock never checks. Keep it that way: no real account, key, plate, name, phone number, address or coordinate, here or in a picture taken from a run.
- Signed in (`in`, `mod`) the community views have rows: part purchases and insurance quotes, reactions with their counts, comments, station reports, Ana's notifications (read and unread) and follows, and one saved route plan (#139), so the rows with glyphs are rendered with data and not only as an empty state. Still without rows (the pages show their empty state; the summary lists them): the car data tables (odometer, battery, drive samples, faults, drafts, orders), `vehicle_data_sharing`, `car_update_status`, `insurance_quote_addons` and `vault_keys`.
- The build never reads `.env*`: it points at the mock with a placeholder key, so a run cannot touch the real project.
- The scenario travels as the request header `x-audit-scenario` (set by `lib/browser.mjs`), so passes of different scenarios can run at once against one server.

## Limits (as in the audit, §0.2)

- Chromium only (Playwright's headless shell), emulated phone: no iOS Safari, no Android Chrome, no screen reader.
- The browser has no colour-emoji font: emoji render as empty boxes, so pictures never show an emoji view; the emoji count comes from the page text.
- The car-screen mode (`(min-width: 1900px) and (orientation: landscape) and (pointer: coarse)`) is not rendered: the 1920 px renders are a mouse desktop.
- Contrast covers text over flat fills; text over gradients or images, hover and disabled states and the 3:1 rule for icons and borders are not measured.
- Heights depend on the fixtures (a longer list makes a taller page); the dynamic ids have no rows, so their pages show the not-found state.
- The harness shares the machine with other tools: it picks free ports at `build` (kept in `~/vigo-audit/ports`) and only stops its own server. If a run reports `ERR_CONNECTION_REFUSED`, something stopped the server: `run.sh up` and `scan` again.
