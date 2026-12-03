# WikiVigo emoji inventory (appendix of `specs/site-ux-audit.md`, issue #90)

Scan of 2026-12-03 on `main` at `a3fe98c` `[code]`: every `.ts`, `.tsx`, `.css`, `.json` and `.html` file under `src/` except tests and `database.types.ts`; every grapheme that is an `Extended_Pictographic`, a regional-indicator pair, or one of the typographic marks `→ ← ↗ ★ ✓ ▾ ▴ ▶` (these are listed apart), with the line it sits in. Generated, not typed: re-run the same scan after each conversion step (`SW-3a-d`) to see what is left.

**Totals:** 230 emoji in the interface code (50 files), 85 in curated data (8 files), 3 only in comments, 108 different pictographs, 52 typographic marks. The «Kind» column: **UI** = a string or JSX the visitor sees; **content data** = `src/data/*.json`; **comment** = not shown (listed so a conversion can skip it).

The proposed glyph is the concept's glyph in `src/components/iconGlyphs.tsx` (`new` = to be drawn, 17 in all, see §3.3 of the audit). «CSS status dot» and «number badge» are not icons. These are proposals: the lead decides (audit §7).

## 1. By emoji

| # | Emoji | Count | Concept | Proposed glyph | Where (file:line, first 4) |
|---|---|---|---|---|---|
| 1 | 🗺️ | 17 | trip, Rutas, «ver en el mapa» | route | components/CommunityStations.tsx:274, components/CommunityStations.tsx:418, components/CommunityStations.tsx:557, components/SiteSearch.tsx:19, +13 |
| 2 | ⚠️ | 15 | warning | warning | components/CarReleasesAdmin.tsx:155, components/CarReleasesAdmin.tsx:222, components/CarReleasesAdmin.tsx:229, components/CarReleasesAdmin.tsx:249, +11 |
| 3 | 📍 | 14 | a place: city, origin, «usar mi ubicación» | pin | components/CommunityStations.tsx:249, components/CommunityStations.tsx:308, components/CommunityStations.tsx:396, components/InsuranceQuoteCard.tsx:42, +10 |
| 4 | 🔌 | 13 | connector / charger | plug (new) for the connector; charge for «cargador» | components/ChargingNetworksAdmin.tsx:164, components/CommunityStations.tsx:321, components/CommunityStations.tsx:442, components/CommunityStations.tsx:501, +9 |
| 5 | 🔴 | 12 | error / severity high | CSS status dot (not an icon) | data/ficha-tecnica.json:72, data/ficha-tecnica.json:77, data/ficha-tecnica.json:79, data/ficha-tecnica.json:85, +8 |
| 6 | 💬 | 9 | note or comment | chat | components/CommunityStations.tsx:478, components/ContentReactions.tsx:128, components/EntryFormShell.tsx:81, components/InsuranceQuoteCard.tsx:58, +5 |
| 7 | 🟡 | 9 | warning / medium | CSS status dot (not an icon) | data/ficha-tecnica.json:139, data/ficha-tecnica.json:145, data/ficha-tecnica.json:151, data/ficha-tecnica.json:157, +5 |
| 8 | 🚗 | 8 | the car / vehicle | car | components/CarReleasesAdmin.tsx:450, components/SendToCarButton.tsx:81, data/installerFeatures.json:64, data/mantenimiento.json:96, +4 |
| 9 | ⚡ | 8 | charging, power, current | charge | components/CommunityCarData.tsx:50, components/CommunityStations.tsx:339, components/CommunityStations.tsx:425, components/TripCard.tsx:113, +4 |
| 10 | 🌐 | 8 | community (title) or charging network (field) | community / network (new) | components/CommunityStations.tsx:294, components/CommunityStations.tsx:383, components/StationPickerModal.tsx:165, pages/CommunityFeedPage.tsx:209, +4 |
| 11 | 🔔 | 7 | follow / notifications | bell | components/CommunityStations.tsx:601, components/FollowButton.tsx:15, components/Layout.tsx:194, pages/NotificationsPage.tsx:54, +3 |
| 12 | 🛠️ | 7 | service / maintenance | maintenance | components/SiteSearch.tsx:18, data/tech-faq.json:92, pages/CommunityFeedPage.tsx:57, pages/MantenimientoPage.tsx:33, +3 |
| 13 | 🔋 | 6 | battery | battery | components/CommunityCarData.tsx:95, data/parts.json:43, data/tech-faq.json:138, pages/ChargingPage.tsx:82, +2 |
| 14 | 🟢 | 6 | ok / low | CSS status dot (not an icon) | data/ficha-tecnica.json:187, data/ficha-tecnica.json:193, data/ficha-tecnica.json:199, data/ficha-tecnica.json:205, +2 |
| 15 | 🛡️ | 6 | insurance / moderation | insurance (new) / shield | data/installerFeatures.json:6, data/tech-faq.json:192, pages/CostsPage.tsx:312, pages/ModerationPage.tsx:236, +2 |
| 16 | 💰 | 6 | money (cost, price) | costs | pages/ChargingPage.tsx:173, pages/CostsPage.tsx:164, pages/NewInsuranceQuotePage.tsx:394, pages/NewPartPurchasePage.tsx:304, +2 |
| 17 | 📱 | 5 | phone app / Tecnología | phone (new) / tech | components/CommunityStations.tsx:512, data/accessories.json:25, data/installerFeatures.json:240, data/tech-faq.json:156, +1 |
| 18 | 💡 | 5 | tip | tip (new) | components/CommunityStations.tsx:573, components/TripCard.tsx:121, data/parts.json:108, pages/ChargingPage.tsx:180, +1 |
| 19 | 📅 | 5 | date | calendar (new) | components/InsuranceQuoteCard.tsx:43, pages/NewInsuranceQuotePage.tsx:361, pages/NewPartPurchasePage.tsx:188, pages/NewServiceEntryPage.tsx:132, +1 |
| 20 | ⏳ | 4 | duration, period, busy, expiring | clock | components/CommunityStations.tsx:597, lib/notifications.ts:48, pages/NewInsuranceQuotePage.tsx:374, pages/NewTripLogPage.tsx:467 |
| 21 | 🛞 | 4 | tires (a parts category) | parts | data/accessories.json:6, data/ficha-tecnica.json:54, data/parts.json:6, data/tech-faq.json:168 |
| 22 | 🧭 | 4 | trip planner | planner | pages/ChargingPage.tsx:75, pages/NotFoundPage.tsx:9, pages/RoutePlannerPage.tsx:236, pages/RoutesPage.tsx:103 |
| 23 | 📏 | 4 | distance / odometer | distance (new) | pages/CostsPage.tsx:167, pages/NewPartPurchasePage.tsx:323, pages/NewServiceEntryPage.tsx:145, pages/NewTripLogPage.tsx:1058 |
| 24 | 📦 | 3 | release / package | package (new) | components/CarReleasesAdmin.tsx:304, data/parts.json:118, pages/NovedadesPage.tsx:71 |
| 25 | 🧪 | 3 | beta | flask | components/CarReleasesAdmin.tsx:416, lib/notifications.ts:45, lib/notifications.ts:46 |
| 26 | 🧩 | 3 | software / our code | screen / code (new) | components/FirmwareCard.tsx:49, data/accessories.json:71, pages/LicencesPage.tsx:117 |
| 27 | 📄 | 3 | coverage / document | document (new) | components/InsuranceQuoteCard.tsx:41, pages/CostsPage.tsx:347, pages/NewInsuranceQuotePage.tsx:285 |
| 28 | 🇺🇾 | 3 | country flag (no glyph on Windows) | remove, write «Uruguay» | components/Layout.tsx:148, components/Layout.tsx:240, data/charging.json:4 |
| 29 | ⚙️ | 3 | conditions / settings | sliders | components/ServiceEntryCard.tsx:27, data/ficha-tecnica.json:27, pages/CostsPage.tsx:264 |
| 30 | 🔩 | 3 | part | parts | components/SiteSearch.tsx:20, pages/NewPartPurchasePage.tsx:224, pages/PartsPage.tsx:27 |
| 31 | 🟣 | 3 | origin | CSS status dot (not an icon) | components/TripMap.tsx:32, pages/RoutePlannerPage.tsx:357, pages/RoutePlannerPage.tsx:393 |
| 32 | 🟠 | 3 | charge stop | CSS status dot (not an icon) | components/TripMap.tsx:33, pages/RoutePlannerPage.tsx:363, pages/RoutePlannerPage.tsx:401 |
| 33 | 🔵 | 3 | destination | CSS status dot (not an icon) | components/TripMap.tsx:34, pages/RoutePlannerPage.tsx:376, pages/RoutePlannerPage.tsx:405 |
| 34 | ⏱️ | 3 | duration, speed | clock | components/TripMap.tsx:162, data/tech-faq.json:132, pages/NewTripLogPage.tsx:1146 |
| 35 | 🔧 | 3 | service / maintenance | maintenance | lib/notifications.ts:42, pages/AccessoriesPage.tsx:29, pages/NewServiceEntryPage.tsx:162 |
| 36 | 🛒 | 3 | purchase | cart (new) | pages/CommunityFeedPage.tsx:58, pages/NewPartPurchasePage.tsx:176, pages/NewPartPurchasePage.tsx:176 |
| 37 | 🏁 | 3 | ranking / destination | flag (new) | pages/CommunityFeedPage.tsx:249, pages/HomePage.tsx:57, pages/NewTripLogPage.tsx:1030 |
| 38 | 🔗 | 3 | link, copy link | link | pages/FaqPage.tsx:47, pages/NewPartPurchasePage.tsx:240, pages/RoutePlannerPage.tsx:417 |
| 39 | 🛑 | 2 | stop (kill switch, brake) | danger | components/CarReleasesAdmin.tsx:158, data/parts.json:54 |
| 40 | 📝 | 2 | edit / name | pencil | components/CommunityStations.tsx:404, pages/FichaTecnicaPage.tsx:88 |
| 41 | ✅ | 2 | done / chosen | success | components/CommunityStations.tsx:583, components/StationPickerModal.tsx:249 |
| 42 | 🔕 | 2 | stop following | bellOff (new) | components/CommunityStations.tsx:601, components/FollowButton.tsx:15 |
| 43 | 👍 | 2 | «Me sirvió» reaction | thumbUp (new) | components/ContentReactions.tsx:125, lib/notifications.ts:40 |
| 44 | 🏢 | 2 | company / insurer | building (new) | components/InsuranceProvidersAdmin.tsx:96, pages/NewInsuranceQuotePage.tsx:264 |
| 45 | 👥 | 2 | people | community | components/InsuranceQuoteCard.tsx:41, pages/NewInsuranceQuotePage.tsx:307 |
| 46 | 🎂 | 2 | age | user | components/InsuranceQuoteCard.tsx:42, pages/NewInsuranceQuotePage.tsx:322 |
| 47 | 💸 | 2 | money (deductible) | costs | components/InsuranceQuoteCard.tsx:46, pages/NewInsuranceQuotePage.tsx:414 |
| 48 | 🔑 | 2 | sign in | user | data/accessories.json:90, pages/LoginPage.tsx:175 |
| 49 | ❄️ | 2 | cold weather | none | data/mantenimiento.json:107, data/tech-faq.json:180 |
| 50 | 🖥️ | 2 | screen / technology | screen / tech | data/mantenimiento.json:118, data/tech-faq.json:6 |
| 51 | 🌧️ | 2 | weather | drop (new) or none | data/parts.json:33, data/tech-faq.json:144 |
| 52 | 🗓️ | 2 | date / interval | calendar (new) | data/tech-faq.json:222, pages/MantenimientoPage.tsx:41 |
| 53 | 📊 | 2 | statistics / averages | chart | pages/ChargingPage.tsx:127, pages/CostsPage.tsx:327 |
| 54 | 📋 | 2 | spec sheet / annual fee | spec | pages/CostsPage.tsx:278, pages/FichaTecnicaPage.tsx:31 |
| 55 | ℹ️ | 2 | information | info | pages/FichaTecnicaPage.tsx:61, pages/LicencesPage.tsx:57 |
| 56 | 🔎 | 2 | search | search | pages/FichaTecnicaPage.tsx:81, pages/NewTripLogPage.tsx:449 |
| 57 | 🍃 | 1 | efficiency league | none (text) | components/CommunityCarData.tsx:79 |
| 58 | ❌ | 1 | failed / did not work (station report) | danger | components/CommunityStations.tsx:590 |
| 59 | 🔄 | 1 | updating | refresh | components/ErrorBoundary.tsx:51 |
| 60 | 😵 | 1 | crash screen | danger | components/ErrorBoundary.tsx:63 |
| 61 | 🧊 | 1 | placeholder example | none | components/InsuranceAddonsAdmin.tsx:132 |
| 62 | ➕ | 1 | add | plus | components/InsuranceAddonsAdmin.tsx:186 |
| 63 | 📷 | 1 | photo placeholder | camera (new) | components/PhotoPlaceholder.tsx:8 |
| 64 | 🥇 | 1 | podium place 1 | number badge (CSS) | components/VehicleLeaderboard.tsx:5 |
| 65 | 🥈 | 1 | podium place 2 | number badge (CSS) | components/VehicleLeaderboard.tsx:5 |
| 66 | 🥉 | 1 | podium place 3 | number badge (CSS) | components/VehicleLeaderboard.tsx:5 |
| 67 | ✨ | 1 | — | none | data/accessories.json:124 |
| 68 | 📐 | 1 | dimensions | distance (new) | data/ficha-tecnica.json:5 |
| 69 | 🎵 | 1 | music | none | data/installerFeatures.json:135 |
| 70 | 🗣️ | 1 | voice | none | data/licences.json:7 |
| 71 | 🎙️ | 1 | microphone | none | data/licences.json:58 |
| 72 | 🎧 | 1 | headphones | none | data/licences.json:99 |
| 73 | 💻 | 1 | computer | tech | data/licences.json:155 |
| 74 | 🌬️ | 1 | air (parts category) | parts | data/parts.json:22 |
| 75 | 🪟 | 1 | window (parts category) | parts | data/parts.json:65 |
| 76 | 🚪 | 1 | door (parts category) | parts | data/parts.json:78 |
| 77 | 🪞 | 1 | mirror (parts category) | parts | data/parts.json:88 |
| 78 | 🔒 | 1 | lock | lock | data/tech-faq.json:150 |
| 79 | 🛣️ | 1 | road | route | data/tech-faq.json:162 |
| 80 | 🔖 | 1 | label | none | data/tech-faq.json:174 |
| 81 | 🚕 | 1 | — | car | data/tech-faq.json:186 |
| 82 | 🌎 | 1 | — | none | data/tech-faq.json:198 |
| 83 | 💯 | 1 | — | none | data/tech-faq.json:204 |
| 84 | 🐎 | 1 | — | none | data/tech-faq.json:210 |
| 85 | 🪑 | 1 | seat | none | data/tech-faq.json:234 |
| 86 | 🤖 | 1 | — | none | data/tech-faq.json:240 |
| 87 | 👆 | 1 | fingerprint | fingerprint | lib/credentials.ts:13 |
| 88 | ↩️ | 1 | rollback | undo | lib/notifications.ts:43 |
| 89 | 🕶️ | 1 | guest mode | guest | lib/notifications.ts:47 |
| 90 | 🧰 | 1 | care (Cuidar tu Vigo) | maintenance | pages/CarePage.tsx:15 |
| 91 | 🏠 | 1 | home charging | home | pages/ChargingPage.tsx:112 |
| 92 | 🔥 | 1 | comparison with fuel | none (text) | pages/CostsPage.tsx:266 |
| 93 | 🚨 | 1 | danger | danger | pages/FichaTecnicaPage.tsx:61 |
| 94 | 🔤 | 1 | glossary | guide | pages/GlossaryPage.tsx:22 |
| 95 | 📖 | 1 | learn | guide | pages/GuidePage.tsx:19 |
| 96 | 📜 | 1 | licences | document (new) | pages/LicencesPage.tsx:52 |
| 97 | ⚖️ | 1 | legal restrictions | document (new) | pages/LicencesPage.tsx:85 |
| 98 | 🌡️ | 1 | severe conditions | none | pages/MantenimientoPage.tsx:53 |
| 99 | 🗂️ | 1 | category | none | pages/NewPartPurchasePage.tsx:201 |
| 100 | 🖼️ | 1 | photo | camera (new) | pages/NewPartPurchasePage.tsx:274 |
| 101 | 🏪 | 1 | store | none | pages/NewPartPurchasePage.tsx:290 |
| 102 | 🚙 | 1 | model | car | pages/NewTripLogPage.tsx:1079 |
| 103 | 🪫 | 1 | battery | battery | pages/NewTripLogPage.tsx:1130 |
| 104 | ⭐ | 1 | rating | star (new) | pages/NewTripLogPage.tsx:1204 |
| 105 | 🆕 | 1 | news | info | pages/NovedadesPage.tsx:56 |
| 106 | 💾 | 1 | save | save | pages/RoutePlannerPage.tsx:421 |
| 107 | 📌 | 1 | saved plans | pin | pages/RoutePlannerPage.tsx:430 |
| 108 | 🧠 | 1 | tips | tip (new) | pages/RoutesPage.tsx:123 |

