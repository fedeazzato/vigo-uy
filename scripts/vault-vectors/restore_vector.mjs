// Makes the fixed vector of the restore envelope (specs/vault-restore.md R2) with Node's crypto ONLY, apart from
// src/lib/vault/restore.ts, so a mistake in the library cannot hide in its own vector. The screen's Java code pins the same values.
// Public test data: the keys are those of inboxVectors.ts, the code and ids those of carConfirmVectors.ts, the words are three of the
// recovery vectors of testVectors.ts. None of them protects anything. Prints the TypeScript of src/lib/vault/restoreVectors.ts:
//   node scripts/vault-vectors/restore_vector.mjs > src/lib/vault/restoreVectors.ts
import crypto from 'node:crypto'

const code = 'K7QM2XWDH4RT'
const requestId = '9c4e2a10-7b3d-4f6a-8e15-2d0b7a6c1f38'
const userId = '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f'
const kind = 'dashcam_recovery'
// The screen's one-time key (recipient of the inbox vector) and the browser's one-time key (its ephemeral one).
const carPkcs8 =
  'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgcXBnoHvJPyrJHv5D8zBCm8XKujfUgslXNoYpFb815tmhRANCAARBAKYYJDrvZ6YL0z/wWmfTtbwej6k3gVqH0T7Ke6/5BNZpfbARStZSMo+SGl0C2ADqhlqt8g7d60lcb5aHSijF'
const carSpki =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEQQCmGCQ672emC9M/8Fpn07W8Ho+pN4Fah9E+ynuv+QTWaX2wEUrWUjKPkhpdAtgA6oZarfIO3etJXG+Wh0ooxQ=='
const browserPkcs8 =
  'MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg1q5G8SpQbfuh64iNQR7KcUhrZvXQexL7wVpBUgU1QqGhRANCAAQxYIGkP/Hc1pP61jGwM3n66XnsFEGfos19MR+L5Jyqj5tCiMZENriZMioX2Y8sg64n/URw0XEpT/VvXWFyqwJD'
const browserSpki =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEMWCBpD/x3NaT+tYxsDN5+ul57BRBn6LNfTEfi+Scqo+bQojGRDa4mTIqF9mPLIOuJ/1EcNFxKU/1b11hcqsCQw=='
// Three canonical codes: entries 3, 4 and 5 (counting from 0) of RECOVERY_VECTORS in testVectors.ts, in the order the browser sends them.
const words = [
  'rivup tebap zidob batug lemuk nomiz bukeg kutas genek sadif pefop gisiz kevon mugos zutof salu gakav galom bumu guler tidiz defu vamep rarab',
  'fisin musut gokud sepo gakav zavol zofab nupog tipo tisab vamep pofa fivub redub fazuv nokir bopaz moliz vizuv durip tepe vuvon pomab tileb',
  'resek gater telo nizif figap pumel nita larur vukuv zami goder zemab fenob retev marum lire mokut pokur gamad nenu takug bolaf zaniz ridev',
]
const iv = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])

const z = Buffer.from([0])
const label = (...parts) => Buffer.concat(parts.flatMap((p, i) => (i ? [z, Buffer.from(p)] : [Buffer.from(p)])))

const tag = crypto
  .createHmac('sha256', Buffer.from(code))
  .update(label('vigo-vault/restore-tag/v1', requestId, kind, carSpki))
  .digest('base64')

const priv = (b64) => crypto.createPrivateKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'pkcs8' })
const pub = (b64) => crypto.createPublicKey({ key: Buffer.from(b64, 'base64'), format: 'der', type: 'spki' })
const shared = crypto.diffieHellman({ privateKey: priv(browserPkcs8), publicKey: pub(carSpki) })
const sharedFromCar = crypto.diffieHellman({ privateKey: priv(carPkcs8), publicKey: pub(browserSpki) })
if (!shared.equals(sharedFromCar)) throw new Error('the two sides disagree on the shared secret')

const aesKey = Buffer.from(
  crypto.hkdfSync('sha256', Buffer.concat([shared, Buffer.from(code)]), Buffer.from(requestId), label('vigo-vault/restore/v1', userId, kind), 32)
)

const text = Buffer.from(words.join('\n'))
const plaintext = Buffer.alloc(1024, 0x20)
text.copy(plaintext)
const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv)
cipher.setAAD(label('vigo-vault/restore-aad/v1', userId, kind, requestId, carSpki))
const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final(), cipher.getAuthTag()]).toString('base64')

const out = {
  code,
  requestId,
  userId,
  kind,
  carPkcs8,
  carEpk: carSpki,
  browserPkcs8,
  browserEpk: browserSpki,
  words,
  iv: iv.toString('base64'),
  tag,
  shared: shared.toString('hex'),
  aesKey: aesKey.toString('hex'),
  ciphertext,
}
console.log(`// Fixed vector for the restore envelope (specs/vault-restore.md R2), made with Node's crypto by
// scripts/vault-vectors/restore_vector.mjs, apart from restore.ts. The screen's code pins the same values for its side. Public test
// data: the keys are those of inboxVectors.ts, the words entries 3, 4 and 5 of testVectors.ts; none of it protects anything.
export const RESTORE_VECTOR = ${JSON.stringify(out, null, 2)} as const
`)
