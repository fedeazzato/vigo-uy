// Family invites by a single-use link or QR, the permission chosen first (issue #214, specs/family-invite-link.md, migration 0121; the
// one-time codes of 0082). Each invite makes a NEW code: one use, expires after INVITE_TTL_HOURS, the latest voids the earlier. The server
// stores only a hash, so the link can be shown only right after it is made. The code travels inside the link
// (#/mi-vigo/familia/unirse?c=CODE); nobody types it any more.
import { supabase } from './supabaseClient'
import { toFriendlyError } from './errors'
import type { MemberCarRole } from './carRole'

/** Mirrors invite_ttl in create_family_invite() (0082, 0121); change both together. */
export const INVITE_TTL_HOURS = 24

/** The invitee's page. Part of every shared link: never change it. */
export const JOIN_PATH = '/mi-vigo/familia/unirse'
export const INVITE_PATH = '/mi-vigo/familia/invitar'

export interface FamilyInvite {
  code: string
  expiresAt: string
  role: MemberCarRole
}

const UNAVAILABLE = 'Esto no está disponible ahora. Probá más tarde.'

/** PostgREST's answer when a function (or this signature of it) does not exist: the migration is not applied yet. */
function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message ?? '')))
}

export async function createFamilyInvite(
  role: MemberCarRole = 'view'
): Promise<{ invite: FamilyInvite | null; error: string | null }> {
  if (!supabase) return { invite: null, error: UNAVAILABLE }
  let res = await supabase.rpc('create_family_invite', { p_role: role })
  if (isMissingFunction(res.error)) {
    // Before 0121 the function takes no permission and every invite is «Solo ver».
    if (role === 'control') {
      return { invite: null, error: 'Todavía no se puede invitar con control. Invitá con «Solo ver» y cambiale el permiso después.' }
    }
    res = await supabase.rpc('create_family_invite', {})
  }
  if (res.error) return { invite: null, error: toFriendlyError(res.error) }
  const row = Array.isArray(res.data) ? (res.data[0] as { code?: string; expires_at?: string; car_role?: string } | undefined) : null
  if (!row?.code) return { invite: null, error: 'No pudimos crear la invitación. Probá de nuevo.' }
  return {
    invite: { code: row.code, expiresAt: row.expires_at ?? '', role: row.car_role === 'control' ? 'control' : 'view' },
    error: null,
  }
}

/** The link the invitee opens: the site's own address, the hash route and the code. */
export function inviteLink(code: string, origin: string = window.location.origin, base: string = import.meta.env.BASE_URL): string {
  return `${origin}${base}#${JOIN_PATH}?c=${encodeURIComponent(code)}`
}

export function inviteShareText(link: string): string {
  return `Te invito a mi familia en WikiVigo. Abrí este enlace para sumarte: ${link} (sirve para una persona y vence en ${INVITE_TTL_HOURS} h).`
}

/** The code of a shared link, as the page reads it from `?c=`: letters and digits only, upper case; null when it cannot be one. */
export function readInviteCode(raw: string | null): string | null {
  const code = (raw ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  return code.length === 8 ? code : null
}

export interface InvitePreview {
  ok: boolean
  inviter: string
  role: MemberCarRole
  expiresAt: string
  alreadyMember: boolean
  mustHandOver: boolean
  othersInMyFamily: number
}

/**
 * What the invitee's page shows before «Sumarme» (family_invite_preview, 0121). `available: false` before the migration: the page then
 * shows a plain invitation without the inviter's name. A code that does not work counts as a failed attempt, like joining.
 */
export async function fetchInvitePreview(
  code: string
): Promise<{ available: boolean; preview: InvitePreview | null; error: string | null }> {
  if (!supabase) return { available: false, preview: null, error: null }
  const { data, error } = await supabase.rpc('family_invite_preview', { p_code: code })
  if (isMissingFunction(error)) return { available: false, preview: null, error: null }
  if (error) return { available: true, preview: null, error: toFriendlyError(error) }
  const d = (data ?? {}) as Record<string, unknown>
  return {
    available: true,
    error: null,
    preview: {
      ok: d.ok === true,
      inviter: typeof d.inviter === 'string' ? d.inviter : 'Alguien',
      role: d.car_role === 'control' ? 'control' : 'view',
      expiresAt: typeof d.expires_at === 'string' ? d.expires_at : '',
      alreadyMember: d.already_member === true,
      mustHandOver: d.must_hand_over === true,
      othersInMyFamily: Number(d.others_in_my_family ?? 0) || 0,
    },
  }
}

export const INVITE_NOT_VALID = 'Este enlace ya no sirve: se usó, venció o se hizo uno nuevo. Pedile a quien te invitó que te mande otro.'

/** Joins the family of the link. The server answers null for a link that does not work (and counts it, 0021). */
export async function joinFamily(code: string): Promise<{ error: string | null }> {
  if (!supabase) return { error: UNAVAILABLE }
  const { data, error } = await supabase.rpc('join_vehicle_by_code', { code })
  if (error) return { error: toFriendlyError(error) }
  if (!data) return { error: INVITE_NOT_VALID }
  return { error: null }
}

/** What a member with this permission sees and does, said to the invitee (mock-up 03 of the study). */
export const ROLE_PROMISE: Record<MemberCarRole, string> = {
  view: 'Vas a ver el auto en tu teléfono: el estado, los avisos y los datos.',
  control:
    'Vas a ver el auto en tu teléfono: el estado, los avisos y los datos. También vas a poder mandarle órdenes y ver dónde está.',
}
