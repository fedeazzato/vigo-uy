// Supabase Edge Function `place-link` (Deno): expands a Google or Apple Maps short link shared to «Enviar al auto» (issue #256,
// specs/place-link-function.md). Deploy (needs the lead's explicit OK; never done by the work that wrote this file):
//   npx supabase functions deploy place-link
// config.toml sets verify_jwt = true; the function also asks the Auth server who the user is (the anon key alone is refused). All
// logic lives in ../_shared/placeLink.ts; this file only wires the environment. SUPABASE_URL and SUPABASE_ANON_KEY are injected by
// Supabase; no other secret, no database access.
import { userIdFromAuthServer } from '../_shared/installerActivation.ts'
import { handlePlaceLink } from '../_shared/placeLink.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const fetchFn = (u: string, init: RequestInit) => fetch(u, init)

Deno.serve((req: Request) =>
  handlePlaceLink(req, {
    userId: (jwt: string) => userIdFromAuthServer(url, anonKey, jwt, fetchFn),
    fetch: fetchFn,
    // A status word only: never the link, the place or who asked.
    log: (status) => console.log(`place-link: ${status}`),
  })
)
