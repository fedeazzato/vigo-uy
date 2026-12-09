// @vitest-environment node
// Real WebCrypto: the restore envelope (specs/vault-restore.md R2) against the fixed vector made apart with Node's crypto
// (scripts/vault-vectors/restore_vector.mjs), and every way it must refuse.
import { describe, it, expect } from 'vitest'
import {
  RESTORE_CIPHERTEXT_CHARS,
  RESTORE_MAX_KEYS,
  RESTORE_PLAINTEXT_BYTES,
  RestoreError,
  decodeRestorePlaintext,
  encodeRestorePlaintext,
  findRestoreRequest,
  generateRestoreKeyPair,
  openRestoreAnswer,
  orderRestoreKeys,
  restoreErrorMessage,
  restoreTag,
  restoreTagMatches,
  sealRestoreAnswer,
} from './restore'
import { RESTORE_VECTOR as V } from './restoreVectors'
import { INBOX_VECTOR } from './inboxVectors'
import { RECOVERY_VECTORS } from './testVectors'
import { base64ToBytes, bytesToBase64 } from './encoding'
import { canonicalRecoveryCode } from './recoveryCode'

const keys = [...V.words]
const ctx = { code: V.code, requestId: V.requestId, userId: V.userId, carEpk: V.carEpk }
const request = { ...ctx, tag: V.tag }
const fixed = { privateKey: V.browserPkcs8, publicKey: V.browserEpk, iv: base64ToBytes(V.iv) }
const OTHER_ID = '00000000-0000-4000-8000-000000000001'

/** A fresh screen-side key pair (what the Dashcam makes in memory), with the tag its code gives. */
async function screen(code: string = V.code, requestId: string = V.requestId) {
  const pair = await generateRestoreKeyPair()
  return { ...pair, tag: await restoreTag(code, requestId, pair.publicKey) }
}

async function refusal(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (e) {
    return e instanceof RestoreError ? e.code : 'other'
  }
  return 'accepted'
}

describe('the fixed vector (made with Node crypto, apart from the library)', () => {
  it('the test words are real canonical keys of the public recovery vectors', async () => {
    const public3to5 = RECOVERY_VECTORS.slice(3, 6).map((v) => v.words)
    expect(keys).toEqual(public3to5)
    for (const words of keys) expect(await canonicalRecoveryCode(words)).toBe(words)
  })

  it('has the shape the screen sees', () => {
    expect(V.kind).toBe('dashcam_recovery')
    expect(V.carEpk).toBe(INBOX_VECTOR.recipientSpki)
    expect(V.browserEpk).toBe(INBOX_VECTOR.ephemeralSpki)
    expect(V.ciphertext).toHaveLength(RESTORE_CIPHERTEXT_CHARS)
    expect(base64ToBytes(V.ciphertext)).toHaveLength(RESTORE_PLAINTEXT_BYTES + 16)
  })

  it('gives the same tag', async () => {
    expect(await restoreTag(V.code, V.requestId, V.carEpk)).toBe(V.tag)
  })

  it('seals to exactly the same ciphertext when the one-time key and the IV are the vector\'s', async () => {
    expect(await sealRestoreAnswer(request, keys, fixed)).toEqual({
      epk: V.browserEpk,
      iv: V.iv,
      ciphertext: V.ciphertext,
    })
  })

  it('opens what Node sealed, in the order it was sent', async () => {
    expect(await openRestoreAnswer(ctx, V.carPkcs8, { epk: V.browserEpk, iv: V.iv, ciphertext: V.ciphertext })).toEqual(keys)
  })
})

describe('the tag', () => {
  it('lower-cases the request id', async () => {
    expect(await restoreTag(V.code, V.requestId.toUpperCase(), V.carEpk)).toBe(V.tag)
  })

  it.each([
    ['code', { code: 'K7QM2XWDH4RS' }],
    ['request', { requestId: OTHER_ID }],
    ['screen key', { carEpk: INBOX_VECTOR.ephemeralSpki }],
  ])('changes with the %s', async (_n, changed) => {
    const c = { ...ctx, ...changed }
    expect(await restoreTag(c.code, c.requestId, c.carEpk)).not.toBe(V.tag)
  })

  it('refuses a code that is not of the alphabet, an id that is not a UUID and a key that is not P-256', async () => {
    expect(await refusal(restoreTag('k7qm2xwdh4rt', V.requestId, V.carEpk))).toBe('bad_input')
    expect(await refusal(restoreTag(V.code, 'not-a-uuid', V.carEpk))).toBe('bad_input')
    expect(await refusal(restoreTag(V.code, V.requestId, 'AAAA'))).toBe('bad_input')
  })

  it('matches only this request, with this code', async () => {
    const row = { id: V.requestId, car_epk: V.carEpk, tag: V.tag }
    expect(await restoreTagMatches(V.code, row)).toBe(true)
    expect(await restoreTagMatches('K7QM2XWDH4RS', row)).toBe(false)
    expect(await restoreTagMatches(V.code, { ...row, id: OTHER_ID })).toBe(false)
    expect(await restoreTagMatches(V.code, { ...row, tag: 'x' })).toBe(false)
    expect(await restoreTagMatches(V.code, { ...row, car_epk: 'x' })).toBe(false)
  })

  it('finds which open request a code belongs to, or none', async () => {
    const other = await screen(V.code, OTHER_ID)
    const rows = [
      { id: OTHER_ID, car_epk: other.publicKey, tag: other.tag },
      { id: V.requestId, car_epk: V.carEpk, tag: V.tag },
    ]
    expect((await findRestoreRequest(rows, V.code))?.id).toBe(OTHER_ID)
    expect((await findRestoreRequest(rows.slice(1), V.code))?.id).toBe(V.requestId)
    expect(await findRestoreRequest(rows, 'K7QM2XWDH4RS')).toBeNull()
    expect(await findRestoreRequest([], V.code)).toBeNull()
  })
})

