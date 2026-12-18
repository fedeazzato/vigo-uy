// specs/family-admin-handover.md (issue #213): what migration 0120 must never become. The rules themselves are run against a real Postgres
// by scripts/db-checks/family_admin_handover.mjs; this test reads the migration and holds its shape: the role moves only in the chosen
// member's answer, created_by stays pinned for every other client update, a moderator's offer goes through assert_moderator() with a
// reason, leaving is refused while other members remain, and no client writes the offers or reads a moderator's reason.
import { describe, it, expect } from 'vitest'

const FILES = import.meta.glob<string>('../supabase/migrations/0120_family_admin_handover.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const SQL = Object.values(FILES)[0] ?? ''
const LINES = SQL.replace(/--.*$/gm, '').replace(/\r/g, '')

/** The body of `function public.<name>(` up to its closing `$$;`. */
function body(name: string): string {
  const start = LINES.indexOf(`function public.${name}(`)
  expect(start, name).toBeGreaterThanOrEqual(0)
  const open = LINES.indexOf('$$', start)
  const close = LINES.indexOf('$$;', open + 2)
  return LINES.slice(start, close)
}

describe('migration 0120 (the family is handed over, never left without an administrator)', () => {
  it("is found and says it is not applied without the lead's OK", () => {
    expect(SQL.length).toBeGreaterThan(1000)
    expect(SQL).toMatch(/NOT APPLIED\. Applying it needs the lead's explicit OK/)
  })

  it('created_by moves only inside answer_family_admin_offer, behind its transaction-local switch', () => {
    const pin = body('prevent_join_code_update')
    expect(pin).toMatch(
      /if coalesce\(current_setting\('vigo\.family_handover', true\), ''\) <> 'on' then\s+new\.created_by := old\.created_by;/
    )
    expect(pin).toMatch(/new\.join_code := old\.join_code;/)
    expect(LINES.match(/set_config\('vigo\.family_handover', 'on', true\)/g)).toHaveLength(1)
    const answer = body('answer_family_admin_offer')
    expect(answer).toMatch(/set_config\('vigo\.family_handover', 'on', true\)/)
    expect(answer).toMatch(/h\.to_user = auth\.uid\(\) for update/)
    // accepted only: the update of created_by sits inside `if coalesce(p_accept, false)`
    const accept = answer.indexOf('if coalesce(p_accept, false) then')
    expect(accept).toBeGreaterThan(0)
    expect(answer.indexOf('update public.vehicles set created_by = auth.uid()')).toBeGreaterThan(accept)
  })

  it('offer_family_admin: the administrator of that family, or a moderator with a reason', () => {
    const b = body('offer_family_admin')
    expect(b).toMatch(/perform public\.assert_moderator\(\);\s+if v_reason is null then/)
    expect(b).toMatch(/if p_user is null or p_user = auth\.uid\(\) then/)
    expect(b).toMatch(/public\.is_user_banned\(p_user\)/)
  })

  it('leaving is refused while other members remain: joining another family and reset_my_vehicle', () => {
    for (const name of ['join_vehicle_by_code', 'reset_my_vehicle']) {
      const b = body(name)
      const refuse = b.indexOf('if public.family_admin_must_hand_over(auth.uid()) then')
      expect(refuse, name).toBeGreaterThan(0)
      expect(
        b.indexOf('delete from public.vehicle_members where user_id = auth.uid()'),
        name
      ).toBeGreaterThan(refuse)
    }
    // a refused join spends no invite
    const join = body('join_vehicle_by_code')
    expect(join.indexOf('update public.vehicle_invites set used_at')).toBeGreaterThan(
      join.indexOf('family_admin_must_hand_over')
    )
  })

  it("no client writes the offers, nobody but its two people reads one, and never the moderator's reason", () => {
    expect(LINES).toMatch(
      /revoke all on table public\.family_admin_handovers from public, anon, authenticated;/
    )
    expect(LINES).toMatch(/using \(auth\.uid\(\) = to_user or auth\.uid\(\) = from_user\)/)
    const grant = /grant select \(([^)]*)\)\s+on public\.family_admin_handovers to authenticated;/.exec(LINES)
    expect(grant).not.toBeNull()
    expect(grant![1]).not.toMatch(/reason|offered_by/)
    expect(LINES).not.toMatch(/grant (insert|update|delete|all)[^;]*family_admin_handovers/i)
    expect(LINES).toMatch(
      /revoke execute on function public\.family_admin_must_hand_over\(uuid\) from public, anon, authenticated;/
    )
    for (const f of [
      'offer_family_admin(uuid, text)',
      'answer_family_admin_offer(uuid, boolean)',
      'cancel_family_admin_offer()',
    ]) {
      expect(LINES).toContain(`revoke execute on function public.${f} from public, anon;`)
    }
  })
})
