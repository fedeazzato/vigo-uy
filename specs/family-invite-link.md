# Family: invite by a single-use link or QR, the permission chosen first; the typed code removed

**Status:** built offline (issue #214), on top of #213 (`specs/family-admin-handover.md`, migration 0120). **Migration
`0121_family_invite_link.sql` is not applied** (needs the lead's OK; apply after 0120). The site works before it: «Solo ver» invites
use the old function, «Ver y controlar» says it is not possible yet, and the join page shows a plain invitation without the inviter's
name. `src/lib/database.types.ts` carries hand-written entries until `npm run gen:types` runs after the migration.

## Context

Study `specs/ux-account-car-lifecycle.md` (#207) 2.3 and 3.4, finding F6: an 8-character code shown once (`create_family_invite`,
`0082_family_invite_codes.sql:84`) that the joiner types in «¿Te pasaron un código?» (`VehicleCard.tsx:123-131`); every new member gets
«view» and the administrator raises them afterwards `[code]`. The car's own link already opens a page with its code filled
(`/mi-vigo/vincular?c=`), and `LoginPage` returns to `state.from` `[code]`.

## Decisions

| Source | Decision |
|---|---|
| Lead, 2026-12-16, Q10 «Link/QR, permission first» | The permission («Solo ver» / «Ver y controlar») is chosen before sharing a single-use link or QR valid 24 hours; the invitee taps «Sumarme», signing up on the way if needed; the typed family code goes away. Not chosen: keeping the code as a second way; code only. |
| Lead, 2026-12-18, on #214 | Only the administrator invites with «Ver y controlar»; a control member's invite is «Solo ver». |

## Requirements

- **R1. The permission rides with the invite.** `vehicle_invites.car_role` (`view` | `control`, default `view`).
- **R2. Who invites with what.** `create_family_invite(p_role default 'view') → (code, expires_at, car_role)`: the administrator or a
  member with control (as 0082); `control` only from the administrator («Solo quien administra la familia puede invitar con permiso de
  control.»); a view-only member cannot invite. One use, 24 hours, 10 per hour per person, the latest voids the earlier, hash only (all
  as 0082). The old no-argument signature is dropped; a call without arguments makes a «Solo ver» invite.
- **R3. Joining applies it.** `join_vehicle_by_code` gives the invite's permission, and `control` only while the invite's creator still
  administers that family (after a handover in between, `view`). 0120's refusal (an administrator with members) stays, before the invite
  is spent.
- **R4. The preview.** `family_invite_preview(code) → jsonb` (signed in): `ok`, `inviter` (display name), `car_role` (as R3 would apply
  it), `expires_at`, `already_member`, `must_hand_over`, `others_in_my_family`. It consumes nothing; a code that does not work counts as
  a failed attempt of the joining limit (10 per hour), so it is no faster way to guess. `family_invite_open(code)` is the internal lookup.
- **R5. «Invitar a tu familia»** (`/mi-vigo/familia/invitar`, signed in, `AreaHeader` back to Familia): «¿Qué va a poder hacer?» with
  «Solo ver» / «Ver y controlar» for the administrator («Lo podés cambiar después…»); a control member is told the invite is «Solo ver»;
  a view-only member is told to ask the administrator. «Crear el enlace» shows a QR (`QrCode`, `qrcode-generator`, dark on light in both
  themes), «Compartir el enlace» (the system share sheet, WhatsApp where there is none), «Copiar el enlace» and «Sirve para una persona y
  vence en 24 horas. Si hacés otro, este deja de servir.»; «Hacer otro enlace». Changing the permission drops the shown link.
- **R6. The link.** `{origin}{BASE_URL}#/mi-vigo/familia/unirse?c=CODE`. The path is in every shared link: never change it. The share
  text never asks to type anything.
- **R7. «Sumarte a una familia»** (`/mi-vigo/familia/unirse?c=`, public): signed in, «{nombre} te invitó a su familia», what the
  permission lets them see and do, that they leave their current Vigo (alone or with N people) and that trips already logged stay where
  they are; «Sumarme» / «Ahora no»; then «Ya sos parte de la familia» with «Ver mi familia». A link that does not work, «Ya estás en esta
  familia», and «Antes de irte, pasale la administración…» each have their own state without «Sumarme». Signed out, a plain invitation
  and the note «¿No tenés cuenta? Al tocar «Sumarme» te pedimos tu e-mail y un código, y volvés acá.»; «Sumarme» goes to `/login` with
  `state.from` = the page and its `?c=`. Nothing is joined without the tap.
- **R8. Familia.** «Sumar a tu familia» explains the link and has «Invitar a alguien» (administrator and control); «¿Te pasaron un
  código?» and the code shown on the card are removed; one line says «¿Te invitaron a otra familia? Abrí el enlace que te mandaron.». The
  permissions table splits «Conectar la pantalla, invitar a ver» (administrator and control) from «Invitar con control» (administrator).

## Files

- `supabase/migrations/0121_family_invite_link.sql`; `scripts/db-checks/family_invite_link.mjs` (PGlite).
- `src/lib/familyInvite.ts`, `src/pages/FamilyInvitePage.tsx`, `src/pages/JoinFamilyPage.tsx`, `src/pages/FamilyInvite.module.css`,
  `src/components/QrCode.tsx` and `src/lib/qrPath.ts`, `src/components/VehicleCard.tsx`, `src/lib/familyAdmin.ts` (table rows), `src/App.tsx`,
  `src/lib/routeTitles.ts`, `src/lib/database.types.ts`, `package.json` (`qrcode-generator`), `THIRD-PARTY-NOTICES.md`, `CLAUDE.md`.

## Acceptance criteria

- [ ] Sharing shows the system share sheet, a copy button and a QR; the link works once and for 24 hours; a new one voids the old.
- [ ] Opening the link signed out goes through sign-up or sign-in and comes back to «Sumarme».
- [ ] The joined member has the permission chosen before sharing (control only from the administrator).
- [ ] No typed-code field remains on the site.

## Test plan

- `scripts/db-checks/family_invite_link.mjs` (PGlite, 34 checks): who invites with what, the default, voiding, the preview (content,
  nothing consumed, wrong codes counted, the limit, signed out), the permission on joining, one use, expiry, a handover in between, 0120's
  refusal, privileges.
- `src/familyInviteLinkMigration.test.ts` (shape); `src/lib/qrPath.test.ts`; `src/lib/familyInvite.test.ts` (the link, reading the code back, the fallbacks before
  0121, preview, join); `src/pages/FamilyInvitePage.test.tsx`; `src/pages/JoinFamilyPage.test.tsx` (signed in and out, the return to
  sign-in with the code, the states); `src/components/VehicleCard.test.tsx` (no typed code); `FamiliaPage.test.tsx` (the table).
- Not tested: the migration on the real project; a real phone scanning the QR (the QR is the library's, checked for shape only); the
  system share sheet (a browser API).

## Decisions (lead, 2026-12-18: every default below accepted)

1. **Dependency:** `qrcode-generator` 2.0.4 (MIT, no dependencies) draws the QR; it is loaded only with the invite page.
2. A control member who picks nothing invites with «Solo ver» and is told why; they do not see the «Ver y controlar» option at all.
3. Before 0121 is applied, «Ver y controlar» answers «Todavía no se puede invitar con control…» rather than silently making «Solo ver».
4. The join page needs no confirm dialog: the page itself says what changes, and «Sumarme» is the confirmation.