describe('a round trip with fresh keys', () => {
  it.each([1, 2, 3, 6])('%s key(s): the screen opens them in the same order, and the size never changes', async (n) => {
    const s = await screen()
    const many = Array.from({ length: n }, (_, i) => RECOVERY_VECTORS[i + 2].words)
    const answer = await sealRestoreAnswer({ ...ctx, carEpk: s.publicKey, tag: s.tag }, many)
    expect(answer.ciphertext).toHaveLength(RESTORE_CIPHERTEXT_CHARS)
    expect(answer.iv).toHaveLength(16)
    expect(await openRestoreAnswer({ ...ctx, carEpk: s.publicKey }, s.privateKey, answer)).toEqual(many)
  })

  it('uses a new one-time key and IV every time', async () => {
    const s = await screen()
    const a = await sealRestoreAnswer({ ...ctx, carEpk: s.publicKey, tag: s.tag }, keys)
    const b = await sealRestoreAnswer({ ...ctx, carEpk: s.publicKey, tag: s.tag }, keys)
    expect(a.epk).not.toBe(b.epk)
    expect(a.iv).not.toBe(b.iv)
    expect(a.ciphertext).not.toBe(b.ciphertext)
  })
})

describe('what it refuses', () => {
  it('seals nothing when the screen\'s key was swapped (the tag does not verify)', async () => {
    const swapped = await generateRestoreKeyPair()
    expect(await refusal(sealRestoreAnswer({ ...request, carEpk: swapped.publicKey }, keys))).toBe('bad_tag')
  })

  it('seals nothing under a wrong code, another request id or a tag that is not there', async () => {
    expect(await refusal(sealRestoreAnswer({ ...request, code: 'K7QM2XWDH4RS' }, keys))).toBe('bad_tag')
    expect(await refusal(sealRestoreAnswer({ ...request, requestId: OTHER_ID }, keys))).toBe('bad_tag')
    expect(await refusal(sealRestoreAnswer({ ...request, tag: '' }, keys))).toBe('bad_tag')
  })

  it('seals nothing for input that is not a request', async () => {
    expect(await refusal(sealRestoreAnswer({ ...request, code: 'short' }, keys))).toBe('bad_input')
    expect(await refusal(sealRestoreAnswer({ ...request, userId: 'x' }, keys))).toBe('bad_input')
  })

  it('does not open for another user, request, code or screen key, nor after tampering', async () => {
    const answer = { epk: V.browserEpk, iv: V.iv, ciphertext: V.ciphertext }
    expect(await refusal(openRestoreAnswer({ ...ctx, userId: OTHER_ID }, V.carPkcs8, answer))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer({ ...ctx, requestId: OTHER_ID }, V.carPkcs8, answer))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer({ ...ctx, code: 'K7QM2XWDH4RS' }, V.carPkcs8, answer))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer({ ...ctx, carEpk: V.browserEpk }, V.carPkcs8, answer))).toBe('cannot_open')
    const otherKey = await generateRestoreKeyPair()
    expect(await refusal(openRestoreAnswer(ctx, otherKey.privateKey, answer))).toBe('cannot_open')
    const bytes = base64ToBytes(V.ciphertext)
    bytes[100] ^= 1
    expect(await refusal(openRestoreAnswer(ctx, V.carPkcs8, { ...answer, ciphertext: bytesToBase64(bytes) }))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer(ctx, V.carPkcs8, { ...answer, iv: 'AAAAAAAAAAAAAAAA' }))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer(ctx, V.carPkcs8, { ...answer, ciphertext: V.ciphertext.slice(4) }))).toBe('cannot_open')
    expect(await refusal(openRestoreAnswer(ctx, V.carPkcs8, { ...answer, epk: 'x' }))).toBe('cannot_open')
  })

  it('an answer made for one request opened as another request of the same screen is refused (replay)', async () => {
    const s = await screen()
    const answer = await sealRestoreAnswer({ ...ctx, carEpk: s.publicKey, tag: s.tag }, keys)
    expect(await refusal(openRestoreAnswer({ ...ctx, requestId: OTHER_ID, carEpk: s.publicKey }, s.privateKey, answer))).toBe('cannot_open')
  })

  it('an answer an attacker sealed under its own guess of the code does not open under the right one', async () => {
    const s = await screen()
    const forged = await sealRestoreAnswer(
      { ...ctx, code: 'AAAAAAAAAAAA', carEpk: s.publicKey, tag: await restoreTag('AAAAAAAAAAAA', V.requestId, s.publicKey) },
      keys
    )
    expect(await refusal(openRestoreAnswer({ ...ctx, carEpk: s.publicKey }, s.privateKey, forged))).toBe('cannot_open')
  })
})

