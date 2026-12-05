// Why npm:@pushforge/builder is NOT a candidate (specs/car-pin-approval-push.md section 1, issue #152): it builds the request, and
// this prints what it built and tries to decrypt it as RFC 8291 aes128gcm with the subscription's keys. No network.
//
//   deno run -A scripts/push-spike/pushforge.ts
//
// Exit code 0 when the request is RFC 8291 (then the library would be a candidate); 1 when it is not.
import { buildPushHTTPRequest } from 'npm:@pushforge/builder@2.0.5'
import { decryptAes128gcm, makeTestSubscription } from '../../supabase/functions/_shared/webPushTestKit.ts'

const sub = await makeTestSubscription()
const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])) as CryptoKeyPair
const privateJWK = await crypto.subtle.exportKey('jwk', pair.privateKey)
const { endpoint, headers, body } = await buildPushHTTPRequest({
  privateJWK,
  subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
  message: { payload: { hello: 'world' }, adminContact: 'https://example.com/', ttl: 60, urgency: 'high' },
})
const h = new Headers(headers as HeadersInit)
console.log(JSON.stringify({ endpoint, contentEncoding: h.get('content-encoding'), ttl: h.get('ttl'), urgency: h.get('urgency'), bodyBytes: (body as Uint8Array).length }))

let ok = h.get('content-encoding') === 'aes128gcm'
if (ok) {
  try {
    const plain = new TextDecoder().decode(await decryptAes128gcm(body as Uint8Array, sub))
    console.log('decrypted as aes128gcm:', plain)
  } catch (e) {
    ok = false
    console.log('cannot decrypt as aes128gcm:', String(e))
  }
} else {
  console.log(`Content-Encoding is ${h.get('content-encoding')}, not aes128gcm (RFC 8291)`)
}
Deno.exit(ok ? 0 : 1)
