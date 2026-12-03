# Bóveda: one «Agregar una clave a la Bóveda» flow for the two ways (#91)

**Status:** designed 2026-12-03 (#92); built with the defaults of section 12 in W1 (#95, the extraction) and W2 (#97, the flow); W3 (#99, the
checklist). Section 14 records what was built. The design text below is as it was written. Read at `a3fe98c` (`main` after #86). Evidence tags
are those of the methodology: `[code]` `path:line`, `[doc]`, `[inferred]`, `[unverified]`.

Names follow `vault-keys.md` («Wording: one name for the owner's key»): **«clave de privacidad»** (short: «la clave»), **«Bóveda»**,
**«las 24 palabras»**, **«Llave de la Bóveda»** (the passkey), **«Permitir que el auto envíe la clave»**, **«Renovar el permiso»**.
One concept, one name, one glyph (`my-vigo-ia.md` §15).

**Pictures** (`specs/pictures/91/`) are **MOCK-UPS**: static HTML drawn from the tokens of `src/index.css` and the glyphs of
`iconGlyphs.tsx`, rendered to PNG. Fictional data only: a made-up screen name, made-up words from no list, no key, no account. The
left rail of the desktop pictures is a stub. **None was ever seen running**; the real components were not rendered.

## 1. Request

Lead, 2026-12-03 (#91): «The vault also has 2 ways of adding a key. The first is typing the 24 words, the second is by
synchronizing with the car. Could those ways be grouped in a add keys to vault flow? Now both ways exist in different cards.»

## 2. Inventory: what exists today

### 2.1 The page `/mi-vigo/boveda` (`VaultPage`, route `src/App.tsx:115`)

Card order, `src/pages/VaultPage.tsx:987-998`. `VAULT_INBOX_ENABLED` (`src/lib/vault/inboxFlag.ts:3`) is **on in production**
(`.env.production`: `VITE_VAULT_INBOX=1`); with it off the car cards and every inbox read are absent (`VaultPage.tsx:987,990`).

| # | Card (glyph) | Lines | What it holds | States it shows |
|---|---|---|---|---|
| 1 | «Tu auto espera tu confirmación» (`screen`), `CarRequestsCard`, flag | 478-523 | one block per open confirmation request: «La pantalla «…» pide que confirmes tu Bóveda antes de enviarle una clave de privacidad. Escaneá el código que muestra, o escribilo acá.», link «Escribir el código» → `/mi-vigo/boveda/auto`, «No fui yo» (rejects, no passkey) | hidden with no request; rejection message at 496 |
| 2 | «Llaves de la Bóveda» (`key`), `KeysCard` | 136-291 | the passkeys, enrolment, removal | no key (219), orphan (202-216), one key nudge (246), PRF unsupported (253). **Not part of this flow.** |
| 3 | «Claves de privacidad» (`privacyKey`), `DashcamCard` | 295-473 | the saved keys (list with «Ver» / «Borrar», 397-448), the long description (370-377), the status (378-388), the «6 claves» notice (389-394), **the typing form** (450-455, `RecoveryWordsForm`) and its button **«Escribir las 24 palabras»** (457-469) | empty (380-384: «Todavía no guardaste ninguna clave de privacidad. Tocá «Escribir las 24 palabras» y copialas de la pantalla del auto.» + with the flag «O dejá que el auto la envíe solo: mirá «Recibir la clave desde el auto», acá abajo.»), «N claves guardadas.», button disabled without a passkey or PRF (`canUse`, 304, 465) |
| 4 | «Recibir la clave desde el auto» (`download`), `InboxCard`, flag | 527-707 | the explanation (622-625), **the four steps** (626-637), the permission status «Activado el …» / «Sin activar.» (638-644), the stranded warning and **«Dejar de recibir desde el auto»** (645-658), the «6 envíos» warning (659-664), **the pending sendings** with «Guardar en la Bóveda» and «Descartar» (666-694), **«Permitir que el auto envíe la clave» / «Renovar el permiso»** (695-704) | not activated, activated, stranded (no passkey, key still published), sendings waiting, 6 waiting, sending to an earlier key (671-674) |
| 5 | «Clave de respaldo de ajustes» (`save`), `PassphraseCard` | 711-920 | another secret. **Not part of this flow.** | |
| — | footnote | 992-998 | | |

Behavior of the two ways, kept as it is (`[code]`):

- **Typing:** `onSaveTyped` (313-325) → `saveDashcamKey(user, keys, text, 'typed')`: one passkey prompt, the saved keys are read again,
  the card says `savedKeyMessage` (129-132: «Clave guardada cifrada en la Bóveda.» / «Clave guardada. Las anteriores se conservaron.» /
  «Esa clave ya estaba guardada.»). A save error stays in the card **and the form stays open** (318, test `VaultPage.test.tsx:411-413`).
  The draft lives only in `RecoveryWordsForm` (`RecoveryWordsForm.tsx:24`) and is dropped by closing it.
- **From the car:** `enable()` (550-573) publishes the inbox key, with a question when one is already published (552-560);
  `importRow()` (588-603) → `importInbox` (one passkey prompt, adds the key, deletes the sending and the equal ones);
  `discard()` (605-617) asks first; `stopReceiving()` (578-586) withdraws a stranded key. No polling: the card reads the inbox on
  mount and when the number of passkeys changes (544-548).
- **Both** need `canUse = prfUsable && keys.length > 0` (`DashcamCard` 304, `InboxCard` 530).

### 2.2 Other surfaces that name or host the two ways

| Surface | Where | What it does today |
|---|---|---|
| Confirm page | `VaultCarPage` `/mi-vigo/boveda/auto` (`App.tsx:117`), opened by the car's QR (`?k=`) | confirms the inbox key (`vault-find-key.md` R3). After «Confirmado»: «…Después abrí la Bóveda y tocá «Guardar en la Bóveda».» + «Ir a la Bóveda» (148-157). When the permission is missing: «Primero activá la Bóveda con una llave de la Bóveda y tocá «Permitir que el auto envíe la clave»…» + «Ir a la Bóveda» (168-178) |
| Checklist after pairing | `VaultChecklist` step 3 «Clave de privacidad del auto» (`VaultChecklist.tsx:233-279`), rendered by `LinkCarPage.tsx:86` | **a third description of the two ways** («Que la envíe el auto:» with the flag, 240-247; «Escribirla vos:», 248-251), the typing form inline (252-257), «Escribir las 24 palabras» (259-270, disabled until step 1), skip «Todavía no tengo la Dashcam» (271-273). State from the vault: «Listo» / «Pendiente: lo encontrás en la Bóveda» / «Por hacer» (145-149) |
| Hub | `hubSummary.ts:86-88`; row «Bóveda» | «Activá la Bóveda para guardar tu clave de privacidad.» / «Tenés una sola llave…» → `/mi-vigo/boveda`. **No item for a key that waits** `[code]` |
| Removal question | `VaultPage.tsx:163-167` | names «Recibir la clave desde el auto» as what must be activated again |
| The car's steps (private repository) | `vigo-hack` `docs/PRIVACY_KEY_UX.md` §2.1 D12, D13, M8 | quote three site labels and one path: **«Permitir que el auto envíe la clave»**, **«Guardar en la Bóveda»**, **«Escribir el código»**, and **WikiVigo › Mi Vigo › Bóveda**. They are the contract of section 7 `[doc]` |

### 2.3 Findings

| # | Finding | Tag |
|---|---|---|
| F1 | One goal (add a key) has **three homes**: card 3 (typing), card 4 (car), checklist step 3 (both, described again). The same two ways are explained in three wordings. | `[code]` |
| F2 | Card 3's description mixes three things: what a key is (kept), where the words are on the car (a typing matter), and that the car cannot reload a key (kept). | `[code]` `VaultPage.tsx:370-377` |
| F3 | The pending sendings sit **inside** a settings-like card (the permission, the renewal, the stranded notice), below a four-step manual. A key that waits is the one time-critical item of the page (a renewal makes it unreadable; 6 waiting block the car), yet it is the 4th card. | `[code]` `VaultPage.tsx:553-557`, `vault-keys.md` R2 |
| F4 | «Permitir…» / «Renovar el permiso» / «Dejar de recibir…» are not about adding a key; they are the car way's step 1 and its upkeep. Moving them with the way keeps them where the owner needs them, and out of the page of an owner who only types. | `[inferred]` |
| F5 | The pending sendings and the stranded notice (#39) must stay visible on the Bóveda page itself: the car says «abrí… Bóveda y tocá «Guardar en la Bóveda»». | `[doc]` car steps |
| F6 | After the car steps the card does not refresh by itself (no polling, 544-548); the owner reloads the page to see the sending. Outside this change (D8). | `[code]` |

## 3. Design

### 3.1 Principles

1. **One entry, two ways, one place each.** The key list stays where it is; **adding** is one button that opens one flow.
2. **Move, do not rewrite.** Every step, button, question and message of the two ways is moved with its code and its exact text
   (section 5 lists the few new lines). No change to `src/lib/vault/`, WebAuthn, encryption, RPCs, RLS, migrations or the car.
3. **A waiting key and a waiting confirmation stay on the Bóveda page**, on top, with their buttons, as the car's steps say.
4. **Nothing is added to the history that could hold a secret:** the words and the code never go into the address, the router state
   or storage (section 8, R2).
5. Same chrome as every Mi Vigo sub-page: `AreaHeader` (`‹ parent` push link, one `h1`), cards, the car's confirm/cancel buttons, line
   glyphs, no emoji (`miVigoIcons.test.ts`), 44 px targets (`touch.module.css`).

### 3.2 Where it lives (recommended: own pages under the Bóveda)

| Route | Screen | Back (`AreaHeader`) |
|---|---|---|
| `/mi-vigo/boveda` (existing) | the Bóveda | «‹ Mi Vigo» |
| `/mi-vigo/boveda/agregar` (new) | **choice** | «‹ Bóveda» |
| `/mi-vigo/boveda/agregar/auto` (new) | the car way: the steps, the permission, the pending keys | «‹ Agregar una clave» |
| `/mi-vigo/boveda/agregar/palabras` (new) | the typing way | «‹ Agregar una clave» |
| `/mi-vigo/boveda/auto?k=` (existing, **unchanged**: the car prints it) | confirm the inbox key | «‹ Bóveda» |

Every move is a **push**, so the browser's Back goes up one level (the rule of `AreaHeader`). The new routes sit behind the same
`RequireAuth` as the Bóveda (which keeps `pathname + search`). No `#` anchors (HashRouter owns the hash). Alternative B, unfolding
inside the card, is in `mobile-alt-en-la-tarjeta.png` and decision 1.

Why pages and not in-card (`[inferred]`): the car way is four steps, a permission and a list; unfolded in the card it makes the
page's longest card longer still (the page was already 2,276 px, 2.7 viewports, on a phone in the audit of `my-vigo-ia.md` §1.3, before #86 [doc]), it keeps two
flows' state in one component, and it gives no address to link from the checklist.

### 3.3 Entry points

| Where | State | What shows | Picture |
|---|---|---|---|
| Bóveda › «Claves de privacidad» | no passkey (or PRF unsupported) | button **«Agregar una clave a la Bóveda» disabled** + line «Para agregar una clave, primero activá la Bóveda en «Llaves de la Bóveda».» (the page's PRF warning already explains the unsupported case) | `mobile-1` frame 1 |
| same | passkey, no key | status «Todavía no guardaste ninguna clave de privacidad. Tocá «Agregar una clave a la Bóveda»: podés recibirla desde el auto o escribir las 24 palabras.»; button enabled; line «Podés recibirla desde el auto o escribir las 24 palabras.» | `mobile-1` frame 2 |
| same | keys | «N claves guardadas.» + the list (unchanged) + the button + the line | `mobile-1` frame 3 |
| same | 6 keys | as today the info notice (389-394); the button stays enabled (the database refuses the 7th with its own message, as today) | `mobile-2` frame 3 |
| Bóveda, **top card** | a sending waits | **«Tu auto envió una clave de privacidad»** (plural: «Tu auto envió N claves de privacidad») with the rows and their two buttons exactly as today, so the car's «abrí… Bóveda y tocá «Guardar en la Bóveda»» costs no extra tap | `mobile-1` frame 3, `desktop-1` |
| same top card | stranded (permission published, no passkey) | titled «Recibir la clave desde el auto», with today's warning and «Dejar de recibir desde el auto» (#39 stays visible on the page) | not drawn |
| Bóveda, top | a confirmation request waits | «Tu auto espera tu confirmación», unchanged, above the sending card | not drawn (unchanged) |
| Car way screen, top | the same three cards, same component | | `mobile-3` frame 1 |
| Checklist step 3 | after pairing | one button into the flow (3.8) | `mobile-5` |
| Hub | — | unchanged. A to-do «a key waits» is possible later (W5); it would land on the top card | |

The sending card, the request card and the stranded notice are **one component each**, rendered by the Bóveda page and by the car
way screen (never both on one screen), so a test and a fix touch one place.

### 3.4 The choice screen (`mobile-2-elegir.png`, `mobile-2-elegir-oscuro.png`, `desktop-2-elegir.png`)

`h1` «Agregar una clave a la Bóveda», glyph `lock` (the page belongs to the Bóveda, as `VaultCarPage`), subtitle «Elegí cómo agregar tu
clave de privacidad. Guardar otra no borra las anteriores.» Two option cards, each a **whole-card link** with a chevron:

| | Recibir la clave desde el auto | Escribir las 24 palabras |
|---|---|---|
| Glyph | `download` (today's glyph of that card) | `pencil` |
| One line | «El auto la envía cifrada directo a tu Bóveda: no escribís nada.» | «Copiás las 24 palabras de la pantalla del auto o de tu papel.» |
| Who it is for | «Para cuando la Dashcam está instalada y la pantalla del auto ya está conectada a tu cuenta.» | «Para cuando la pantalla no está conectada, el auto no tiene internet o la clave es de un auto anterior.» |
| Badge | **«Lo más fácil»** (the car itself says «Lo más fácil es guardar la clave en tu WikiVigo», `[doc]` `PRIVACY_KEY_UX.md` D10) | none |

- Order: the car way first (it needs nothing to be typed); the badge only says which is easier, it does not hide the other.
- Both options need the passkey. Without it: warning «Primero activá la Bóveda con una llave de la Bóveda.» + link «Ir a las llaves»
  (→ `/mi-vigo/boveda`), the options drawn disabled and **not links** (a disabled link must not navigate). PRF unsupported: the page's
  existing PRF alert and the options disabled.
- With 6 keys: today's info notice above the options (`Tu Bóveda ya tiene 6 claves de privacidad, el máximo…`); the options stay usable.
- The screen reads only the vault (`fetchVault`, as the page), nothing from the inbox.
- **Flag off:** no choice is shown; `/agregar` replaces itself with `/agregar/palabras`, and `/agregar/auto` shows «Recibir la clave desde
  el auto no está disponible en este momento.» (the text of `VaultCarPage.tsx:147`). The inbox tables are not queried from any new page.

### 3.5 The car way (`mobile-3-auto.png`, `desktop-3-auto.png`)

`AreaHeader`: «‹ Agregar una clave», glyph `lock`, `h1` «Recibir la clave desde el auto», subtitle = today's card text, moved
(622-625). Cards, top to bottom:

1. «Tu auto espera tu confirmación» (only with a request) and the **pending keys card** (only with sendings or the stranded case),
   the shared components of 3.3, with every behavior of 2.1 (`importRow`, `discard`, the earlier-key mark, the 6-waiting warning).
2. **«Cómo se hace»** (`download`): the four steps **verbatim** (626-637), the status «Activado el …» / «Sin activar.», the feedback, and
   the button «Permitir que el auto envíe la clave» (primary) or «Renovar el permiso» (secondary) with today's question (550-561).

States and messages (all moved):

| State | What the owner sees |
|---|---|
| First time | status «Sin activar.», primary «Permitir que el auto envíe la clave» → one passkey prompt |
| Enabled | message «Listo: el auto ya puede enviar tu clave de privacidad a tu Bóveda.»; status «Activado el …»; the button becomes «Renovar el permiso» |
| Server refuses the key | the danger alert `inboxKeyErrorMessage` (`vaultApi.ts`), status stays «Sin activar.» |
| A key arrived | the pending keys card (top); «Guardar en la Bóveda» → **success**: alert `savedKeyMessage` + the status «N claves guardadas.» + primary link «Ir a las claves» (→ `/mi-vigo/boveda`); the row is gone |
| Save error | danger alert at the top of the screen (the text of `importInbox`, incl. «Falta el permiso del envío…»); the row stays |
| 6 waiting / earlier key / stranded | the warnings and marks of 2.1, in the pending keys card |
| Renewal with keys waiting | the question of 552-560, unchanged |
| No passkey / PRF | as in 3.4 (the screen is reachable by address) |

### 3.6 The typing way (`mobile-4-palabras.png`, `desktop-4-palabras.png`)

`AreaHeader`: «‹ Agregar una clave», `h1` «Escribir las 24 palabras», subtitle = the sentence moved out of card 3: «Las palabras de la clave que usa el auto
están en Dashcam › Ajustes › Clave de privacidad › «Ver las palabras». Si la Dashcam todavía no está instalada en el auto, aún no hay
clave.» One card «Tu clave de privacidad» (`privacyKey`) holding `RecoveryWordsForm` **unchanged** (label, placeholder, the live
check, «Guardar en la Bóveda», «Cancelar»); «Cancelar» goes to the choice. A link «Ver las claves guardadas» (→ `/mi-vigo/boveda`) sits
under the form.

| State | What the owner sees |
|---|---|
| Typing | `n de 24 palabras.`; save disabled (`RecoveryWordsForm.tsx:43-48,80`) |
| Checks | «Las 24 palabras pasan el control.»; save enabled |
| Does not pass / other version | the form's own messages (`recoveryErrorMessage`); save disabled |
| Passkey canceled, server refusal, 7th key | danger alert above the form (today's text, e.g. «Borrá una antes de guardar otra.»); **the form stays open** |
| Saved | the form closes and the card shows: alert `savedKeyMessage` + «N claves guardadas.» + «Ir a las claves» (primary) + «Agregar otra clave» (→ choice). The words are gone from the page (the draft was state of the form) |

### 3.7 Back navigation and history

All moves are pushes except the two success buttons and «Cancelar»: «Ir a las claves» and «Agregar otra clave» **replace** the
entry, so Back from the Bóveda does not return to an emptied form. The car's QR page and its links are untouched, except the
not-ready text and its link (section 5).

### 3.8 The checklist (step 3 after pairing, `mobile-5-checklist.png`)

Step 3 loses its two descriptions and the inline form and becomes a **summary and one button**:

- text: «Recibila desde el auto o escribí las 24 palabras.»;
- primary **«Agregar una clave a la Bóveda»**: a link to `/mi-vigo/boveda/agregar`, drawn **disabled (a button)** until step 1 is done (as today) with the
  line «Primero activá la llave de la Bóveda (paso 1).»;
- secondary «Todavía no tengo la Dashcam» (kept);
- the state «Listo» / «Pendiente…» / «Por hacer» and «Todo listo» stay as they are (read from the vault).

Leaving to the flow leaves the pairing page; the flow's back goes to the Bóveda, not to the pairing form (whose code is spent). The
checklist's «Ir a la Bóveda» and its Bóveda links do the same today `[code]` (`VaultChecklist.tsx:213,242,283`).

### 3.9 The old cards

| Today | After |
|---|---|
| «Tu auto espera tu confirmación» | **stays** (top of the Bóveda, also on the car way), same component |
| «Llaves de la Bóveda», «Clave de respaldo de ajustes» | untouched |
| «Claves de privacidad» | **stays** as the list. The button «Escribir las 24 palabras» and the form are **removed** from it, replaced by «Agregar una clave a la Bóveda». Its description keeps «Cada clave… se ven sin ella.»; the last two sentences (where the words are) move to the typing way |
| «Recibir la clave desde el auto» | **removed as a card.** Folded: the steps and the permission → the car way (card «Cómo se hace»); the pending keys, the 6 warning and the stranded notice → the pending keys card (Bóveda top, car way) |
| Checklist step 3 | one button (3.8) |

Glyphs: no new glyph. `download` = receiving from the car (as before), `pencil` = typing, `privacyKey` = the key, `lock` = the Bóveda, `screen` = a screen's
request. One concept, one glyph holds (`my-vigo-ia.md` §15); `pencil` also means «edit» elsewhere on the site, which is a different concept; decision 7.

### 3.10 Layouts

| | 390 px (phone) | ≥ 900 px (desktop, content max 760) |
|---|---|---|
| Bóveda | one column; the entry button full text width in the card; the top card first | same single column |
| Choice | two option cards stacked, each ≥ 96 px tall, whole card tappable | **two cards side by side** (equal width) |
| Car way | single column; the pending keys card first, then the steps | same |
| Typing | single column; the textarea 4 rows | same |
| Buttons | 44 px minimum height, the car's confirm/cancel styles, wrap onto two lines when needed (as today) | same |
| Dark | tokens only (`mobile-2-elegir-oscuro.png`) | same |

## 4. Mock-ups

| File | Shows |
|---|---|
| `mobile-1-boveda-estados.png` | the Bóveda in three states: no passkey (button waits), passkey with no key, keys + a key sent by the car |
| `mobile-2-elegir.png` | the choice; without a passkey; with 6 keys |
| `mobile-2-elegir-oscuro.png` | the choice in the car's night theme |
| `mobile-3-auto.png` | the car way: key waiting, first time, saved |
| `mobile-4-palabras.png` | the typing way: typing, passes the check, saved |
| `mobile-5-checklist.png` | checklist step 3 |
| `mobile-alt-en-la-tarjeta.png` | alternative B (decision 1): the choice unfolded inside the card |
| `desktop-1-boveda.png`, `desktop-2-elegir.png`, `desktop-3-auto.png`, `desktop-4-palabras.png` | the same at 1,180 px |

![MOCK-UP: the Bóveda in three states (not a screenshot)](pictures/91/mobile-1-boveda-estados.png)

![MOCK-UP: the choice (not a screenshot)](pictures/91/mobile-2-elegir.png)

![MOCK-UP: desktop, the choice (not a screenshot)](pictures/91/desktop-2-elegir.png)

![MOCK-UP: the car way (not a screenshot)](pictures/91/mobile-3-auto.png)

![MOCK-UP: the typing way (not a screenshot)](pictures/91/mobile-4-palabras.png)

![MOCK-UP: desktop, the Bóveda with a key waiting (not a screenshot)](pictures/91/desktop-1-boveda.png)

![MOCK-UP: alternative B, inside the card (not a screenshot)](pictures/91/mobile-alt-en-la-tarjeta.png)

## 5. Exact texts

**Moved verbatim** (same string, new place; the old line is the source): the four steps (626-637); the explanation (622-625, now the
car way's subtitle); the permission status and buttons (638-644, 695-704, 550-561); the stranded warning and «Dejar de recibir desde el
auto» (645-658, 584); the 6-waiting warning (659-664); the sending row, the earlier-key mark, «Guardar en la Bóveda», «Descartar» and
its question (666-694, 608-609); every message of `enable`, `importRow`, `discard`, `stopReceiving`; `RecoveryWordsForm` and its
messages; «Cada clave de privacidad abre lo que el auto cifró con ella… se ven sin ella.» (370-375, stays in card 3); «Las palabras de
la clave que usa el auto están en Dashcam › Ajustes › Clave de privacidad › «Ver las palabras». Si la Dashcam todavía no está
instalada en el auto, aún no hay clave.» (375-377, now the typing way's subtitle).

**Changed:**

| Where | Was | Now |
|---|---|---|
| Card 3, button | «Escribir las 24 palabras» | «Agregar una clave a la Bóveda» |
| Card 3, empty status | «Todavía no guardaste ninguna clave de privacidad. Tocá «Escribir las 24 palabras» y copialas de la pantalla del auto.» (+ flag: «O dejá que el auto la envíe solo: mirá «Recibir la clave desde el auto», acá abajo.») | with the flag: «Todavía no guardaste ninguna clave de privacidad. Tocá «Agregar una clave a la Bóveda»: podés recibirla desde el auto o escribir las 24 palabras.» Flag off: «Todavía no guardaste ninguna clave de privacidad. Tocá «Agregar una clave a la Bóveda» y copiá las 24 palabras de la pantalla del auto.» |
| `VaultCarPage` not-ready text link | «Ir a la Bóveda» (→ `/mi-vigo/boveda`) | «Ir a recibir la clave» (→ `/mi-vigo/boveda/agregar/auto`); the sentence stays: «Primero activá la Bóveda con una llave de la Bóveda y tocá «Permitir que el auto envíe la clave».» |
| Checklist step 3 | two hints, form, «Escribir las 24 palabras» | text and button of 3.8 |

**New** (all other strings of the flow are the ones above):

| Id | Text | Where |
|---|---|---|
| N1 | «Agregar una clave a la Bóveda» | button, `h1` of the choice (the lead's name) |
| N2 | «Podés recibirla desde el auto o escribir las 24 palabras.» | under the button (flag on) |
| N3 | «Para agregar una clave, primero activá la Bóveda en «Llaves de la Bóveda».» | under the disabled button |
| N4 | «Elegí cómo agregar tu clave de privacidad. Guardar otra no borra las anteriores.» | choice subtitle |
| N5 | «El auto la envía cifrada directo a tu Bóveda: no escribís nada.» / «Para cuando la Dashcam está instalada y la pantalla del auto ya está conectada a tu cuenta.» / «Lo más fácil» | car option |
| N6 | «Copiás las 24 palabras de la pantalla del auto o de tu papel.» / «Para cuando la pantalla no está conectada, el auto no tiene internet o la clave es de un auto anterior.» | typing option |
| N7 | «Primero activá la Bóveda con una llave de la Bóveda.» / «Ir a las llaves» | choice, no passkey |
| N8 | «Tu auto envió una clave de privacidad» / «Tu auto envió N claves de privacidad» / «Falta un paso: todavía no está guardada en tu Bóveda.» | pending keys card |
| N9 | «Cómo se hace» | the steps card |
| N10 | «Tu clave de privacidad» | the typing card |
| N11 | «Ir a las claves», «Agregar otra clave», «Ver las claves guardadas» | success and footer links |
| N12 | «Recibila desde el auto o escribí las 24 palabras.» | checklist step 3 |
| N13 | «Ir a recibir la clave» | `VaultCarPage` not-ready link |

Voseo, «Bóveda» capitalized, «clave de privacidad» (short «la clave»), never «frase» or «llave» for the key. **One collision to know:**
the button says «una clave» next to the card «Clave de respaldo de ajustes»; the page's own rule («never «clave» alone» for the
passphrase) is about that card's text, and the button sits in the privacy-key card; the choice subtitle names «clave de privacidad»
(decision 5).

## 6. What does not change

`src/lib/vault/*`, `webauthn.ts`, `envelope.ts`, the RPCs, RLS, migrations, `car-device`, `vaultAccess.test.ts`; the number of passkey prompts
(**one per save, one per «Permitir» or «Renovar», none for navigation**); the 6-key and 6-sending limits; `/mi-vigo/boveda/auto?k=`;
`VaultCarPage`'s flow; the hub row; the other two cards of the page.

## 7. The car's steps (coupling)

The car's guide quotes **«Permitir que el auto envíe la clave»**, **«Guardar en la Bóveda»**, **«Escribir el código»** and the path
**WikiVigo › Mi Vigo › Bóveda** (private repository, `docs/PRIVACY_KEY_UX.md` §2.1 D12, D13, M8) `[doc]`. After this change:

| Quoted | Where it is after | Effect |
|---|---|---|
| «Guardar en la Bóveda» (the sending) | Bóveda page, top card | none: it is on the page the car names |
| «Escribir el código» | Bóveda page, top card (and the car way) | none |
| «Permitir que el auto envíe la clave» | Bóveda › Agregar una clave a la Bóveda › Recibir la clave desde el auto | **one level lower than the car says.** The line under the button (N2) names the two ways, and the choice names «Recibir la clave desde el auto» |

Default (decision 6): the car's text for that one step is updated in its next text release (an issue in `vigo-hack`: «Mi Vigo › Bóveda ›
Agregar una clave »); until then N2 bridges it. The four labels themselves are not renamed, so nothing breaks in the meantime.

## 8. Risks (vault care)

| # | Risk | Mitigation |
|---|---|---|
| R1 | Moving ~600 lines of vault UI (`Shared`, `useRevealed`, `useFeedback`, `savedKeyMessage`, the cards) can change a prompt, a busy flag or a reload by accident | Step W1 is a **pure extraction with no test change** (the current tests must pass untouched), before any new screen. The cards move as they are; `src/lib/vault/` is not edited |
| R2 | A secret leaving the component: words or the car's code in the address, router state (kept in the session history), `localStorage` or a prop that outlives the page | The draft stays state of `RecoveryWordsForm`; a test navigates away and back and finds the form empty; no `navigate(..., { state })`, no query on the new routes; `VaultCarPage` keeps taking `k` out of the address at once |
| R3 | The page and the new screens read the vault separately: a save on the typing screen leaves the Bóveda's list stale | Every screen reads on mount (as the page does); no shared cache; the success buttons navigate, never assume |
| R4 | #39's stranded notice and the sending list are the only places that say a key waits or can be sent to nobody; moving the card could hide them | They stay on the Bóveda page, on top (3.3); tests for the stranded and orphan cases run on the **page** and on the car way |
| R5 | `enable()`'s question depends on the sendings (`openable`, 533-535); on its own screen it must still see them | One hook (`useCarInbox`) feeds the sending card and the car way; a test renews with keys waiting |
| R6 | Flag off must read nothing from the inbox | New pages call `fetchInbox` / `fetchCarConfirms` only with the flag; the existing «no queries» test is kept for each page |
| R7 | A disabled option that still navigates (a link) bypasses the passkey gate | Disabled options are buttons with `disabled` / `aria-disabled` and no `href`; a test |
| R8 | The new routes shadow or are shadowed by `/mi-vigo/boveda/auto` | Distinct segments (`agregar/...`); a route test for all five addresses and the login detour |
| R9 | The removal question and other texts name «Recibir la clave desde el auto» | The name stays valid (the way keeps it as its title); `credentials.test.ts` («llave de acceso») and `miVigoIcons.test.ts` (no emoji) must list the new files |
| R10 | The car's text is one level off (section 7) | Decision 6 and N2 |
| R11 | The success buttons use `replace`; a wrong history entry traps the owner | Tested with a memory router: Back after «Ir a las claves» goes to the page before the form |

## 9. Implementation work items (each one issue; none started)

Each takes `type` and `Priority` per the methodology. Delivery of all: **web deploy only** (no migration, no function, no car release).

| # | Item | Type / priority | Depends | Notes |
|---|---|---|---|---|
| W1 | Extract the shared pieces of `VaultPage.tsx` (`Shared`, hooks, `savedKeyMessage`, `copySecret`, `timeOfDay`, the cards) into `src/pages/vault/` and the inbox state into `useCarInbox`. **No behavior or text change; no test change** | Task / Low | — | the safety step (R1). Its pull request is green with the tests as they are |
| W2 | The flow: the three routes, the choice, the typing way, the car way, the shared pending keys / request components on the page and on the car way, the entry button, the removal of the two old cards' parts, the `VaultCarPage` link (N13), texts of section 5, tests migrated (section 10 of this file lists them) | Feature / Medium | W1 and the answer to decision 1 | atomic: the page must not hold both the old and the new. Includes the specs of section 11 |
| W3 | Checklist step 3 → one button; tests migrated | Feature / Medium | W2 | separate pull request: the pairing page is another surface |
| W4 | Car text for the permission step (`vigo-hack` issue; the site's part is N2) | Task / Low | W2 deployed | coordinated car release; no site change |
| W5 | Optional, only on the lead's yes: «Buscar de nuevo» on the car way (re-runs `fetchInbox` / `fetchCarConfirms`; F6) and a hub to-do «una clave espera» (the car repository's X6; needs a count of the inbox rows, a new read in `hubSummary`) | Feature / Low | W2 | |

## 10. Tests that query the old cards, and how they change (migration note)

Counts of queries found with `grep` on `a3fe98c`; nothing was run. «Page» = `VaultPage`.

| File | What it queries today | Change |
|---|---|---|
| `VaultPage.test.tsx` | helper `typeAndSave` (77-81, 85): button «Escribir las 24 palabras», label «Las 24 palabras», «Guardar en la Bóveda», list «Claves de privacidad guardadas» | a helper `addTypedKey()` that clicks «Agregar una clave a la Bóveda», then «Escribir las 24 palabras», then types on the typing screen (router harness); the list assertions stay on the page |
| same, 132 | the unsupported browser: «Escribir las 24 palabras» disabled | «Agregar una clave a la Bóveda» disabled |
| same, 156-168 | the hint «Todavía no guardaste ninguna clave de privacidad.» and «Dashcam › Ajustes › Clave de privacidad › «Ver las palabras»» / «todavía no está instalada en el auto» | the status (new text) stays on the page; the two where-are-the-words sentences move to the **typing screen** test |
| same, 181-217 | typing, live check, save, other version | move to a new `VaultAddKeyWords.test.tsx` (same assertions on the typing route) |
| same, 342-415 | several keys, the 6-key limit and the form that stays | the saves go through the typing screen; the limit test asserts the form is still there on that screen |
| same, 111-120, 219-340, 418-424 | header, reveal, delete, passphrase, last passkey | unchanged |
| `VaultPage.inbox.test.tsx` | the card «Recibir la clave desde el auto» (139, 218), «Permitir…» (147, 170, 199, 317, 336), «Sin activar.» (202, 330), «Activado el » (395), the sending text (159, 272), «Guardar en la Bóveda» (160), «Descartar» (252, 260), «Renovar el permiso» (292, 305), «Dejar de recibir…» (385-389), «el máximo» (270, 280) | split: **car way** (`VaultAddKeyCar.test.tsx`): permission, enable, refusal, renewal, steps text, «clave never frase/llave», status lines; **pending keys card** on the page: sending text, save, discard and its question, 6 waiting, earlier-key mark, stranded and its button; the **page**: flag off (no pending card, no queries, no choice) |
| same, 205-214 | «explains both ways» (the three hints and the steps) | split: the page asserts N2; the car way asserts the steps; the typing screen asserts the where-are-the-words text |
| same, 224-247 | «Tu auto espera tu confirmación», «Escribir el código» link, «No fui yo» | unchanged on the page; one more assertion on the car way |
| same, 312-396 (#39) | removing the last passkey, then «Sin activar.», re-enabling, orphan, stranded | the removal and the orphan stay on the page; the «Sin activar.» / re-enable assertions run on the car way screen after the removal (a router harness that goes there), the stranded notice on the page |
| `VaultChecklist.test.tsx` | 46-49 typing helper, 81 and 97 and 117 the button «Escribir las 24 palabras» disabled / enabled, 82 the Dashcam path, 100 «Todo listo» after typing, 130-142 words that fail, 144-157 the car hint only with the flag, 125 skip | the button is «Agregar una clave a la Bóveda»: a disabled button before step 1, a **link** to `/mi-vigo/boveda/agregar` after; «Todo listo» is reached by seeding the vault, not typing; 82 and 130-142 move to the typing screen tests; 144-157 become «the same text with or without the flag»; skip unchanged |
| `VaultCarPage.test.tsx` | no query of «Ir a la Bóveda» (checked) | add: the not-ready text's link is «Ir a recibir la clave» |
| `App.miVigo.test.tsx` (132) | the route `/mi-vigo/boveda` with `VaultPage` mocked | add the three routes and the login detour of each |
| `miVigoIcons.test.ts` (8-9), `touchTargets.test.ts`, `credentials.test.ts` | explicit file lists | list the new pages and components (R9); the option cards' class goes into the touch list |
| `hubSummary.test.ts`, `MyVigoHub.test.tsx`, `AreaPage.test.tsx`, `LinkCarPage.test.tsx` (mocks the checklist), `vaultAccess.test.ts`, `src/lib/vault/*.test.ts` | the route and the hub row; no card | unchanged |

New tests: the choice (both options, badge, disabled without a passkey and not links, flag off redirects, 6-key notice); the three
routes behind `RequireAuth`; the success buttons' `replace`; no secret in the address or router state after saving or leaving the
typing screen; one pending-keys component rendered on the page and on the car way with the same behavior.

## 11. Documents to update with W2 and W3

`specs/vault-keys.md` (R3: the page), `vault-onboarding.md` (Phase B step 3, Phase C «As built»: «Web»), `vault-find-key.md` (R4),
`my-vigo-ia.md` (the page row, §13), `CLAUDE.md` (the «Pages» sentence of the Bóveda paragraph: three new routes, the cards).

## 12. Decisions for the lead

**Asked first (picture: `mobile-alt-en-la-tarjeta.png` against `mobile-2-elegir.png`):**

**1. Does «Agregar una clave a la Bóveda» open as its own pages under the Bóveda (recommended), or unfold inside the «Claves de privacidad» card?**
Recommended and default: **own pages** (3.2): each way has its address and a Back, the Bóveda page gets shorter, the checklist can link in. The
alternative keeps everything on one page and needs no new routes, at the cost of the longest card of the page and one component with both flows' state.

**Defaults that apply without an answer** (each can be changed; none blocks the first):

| # | Question | Default |
|---|---|---|
| 2 | A key sent by the car shows as a **top card on the Bóveda with its two buttons** (not a link into the car way) | yes (F3, F5, the car's steps) |
| 3 | The car way first in the choice, with the badge «Lo más fácil» | yes |
| 4 | Checklist step 3 is one button into the flow; the inline form leaves the checklist | yes |
| 5 | The button and the page are called exactly «Agregar una clave a la Bóveda» (your wording), accepting «clave» next to the passphrase card | yes; the alternative «Agregar una clave de privacidad» is longer on a phone |
| 6 | The car's text for the «Permitir…» step is updated in the car's next text release | yes (section 7); N2 bridges until then |
| 7 | Glyphs: `download` (car) and `pencil` (typing), no new glyph | yes |
| 8 | No «Buscar de nuevo» refresh in this change (F6) | not included; W5 if you want it |
| 9 | Addresses `/mi-vigo/boveda/agregar`, `/agregar/auto`, `/agregar/palabras` | yes |
| 10 | Flag off: the entry goes straight to typing | yes |

## 13. Not verified

- None of the pictures was seen running; the real components were not rendered, the heights and wraps are those of the drawing.
- The test list of section 10 comes from reading the files at `a3fe98c`; the suite was not run (this change adds documents and pictures only).
- That the car's steps change in the car's release (decision 6) is not decided here.
- The behavior of the browser's Back with `replace` (R11) is `[inferred]` from the router's documented behavior, not tried.
- Whether owners find the car way's «Lo más fácil» badge clearer than none: unknown until someone uses it.

## 14. As built (W1 #95, W2 #97)

W1 (`src/pages/vault/`): the shared pieces of `VaultPage.tsx` (`shared.ts`: `Shared`, `useRevealed`, `useFeedback`, helpers; `Feedback`) and the cards
moved as they were; the inbox state became `useCarInbox`. W2 added, with the texts of section 5:

| File | What |
|---|---|
| `src/pages/VaultAddKeyPage.tsx` (`/mi-vigo/boveda/agregar`) | the choice (3.4). With `VITE_VAULT_INBOX` off it is `<Navigate replace>` to the typing screen |
| `src/pages/VaultAddKeyCarPage.tsx` (`/agregar/auto`) | the car way (3.5): `NeedsPasskeyNotice`, `CarTopCards`, `CarWaySteps`. With the flag off it only says the text of `VaultCarPage` |
| `src/pages/VaultAddKeyWordsPage.tsx` (`/agregar/palabras`) | the typing way (3.6): `RecoveryWordsForm` and `saveDashcamKey` unchanged |
| `src/pages/vault/CarTopCards.tsx` | the request card and `PendingKeysCard`, from one `useCarInbox` per screen (`VaultInboxTop` on the Bóveda); the feedback of the sending actions lives here, so a «Clave guardada» message outlives the card that closes with the last sending |
| `src/pages/vault/PendingKeysCard.tsx`, `CarWaySteps.tsx`, `NeedsPasskeyNotice.tsx`, `MaxKeysNotice.tsx`, `paths.ts`, `useVaultShared.ts` | the pieces named in 3.3 and the Bóveda's state hook |
| `src/pages/VaultAddKey.module.css` | the option cards (tokens only; `option` is in `touchTargets.test.ts`) |

Details the design left open, decided while building (none changes a flow):

- With the flag off the entry button links **straight to `/agregar/palabras`** (`addKeyEntryPath()`); `/agregar` also replaces itself, for an address typed by hand. The typing
  screen's back link and «Cancelar» then go to the Bóveda, and «Agregar otra clave» reopens an empty form instead of linking to a choice that does not exist.
- «Cancelar» and the two success links use `replace` (3.7). Cancelling from the choice's typing entry therefore leaves the choice twice in the history; Back is harmless.
- The entry button is a link only when the owner can use the vault and nothing is busy; otherwise it is the same text in a disabled `button` (never a disabled link).
- «N claves guardadas.» after a save on the typing or car screen is read from the vault again (`shared.reload()`), as the page does.
- The tests: `VaultAddKey.test.tsx` (choice), `VaultAddKeyCar.test.tsx`, `VaultAddKeyWords.test.tsx`, the moved parts of `VaultPage.test.tsx` and
  `VaultPage.inbox.test.tsx`, `App.miVigo.test.tsx` (routes and the login detour), `VaultCarPage.test.tsx` (N13); `src/test/fakeVaultApi.ts` and `renderVault.tsx`
  are the shared stand-ins.

Not verified (as in section 13): nothing was seen running on a phone or on the car's screen; the heights and wraps of the option cards come from CSS, not from a render.

W3 (#99): `VaultChecklist` step 3 is the text N12, the button «Agregar una clave a la Bóveda» (a `Link` to `/mi-vigo/boveda/agregar` once step 1 is done and nothing is busy,
otherwise the same text in a disabled `button`) and «Todavía no tengo la Dashcam». The inline form, `saveWords` and the car hint are gone from the checklist; with the car way
off the link still goes to `/agregar`, which replaces itself with the typing screen. «Todo listo» is read from the vault as before.
