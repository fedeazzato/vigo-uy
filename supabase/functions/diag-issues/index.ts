// Supabase Edge Function `diag-issues` (Deno): closes the GitHub issues of removed car diagnostics (specs/car-diagnostics.md D11).
// The diagnostics page calls it after "Borrar". Deploy with
//   npx supabase functions deploy diag-issues --no-verify-jwt
// (config.toml also sets verify_jwt = false: it takes no input and returns nothing, so anyone calling it only works the queue).
// All logic lives in ../_shared/diagIssues.ts. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase; the
// DIAG_GITHUB_* values are function secrets set by the owner. Nothing secret is stored in the repository.
import { serviceRpc } from '../_shared/serviceRpc.ts'
import { diagIssueConfig, handleDiagIssues } from '../_shared/diagIssues.ts'

const rpc = serviceRpc(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
const config = diagIssueConfig((name) => Deno.env.get(name))

Deno.serve((req: Request) =>
  handleDiagIssues(req, {
    rpc,
    fetch: (u: string, init: RequestInit) => fetch(u, init),
    now: () => Date.now(),
    log: (m: string) => console.error(m),
    config,
  })
)
