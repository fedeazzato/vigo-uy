# Screenshots for «Qué agrega el instalador a tu Vigo»

Capture list for `#/mi-vigo/preparar/que-agrega` (`src/data/installerFeatures.json`, field `photo`). One screenshot per card, taken on
the car with `adb shell screencap -p /sdcard/x.png` + `adb pull` into `diag_out` (vigo-hack), never published raw.

**Always replace before publishing** (project lead, 2026-12-06: paint a generated, plausible value over the real one so the screen still looks natural, drawn in the car's own font; never a blur box, never the real value): the PDSN / VIN / any serial number, the owner's name or e-mail (Mi Vigo › Mi cuenta, the Google
account), phone contacts and numbers, addresses, map positions and saved places (Waze, Cargadores distances that reveal home), Wi-Fi
names, the plate, the WikiVigo pairing code / QR. Day theme unless noted; Spanish overlays installed. A picture whose private content cannot be replaced cleanly (live camera views) is not published.

| # | Card (id) | Screen | State to capture | Replace |
|---|---|---|---|---|
| 1 | Modo invitado (`modo-invitado`) | Mi Vigo › Modo invitado + one app in guest mode | The card with «Activar» (or the confirmation pop-up), and e.g. Energía or the Gallery showing the «Modo invitado» placeholder instead of the data | Anything personal around the placeholder; never the PIN being typed |
| 2 | Dashcam (`dashcam`) | Home screen + Dashcam app | Tile in its recording color; the app searching by date | Map positions in the search; never the recovery words |
| 3 | Dónde está tu auto (`ubicacion`) | Mi Vigo › Privacidad › Ubicación del auto | The pill on «Apagado» or «Última ubicación» | Never a map with a real place |
| 4 | Copiloto: le hablás en español (`copiloto`) | Any app with Copiloto's floating panel open | Answering after «prendé el aire» (reply text visible) | Anything personal behind the panel |
| 5 | Waze (`waze`) | Waze full screen | A route on the map, guidance visible | Origin/destination, home/work, account avatar |
| 6 | Android Auto sin cable (`android-auto`) | Android Auto projected on the car screen | The Android Auto launcher with the phone's apps (maps, music, messages), connected without cable | Phone name, contacts, messages, map position |
| 7 | Centro de Energía inteligente (`energia`) | Energía app: the new trips/charges tab + Cargadores cercanos | Some trips and charges; the chargers list sorted by distance | Trip places, personal dates; take the chargers list away from home |
| 8 | Radio mejorada (`radio`) | Stock Radio | Frequency keypad open (from + in favorites edit) and the volume slider | — |
| 9 | Tus fotos, en el auto y de fondo (`fotos`) | Home screen + Gallery | An own picture as wallpaper; the Gallery «En el auto» tab | Use a neutral landscape, not a family photo |
| 10 | YouTube y Chrome (`youtube-chrome`) | YouTube, car in P | A video playing (or the YouTube home) | Account avatar, watch history |
| 11 | Spotify (`spotify`) | Spotify app | The app's home | Account name, named playlists |
| 12 | Todo en buen español (`espanol`) | A stock Settings page | Spanish texts (optional before/after pair) | Serial numbers if «Acerca del IVI» is used |
| 13 | Mi Vigo (`mi-vigo`) | Mi Vigo | Rail with the tabs; Privacidad with the switches OFF (the default) | Account name/e-mail, pairing code, QR |
| 14 | Actualizaciones remotas (`actualizaciones`) | Bell + Mi Vigo › Versiones | An update notice in the bell; «Actualización lista» + «Instalar ahora» (a fake STAGED is fine) | Other notices' content |
| 15 | Avisos que no se pierden (`campana`) | Bell panel open | One notice from an app (e.g. charge finished) | Places, names in other notices |

Dropped 2026-11-26 (owner feedback, cards removed or merged): Botón de voz del volante, Voz en español, Servicios de Google Play,
Avisos de software de Google, Pantalla de inicio ordenada, Enviar diagnóstico, the separate Cargadores cercanos and Tus fotos de fondo shots.

Done 2026-12-04 (#148) for «Preparar mi Vigo» (`specs/prepare-my-vigo.md` D5): «Acerca del IVI» (example serial), the software-version
line, the password box and the engineering page with «ADB» outlined. Also refreshed from the car that day: `avisos`, `fondo-elegir`,
`mi-vigo` (owner name blurred) and `ubicacion`.

Done 2026-12-06 (#169): refreshed from the raw screens taken that day on the car (**night theme, Mi Vigo 2.50**; retake after Mi Vigo 2.51, and as a
day-theme set when the lead asks): `mi-vigo` (Mi cuenta), `mi-vigo-privacidad`, `avisos` (red outline on the «Apps» card kept), `fondo-elegir`,
`actualizaciones` (crop of Versiones, 735x678), `galeria` (now the plain «En el auto» view), `energia` (the Resumen page), `copiloto`,
`copiloto-ajustes` and `dashcam-ajustes`. New: `youtube-chrome.jpg` (crop of Mi Vigo › Versiones › «Apps de Google», YouTube and Chrome as
«No instalada» with a switch) on the «YouTube y Chrome» card, and `puerto-usb-computadora.jpg` (Mi Vigo › Puerto USB, «Computadora conectada»).

**Values replaced with generated ones** (not blurred): the owner's first name in Mi cuenta (two places: the «Conectada con» line and the sentence
below it), the odometer value and the date and time of the last charge in Energía › Resumen, and the factory-wallpaper thumbnail of «Lugar 3» in
Fondo (a stock picture of the Galería, labelled like the others; the factory image is Dongfeng artwork). The replacement text is drawn in Roboto at
the car's size and colour and the rest of the line is moved as needed; no real value is left in the picture.

**Left out on purpose:** the Energía › Carga screen (the car's 3D render is Dongfeng artwork), Ayuda (licences QR and address; no card has a slot
for it), Dashcam › Principal and › Grabaciones (live camera views of a private place that cannot be replaced cleanly), and every factory, settings
and launcher screen. **Not refreshed (no new raw screen):** `modo-invitado`, `modo-incognito`, `ubicacion`, `cargadores`, `fondo`, `apps`,
`radio-teclado`, `spotify`, `waze`, `waze-ruta`, `espanol`, `voz`, `preparar-*`.

**«Puerto USB» picture:** it belongs to the «Preparar mi Vigo» flow of owners who already have Vigo and switch ADB on from Mi Vigo (Puerto USB ›
«Computadora») instead of the engineering menu. The file is in `public/installer/` but **no page shows it yet**: no step of `PrepareCarPage`
describes this screen (the open pull request #166 rewrites that page), so no text was invented; when that step is written, add the picture there with
the 1280x720 `Shot` and a caption.

Open for the lead: the «YouTube y Chrome» card says the apps are chosen «al instalar», while the new picture shows the on-car switches; the Dashcam
picture shows the car's real state («REC: Calidad reducida», uploads paused).

Done 2026-12-06 (#171): `cable-usb-consola.jpg`, a real photo (the lead's, 1280x720) of the computer's cable in the **left** USB-C port of the centre
console, the one with the folder/file icon; the left port and plug are outlined in red (guide-picture rule, `specs/prepare-my-vigo.md` D5). In the same
photo the middle USB-C (battery icon) only charges and the right-hand item is the 12 V socket. The photo shows no person, plate or screen.

**Not wired into a page:** the cable is described only in «Preparar mi Vigo» (`PrepareCarPage`: the «Qué necesitás» bullet and the install step), which the
open, held pull request #166 rewrites; no card of `installerFeatures.json` is about the cable. When that step is merged, show the picture there with
the 1280x720 `Shot`. Suggested alt: «El puerto USB-C izquierdo de la consola central, el del ícono de carpeta, con el cable de la computadora conectado,
marcado en rojo. El USB-C del medio, con el ícono de batería, solo carga.» Suggested caption: «Conectá el cable al puerto de la izquierda, el del ícono de
carpeta. El del medio solo carga.»

**Text to check before wiring (a product claim, left as is):** the page says to use the left port and that «el derecho no sirve para esto», and does not
mention the middle one; by the photo the right-hand item is the 12 V socket, not a USB port, and the middle USB-C is charge only.