Typographic characters (not pictographs), counted in the same scan:

| Char | Count | Use |
|---|---|---|
| → | 27 | arrow in a route or a value change |
| ✓ | 7 | check mark in a toast or button |
| ★ | 6 | rating star |
| ← | 4 | back arrow |
| ↗ | 4 | external link |
| ▴ | 2 | disclosure |
| ▾ | 2 | disclosure |

## 2. Every occurrence

The string is cut at 110 characters; `|` and backticks are escaped. Typographic marks are not listed here (52 of them, in 27 files; the audit §3.3 says which are replaced).

| File:line | Emoji | Kind | String it sits in |
|---|---|---|---|
| components/CarReleasesAdmin.tsx:155 | ⚠️ | UI | `{parsed && 'error' in parsed && <p className={formStyles.hintWarning}>⚠️ {parsed.error}</p>}` |
| components/CarReleasesAdmin.tsx:158 | 🛑 | UI | `{summary.kill ? '🛑 KILL SWITCH · ' : ''}Serial {summary.serial} · rollout{' '}` |
| components/CarReleasesAdmin.tsx:222 | ⚠️ | UI | `<p className={formStyles.hintWarning}>⚠️ Falta confirmar: {question}</p>` |
| components/CarReleasesAdmin.tsx:229 | ⚠️ | UI | `{message && <p className={formStyles.hintWarning}>⚠️ {message}</p>}` |
| components/CarReleasesAdmin.tsx:249 | ⚠️ | UI | `{warning && <p className={formStyles.hintWarning}>⚠️ {warning}</p>}` |
| components/CarReleasesAdmin.tsx:304 | 📦 | UI | `<h2 className={listStyles.sectionTitle}>📦 Versiones del auto</h2>` |
| components/CarReleasesAdmin.tsx:310 | ⚠️ | UI | `{error && <p className={formStyles.hintWarning}>⚠️ {error}</p>}` |
| components/CarReleasesAdmin.tsx:416 | 🧪 | UI | `<h2 className={listStyles.sectionTitle}>🧪 Pedidos para probar beta</h2>` |
| components/CarReleasesAdmin.tsx:450 | 🚗 | UI | `<h2 className={listStyles.sectionTitle}>🚗 Autos conectados</h2>` |
| components/ChargingNetworksAdmin.tsx:164 | 🔌 | UI | `<h2 className={listStyles.sectionTitle}>🔌 Redes de carga</h2>` |
| components/ChargingNetworksAdmin.tsx:165 | ⚠️ | UI | `{error && <p className={formStyles.hintWarning}>⚠️ {error}</p>}` |
| components/CommunityCarData.tsx:50 | ⚡ | UI | `<h2 className={listStyles.sectionTitle}>⚡ Consumo real de la comunidad</h2>` |
| components/CommunityCarData.tsx:79 | 🍃 | UI | `<h2 className={listStyles.sectionTitle}>🍃 Liga de manejo eficiente del mes</h2>` |
| components/CommunityCarData.tsx:95 | 🔋 | UI | `<h2 className={listStyles.sectionTitle}>🔋 Salud de batería de la comunidad</h2>` |
| components/CommunityStations.tsx:249 | 📍 | UI | `<CardTitle icon="📍">Estaciones aportadas por la comunidad</CardTitle>` |
| components/CommunityStations.tsx:274 | 🗺️ | UI | `🗺️ Ver en mapa` |
| components/CommunityStations.tsx:294 | 🌐 | UI | `🌐 Red` |
| components/CommunityStations.tsx:308 | 📍 | UI | `📍 Ciudad` |
| components/CommunityStations.tsx:321 | 🔌 | UI | `🔌 Conector` |
| components/CommunityStations.tsx:339 | ⚡ | UI | `⚡ Potencia mínima` |
| components/CommunityStations.tsx:383 | 🌐 | UI | `🌐 Red` |
| components/CommunityStations.tsx:396 | 📍 | UI | `📍 Ciudad` |
| components/CommunityStations.tsx:404 | 📝 | UI | `📝 Nombre / ubicación` |
| components/CommunityStations.tsx:418 | 🗺️ | UI | `<span className={styles.stationLabel}>🗺️ Ubicación en el mapa</span>` |
| components/CommunityStations.tsx:425 | ⚡ | UI | `⚡ Corriente` |
| components/CommunityStations.tsx:442 | 🔌 | UI | `🔌 Conector` |
| components/CommunityStations.tsx:478 | 💬 | UI | `💬 Notas del lugar` |
| components/CommunityStations.tsx:501 | 🔌 | UI | `<CardTitle icon="🔌">` |
| components/CommunityStations.tsx:512 | 📱 | UI | `{net.instructions && <p className={styles.intro}>📱 {net.instructions}</p>}` |
| components/CommunityStations.tsx:557 | 🗺️ | UI | `🗺️ Ver en mapa` |
| components/CommunityStations.tsx:568 | ⚠️ | UI | `⚠️ Reportada fuera de servicio {formatRelativeTime(new Date(alert.lastFailureAt))}` |
| components/CommunityStations.tsx:573 | 💡 | UI | `<div className={styles.stationNotes}>💡 {station.access_notes}</div>` |
| components/CommunityStations.tsx:583 | ✅ | UI | `✅ Funcionó` |
| components/CommunityStations.tsx:590 | ❌ | UI | `❌ Falló` |
| components/CommunityStations.tsx:597 | ⏳ | UI | `⏳ Ocupado` |
| components/CommunityStations.tsx:601 | 🔔 | UI | `labels={['🔔 Avisarme si falla', '🔕 No avisarme']}` |
| components/CommunityStations.tsx:601 | 🔕 | UI | `labels={['🔔 Avisarme si falla', '🔕 No avisarme']}` |
| components/ContentReactions.tsx:125 | 👍 | UI | `👍 {likeCount > 0 ? 'Me sirvió (${likeCount})' : 'Me sirvió'}` |
| components/ContentReactions.tsx:128 | 💬 | UI | `💬 {showComments ? 'Ocultar comentarios' : 'Comentarios'}` |
| components/EntryFormShell.tsx:76 | 💬 | comment | `// The free-text "💬 Notas" field, identical in all three entry forms.` |
| components/EntryFormShell.tsx:81 | 💬 | UI | `💬 Notas` |
| components/ErrorBoundary.tsx:51 | 🔄 | UI | `<div className={styles.icon}>🔄</div>` |
| components/ErrorBoundary.tsx:63 | 😵 | UI | `<div className={styles.icon}>😵</div>` |
| components/FirmwareCard.tsx:49 | 🧩 | UI | `<CardTitle icon="🧩">Versiones de software de la pantalla</CardTitle>` |
| components/FollowButton.tsx:15 | 🔔 | UI | `export default function FollowButton({ target, labels = ['🔔 Seguir', '🔕 Dejar de seguir'] }: FollowButtonPro` |
| components/FollowButton.tsx:15 | 🔕 | UI | `export default function FollowButton({ target, labels = ['🔔 Seguir', '🔕 Dejar de seguir'] }: FollowButtonPro` |
| components/iconGlyphs.tsx:51 | 🧭 | comment | `// Compass: the trip planner (its pages use 🧭), distinct from Rutas' map.` |
| components/InsuranceAddonsAdmin.tsx:132 | 🧊 | UI | `placeholder="🧊"` |
| components/InsuranceAddonsAdmin.tsx:186 | ➕ | UI | `<h2 className={listStyles.sectionTitle}>➕ Adicionales de seguro</h2>` |
| components/InsuranceAddonsAdmin.tsx:187 | ⚠️ | UI | `{error && <p className={formStyles.hintWarning}>⚠️ {error}</p>}` |
| components/InsuranceProvidersAdmin.tsx:96 | 🏢 | UI | `<h2 className={listStyles.sectionTitle}>🏢 Aseguradoras</h2>` |
| components/InsuranceProvidersAdmin.tsx:97 | ⚠️ | UI | `{error && <p className={formStyles.hintWarning}>⚠️ {error}</p>}` |
| components/InsuranceQuoteCard.tsx:41 | 📄 | UI | `📄 {INSURANCE_COVERAGE_LABELS[quote.coverage_level]} · 👥 {quote.driver_count} conductor` |
| components/InsuranceQuoteCard.tsx:41 | 👥 | UI | `📄 {INSURANCE_COVERAGE_LABELS[quote.coverage_level]} · 👥 {quote.driver_count} conductor` |
| components/InsuranceQuoteCard.tsx:42 | 🎂 | UI | `{quote.driver_count === 1 ? '' : 'es'} · 🎂 {quote.average_driver_age} años promedio · 📍{' '}` |
| components/InsuranceQuoteCard.tsx:42 | 📍 | UI | `{quote.driver_count === 1 ? '' : 'es'} · 🎂 {quote.average_driver_age} años promedio · 📍{' '}` |
| components/InsuranceQuoteCard.tsx:43 | 📅 | UI | `{INSURANCE_ZONE_LABELS[quote.zone]} · 📅 {formatDate(quote.hire_date)}` |
| components/InsuranceQuoteCard.tsx:46 | 💸 | UI | `<p className={styles.realCaseConditions}>💸 Deducible {formatCurrency(quote.deductible_uyu, 2)}</p>` |
| components/InsuranceQuoteCard.tsx:58 | 💬 | UI | `{quote.notes && <p className={styles.realCaseConditions}>💬 {quote.notes}</p>}` |
| components/Layout.tsx:148 | 🇺🇾 | UI | `<div className={styles.brandSub}>Uruguay 🇺🇾</div>` |
| components/Layout.tsx:194 | 🔔 | UI | `🔔 Notificaciones` |
| components/Layout.tsx:240 | 🇺🇾 | UI | `Amantes de la Vigo 🇺🇾` |
| components/LocationPicker.tsx:102 | 📍 | UI | `📍 {locating ? 'Buscando…' : 'Usar mi ubicación'}` |
| components/PhotoPlaceholder.tsx:8 | 📷 | UI | `📷` |
| components/PurchaseCommunitySection.tsx:93 | 💬 | UI | `{p.notes && <div className={styles.itemNotes}>💬 {p.notes}</div>}` |
| components/SendToCarButton.tsx:81 | 🚗 | UI | `🚗 Enviar al auto` |
| components/ServiceEntryCard.tsx:27 | ⚙️ | UI | `⚙️ {entry.service_date} · {entry.odometer_km.toLocaleString('es-UY')} km · {entry.dealer}` |
| components/ServiceEntryCard.tsx:30 | 💬 | UI | `{entry.notes && <p className={styles.realCaseConditions}>💬 {entry.notes}</p>}` |
| components/SiteSearch.tsx:18 | 🛠️ | UI | `service_entry: '🛠️',` |
| components/SiteSearch.tsx:19 | 🗺️ | UI | `trip_log: '🗺️',` |
| components/SiteSearch.tsx:20 | 🔩 | UI | `part_purchase: '🔩',` |
| components/StationPickerModal.tsx:29 | 🗺️ | UI | `{ value: 'map', label: '🗺️ Mapa' },` |
| components/StationPickerModal.tsx:165 | 🌐 | UI | `🌐 Red` |
| components/StationPickerModal.tsx:179 | 📍 | UI | `📍 Ciudad` |
| components/StationPickerModal.tsx:191 | 📍 | UI | `📍 {locating ? 'Buscando…' : 'Cerca mío'}` |
| components/StationPickerModal.tsx:249 | ✅ | UI | `✅ Elegir esta estación` |
| components/TripCard.tsx:107 | 🗺️ | UI | `<span aria-hidden="true">🗺️</span> Ver en mapa` |
| components/TripCard.tsx:113 | ⚡ | UI | `<span aria-hidden="true">⚡</span> Total en cargas: $` |
| components/TripCard.tsx:121 | 💡 | UI | `<span aria-hidden="true">💡</span> {trip.notes}` |
| components/TripCard.tsx:173 | 📍 | UI | `<span aria-hidden="true">📍</span> {trip.distance_km.toLocaleString('es-UY')} km` |
| components/TripMap.tsx:32 | 🟣 | UI | `origin: '🟣',` |
| components/TripMap.tsx:33 | 🟠 | UI | `charge: '🟠',` |
| components/TripMap.tsx:34 | 🔵 | UI | `destination: '🔵',` |
| components/TripMap.tsx:162 | ⏱️ | UI | `<div>⏱️ {p.durationMinutes} min de carga</div>` |
| components/UI.tsx:19 | 🚗 | comment | `// Page titles start with a decorative emoji ("🚗 Mi Vigo"). Split it out so` |
| components/VehicleLeaderboard.tsx:5 | 🥇 | UI | `const MEDALS = ['🥇', '🥈', '🥉']` |
| components/VehicleLeaderboard.tsx:5 | 🥈 | UI | `const MEDALS = ['🥇', '🥈', '🥉']` |
| components/VehicleLeaderboard.tsx:5 | 🥉 | UI | `const MEDALS = ['🥇', '🥈', '🥉']` |
| data/accessories.json:6 | 🛞 | content data | `"icon": "🛞",` |
| data/accessories.json:25 | 📱 | content data | `"icon": "📱",` |
| data/accessories.json:56 | 🔌 | content data | `"icon": "🔌",` |
| data/accessories.json:71 | 🧩 | content data | `"icon": "🧩",` |
| data/accessories.json:90 | 🔑 | content data | `"icon": "🔑",` |
| data/accessories.json:105 | 🔌 | content data | `"icon": "🔌",` |
| data/accessories.json:124 | ✨ | content data | `"icon": "✨",` |
| data/accessories.json:128 | ⚠️ | content data | `"text": "Oferta para el grupo de Sebastián Multiservicios: nanocerámica con rechazo IR90, UVA 99%, UVB 99%. Co` |
| data/charging.json:4 | 🇺🇾 | content data | `"source": "WhatsApp - Amantes de la Vigo Uruguay 🇺🇾 + Manual de uso oficial Dongfeng VIGO"` |
| data/ficha-tecnica.json:5 | 📐 | content data | `"icon": "📐",` |
| data/ficha-tecnica.json:27 | ⚙️ | content data | `"icon": "⚙️",` |
| data/ficha-tecnica.json:54 | 🛞 | content data | `"icon": "🛞",` |
| data/ficha-tecnica.json:72 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:77 | 🔴 | content data | `{ "icon": "🔴", "name": "Airbag", "meaning": "Falla en el sistema de airbags.", "severity": "danger" },` |
| data/ficha-tecnica.json:79 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:85 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:91 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:97 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:103 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:109 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:115 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:121 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:127 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:133 | 🔴 | content data | `"icon": "🔴",` |
| data/ficha-tecnica.json:139 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:145 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:151 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:157 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:163 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:169 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:175 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:181 | 🟡 | content data | `"icon": "🟡",` |
| data/ficha-tecnica.json:187 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:193 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:199 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:205 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:211 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:217 | 🟢 | content data | `"icon": "🟢",` |
| data/ficha-tecnica.json:223 | 🟡 | content data | `"icon": "🟡",` |
| data/installerFeatures.json:6 | 🛡️ | content data | `"icon": "🛡️",` |
| data/installerFeatures.json:64 | 🚗 | content data | `"icon": "🚗",` |
| data/installerFeatures.json:135 | 🎵 | content data | `"icon": "🎵",` |
| data/installerFeatures.json:240 | 📱 | content data | `"icon": "📱",` |
| data/licences.json:7 | 🗣️ | content data | `"icon": "🗣️",` |
| data/licences.json:58 | 🎙️ | content data | `"icon": "🎙️",` |
| data/licences.json:99 | 🎧 | content data | `"icon": "🎧",` |
| data/licences.json:131 | 🗺️ | content data | `"icon": "🗺️",` |
| data/licences.json:155 | 💻 | content data | `"icon": "💻",` |
| data/mantenimiento.json:77 | 🔌 | content data | `"icon": "🔌",` |
| data/mantenimiento.json:96 | 🚗 | content data | `"icon": "🚗",` |
| data/mantenimiento.json:107 | ❄️ | content data | `"icon": "❄️",` |
| data/mantenimiento.json:118 | 🖥️ | content data | `"icon": "🖥️",` |
| data/parts.json:6 | 🛞 | content data | `"icon": "🛞",` |
| data/parts.json:22 | 🌬️ | content data | `"icon": "🌬️",` |
| data/parts.json:33 | 🌧️ | content data | `"icon": "🌧️",` |
| data/parts.json:43 | 🔋 | content data | `"icon": "🔋",` |
| data/parts.json:54 | 🛑 | content data | `"icon": "🛑",` |
| data/parts.json:65 | 🪟 | content data | `"icon": "🪟",` |
| data/parts.json:78 | 🚪 | content data | `"icon": "🚪",` |
| data/parts.json:88 | 🪞 | content data | `"icon": "🪞",` |
| data/parts.json:98 | 🚗 | content data | `"icon": "🚗",` |
| data/parts.json:108 | 💡 | content data | `"icon": "💡",` |
| data/parts.json:118 | 📦 | content data | `"icon": "📦",` |
| data/tech-faq.json:6 | 🖥️ | content data | `"icon": "🖥️",` |
| data/tech-faq.json:45 | 🚗 | content data | `"icon": "🚗",` |
| data/tech-faq.json:92 | 🛠️ | content data | `"icon": "🛠️",` |
| data/tech-faq.json:132 | ⏱️ | content data | `"icon": "⏱️",` |
| data/tech-faq.json:138 | 🔋 | content data | `"icon": "🔋",` |
| data/tech-faq.json:144 | 🌧️ | content data | `"icon": "🌧️",` |
| data/tech-faq.json:150 | 🔒 | content data | `"icon": "🔒",` |
| data/tech-faq.json:156 | 📱 | content data | `"icon": "📱",` |
| data/tech-faq.json:162 | 🛣️ | content data | `"icon": "🛣️",` |
| data/tech-faq.json:168 | 🛞 | content data | `"icon": "🛞",` |
| data/tech-faq.json:174 | 🔖 | content data | `"icon": "🔖",` |
| data/tech-faq.json:180 | ❄️ | content data | `"icon": "❄️",` |
| data/tech-faq.json:186 | 🚕 | content data | `"icon": "🚕",` |
| data/tech-faq.json:192 | 🛡️ | content data | `"icon": "🛡️",` |
| data/tech-faq.json:198 | 🌎 | content data | `"icon": "🌎",` |
| data/tech-faq.json:204 | 💯 | content data | `"icon": "💯",` |
| data/tech-faq.json:210 | 🐎 | content data | `"icon": "🐎",` |
| data/tech-faq.json:216 | 🔌 | content data | `"icon": "🔌",` |
| data/tech-faq.json:222 | 🗓️ | content data | `"icon": "🗓️",` |
| data/tech-faq.json:228 | ⚠️ | content data | `"icon": "⚠️",` |
| data/tech-faq.json:234 | 🪑 | content data | `"icon": "🪑",` |
| data/tech-faq.json:240 | 🤖 | content data | `"icon": "🤖",` |
| lib/credentials.ts:13 | 👆 | UI | `emoji: '👆',` |
| lib/notifications.ts:38 | ⚠️ | UI | `station_failure: '⚠️',` |
| lib/notifications.ts:39 | 💬 | UI | `comment: '💬',` |
| lib/notifications.ts:40 | 👍 | UI | `reaction: '👍',` |
| lib/notifications.ts:41 | 🚗 | UI | `vehicle_trip: '🚗',` |
| lib/notifications.ts:42 | 🔧 | UI | `vehicle_service: '🔧',` |
| lib/notifications.ts:43 | ↩️ | UI | `car_rollback: '↩️',` |
| lib/notifications.ts:44 | 🔌 | UI | `car_charge_draft: '🔌',` |
| lib/notifications.ts:45 | 🧪 | UI | `car_beta_request: '🧪',` |
| lib/notifications.ts:46 | 🧪 | UI | `car_beta: '🧪',` |
| lib/notifications.ts:47 | 🕶️ | UI | `car_guest_mode: '🕶️',` |
| lib/notifications.ts:48 | ⏳ | UI | `car_chain_expiring: '⏳',` |
| pages/AccessoriesPage.tsx:29 | 🔧 | UI | `title="🔧 Accesorios"` |
| pages/CarePage.tsx:15 | 🧰 | UI | `<PageHeader title="🧰 Cuidar tu Vigo" subtitle="Services, repuestos y accesorios, con datos de otros dueños." ` |
| pages/ChargingPage.tsx:69 | ⚡ | UI | `title="⚡ Carga"` |
| pages/ChargingPage.tsx:75 | 🧭 | UI | `🧭 <Link to="/rutas/planificar">Planificá tu viaje</Link>: te decimos dónde cargar en el camino.` |
| pages/ChargingPage.tsx:82 | 🔋 | UI | `<CardTitle icon="🔋">Autonomía</CardTitle>` |
| pages/ChargingPage.tsx:108 | ⚠️ | UI | `<p className={styles.autonomyDisclaimer}>⚠️ {autonomy.disclaimer}</p>` |
| pages/ChargingPage.tsx:112 | 🏠 | UI | `<CardTitle icon="🏠">{homeCharging.title}</CardTitle>` |
| pages/ChargingPage.tsx:117 | 🔌 | UI | `<CardTitle icon="🔌">{data.v2l.title}</CardTitle>` |
| pages/ChargingPage.tsx:127 | 📊 | UI | `<CardTitle icon="📊">Promedio por proveedor</CardTitle>` |
| pages/ChargingPage.tsx:173 | 💰 | UI | `💰 Promedio real pagado por la comunidad:{' '}` |
| pages/ChargingPage.tsx:180 | 💡 | UI | `{c.tips && <p className={styles.chargerTip}>💡 {c.tips}</p>}` |
| pages/CommunityFeedPage.tsx:56 | 🗺️ | UI | `viaje: { icon: '🗺️', label: 'Viaje' },` |
| pages/CommunityFeedPage.tsx:57 | 🛠️ | UI | `service: { icon: '🛠️', label: 'Service' },` |
| pages/CommunityFeedPage.tsx:58 | 🛒 | UI | `repuesto: { icon: '🛒', label: 'Compra' },` |
| pages/CommunityFeedPage.tsx:209 | 🌐 | UI | `<PageHeader title="🌐 Comunidad" subtitle="Costos y viajes compartidos por otros dueños de Vigo." />` |
| pages/CommunityFeedPage.tsx:249 | 🏁 | UI | `<h2 className={listStyles.sectionTitle}>🏁 Vehículos con más km compartidos</h2>` |
| pages/CostsPage.tsx:164 | 💰 | UI | `<PageHeader title="💰 Costos" subtitle="¿Cuánto cuesta cargar y cuánto ahorrás frente a la nafta?" />` |
| pages/CostsPage.tsx:167 | 📏 | UI | `<CardTitle icon="📏">Costo por kilómetro</CardTitle>` |
| pages/CostsPage.tsx:185 | 🔋 | UI | `<CardTitle icon="🔋">` |
| pages/CostsPage.tsx:211 | 🌐 | UI | `<CardTitle icon="🌐">Números reales aportados por la comunidad</CardTitle>` |
| pages/CostsPage.tsx:264 | ⚙️ | UI | `<p className={styles.realCaseConditions}>⚙️ {c.conditions}</p>` |
| pages/CostsPage.tsx:266 | 🔥 | UI | `<span>🔥</span> {c.comparison}` |
| pages/CostsPage.tsx:278 | 📋 | UI | `<CardTitle icon="📋">Patente anual</CardTitle>` |
| pages/CostsPage.tsx:312 | 🛡️ | UI | `<CardTitle icon="🛡️">Rango de precios reportado</CardTitle>` |
| pages/CostsPage.tsx:327 | 📊 | UI | `<CardTitle icon="📊">Promedio por aseguradora</CardTitle>` |
| pages/CostsPage.tsx:347 | 📄 | UI | `<CardTitle icon="📄">Promedio por cobertura</CardTitle>` |
| pages/FaqPage.tsx:47 | 🔗 | UI | `{copied ? '✓ Enlace copiado' : '🔗 Copiar enlace'}` |
| pages/FaqPage.tsx:70 | 💬 | UI | `title="💬 Preguntas frecuentes"` |
| pages/FichaTecnicaPage.tsx:31 | 📋 | UI | `title="📋 Ficha técnica"` |
| pages/FichaTecnicaPage.tsx:61 | 🚨 | UI | `<CardTitle icon={severity === 'danger' ? '🚨' : severity === 'warning' ? '⚠️' : 'ℹ️'}>` |
| pages/FichaTecnicaPage.tsx:61 | ⚠️ | UI | `<CardTitle icon={severity === 'danger' ? '🚨' : severity === 'warning' ? '⚠️' : 'ℹ️'}>` |
| pages/FichaTecnicaPage.tsx:61 | ℹ️ | UI | `<CardTitle icon={severity === 'danger' ? '🚨' : severity === 'warning' ? '⚠️' : 'ℹ️'}>` |
| pages/FichaTecnicaPage.tsx:81 | 🔎 | UI | `<CardTitle icon="🔎">VIN (número de chasis) y puertos de diagnóstico</CardTitle>` |
| pages/FichaTecnicaPage.tsx:88 | 📝 | UI | `<CardTitle icon="📝">Términos de garantía</CardTitle>` |
| pages/GlossaryPage.tsx:22 | 🔤 | UI | `<PageHeader title="🔤 Glosario" subtitle="Las palabras raras del auto eléctrico, dichas simple." />` |
| pages/GuidePage.tsx:19 | 📖 | UI | `<PageHeader title="📖 Aprender" subtitle="Todo lo que querés saber de tu Vigo, en un solo lugar." />` |
| pages/HomePage.tsx:38 | ⚡ | UI | `title="⚡ Wiki Vigo Uruguay"` |
| pages/HomePage.tsx:44 | 🌐 | UI | `<CardTitle icon="🌐">La comunidad en números</CardTitle>` |
| pages/HomePage.tsx:57 | 🏁 | UI | `<CardTitle icon="🏁">Ranking de kilómetros</CardTitle>` |
| pages/LicencesPage.tsx:52 | 📜 | UI | `title="📜 Licencias y código fuente"` |
| pages/LicencesPage.tsx:57 | ℹ️ | UI | `<CardTitle icon="ℹ️">Antes de leer</CardTitle>` |
| pages/LicencesPage.tsx:85 | ⚖️ | UI | `<CardTitle icon="⚖️">Voces Supertonic: restricciones de uso (Open RAIL-M)</CardTitle>` |
| pages/LicencesPage.tsx:117 | 🧩 | UI | `<CardTitle icon="🧩">Nuestro propio código</CardTitle>` |
| pages/LoginPage.tsx:175 | 🔑 | UI | `<PageHeader title="🔑 Iniciar sesión" subtitle="Sin contraseña: te enviamos un código por email." />` |
| pages/MantenimientoPage.tsx:33 | 🛠️ | UI | `title="🛠️ Mantenimiento"` |
| pages/MantenimientoPage.tsx:41 | 🗓️ | UI | `<CardTitle icon="🗓️">{item.interval}</CardTitle>` |
| pages/MantenimientoPage.tsx:53 | 🌡️ | UI | `<CardTitle icon="🌡️">Uso en condiciones severas</CardTitle>` |
| pages/MantenimientoPage.tsx:87 | 🌐 | UI | `<CardTitle icon="🌐">Costos reales por ciudad</CardTitle>` |
| pages/ModerationPage.tsx:236 | 🛡️ | UI | `<PageHeader title="🛡️ Moderación" subtitle="Contenido público y usuarios de la comunidad." />` |
| pages/ModerationPage.tsx:595 | 🚗 | UI | `u.vehicle_member_count > 1 && '🚗 comparte vehículo (${u.vehicle_member_count})',` |
| pages/NewInsuranceQuotePage.tsx:253 | 🛡️ | UI | `title={isEdit ? '🛡️ Editar seguro' : '🛡️ Nuevo seguro'}` |
| pages/NewInsuranceQuotePage.tsx:253 | 🛡️ | UI | `title={isEdit ? '🛡️ Editar seguro' : '🛡️ Nuevo seguro'}` |
| pages/NewInsuranceQuotePage.tsx:264 | 🏢 | UI | `🏢 Aseguradora` |
| pages/NewInsuranceQuotePage.tsx:285 | 📄 | UI | `📄 Nivel de cobertura` |
| pages/NewInsuranceQuotePage.tsx:307 | 👥 | UI | `👥 Conductores` |
| pages/NewInsuranceQuotePage.tsx:322 | 🎂 | UI | `🎂 Edad promedio` |
| pages/NewInsuranceQuotePage.tsx:339 | 📍 | UI | `📍 Zona de circulación` |
| pages/NewInsuranceQuotePage.tsx:361 | 📅 | UI | `📅 Fecha de contratación` |
| pages/NewInsuranceQuotePage.tsx:374 | ⏳ | UI | `⏳ Período contratado` |
| pages/NewInsuranceQuotePage.tsx:394 | 💰 | UI | `💰 Costo total del período (UYU)` |
| pages/NewInsuranceQuotePage.tsx:414 | 💸 | UI | `💸 Deducible (UYU)` |
| pages/NewInsuranceQuotePage.tsx:430 | ⚠️ | UI | `⚠️ Esta cobertura suele tenerlo. Si no lo sabés, podés guardar igual.` |
| pages/NewPartPurchasePage.tsx:176 | 🛒 | UI | `title={isEdit ? '🛒 Editar compra' : '🛒 Nueva compra'}` |
| pages/NewPartPurchasePage.tsx:176 | 🛒 | UI | `title={isEdit ? '🛒 Editar compra' : '🛒 Nueva compra'}` |
| pages/NewPartPurchasePage.tsx:188 | 📅 | UI | `📅 Fecha` |
| pages/NewPartPurchasePage.tsx:201 | 🗂️ | UI | `🗂️ Categoría` |
| pages/NewPartPurchasePage.tsx:224 | 🔩 | UI | `🔩 ¿Qué compraste?` |
| pages/NewPartPurchasePage.tsx:240 | 🔗 | UI | `🔗 Link a la publicación (opcional)` |
| pages/NewPartPurchasePage.tsx:274 | 🖼️ | UI | `🖼️ Foto del producto (opcional)` |
| pages/NewPartPurchasePage.tsx:290 | 🏪 | UI | `🏪 ¿Dónde?` |
| pages/NewPartPurchasePage.tsx:304 | 💰 | UI | `💰 Precio (UYU)` |
| pages/NewPartPurchasePage.tsx:323 | 📏 | UI | `📏 Kilometraje` |
| pages/NewPartPurchasePage.tsx:338 | 📍 | UI | `📍 Ciudad` |
| pages/NewServiceEntryPage.tsx:119 | 🛠️ | UI | `title={isEdit ? '🛠️ Editar costo de service' : '🛠️ Nuevo costo de service'}` |
| pages/NewServiceEntryPage.tsx:119 | 🛠️ | UI | `title={isEdit ? '🛠️ Editar costo de service' : '🛠️ Nuevo costo de service'}` |
| pages/NewServiceEntryPage.tsx:132 | 📅 | UI | `📅 Fecha` |
| pages/NewServiceEntryPage.tsx:145 | 📏 | UI | `📏 Kilometraje` |
| pages/NewServiceEntryPage.tsx:162 | 🔧 | UI | `🔧 Taller` |
| pages/NewServiceEntryPage.tsx:178 | 🛠️ | UI | `🛠️ Tipo de service` |
| pages/NewServiceEntryPage.tsx:194 | 💰 | UI | `💰 Costo (UYU)` |
| pages/NewServiceEntryPage.tsx:209 | 📍 | UI | `📍 Ciudad` |
| pages/NewTripLogPage.tsx:319 | 🌐 | UI | `🌐 Red` |
| pages/NewTripLogPage.tsx:336 | 📍 | UI | `📍 Ciudad` |
| pages/NewTripLogPage.tsx:350 | ⚡ | UI | `⚡ Corriente` |
| pages/NewTripLogPage.tsx:364 | 🔌 | UI | `🔌 Conector` |
| pages/NewTripLogPage.tsx:381 | 🗺️ | UI | `<label className={styles.smallLabel}>🗺️ Ubicación en el mapa</label>` |
| pages/NewTripLogPage.tsx:433 | 🔌 | UI | `<span className={styles.smallLabel}>🔌 Cargador</span>` |
| pages/NewTripLogPage.tsx:449 | 🔎 | UI | `🔎 Buscar cargador…` |
| pages/NewTripLogPage.tsx:467 | ⏳ | UI | `label="⏳ Minutos cargando"` |
| pages/NewTripLogPage.tsx:528 | 💰 | UI | `label="💰 Costo de la carga (UYU)"` |
| pages/NewTripLogPage.tsx:536 | 🔌 | UI | `label="🔌 Energía cargada (kWh, según el cargador)"` |
| pages/NewTripLogPage.tsx:546 | 💬 | UI | `💬 Nota` |
| pages/NewTripLogPage.tsx:913 | 🗺️ | UI | `title={isEdit ? '🗺️ Editar viaje' : '🗺️ Nuevo viaje'}` |
| pages/NewTripLogPage.tsx:913 | 🗺️ | UI | `title={isEdit ? '🗺️ Editar viaje' : '🗺️ Nuevo viaje'}` |
| pages/NewTripLogPage.tsx:927 | 🗺️ | UI | `title="🗺️ Nuevo viaje"` |
| pages/NewTripLogPage.tsx:995 | 🗺️ | UI | `title={'🗺️ ${STEP_TITLES[step]}'}` |
| pages/NewTripLogPage.tsx:1000 | 🗺️ | UI | `title={isEdit ? '🗺️ Editar viaje' : '🗺️ Nuevo viaje'}` |
| pages/NewTripLogPage.tsx:1000 | 🗺️ | UI | `title={isEdit ? '🗺️ Editar viaje' : '🗺️ Nuevo viaje'}` |
| pages/NewTripLogPage.tsx:1018 | 📍 | UI | `📍 Origen` |
| pages/NewTripLogPage.tsx:1030 | 🏁 | UI | `🏁 Destino` |
| pages/NewTripLogPage.tsx:1045 | 📅 | UI | `📅 Fecha` |
| pages/NewTripLogPage.tsx:1058 | 📏 | UI | `📏 Distancia (km)` |
| pages/NewTripLogPage.tsx:1079 | 🚙 | UI | `<span className={formStyles.label}>🚙 Modelo</span>` |
| pages/NewTripLogPage.tsx:1116 | 🔋 | UI | `🔋 Batería al salir (%)` |
| pages/NewTripLogPage.tsx:1130 | 🪫 | UI | `🪫 Batería al llegar (%)` |
| pages/NewTripLogPage.tsx:1146 | ⏱️ | UI | `⏱️ Velocidad media del viaje (km/h)` |
| pages/NewTripLogPage.tsx:1160 | ⚡ | UI | `<span className={formStyles.label}>⚡ Paradas de carga</span>` |
| pages/NewTripLogPage.tsx:1204 | ⭐ | UI | `label="⭐ ¿Cómo estuvo el viaje?"` |
| pages/NotFoundPage.tsx:9 | 🧭 | UI | `title="🧭 No encontramos esa página"` |
| pages/NotificationsPage.tsx:54 | 🔔 | UI | `title="🔔 Notificaciones"` |
| pages/NotificationsPage.tsx:63 | 🔔 | UI | `No tenés notificaciones. ¿Querés enterarte de algo? Tocá «🔔 Avisarme si falla» en una estación de{' '}` |
| pages/NotificationsPage.tsx:64 | 🔔 | UI | `<Link to="/carga">Carga</Link> o «🔔 Seguir» en un aporte de la{' '}` |
| pages/NotificationsPage.tsx:81 | 🔔 | UI | `{NOTIFICATION_ICON[n.kind as NotificationKind] ?? '🔔'}` |
| pages/NovedadesPage.tsx:56 | 🆕 | UI | `title="🆕 Novedades de las mejoras"` |
| pages/NovedadesPage.tsx:71 | 📦 | UI | `<CardTitle icon="📦">{'Versión ${r.serial} · ${when(r.published_at)}'}</CardTitle>` |
| pages/PartsPage.tsx:27 | 🔩 | UI | `<PageHeader as="h2" title="🔩 Repuestos y consumibles" subtitle={partsCatalog.intro} />` |
| pages/RoutePlannerPage.tsx:236 | 🧭 | UI | `title="🧭 Planificar un viaje"` |
| pages/RoutePlannerPage.tsx:327 | 🗺️ | UI | `<CardTitle icon="🗺️">` |
| pages/RoutePlannerPage.tsx:357 | 🟣 | UI | `<span className={styles.legPlace}>🟣 {result.query.origin}</span>` |
| pages/RoutePlannerPage.tsx:363 | 🟠 | UI | `🟠 {s.candidate.name}{' '}` |
| pages/RoutePlannerPage.tsx:376 | 🔵 | UI | `<span className={styles.legPlace}>🔵 {result.query.destination}</span>` |
| pages/RoutePlannerPage.tsx:393 | 🟣 | UI | `<Popup>🟣 {result.query.origin}</Popup>` |
| pages/RoutePlannerPage.tsx:401 | 🟠 | UI | `<Popup>🟠 {s.candidate.name}</Popup>` |
| pages/RoutePlannerPage.tsx:405 | 🔵 | UI | `<Popup>🔵 {result.query.destination}</Popup>` |
| pages/RoutePlannerPage.tsx:417 | 🔗 | UI | `🔗 Copiar enlace` |
| pages/RoutePlannerPage.tsx:421 | 💾 | UI | `💾 Guardar plan` |
| pages/RoutePlannerPage.tsx:430 | 📌 | UI | `<CardTitle icon="📌">Mis planes</CardTitle>` |
| pages/RoutesPage.tsx:41 | 📍 | UI | `<span aria-hidden="true">📍</span> {route.distance}` |
| pages/RoutesPage.tsx:56 | 💡 | UI | `<span aria-hidden="true">💡</span> {tip}` |
| pages/RoutesPage.tsx:100 | 🗺️ | UI | `<PageHeader title="🗺️ Rutas" subtitle="Guía de viajes con paradas de carga verificadas por el grupo." />` |
| pages/RoutesPage.tsx:103 | 🧭 | UI | `🧭 <Link to="/rutas/planificar">Planificá tu viaje</Link>: te sugerimos dónde cargar según el consumo` |
| pages/RoutesPage.tsx:123 | 🧠 | UI | `<CardTitle icon="🧠">Tips para optimizar la autonomía</CardTitle>` |
| pages/TechPage.tsx:11 | 📱 | UI | `title="📱 Tecnología"` |
