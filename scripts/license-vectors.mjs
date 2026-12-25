// Makes supabase/functions/_shared/fixtures/licenseVectors.json: the byte layouts of the `license` call (specs/licenses.md, issue #268), one file
// that the car's repository copies UNCHANGED. Written with node:crypto from the spec, not with the function's code, so it checks that code.
// RUN ONCE; the output is committed. The keys are made here and thrown away (only their public halves are written), and signatures are random:
// running it again gives another file, which both repositories must then take together.
//   node scripts/license-vectors.mjs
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
const CODE = 'vigo-activation-v1/install'
const NOTICE = 'vigo-activation-v1/deactivated'
const u16 = (n) => Buffer.from([n >> 8, n & 255])
const TAG = Buffer.from('a1b2c3d4', 'hex')

// made-up cars, the same as in activationVectors.json
const CARS = JSON.parse(fs.readFileSync(new URL('../supabase/functions/_shared/fixtures/activationVectors.json', import.meta.url), 'utf8')).car_ids
const car = (id) => { const c = CARS.find((x) => x.normalized === id && x.car_hash); return { hash: c.car_hash, code: c.request_code } }
const A = car('TESTCAR0001')
const B = car(CARS.find((x) => x.car_hash && x.car_hash !== A.hash).normalized)
const NOW = Date.UTC(2026, 11, 24, 15), DAY = Math.floor(NOW / 86400000)
const NONCE = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'), OTHER_NONCE = Buffer.from('f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff', 'hex')

const codePayload = ({ hash = A.hash, issue = DAY, expiry = DAY + 30, keyId = 1 } = {}) => Buffer.concat([Buffer.from([1, keyId, 0]), Buffer.from(hash, 'hex'), TAG, u16(issue), u16(expiry)])
const noticePayload = ({ hash = A.hash, reason = 1, day = DAY, nonce = NONCE, keyId = 1, version = 1 } = {}) => Buffer.concat([Buffer.from([version, keyId, reason]), Buffer.from(hash, 'hex'), u16(day), nonce])
const text = (domain, payload, key) => { const bytes = Buffer.concat([payload, sign(key, signedBytes(domain, payload))]); return { bytes, text: group(base32(bytes)) } }

// ---- codes ----
const codes = []
const code = (name, fields, expect, key = server, edit) => {
  const payload = codePayload(fields)
  let { bytes, text: t } = text(CODE, payload, key)
  if (edit) { bytes = Buffer.from(bytes); edit(bytes); t = group(base32(bytes)) }
  codes.push({ name, car_hash: A.hash, code: t, expect, issue_day: bytes.readUInt16BE(17), expiry_day: bytes.readUInt16BE(19),
    code_ref: crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 8), payload_hex: bytes.subarray(0, 21).toString('hex') })
  return t
}
const renewed = code('a renewed code: 30 days', {}, 'ok')
code('a last code with a far end day', { expiry: 65535 }, 'ok')
code('signed with the second key', { keyId: 2 }, 'ok', rotation)
code('a code for another car', { hash: B.hash }, 'other_car')
code('signed with a key nobody trusts', {}, 'tampered', stranger)
code('a key id that is not known', { keyId: 9 }, 'key')
code('the end day edited after signing', {}, 'tampered', server, (b) => { b[20] ^= 1 })

