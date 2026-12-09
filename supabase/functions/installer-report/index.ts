// Supabase Edge Function `installer-report` (Deno): the Windows installer's problem report (specs/installer-reports.md, issue #180).
// Deploy (needs the lead's explicit OK; never done by the work that wrote this file):
//   npx supabase functions deploy installer-report --no-verify-jwt
// (config.toml also sets verify_jwt = false: the installer has no WikiVigo session; its random secret is the credential and the database
// holds only its hash.) All logic lives in ../_shared/installerReport.ts and ../_shared/diagIssues.ts; this file only wires the
// service-role database access. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase; the DIAG_GITHUB_* values are the
// function secrets the car diagnostics already use (the same private reports repository). Nothing secret is stored in the repository.
import { closeRemovedDiagIssues, diagIssueConfig } from '../_shared/diagIssues.ts'
import { handleInstallerReport } from '../_shared/installerReport.ts'
import { serviceRpc } from '../_shared/serviceRpc.ts'

// Supabase's runtime: keeps the function alive for work that goes on after the reply.
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void } | undefined

const rpc = serviceRpc(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
const config = diagIssueConfig((name) => Deno.env.get(name))
const log = (m: string) => console.error(m)
const fetchFn = (u: string, init: RequestInit) => fetch(u, init)

Deno.serve((req: Request) =>
  handleInstallerReport(req, {
    rpc,
    fetch: fetchFn,
    now: () => Date.now(),
    log,
    config,
    // the per-source limit of `pair` hashes the caller's address with this key (specs/installer-reports.md R10)
    sourceSecret: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    // not awaited: the installer's reply never waits for GitHub
    after: (work: Promise<unknown>) => {
      if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
    },
    closeRemoved: () => closeRemovedDiagIssues({ rpc, fetch: fetchFn, now: () => Date.now(), log, config }),
  })
)
