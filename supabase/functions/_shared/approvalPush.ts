// The content of the push that asks a member to confirm an action on the car from their phone (specs/car-pin-approval-push.md,
// issue #152). Pure: the Edge Function builds the payload with `approvalPayload`, the service worker reads it with
// `parseApprovalPush` and shows it with `approvalNotification`. NOT wired into anything yet.
//
// What the push says: that the car asks for a confirmation, and nothing else. No action name, no vehicle, no place, and above
// all NOT the 2-digit number: the number is shown on the car and typed on the phone, so a notification that carried it would let a
// tap approve without looking at the car. The page reached from the notification asks for the number.

export const APPROVAL_KIND = 'car-approval'
export const APPROVAL_VERSION = 1
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What travels, encrypted, to the phone (well under 1 KB). */
export interface ApprovalPush {
  v: typeof APPROVAL_VERSION
  kind: typeof APPROVAL_KIND
  /** The approval request's id (a uuid). The page that opens loads everything else from the database. */
  id: string
  /** When the request expires, epoch ms. */
  exp: number
}

export function approvalPayload(request: { id: string; expiresAtMs: number }): string {
  if (!UUID.test(request.id)) throw new Error('approval id must be a uuid')
  if (!Number.isFinite(request.expiresAtMs)) throw new Error('approval expiry must be a number')
  const payload: ApprovalPush = { v: APPROVAL_VERSION, kind: APPROVAL_KIND, id: request.id.toLowerCase(), exp: Math.trunc(request.expiresAtMs) }
  return JSON.stringify(payload)
}

/** What the service worker got, or null when it is not a valid approval push (then it shows the generic notice, see below). */
export function parseApprovalPush(raw: unknown): ApprovalPush | null {
  let data: unknown = raw
  if (typeof raw === 'string') {
    if (raw.length > 2000) return null
    try {
      data = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof data !== 'object' || data === null) return null
  const o = data as Record<string, unknown>
  if (o.v !== APPROVAL_VERSION || o.kind !== APPROVAL_KIND) return null
  if (typeof o.id !== 'string' || !UUID.test(o.id) || typeof o.exp !== 'number' || !Number.isFinite(o.exp)) return null
  return { v: APPROVAL_VERSION, kind: APPROVAL_KIND, id: o.id.toLowerCase(), exp: o.exp }
}

export interface ApprovalNotification {
  title: string
  options: {
    body: string
    /** One notification per request id: the expired notice for a request replaces that request's live one (a newer request has its own tag). */
    tag: string
    /** Stays on screen until acted on (desktop); the car's own expiry decides. */
    requireInteraction: boolean
    data: { url: string; id: string | null }
  }
}

/** The page a tap opens: the app's own route, built from the service worker's scope (`registration.scope`), never from the push. */
export function approvalUrl(scope: string, id: string | null): string {
  const base = scope.endsWith('/') ? scope : `${scope}/`
  return id === null ? `${base}#/mi-vigo/controles` : `${base}#/mi-vigo/aprobar/${id}`
}

/**
 * Every push MUST show a notification (iOS and Chrome treat silent pushes as abuse and can drop the subscription), so there is a
 * text for each case: a live request, one that expired before the push arrived, and something we cannot read.
 */
export function approvalNotification(push: ApprovalPush | null, nowMs: number, scope: string): ApprovalNotification {
  if (push === null) {
    return { title: 'WikiVigo', options: { body: 'Abrí WikiVigo para ver el aviso.', tag: 'car-approval', requireInteraction: false, data: { url: approvalUrl(scope, null), id: null } } }
  }
  const tag = `${APPROVAL_KIND}:${push.id}`
  const url = approvalUrl(scope, push.id)
  if (push.exp <= nowMs) {
    return { title: 'El pedido del auto venció', options: { body: 'Si querés confirmar algo, pedilo de nuevo en el auto.', tag, requireInteraction: false, data: { url, id: push.id } } }
  }
  return { title: 'El auto pide confirmar', options: { body: 'Abrí WikiVigo para aprobar o rechazar.', tag, requireInteraction: true, data: { url, id: push.id } } }
}
