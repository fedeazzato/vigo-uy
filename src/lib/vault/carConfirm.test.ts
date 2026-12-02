// @vitest-environment node
// Real WebCrypto: the confirmation tags (shared vector with the car) and the public key derived from the private half.
import { describe, it, expect } from 'vitest'
import {
  CAR_CODE_ALPHABET,
  confirmAnswerTag,
  confirmRequestTag,
  isCarCode,
  normalizeCarCode,
  publicKeyFromPrivate,
} from './carConfirm'
import { CAR_CONFIRM_VECTOR as V } from './carConfirmVectors'
import { generateInboxKeyPair } from './inbox'
import { INBOX_VECTOR } from './inboxVectors'

describe('the one-time code', () => {
  it('has 31 characters, none that look alike', () => {
    expect(CAR_CODE_ALPHABET).toHaveLength(31)
    expect(CAR_CODE_ALPHABET).not.toMatch(/[01ILO]/)
  })

  it('is read in any layout and checked', () => {
    expect(normalizeCarCode(' k7qm 2xwd-h4rt ')).toBe(V.code)
    expect(isCarCode(V.code)).toBe(true)
    for (const bad of ['', 'K7QM2XWDH4R', 'K7QM2XWDH4RT2', 'K7QM2XWDH4R0', 'K7QM2XWDH4RI', 'k7qm2xwdh4rt'])
      expect(isCarCode(bad)).toBe(false)
  })
})

describe('the tags', () => {
  it('match the shared vector', async () => {
    expect(await confirmRequestTag(V.code, V.requestId)).toBe(V.requestTag)
    expect(await confirmAnswerTag(V.code, V.requestId, V.userId, V.keyId, V.publicKey)).toBe(V.answerTag)
  })

  it('lower-case the ids', async () => {
    const up = (s: string) => s.toUpperCase()
    expect(await confirmRequestTag(V.code, up(V.requestId))).toBe(V.requestTag)
    expect(await confirmAnswerTag(V.code, up(V.requestId), up(V.userId), up(V.keyId), V.publicKey)).toBe(
      V.answerTag
    )
  })

  it.each([
    ['code', { code: 'K7QM2XWDH4RS' }],
    ['request', { requestId: '00000000-0000-4000-8000-000000000000' }],
    ['user', { userId: '00000000-0000-4000-8000-000000000000' }],
    ['key id', { keyId: '00000000-0000-4000-8000-000000000000' }],
    ['public key', { publicKey: INBOX_VECTOR.ephemeralSpki }],
  ])('the answer changes with the %s', async (_name, changed) => {
    const v = { ...V, ...changed }
    expect(await confirmAnswerTag(v.code, v.requestId, v.userId, v.keyId, v.publicKey)).not.toBe(V.answerTag)
  })
})

describe('publicKeyFromPrivate', () => {
  it('gives the published form of the vector key', async () => {
    expect(await publicKeyFromPrivate(INBOX_VECTOR.recipientPkcs8)).toBe(INBOX_VECTOR.recipientSpki)
    expect(await publicKeyFromPrivate(INBOX_VECTOR.ephemeralPkcs8)).toBe(INBOX_VECTOR.ephemeralSpki)
  })

  it('gives exactly what a new pair published', async () => {
    for (let i = 0; i < 5; i++) {
      const pair = await generateInboxKeyPair()
      expect(await publicKeyFromPrivate(pair.privateKey)).toBe(pair.publicKey)
    }
  })
})
