// @vitest-environment node
// specs/car-diagnostics.md D11: deleting a report asks the server to close its issue; a failure there changes nothing.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const db = vi.hoisted(() => ({ remove: vi.fn(), invoke: vi.fn() }))
vi.mock('./supabaseClient', () => ({
  supabase: {
    from: () => ({ delete: () => ({ eq: db.remove }) }),
    functions: { invoke: db.invoke },
  },
}))

import { deleteDiagnostic } from './carDiagnostics'

beforeEach(() => {
  db.remove.mockReset()
  db.invoke.mockReset()
})

describe('deleteDiagnostic', () => {
  it('calls diag-issues after the report is deleted', async () => {
    db.remove.mockResolvedValue({ error: null })
    db.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    expect(await deleteDiagnostic('id')).toBe(true)
    expect(db.invoke).toHaveBeenCalledWith('diag-issues', { method: 'POST' })
  })

  it('a function that fails does not fail the delete', async () => {
    db.remove.mockResolvedValue({ error: null })
    db.invoke.mockRejectedValue(new Error('not deployed'))
    expect(await deleteDiagnostic('id')).toBe(true)
  })

  it('a failed delete asks for nothing', async () => {
    db.remove.mockResolvedValue({ error: { message: 'denied' } })
    expect(await deleteDiagnostic('id')).toBe(false)
    expect(db.invoke).not.toHaveBeenCalled()
  })
})