describe('the padded plaintext', () => {
  it('is always 1024 bytes, one key per line, padded with spaces', () => {
    const plain = encodeRestorePlaintext([keys[0]])
    expect(plain).toHaveLength(RESTORE_PLAINTEXT_BYTES)
    expect(new TextDecoder().decode(plain).trimEnd()).toBe(keys[0])
    expect(plain[plain.length - 1]).toBe(0x20)
    expect(encodeRestorePlaintext(keys)).toHaveLength(RESTORE_PLAINTEXT_BYTES)
    expect(decodeRestorePlaintext(encodeRestorePlaintext(keys))).toEqual(keys)
  })

  it('holds six keys (the longest is 863 bytes)', () => {
    const six = RECOVERY_VECTORS.slice(0, RESTORE_MAX_KEYS).map((v) => v.words)
    expect(decodeRestorePlaintext(encodeRestorePlaintext(six))).toEqual(six)
  })

  it('refuses none, more than six, a repeated key and anything that is not a canonical key', () => {
    const code = (e: () => unknown) => {
      try {
        e()
      } catch (err) {
        return (err as RestoreError).code
      }
      return 'accepted'
    }
    expect(code(() => encodeRestorePlaintext([]))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext(RECOVERY_VECTORS.map((v) => v.words)))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext([keys[0], keys[0]]))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext([keys[0].toUpperCase()]))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext([keys[0] + ' extra']))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext(['uno dos tres']))).toBe('bad_keys')
    expect(code(() => encodeRestorePlaintext([`${keys[0]}\n${keys[1]}`]))).toBe('bad_keys')
  })

  it('refuses to decode what is not padded to 1024 bytes or holds something else', () => {
    const code = (b: Uint8Array) => {
      try {
        decodeRestorePlaintext(b)
      } catch (err) {
        return (err as RestoreError).code
      }
      return 'accepted'
    }
    expect(code(new Uint8Array(10))).toBe('cannot_open')
    expect(code(new Uint8Array(RESTORE_PLAINTEXT_BYTES).fill(0x20))).toBe('cannot_open')
    expect(code(new Uint8Array(RESTORE_PLAINTEXT_BYTES).fill(0xff))).toBe('cannot_open')
    const doubled = encodeRestorePlaintext([keys[0]])
    doubled.set(new TextEncoder().encode(`\n${keys[0]}`), keys[0].length)
    expect(code(doubled)).toBe('cannot_open')
  })
})

describe('the order of the keys', () => {
  const k = (n: number) => RECOVERY_VECTORS[n].words
  const at = (d: number) => new Date(Date.UTC(2026, 11, d)).toISOString()

  it('puts the newest saved key first (it ends as the key in use: the screen applies them last to first)', () => {
    expect(
      orderRestoreKeys(
        [
          { words: k(0), savedAt: at(1) },
          { words: k(1), savedAt: at(5) },
          { words: k(2), savedAt: at(3) },
        ],
        []
      )
    ).toEqual([k(1), k(2), k(0)])
  })

  it('then what was saved during this answer: other screens first, the requesting screen last', () => {
    expect(
      orderRestoreKeys(
        [{ words: k(0), savedAt: at(1) }],
        [
          { words: k(1), fromRequestingScreen: true },
          { words: k(2), fromRequestingScreen: false },
        ]
      )
    ).toEqual([k(0), k(2), k(1)])
  })

  it('never lists a key twice and never more than six', () => {
    expect(orderRestoreKeys([{ words: k(0), savedAt: at(1) }], [{ words: k(0), fromRequestingScreen: false }])).toEqual([k(0)])
    const seven = RECOVERY_VECTORS.map((v, i) => ({ words: v.words, savedAt: at(i + 1) }))
    expect(() => orderRestoreKeys(seven, [])).toThrow(RestoreError)
  })
})

describe('messages', () => {
  it('never contain a code or a word, and each error has its own plain Spanish text', async () => {
    const seen = new Set<string>()
    for (const code of ['bad_tag', 'bad_keys', 'cannot_open', 'bad_input'] as const) {
      const message = restoreErrorMessage(new RestoreError(code))
      seen.add(message)
      expect(message).not.toContain(V.code)
      expect(message).not.toMatch(/rivup|fisin|resek/)
      expect(new RestoreError(code).message).toBe(`restore: ${code}`)
    }
    expect(seen.size).toBe(4)
    expect(restoreErrorMessage(new Error('x'))).toMatch(/Probá de nuevo/)
  })
})
