// @vitest-environment node
// The fake push service is only worth trusting if it is itself checked: its decryption against the RFC 8291 section 5 example,
// and its VAPID checks against tokens signed here (one good, and each way a real one could be wrong).
import { describe, it, expect } from 'vitest'
import { b64u, checkVapid, decryptAes128gcm, makeFakePush, makeTestSubscription, subscriptionFromKeys, unb64u } from './webPushTestKit'

// RFC 8291 section 5: the message "When I grow up, I want to be a watermelon" for the receiver below.
const RFC_BODY =
  'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml' +
  'mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT' +
  'pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
const RFC_RECEIVER = {
  d: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  pub: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
}

it('decrypts the example of RFC 8291 section 5', async () => {
  const sub = await subscriptionFromKeys(RFC_RECEIVER.d, RFC_RECEIVER.pub, RFC_RECEIVER.auth)
  const plain = await decryptAes128gcm(unb64u(RFC_BODY), sub)
  expect(new TextDecoder().decode(plain)).toBe('When I grow up, I want to be a watermelon')
})

it('refuses a body that was altered or is for another subscription', async () => {
  const sub = await subscriptionFromKeys(RFC_RECEIVER.d, RFC_RECEIVER.pub, RFC_RECEIVER.auth)
  const bytes = unb64u(RFC_BODY)
  bytes[bytes.length - 1] ^= 1
  await expect(decryptAes128gcm(bytes, sub)).rejects.toThrow()
  await expect(decryptAes128gcm(unb64u(RFC_BODY), await makeTestSubscription())).rejects.toThrow()
})

describe('checkVapid', () => {
  const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc'
  const NOW = 1_800_000_000
  const te = new TextEncoder()
  const sign = async (pair: CryptoKeyPair, claims: object, header: object = { typ: 'JWT', alg: 'ES256' }) => {
    const h = b64u(te.encode(JSON.stringify(header)))
    const c = b64u(te.encode(JSON.stringify(claims)))
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, te.encode(`${h}.${c}`)))
    return `${h}.${c}.${b64u(sig)}`
  }
  const keys = async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    return { pair, pub: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))) }
  }
  const headers = (jwt: string, k: string) => new Headers({ authorization: `vapid t=${jwt}, k=${k}` })
  const good = { aud: 'https://fcm.googleapis.com', exp: NOW + 3600, sub: 'https://fedeazzato.github.io/vigo-uy/' }

  it('accepts a correct token', async () => {
    const { pair, pub } = await keys()
    const r = await checkVapid(headers(await sign(pair, good), pub), ENDPOINT, pub, NOW)
    expect(r.problems).toEqual([])
    expect(r.ok).toBe(true)
  })
  it('flags a wrong audience, an expired or too long token, a bad subject and a signature from another key', async () => {
    const { pair, pub } = await keys()
    const other = await keys()
    const problems = async (jwt: string, k = pub) => (await checkVapid(headers(jwt, k), ENDPOINT, pub, NOW)).problems.join(' | ')
    expect(await problems(await sign(pair, { ...good, aud: 'https://evil.example' }))).toContain('aud')
    expect(await problems(await sign(pair, { ...good, exp: NOW - 1 }))).toContain('exp')
    expect(await problems(await sign(pair, { ...good, exp: NOW + 90_000 }))).toContain('exp')
    expect(await problems(await sign(pair, { ...good, sub: 'someone@example.com' }))).toContain('sub')
    expect(await problems(await sign(other.pair, good))).toContain('signature')
    expect(await problems(await sign(pair, good), other.pub)).toContain('k is not')
  })
  it('flags a missing Authorization header', async () => {
    const { pub } = await keys()
    expect((await checkVapid(new Headers(), ENDPOINT, pub, NOW)).ok).toBe(false)
  })
})

describe('makeFakePush', () => {
  it('records the headers it saw and answers with the requested status', async () => {
    const sub = await makeTestSubscription()
    let mode: 'ok' | '410' = 'ok'
    const fake = makeFakePush(sub, 'unused', () => mode)
    const req = () => new Request('https://fcm.googleapis.com/fcm/send/abc', { method: 'POST', headers: { TTL: '60', Urgency: 'high', 'Content-Encoding': 'aes128gcm' }, body: new Uint8Array([1, 2, 3]) })
    expect((await fake.handler(req())).status).toBe(201)
    mode = '410'
    expect((await fake.handler(req())).status).toBe(410)
    expect(fake.received.map((r) => [r.ttl, r.urgency, r.contentEncoding])).toEqual([['60', 'high', 'aes128gcm'], ['60', 'high', 'aes128gcm']])
    expect(fake.received[0].decryptError).not.toBeNull()
  })
})
