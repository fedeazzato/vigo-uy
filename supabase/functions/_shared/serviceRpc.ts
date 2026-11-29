// A database function call with the service role, over PostgREST (used by car-device and diag-issues).
import type { RpcResult } from './carDevice.ts'

// Legacy service_role keys are JWTs (also sent as Bearer); the newer secret
// keys (sb_secret_...) are not and travel in `apikey` only.
const isJwt = (k: string) => k.startsWith('eyJ') && k.split('.').length === 3

export function serviceRpc(url: string, serviceKey: string) {
  return async (fn: string, args: Record<string, unknown>): Promise<RpcResult> => {
    if (!url || !serviceKey) return { data: null, error: 'missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY' }
    const headers: Record<string, string> = {
      apikey: serviceKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    if (isJwt(serviceKey)) headers.Authorization = `Bearer ${serviceKey}`
    const res = await fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args) })
    const text = await res.text()
    if (!res.ok) return { data: null, error: `${res.status} ${text.slice(0, 300)}` }
    try {
      return { data: text ? JSON.parse(text) : null, error: null }
    } catch {
      return { data: null, error: 'invalid JSON from PostgREST' }
    }
  }
}
