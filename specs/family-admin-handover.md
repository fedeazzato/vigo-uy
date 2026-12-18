# Family: «Pasar la administración», no family without an administrator, «Administra la familia»

**Status:** built offline (issue #213). **Migration `0120_family_admin_handover.sql` is not applied** (needs the lead's OK); the page
works before it (the handover is hidden, everything else is as before). `src/lib/database.types.ts` carries hand-written entries for the
new table and functions until `npm run gen:types` runs after the migration.

## Context

The study `specs/ux-account-car-lifecycle.md` (#207, finding **F2**, section 3.4) found that a family cannot be handed over:
`vehicles.created_by` is pinned for client sessions (`0070_family_car_roles.sql:38`), yet the creator could still leave a family that
had other members, by joining another family (`join_vehicle_by_code`, `0082_family_invite_codes.sql:141-205`, no creator check; the form
was shown to the creator, `VehicleCard.tsx:260`) or with `reset_my_vehicle` (`0015_vehicle_identity.sql:71-103`, hidden by the page,
allowed by the server) `[code]`. Such a family keeps an administrator who is no member: nobody can change roles or remove anyone
(`set_vehicle_member_role`, `0070:101`; `remove_vehicle_member`, `0015:141`). Whether a real family is already in that state was not
checked `[unverified]` (query below).

## Decisions

| Source | Decision |
|---|---|
| Lead, 2026-12-16, Q5 «Hand over + refuse» | «Pasar la administración» to another member; the server refuses that the administrator leaves a family with other members until they hand it over. Not chosen: automatic promotion on leave; refusing only. |
| Lead, 2026-12-16, Q15 | «Administra la familia» under the administrator's name in the member list, an «Administra» column in the permissions table; «creador» goes. |
| Lead, 2026-12-18, #213 question 1 | The chosen member **accepts first** (a notification and a page) before the role moves. |
| Lead, 2026-12-18, #213 question 2 | A moderator can hand over the administration on request when the administrator is gone: the same function behind `assert_moderator()`, logged. |

## Requirements

- **R1. The offer.** `offer_family_admin(p_user uuid, p_reason text default null) → uuid`. The caller is the administrator of
  `p_user`'s family and a member of it; or else a non-banned moderator (`assert_moderator()`), who must give `p_reason` (who asked, why).
  Refused: not signed in, a suspended caller, `p_user` null or the caller (a moderator never makes themself administrator), the member
  who already administers, a suspended member. A new offer cancels the family's open one. The offer lasts **7 days**
  (`HANDOVER_TTL_DAYS` mirrors it). Nothing moves on the offer. The member gets the notification `family_admin_offer`
  («{nombre} te propone que administres la familia»; from a moderator, «WikiVigo te propone…»).
- **R2. The answer.** `answer_family_admin_offer(p_id uuid, p_accept boolean)`: only the member asked; the offer must be open (not
  answered, canceled or expired), the member still in that family, and its administrator still the one of the offer (else the offer is
  canceled and «Ese pedido ya no está vigente.»). On **acceptance**, `vehicles.created_by` moves to the member, and both the member and
  the old administrator get `car_role = 'control'` (the old administrator had every right; the new one may lower it). The old
  administrator (not a moderator) gets `family_admin_answer` («{nombre} aceptó administrar la familia» / «… prefirió no administrar la
  familia»).
- **R3. Cancel.** `cancel_family_admin_offer()`: the family's administrator cancels the open offer.
- **R4. Only the answer moves the role.** `prevent_join_code_update` (0070) keeps pinning `created_by` for every client session unless the
  transaction-local setting `vigo.family_handover = 'on'`, which only `answer_family_admin_offer` sets, after its checks, and turns off.
  PostgREST clients cannot call `set_config` (same pattern as `vigo.admin_action`, 0014).
- **R5. The log.** `family_admin_handovers` keeps every offer: the family, the administrator then, the member, who offered, whether it was
  a moderator, the reason, the dates and the answer. Rows are never deleted by the functions (they go with the family or the member's
  account). RLS: the two people of an offer read it; columns granted exclude `reason` and `offered_by`; no client writes.
- **R6. No family without an administrator.** `family_admin_must_hand_over(uid)` (internal, no client grant) is true when `uid`
  administers a family that has other members. `join_vehicle_by_code` and `reset_my_vehicle` raise «Antes de irte, pasale la
  administración a alguien de tu familia.» then; a refused join spends no invite and is no failed attempt. The future account deletion
  (#216) uses the same test. A family of one is unaffected.
- **R7. Familia page.** Under each name: «Administra la familia», «Ve y controla el auto» or «Solo ve el auto». The administrator of a
  family with other members gets «Pasar la administración» (choose a member, confirm) or, while an offer waits, «Le pediste a {nombre}…»
  with «Cancelar el pedido»; a «Dejar esta familia» section that says «Antes de irte, pasale la administración a alguien de tu familia.»
  (no button); and no typed-code join (it would be refused). The chosen member gets «Te proponen administrar la familia» on top, with
  «Aceptar» / «Ahora no». A table «Qué puede hacer cada uno» (Administra / Controla / Solo ve) lists what each permission allows, from
  the server's rules (`FAMILY_PERMISSIONS` names where each is enforced). Before 0120 the read of `family_admin_handovers` fails and the
  handover and the leave section are hidden.
- **R8. Moderation.** Moderación › Usuarios: «Pasar la administración de su familia» on a user who shares a family (and is not banned),
  with the reason, then the same `offer_family_admin`.
- **R9. Words.** «creador» and «quien creó la familia» leave the site: the hub row says «N integrantes · vos: administrás la familia»,
  the server's «quien creó el vehículo» is reworded to «quien administra la familia» (`errors.ts`), and every page sentence says
  «quien administra la familia». `copy.test.ts` fails on a new one.

## Files

- `supabase/migrations/0120_family_admin_handover.sql`; `scripts/db-checks/family_admin_handover.mjs` (PGlite).
- `src/lib/familyAdmin.ts`, `src/components/VehicleCard.tsx`, `src/components/FamilyPermissionsTable.tsx`,
  `src/components/ModeratorFamilyHandover.tsx`, `src/pages/ModerationPage.tsx`, `src/lib/notifications.ts`, `src/lib/hubSummary.ts`,
  `src/lib/errors.ts`, the sentences in `carRole.ts`, `carGuest.ts`, `carLocation.ts`, `installerActivation.ts`.
- `src/lib/database.types.ts` (hand-written until gen:types).

## Acceptance criteria

- [ ] An administrator with other members cannot join another family or reset until the handover; the message says why.
- [ ] After the handover the new administrator can change roles and remove members; the old one is a member (with control).
- [ ] Nothing moves before the chosen member accepts; a declined, canceled, expired or stale offer moves nothing.
- [ ] A moderator's offer needs a reason and is logged; the member still accepts.
- [ ] «creador» is gone from the site's text (`copy.test.ts`); the permissions table matches the server's rules.

## Test plan

- `scripts/db-checks/family_admin_handover.mjs` (PGlite, 49 checks): refusals of join and reset, a family of one, a plain member
  leaving, the pin of `created_by`, offers (who may, to whom, replacing), cancel, decline, expiry, acceptance and its effects (roles,
  removal, the old administrator leaving afterwards), the moderator path on a headless family, suspended accounts, privileges.
- `src/familyAdminHandoverMigration.test.ts`: the migration's shape. `src/pages/FamiliaPage.test.tsx`: labels, the handover, the
  waiting offer, accept / decline, the leave section, the table, the page before 0120. `copy.test.ts`, `serverWording.test.ts`,
  `hubSummary.test.ts`, `notifications.test.ts`.
- Not tested: the migration on the real project (not applied); account deletion (#216, not built).

## After applying: headless families

To see whether F2 already happened (read-only, SQL editor):

```sql
select v.id, (select count(*) from vehicle_members m where m.vehicle_id = v.id) as members
from vehicles v
where exists (select 1 from vehicle_members m where m.vehicle_id = v.id)
  and not exists (select 1 from vehicle_members m where m.vehicle_id = v.id and m.user_id = v.created_by);
```

A moderator fixes one with R8 when one of its members asks.

## Decisions (lead, 2026-12-18: every default below accepted)

1. The offer lasts **7 days**.
2. The old administrator stays with **control** after the handover.
3. A moderator may make an offer for **any** family (the reason is required and logged); the server cannot tell that the administrator is
   «gone», so that is the moderator's judgment.
