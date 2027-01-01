# Licenses and sources page

## Context
Before the car bundle is given to other Vigo owners (vigo-hack `wikivigo/DISTRIBUTION.md` section 5), every third-party part the car
apps and the installer ship or download must be listed with its license and source. «Voz en español», below, no longer ships (see #306). espeak-ng (GPL-3.0-or-later, linked into
sherpa-onnx in "Voz en español") requires an offer of the corresponding source; the Supertonic voice weights (BigScience Open RAIL-M)
require the use restrictions and the license to travel with the voice. Inventory sources: vigo-hack `tts_es/SOURCES.txt`,
`voice_es/tools/vosk/SOURCES.txt`, `installer/README.md`, `installer/GMS_PLAN.md`, Carga's `TrackMapView.java` (OSM tiles),
Cargadores (Open Charge Map).

## Requirements
- Route `#/licencias` ("Licencias y código fuente"), public, linked from the sidebar footer and from "Preparar mi Vigo"'s disclaimer.
- Curated data in `src/data/licences.json` (`LicencesData` in `src/types.ts`): groups of components, each with name, version,
  `licence`, `licenceUrl`, source link, what we changed, flags `gpl` / `restrictions`.
- GPL source statement (links to the exact source; no promise of copies, lead 2026-12-05), Open RAIL-M use-restrictions summary with the full license link.
- Our own code: the site, the installer and the car apps are shown as MIT, except the Dashcam: all rights reserved from release r27 on, free to
  install and use on the owner's car (lead, 2027-01-01, #310). This text is the lead's: do not change it without a decision.
- Not listed: build-only tools that are never shipped (r8, apktool, android.jar platform 29, the laptop bench jars).

**What ships today (#306, 2027-01-01).** The page was compared with the published base release k7, the app release r26 and the site, from
the published files themselves. Rules that came out of it:
- The page lists what an owner gets **today**. Something built but never shipped (the alternative voices, Vosk 0.3.47) is not listed.
- «Voz en español» left the releases with r22 and the base k4. Its group stays, last and marked «ya no se entrega», because cars keep the
  app and the older releases (k1, k2, r15 to r21) can still be downloaded: the GPL source and the Open RAIL-M terms must stay reachable.
  Remove it only when those releases are gone. The eSpeak NG data files were never in the shipped app, so they have no row.
- Groups, in order: Copiloto, Android Auto, the Windows program, data and map services, what the owner or the installer downloads (not
  distributed by us), factory files adjusted in the car, the site's own map libraries and font, «Voz en español».
- A closed program or a service has no source code to link: its group sets `linkLabel` («Página oficial») and `sourceUrl` is its page.
- `checkedWith` in the JSON says which releases the page was compared with; update it with `updated`.
- A license link points at the exact version when the author publishes one. Vosk has no tag for 0.3.70, and the row says so.
- The site's other dependencies are in `THIRD-PARTY-NOTICES.md`, which must match `package-lock.json`.
- Open Charge Map's license (CC BY 4.0) asks to say what was changed: that row names what `specs/ocm-proxy.md` does.
- OSRM has its row in the change of issue #289.

**Trademark line (#21, 2026-11-29).** The car app «Mi Vigo» shows the YouTube and Chrome icons while those apps are not
installed (since then also Waze, YouTube Music, Google's voice app and VRadio, which is not Google's); the page carries the card «Marcas» naming them.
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
  Supertonic 2 (restrictions), the pinned versions of what ships, the site's libraries at the version of `package-lock.json`, no retired or never shipped part, Vosk, JNA, Open Headunit, FFmpeg, libusb, Conscrypt, Open Charge Map, OpenStreetMap, Platform-Tools and Waze are present; the page renders the
  source offer, the restrictions card, the own-code licenses (MIT, and the Dashcam's) and one license link per component.
- Nothing in this repository can tell that a shipped version changed: the pins are in the car's repository. Its release check is to compare them with this file.
- Re-check this page whenever `SOURCES.txt` files, the default voice or the installer's downloads change.
