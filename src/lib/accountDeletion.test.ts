import { describe, it, expect, vi, beforeEach } from 'vitest'

type Counted = { count: number | null; error: unknown }
const client = vi.hoisted(() => {
  const counts: Record<string, Counted> = {}
  return { rpc: vi.fn(), invoke: vi.fn(), counts }
})
vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: client.rpc,
    functions: { invoke: client.invoke },
    from: (table: string) => ({ select: () => Promise.resolve(client.counts[table] ?? { count: 0, error: null }) }),
  },
}))

import { CONFIRM_WORD, deleteMyAccount, deletionLines, fetchDeletionSummary, parseSummary } from './accountDeletion'
import { CONFIRM_WORD as SERVER_WORD } from '../../supabase/functions/_shared/accountDelete'

const raw = {
  entries: { service_entries: 2, trip_logs: 1, part_purchases: 0, content_comments: 3 },
  vault: { keys: 2, items: 1 },
  family: { others: 0, admin: true },
  car: { screens: 1, trips: 40, charges: 12, other: 7 },
  blocked: null,
}

beforeEach(() => {
  client.rpc.mockReset()
  client.invoke.mockReset()
  client.counts = {}
})

describe('the confirmation word', () => {
  it('is the same word the function asks for', () => {
    expect(CONFIRM_WORD).toBe(SERVER_WORD)
  })
})

describe('parseSummary and deletionLines', () => {
  it('lists the profile, each kind with something in it, the Bóveda and the car, with their counts', () => {
    const s = { ...parseSummary(raw)!, vault: { keys: 2, items: 1 } }
    expect(deletionLines(s)).toEqual([
      'Tu perfil: tu nombre, tu ciudad y tu e-mail',
      'Services: 2',
      'Viajes: 1',
      'Comentarios: 3',
      'Tu Bóveda: 2 Llaves de la Bóveda y 1 clave guardada',
      'Lo que mandó tu Vigo: 40 viajes y 12 cargas, y 7 datos más',
      'Se desconecta la pantalla del auto',
    ])
  })

  it('leaves out the car when the family stays, and says the plural right', () => {
    const s = { ...parseSummary({ ...raw, car: null, family: { others: 2, admin: false } })!, vault: { keys: 1, items: 0 } }
    const lines = deletionLines(s)
    expect(lines.some((l) => l.includes('Vigo'))).toBe(false)
    expect(lines).toContain('Tu Bóveda: 1 Llave de la Bóveda y 0 claves guardadas')
    expect(deletionLines(parseSummary({ ...raw, car: { screens: 2, trips: 1, charges: 1, other: 0 } })!)).toContain(
      'Se desconectan las 2 pantallas del auto'
    )
  })

  it('reads the refusal and rejects a malformed answer', () => {
    expect(parseSummary({ ...raw, blocked: 'admin_with_members', family: { others: 1, admin: true } })?.blocked).toBe('admin_with_members')
    expect(parseSummary(null)).toBeNull()
    expect(parseSummary({ entries: {} })).toBeNull()
    expect(parseSummary({ ...raw, entries: { trip_logs: -3 } })?.entries.trip_logs).toBe(0)
  })
})

describe('fetchDeletionSummary', () => {
  it('is not ready before migration 0130, an error otherwise', async () => {
    client.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'x' } })
    expect(await fetchDeletionSummary()).toEqual({ state: 'not_ready' })
    client.rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'x' } })
    expect(await fetchDeletionSummary()).toEqual({ state: 'error' })
    client.rpc.mockResolvedValue({ data: raw, error: null })
    client.counts = { vault_keys: { count: 2, error: null }, vault_items: { count: 5, error: null } }
    const r = await fetchDeletionSummary()
    expect(r.state === 'ready' && r.summary.vault).toEqual({ keys: 2, items: 5 })
    expect(client.rpc).toHaveBeenCalledWith('account_deletion_summary')
  })

  it('counts the Bóveda through RLS, and is an error when that count fails', async () => {
    client.rpc.mockResolvedValue({ data: raw, error: null })
    client.counts = { vault_items: { count: null, error: { message: 'x' } } }
    expect(await fetchDeletionSummary()).toEqual({ state: 'error' })
  })
})

describe('deleteMyAccount', () => {
  it('sends the word to the function and reads ok', async () => {
    client.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await deleteMyAccount()).toEqual({ ok: true })
    expect(client.invoke).toHaveBeenCalledWith('account-delete', { method: 'POST', body: { v: 1, confirm: 'BORRAR' } })
  })

  it('reads the refusal, a function not deployed yet and any other failure', async () => {
    const refusal = (status: number, body: unknown) => ({ data: null, error: { context: new Response(JSON.stringify(body), { status }) } })
    client.invoke.mockResolvedValue(refusal(409, { ok: false, error: 'admin_with_members', others: 1 }))
    expect(await deleteMyAccount()).toEqual({ ok: false, error: 'admin_with_members' })
    client.invoke.mockResolvedValue(refusal(404, {}))
    expect(await deleteMyAccount()).toEqual({ ok: false, error: 'not_ready' })
    client.invoke.mockResolvedValue(refusal(500, { ok: false, error: 'server' }))
    expect(await deleteMyAccount()).toEqual({ ok: false, error: 'failed' })
    client.invoke.mockRejectedValue(new Error('offline'))
    expect(await deleteMyAccount()).toEqual({ ok: false, error: 'failed' })
  })
})
