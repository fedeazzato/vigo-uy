// Supabase Edge Function `account-delete` (Deno): «Borrar mi cuenta» (issue #216, specs/account-deletion.md).
// Deploy (needs the lead's explicit OK; never done by the work that wrote this file), after migration 0130:
//   npx supabase functions deploy account-delete
// config.toml sets verify_jwt = true: the person is signed in. All logic lives in ../_shared/accountDelete.ts; this file only wires the
// environment. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase; no other secret.
import { serviceRpc } from '../_shared/serviceRpc.ts'
import { userIdFromAuthServer } from '../_shared/installerActivation.ts'
import { authAdminDeleteUser, handleAccountDelete } from '../_shared/accountDelete.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const fetchFn = (u: string, init: RequestInit) => fetch(u, init)

Deno.serve((req: Request) =>
  handleAccountDelete(req, {
    rpc: serviceRpc(url, serviceKey),
    userId: (jwt: string) => userIdFromAuthServer(url, anonKey, jwt, fetchFn),
    deleteUser: authAdminDeleteUser(url, serviceKey, fetchFn),
    log: (m: string) => console.error(m),
  })
)
