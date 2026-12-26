// Makes supabase/functions/_shared/fixtures/pinVectors.json: the byte layouts of the confirmation of a new PIN (specs/car-pin-confirm.md, issue
// #272), one file that the car's repository copies UNCHANGED. Written with node:crypto from the spec, not with the function's code, so it checks
// that code. RUN ONCE; the output is committed. The keys are made here and thrown away (only their public halves are written), and signatures are
// random: running it again gives another file, which both repositories must then take together.
//   node scripts/pin-vectors.mjs
import crypto from 'node:crypto'
import fs from 'node:fs'

const pair = () => crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const spki = (k) => k.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
const sign = (k, bytes) => crypto.sign('sha256', bytes, { key: k.privateKey, dsaEncoding: 'ieee-p1363' })
const [server, rotation, stranger, screen, otherScreen] = [pair(), pair(), pair(), pair(), pair()]

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const base32 = (bytes) => {
  const bits = [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('')
  return bits.match(/.{1,5}/g).map((g) => ALPHABET[parseInt(g.padEnd(5, '0'), 2)]).join('')
}
const group = (s) => s.match(/.{1,4}/g).join('-')
const signedBytes = (domain, payload) => Buffer.concat([Buffer.from(domain, 'ascii'), Buffer.from([0]), payload])
const PIN = 'vigo-activation-v1/pin'
const NOTICE = 'vigo-activation-v1/deactivated'
const u16 = (n) => Buffer.from([n >> 8, n & 255])

const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f', OTHER_DEVICE = '1d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5'
const screenOf = (id) => crypto.createHash('sha256').update(Buffer.from(id.replace(/-/g, ''), 'hex')).digest().subarray(0, 10)
const NOW = Date.UTC(2026, 11, 25, 15), DAY = Math.floor(NOW / 86400000)
const NONCE = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'), OTHER_NONCE = Buffer.from('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff', 'hex')

// ---- the signed answers, judged by the screen DEVICE for the request NONCE ----
const signed = []
const answerText = (name, { device = DEVICE, answer = 1, day = DAY, nonce = NONCE, keyId = 1, version = 1 }, expect, key = server, edit, domain = PIN) => {
  const payload = Buffer.concat([Buffer.from([version, keyId, answer]), screenOf(device), u16(day), nonce])
  const bytes = Buffer.concat([payload, sign(key, signedBytes(domain, payload))])
  if (edit) edit(bytes)
  const p = bytes.subarray(0, 31), text = group(base32(bytes))
  signed.push({ name, device_id: DEVICE, nonce: NONCE.toString('base64'), answer: text, expect, day: p.readUInt16BE(13), payload_hex: p.toString('hex'), signed_bytes_hex: signedBytes(PIN, p).toString('hex') })
  return text
}
const accepted = answerText('accepted', {}, 'accepted')
answerText('refused', { answer: 2 }, 'refused')
answerText('signed with the second key', { keyId: 2 }, 'accepted', rotation)
answerText('the answer to another screen', { device: OTHER_DEVICE }, 'other_screen')
answerText('the answer to another request', { nonce: OTHER_NONCE }, 'nonce')
answerText('another screen and another request: the screen is judged first', { device: OTHER_DEVICE, nonce: OTHER_NONCE }, 'other_screen')
answerText('an answer that does not exist, signed: never taken as accepted', { answer: 3 }, 'format')
answerText('signed with a key nobody trusts', {}, 'tampered', stranger)
answerText('a key id that is not known', { keyId: 9 }, 'key')
answerText('a refusal edited into an acceptance', { answer: 2 }, 'tampered', server, (b) => { b[2] = 1 })
answerText('the nonce edited after signing', { nonce: OTHER_NONCE }, 'tampered', server, (b) => NONCE.copy(b, 15))
answerText('the screen edited after signing', { device: OTHER_DEVICE }, 'tampered', server, (b) => screenOf(DEVICE).copy(b, 3))
answerText('a signature bit flipped', {}, 'tampered', server, (b) => { b[60] ^= 0x80 })
answerText('signed over the domain of the license notice', {}, 'tampered', server, undefined, NOTICE)
answerText('a newer version, signed', { version: 2 }, 'version')
signed.push({ name: 'one character missing', device_id: DEVICE, nonce: NONCE.toString('base64'), answer: accepted.slice(0, -1), expect: 'format' })

// ---- requests: the exact body bytes and the signature of the screen's key ----
const requests = []
const request = (name, action, fields, expect, key = screen) => {
  const body = JSON.stringify({ v: 1, action, device_id: DEVICE, ts: NOW, nonce: NONCE.toString('base64'), ...fields })
  requests.push({ name, body, signature: sign(key, Buffer.concat([Buffer.from('vigo-car-v1\n'), Buffer.from(body)])).toString('base64'), expect })
}
request('a new request', 'pin_request', {}, 'ok')
request('asking for its answer', 'pin_poll', {}, 'ok')
request('signed by another screen', 'pin_request', {}, 'bad_signature', otherScreen)
request('a nonce of 15 bytes', 'pin_request', { nonce: NONCE.subarray(1).toString('base64') }, 'bad_request')
request('a key that is not in the call', 'pin_request', { note: 'x' }, 'bad_request')

// ---- replies: the exact text ----
const replies = []
const reply = (name, status, body) => replies.push({ name, status, body: JSON.stringify({ ...body, server_time: NOW }) })
const CODE = '00112233445566778899aabbccddeeff'
reply('pin_request: the code of the QR', 200, { ok: true, code: CODE, expires_in: 600 })
reply('pin_poll: nobody answered yet', 200, { ok: true, state: 'pending', expires_in: 540 })
reply('pin_poll: answered', 200, { ok: true, state: 'answered', answer: accepted })
reply('pin_poll: it ended without an answer', 200, { ok: true, state: 'expired' })
for (const [error, status] of [['no_request', 404], ['revoked', 410], ['replay', 409], ['clock', 401], ['rate_limited', 429], ['bad_signature', 401], ['bad_request', 400], ['server', 500]]) reply(`error: ${error}`, status, { ok: false, error })

const out = {
  note: 'Test vectors of the confirmation of a new PIN (specs/car-pin-confirm.md). Throwaway keys, public halves only; made-up screens. Copy this file unchanged; regenerate only with scripts/pin-vectors.mjs, for both repositories at once.',
  now: NOW,
  keys: [{ id: 1, spki: spki(server) }, { id: 2, spki: spki(rotation) }],
  screen_spki: spki(screen),
  screen_hex: screenOf(DEVICE).toString('hex'),
  qr: { code: CODE, url: `https://fedeazzato.github.io/vigo-uy/#/mi-vigo/pin?c=${CODE}` },
  requests, replies, answers: signed,
}
fs.writeFileSync(new URL('../supabase/functions/_shared/fixtures/pinVectors.json', import.meta.url), JSON.stringify(out, null, 2) + '\n')
console.log(`${requests.length} requests, ${replies.length} replies, ${signed.length} answers`)