// ---- notices ----
const notices = []
const notice = (name, fields, expect, key = server, edit, domain = NOTICE) => {
  const payload = noticePayload(fields)
  let { bytes, text: t } = text(domain, payload, key)
  if (edit) { bytes = Buffer.from(bytes); edit(bytes); t = group(base32(bytes)) }
  const p = bytes.subarray(0, 31)
  notices.push({ name, car_hash: A.hash, nonce: NONCE.toString('base64'), notice: t, expect, reason: p[2], day: p.readUInt16BE(13), payload_hex: p.toString('hex'), signed_bytes_hex: signedBytes(NOTICE, p).toString('hex') })
  return t
}
const taken = notice('reason 1: taken along', {}, 'ok')
notice('reason 2: moved to another car', { reason: 2 }, 'ok')
notice('reason 3: withdrawn by a moderator', { reason: 3 }, 'ok')
notice('signed with the second key', { keyId: 2 }, 'ok', rotation)
notice('a notice for another car', { hash: B.hash }, 'other_car')
notice('the answer to another request', { nonce: OTHER_NONCE }, 'nonce')
notice('another car and another request: the car is judged first', { hash: B.hash, nonce: OTHER_NONCE }, 'other_car')
notice('signed with a key nobody trusts', {}, 'tampered', stranger)
notice('a key id that is not known', { keyId: 9 }, 'key')
notice('the nonce edited after signing', { nonce: OTHER_NONCE }, 'tampered', server, (b) => NONCE.copy(b, 15))
notice('the reason edited after signing', {}, 'tampered', server, (b) => { b[2] = 3 })
notice('a signature bit flipped', {}, 'tampered', server, (b) => { b[60] ^= 0x80 })
notice('signed over the domain of a code', {}, 'tampered', server, undefined, CODE)
notice('a newer version, signed', { version: 2 }, 'version')
notices.push({ name: 'a code is not a notice', car_hash: A.hash, nonce: NONCE.toString('base64'), notice: renewed, expect: 'format' })
notices.push({ name: 'one character missing', car_hash: A.hash, nonce: NONCE.toString('base64'), notice: taken.slice(0, -1), expect: 'format' })
codes.push({ name: 'a notice is not a code', car_hash: A.hash, code: taken, expect: 'format' })

// ---- requests: the exact body bytes and the signature of the screen's key ----
const DEVICE = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const requests = []
const request = (name, fields, expect, key = screen) => {
  const body = JSON.stringify({ v: 1, action: 'license', device_id: DEVICE, ts: NOW, nonce: NONCE.toString('base64'), car: A.code, have: null, state: 'active', ack: null, choice: null, ...fields })
  requests.push({ name, body, signature: sign(key, Buffer.concat([Buffer.from('vigo-car-v1\n'), Buffer.from(body)])).toString('base64'), expect })
}
request('a renewal', { have: codes[0].code_ref }, 'ok')
request('a car with no code', { state: 'none' }, 'ok')
request('the notice is stored: its confirmation', { state: 'deactivated', nonce: OTHER_NONCE.toString('base64'), ack: NONCE.toString('base64') }, 'ok')
request('unlinked, the license taken along', { choice: 'take' }, 'ok')
request('unlinked, the license left on the car', { choice: 'leave' }, 'ok')
request('signed by another screen', {}, 'bad_signature', otherScreen)
request('a nonce of 15 bytes', { nonce: NONCE.subarray(1).toString('base64') }, 'bad_request')
request('a key that is not in the call', { note: 'x' }, 'bad_request')

// ---- answers: the exact text ----
const answers = []
const answer = (name, status, body) => answers.push({ name, status, body: JSON.stringify({ ...body, server_time: NOW }) })
answer('active', 200, { ok: true, license: 'active', code: renewed })
answer('deactivated', 200, { ok: true, license: 'deactivated', notice: taken })
answer('waiting', 200, { ok: true, license: 'waiting' })
answer('none: no license', 200, { ok: true, license: 'none', reason: 'no_license' })
answer('none: one frees on a day', 200, { ok: true, license: 'none', reason: 'slot_leaving', day: DAY + 12 })
answer('none: suspended', 200, { ok: true, license: 'none', reason: 'suspended' })
answer('none: the license of another account is on the car', 200, { ok: true, license: 'none', reason: 'held' })
for (const [error, status] of [['not_ready', 503], ['other_car', 409], ['revoked', 410], ['replay', 409], ['clock', 401], ['rate_limited', 429], ['bad_signature', 401], ['bad_request', 400], ['server', 500]]) answer(`error: ${error}`, status, { ok: false, error })

const out = {
  note: 'Test vectors of the `license` call (specs/licenses.md). Throwaway keys, public halves only; made-up cars. Copy this file unchanged; regenerate only with scripts/license-vectors.mjs, for both repositories at once.',
  now: NOW,
  keys: [{ id: 1, spki: spki(server) }, { id: 2, spki: spki(rotation) }],
  screen_spki: spki(screen),
  requests, answers, codes, notices,
}
fs.writeFileSync(new URL('../supabase/functions/_shared/fixtures/licenseVectors.json', import.meta.url), JSON.stringify(out, null, 2) + '\n')
console.log(`${requests.length} requests, ${answers.length} answers, ${codes.length} codes, ${notices.length} notices`)
