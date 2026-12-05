// Supabase Edge Function `installer-activation` (Deno): a signed-in account on the allow list sends the request code the installer
// shows for its car and gets a signed install code for that one car (specs/installer-activation.md, issue #154).
// Deploy (needs the lead's explicit OK; never done by the work that wrote this file):
//   npx supabase functions deploy installer-activation
// config.toml sets verify_jwt = true: the person is signed in to WikiVigo. All logic lives in ../_shared/installerActivation.ts;
// this file only wires the environment. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.
// The two function secrets are set by the owner and are never stored in the repository, a log or a response:
//   ACTIVATION_SIGNING_KEY  base64 of the PKCS#8 DER private key of the activation key (its own key, made for this)
//   ACTIVATION_KEY_ID       the decimal key id (1..255) that key answers to in the installer's public key file
import { serviceRpc } from '../_shared/serviceRpc.ts'
import { activationConfig, handleInstallerActivation, userIdFromAuthServer } from '../_shared/installerActivation.ts'

const url = Deno.env.get('SUPABASE_URL') ?? ''
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const rpc = serviceRpc(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
const config = await activationConfig((name) => Deno.env.get(name))

Deno.serve((req: Request) =>
  handleInstallerActivation(req, {
    rpc,
    userId: (jwt: string) => userIdFromAuthServer(url, anonKey, jwt, (u: string, init: RequestInit) => fetch(u, init)),
    now: () => Date.now(),
    log: (m: string) => console.error(m),
    config,
  })
)
