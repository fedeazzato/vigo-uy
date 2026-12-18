// «Pasar la administración» (issue #213, specs/family-admin-handover.md, migration 0120). The administrator of a family (the
// vehicle's created_by) proposes another member; the member accepts or declines; only an accepted offer moves the role. A moderator
// can make the same offer, with a reason, when the administrator is gone. Before 0120 is applied the table and the functions do not
// exist: every read answers `available: false` and the page keeps today's behavior.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'

/** Mirrors offer_ttl in offer_family_admin() (0120); change both together. */
export const HANDOVER_TTL_DAYS = 7

/** The administrator's label in the member list and the hub (lead's decision Q15). */
export const ADMIN_LABEL = 'Administra la familia'

/** What a member's permission lets them do, said the way the member list says it (mock-up 03). */
export const MEMBER_ROLE_LINE = {
  control: 'Ve y controla el auto',
  view: 'Solo ve el auto',
} as const

/** The page's sentence where leaving is refused (the server's own sentence too, 0120). */
export const HAND_OVER_FIRST = 'Antes de irte, pasale la administración a alguien de tu familia.'

export interface FamilyHandover {
  id: string
  fromUser: string | null
  toUser: string
  byModerator: boolean
  expiresAt: string
}

const COLUMNS = 'id, from_user, to_user, by_moderator, expires_at, answered_at, canceled_at'

/**
 * The open offer the caller is part of (as the administrator who made it or as the member asked), or null. RLS returns only the
 * caller's own offers. `available: false` before migration 0120 (or when the read fails): the page then hides the handover.
 */
export async function fetchOpenHandover(
  now: Date = new Date()
): Promise<{ available: boolean; offer: FamilyHandover | null }> {
  if (!supabase) return { available: false, offer: null }
  let res
  try {
    res = await supabase
      .from('family_admin_handovers')
      .select(COLUMNS)
      .is('answered_at', null)
      .is('canceled_at', null)
      .gt('expires_at', now.toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
  } catch {
    return { available: false, offer: null } // never let this read keep the family card from loading
  }
  const { data, error } = res
  if (error) return { available: false, offer: null }
  const row = (data ?? [])[0]
  if (!row) return { available: true, offer: null }
  return {
    available: true,
    offer: {
      id: row.id,
      fromUser: row.from_user,
      toUser: row.to_user,
      byModerator: row.by_moderator,
      expiresAt: row.expires_at,
    },
  }
}

const UNAVAILABLE = 'Esto no está disponible ahora. Probá más tarde.'

/** The administrator proposes `userId`; a moderator passes the reason (who asked, why). */
export async function offerFamilyAdmin(userId: string, reason?: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const args = reason === undefined ? { p_user: userId } : { p_user: userId, p_reason: reason }
  const { error } = await supabase.rpc('offer_family_admin', args)
  return { error: error ? toFriendlyError(error) : null }
}

export async function cancelFamilyAdminOffer(): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const { error } = await supabase.rpc('cancel_family_admin_offer')
  return { error: error ? toFriendlyError(error) : null }
}

export async function answerFamilyAdminOffer(id: string, accept: boolean): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const { error } = await supabase.rpc('answer_family_admin_offer', { p_id: id, p_accept: accept })
  return { error: error ? toFriendlyError(error) : null }
}

/** «18 de diciembre»: the day an offer stops working. */
export function formatOfferEnd(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('es-UY', { day: 'numeric', month: 'long' })
}

export type FamilyPermission = 'admin' | 'control' | 'view'

/**
 * «Qué puede hacer cada uno» (mock-up 03), from the server's rules: status, notices and data are every member's (RLS of car_status,
 * notifications); location and orders need control (0083 car_location, 0070 car_role_guard); inviting and connecting the screen need
 * control (create_family_invite 0082, car_devices guard 0070), and an invite with control is the administrator's (0121); permissions, removing and the handover are the administrator's (0070
 * set_vehicle_member_role, 0015 remove_vehicle_member, 0120).
 */
export const FAMILY_PERMISSIONS: { what: string; who: Record<FamilyPermission, boolean> }[] = [
  { what: 'Estado, avisos y datos', who: { admin: true, control: true, view: true } },
  { what: 'Dónde está el auto', who: { admin: true, control: true, view: false } },
  { what: 'Órdenes al auto', who: { admin: true, control: true, view: false } },
  { what: 'Conectar la pantalla, invitar a ver', who: { admin: true, control: true, view: false } },
  { what: 'Invitar con control', who: { admin: true, control: false, view: false } },
  { what: 'Permisos, quitar a alguien', who: { admin: true, control: false, view: false } },
  { what: 'Pasar la administración', who: { admin: true, control: false, view: false } },
]
