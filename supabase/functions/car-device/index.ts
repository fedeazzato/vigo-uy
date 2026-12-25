// Supabase Edge Function `car-device` (Deno): the signed device endpoint of
// the car link (specs/car-link-phase0.md R2). Deploy with
//   npx supabase functions deploy car-device --no-verify-jwt
// (config.toml also sets verify_jwt = false: the car authenticates with its
// ECDSA P-256 signature, not with a JWT). All logic lives in
// ../_shared/carDevice.ts and ../_shared/diagIssues.ts; this file only wires
// the service-role database access. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// are injected by Supabase; the optional DIAG_GITHUB_* secrets (a private issue
// per car diagnostic, specs/car-diagnostics.md D8) are set by the owner.
// The `license` action (specs/licenses.md) and the `pin_*` ones (specs/car-pin-confirm.md) sign with the two secrets of `installer-activation`
// (function secrets belong to the project): without them only those actions fail. Nothing secret is stored in the repository.
import { handleCarDevice } from '../_shared/carDevice.ts'
import { diagIssueConfig, processDiagUpload } from '../_shared/diagIssues.ts'
import { activationConfig } from '../_shared/installerActivation.ts'
import { serviceRpc } from '../_shared/serviceRpc.ts'

// Supabase's runtime: keeps the function alive for work that goes on after the reply.
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined

const rpc = serviceRpc(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
const config = diagIssueConfig((name) => Deno.env.get(name))
const license = await activationConfig((name) => Deno.env.get(name))
const log = (m: string) => console.error(m)

Deno.serve((req: Request) =>
  handleCarDevice(req, {
    rpc,
    now: () => Date.now(),
    log,
    license,
    diagReceived: (uploadId: string, complete: boolean) => {
      // not awaited: the car's reply never waits for GitHub
      const work = processDiagUpload(uploadId, complete, {
        rpc,
        fetch: (u: string, init: RequestInit) => fetch(u, init),
        now: () => Date.now(),
        log,
        config,
      })
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
    },
  })
)
