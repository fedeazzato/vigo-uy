// Fictional identities shared by the mock server and the capture scripts. Nothing here is real: the ids are made up,
// the e-mail is on the reserved `.invalid` domain and the token is unsigned (the mock never checks it).
export const U1 = '00000000-0000-4000-8000-0000000000a1' // the signed-in owner («Ana (ejemplo)»)
export const U2 = '00000000-0000-4000-8000-0000000000b2' // another member («Beto (ejemplo)»)
export const V1 = '00000000-0000-4000-8000-0000000000c1' // the shared car
export const D1 = '00000000-0000-4000-8000-0000000000d1' // its connected head unit

export const SCENARIOS = ['in', 'out', 'new', 'mod', 'err']

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')

export const session = {
  access_token: `${b64({ alg: 'none' })}.${b64({ sub: U1, role: 'authenticated', exp: 4102444800 })}.x`,
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: 4102444800,
  refresh_token: 'audit-refresh',
  user: { id: U1, aud: 'authenticated', role: 'authenticated', email: 'ana@example.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
}

// supabase-js stores the session under `sb-<first label of the host>-auth-token`; the mock lives on localhost.
export const STORAGE_KEY = 'sb-localhost-auth-token'
