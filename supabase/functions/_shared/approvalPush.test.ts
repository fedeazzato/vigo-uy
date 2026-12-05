// @vitest-environment node
// specs/car-pin-approval-push.md test plan, the content of the push: nothing sensitive, no number, every push shows something.
import { describe, it, expect } from 'vitest'
import { APPROVAL_KIND, approvalNotification, approvalPayload, approvalUrl, parseApprovalPush } from './approvalPush'

const ID = '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b'
const NOW = Date.UTC(2026, 11, 5, 12, 0, 0)
const SCOPE = 'https://fedeazzato.github.io/vigo-uy/'

describe('approvalPayload', () => {
  it('carries the request id and its expiry, and nothing else', () => {
    const json = approvalPayload({ id: ID, expiresAtMs: NOW + 120_000 })
    expect(JSON.parse(json)).toEqual({ v: 1, kind: 'car-approval', id: ID, exp: NOW + 120_000 })
    expect(json.length).toBeLessThan(200)
  })
  it('never carries the number shown on the car, an action, a name or a place', () => {
    const keys = Object.keys(JSON.parse(approvalPayload({ id: ID, expiresAtMs: NOW })) as object).sort()
    expect(keys).toEqual(['exp', 'id', 'kind', 'v'])
  })
  it('refuses a bad id or expiry', () => {
    expect(() => approvalPayload({ id: 'not-a-uuid', expiresAtMs: NOW })).toThrow()
    expect(() => approvalPayload({ id: ID, expiresAtMs: Number.NaN })).toThrow()
  })
})

describe('parseApprovalPush', () => {
  it('round-trips, as a string or as already-parsed JSON (event.data.json())', () => {
    const json = approvalPayload({ id: ID.toUpperCase(), expiresAtMs: NOW })
    const expected = { v: 1, kind: APPROVAL_KIND, id: ID, exp: NOW }
    expect(parseApprovalPush(json)).toEqual(expected)
    expect(parseApprovalPush(JSON.parse(json))).toEqual(expected)
  })
  it('returns null for anything else', () => {
    for (const bad of [null, undefined, 42, 'nope', '{', '[]', '{"v":2,"kind":"car-approval","id":"' + ID + '","exp":1}', `{"v":1,"kind":"other","id":"${ID}","exp":1}`, '{"v":1,"kind":"car-approval","id":"x","exp":1}', `{"v":1,"kind":"car-approval","id":"${ID}","exp":"soon"}`, 'x'.repeat(2001)]) {
      expect(parseApprovalPush(bad), String(bad)).toBeNull()
    }
  })
})

describe('approvalNotification', () => {
  const live = parseApprovalPush(approvalPayload({ id: ID, expiresAtMs: NOW + 60_000 }))
  it('asks to confirm, in plain words, with no number', () => {
    const n = approvalNotification(live, NOW, SCOPE)
    expect(n.title).toBe('El auto pide confirmar')
    expect(n.options.body).toBe('Abrí WikiVigo para aprobar o rechazar.')
    expect(`${n.title} ${n.options.body}`).not.toMatch(/\d/)
    expect(n.options.tag).toBe(`car-approval:${ID}`)
    expect(n.options.requireInteraction).toBe(true)
    expect(n.options.data.url).toBe(`${SCOPE}#/mi-vigo/aprobar/${ID}`)
  })
  it('still shows something when the push arrives after the request expired', () => {
    const n = approvalNotification(live, NOW + 60_000, SCOPE)
    expect(n.title).toBe('El pedido del auto venció')
    expect(n.options.requireInteraction).toBe(false)
    expect(n.options.tag).toBe(`car-approval:${ID}`) // replaces the live one
  })
  it('still shows something when the push cannot be read', () => {
    const n = approvalNotification(null, NOW, SCOPE)
    expect(n.title).toBe('WikiVigo')
    expect(n.options.data).toEqual({ url: `${SCOPE}#/mi-vigo/controles`, id: null })
  })
  it('builds the page from the service worker scope, not from the push', () => {
    expect(approvalUrl('https://fedeazzato.github.io/vigo-uy', ID)).toBe(`https://fedeazzato.github.io/vigo-uy/#/mi-vigo/aprobar/${ID}`)
  })
})
