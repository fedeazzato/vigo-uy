# Licenses and sources page

## Context
Before the car bundle is given to other Vigo owners (vigo-hack `wikivigo/DISTRIBUTION.md` section 5), every third-party part the car
apps and the installer ship or download must be listed with its license and source. espeak-ng (GPL-3.0-or-later, linked into
sherpa-onnx in "Voz en español") requires an offer of the corresponding source; the Supertonic voice weights (BigScience Open RAIL-M)
require the use restrictions and the license to travel with the voice. Inventory sources: vigo-hack `tts_es/SOURCES.txt`,
`voice_es/tools/vosk/SOURCES.txt`, `installer/README.md`, `installer/GMS_PLAN.md`, Carga's `TrackMapView.java` (OSM tiles),
Cargadores (Open Charge Map).

## Requirements
- Route `#/licencias` ("Licencias y código fuente"), public, linked from the sidebar footer and from "Preparar mi Vigo"'s disclaimer.
- Curated data in `src/data/licences.json` (`LicencesData` in `src/types.ts`): groups of components, each with name, version,
  `licence`, `licenceUrl`, source link, what we changed, flags `gpl` / `restrictions`.
- GPL source statement (links to the exact source; no promise of copies, lead 2026-12-05), Open RAIL-M use-restrictions summary with the full license link.
- Our own code: the site is MIT; the car apps' and installer's license is shown as pending (the owner has not chosen one).
- Not listed: build-only tools that are never shipped (r8, apktool, android.jar platform 29, the laptop bench jars).

**Trademark line (#21, 2026-11-29).** The car app «Mi Vigo» shows the YouTube and Chrome icons while those apps are not
installed; the page carries the card «Marcas»: «YouTube y Chrome son marcas de Google LLC. Este proyecto no está afiliado a Google.»
The icons themselves are never published on this site.

**Base release (#163, 2026-12-05).** The installer downloads its large components from a public base release in
`vigo-releases` (vigo-hack #739, `installer/BASE_RELEASE_DESIGN.md` sections 13 and 17 D7); that release's notes link to this page as the
source offer. The page therefore also lists Open Headunit 4.0.0 (AGPL-3.0, unmodified; FFmpeg and libusb LGPL-2.1+, Conscrypt
Apache-2.0), names the exact eSpeak NG source that sherpa-onnx v1.13.8 pins (fork commit `ed530aa1…`), explains where the source of the
base release is: **from the base release k2 on (#194, lead 2026-12-12) it carries no source archives**, so the page links the upstream sources as plain statements (Open Headunit v.4.0.0 tag archive, FFmpeg 9.0.2 release, libusb 1.0.27 release page; no written offer and no promise of copies on request); the earlier base release k1 had them in a folder «fuentes» (decision of the lead 2026-12-05). **Merge and deploy together with the publication of k2, not before** (while k1 is the newest base the old statement is true). The page also names the project's own apps. Open point: the source of
our own Voz code, which links a GPL library, is decided in vigo-hack, not here.

## Files
`src/data/licences.json`, `src/types.ts`, `src/pages/LicencesPage.tsx` (+ `.module.css`, `.test.tsx`), `src/App.tsx`,
`src/components/Layout.tsx`, `src/pages/PrepareCarPage.tsx`.

## Acceptance / test plan
- `LicencesPage.test.tsx`: every component has non-empty fields and https links; eSpeak NG (gpl), sherpa-onnx v1.13.8 source,
  Supertonic 2 (restrictions), Vosk, JNA, Open Headunit, FFmpeg, libusb, Conscrypt, Open Charge Map, OpenStreetMap, Platform-Tools and Waze are present; the page renders the
  source offer, the restrictions card, the pending own-code license and one license link per component.
- Re-check this page whenever `SOURCES.txt` files, the default voice or the installer's downloads change.
