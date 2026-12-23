import { describe, expect, it } from 'vitest'
import { supabase } from './lib/supabaseClient'
import vitestConfig from '../vitest.config'

describe('the test environment (#257)', () => {
  it('has no Supabase client of its own: a fetcher a test forgot to mock never reaches a real project', () => {
    expect(import.meta.env.VITE_SUPABASE_URL).toBeUndefined()
    expect(supabase).toBeNull()
  })

  // The check above also passes where there is no .env.local (CI), so the setting itself is checked too.
  it('reads no .env file', () => {
    expect(vitestConfig).toMatchObject({ envDir: false })
  })
})
