import { describe, expect, it } from 'vitest'
import { contactProblem } from './contact'

const CONFIG = import.meta.glob<string>('../../vite.config.ts', { query: '?raw', import: 'default', eager: true })

describe('contactProblem', () => {
  it('refuses no address, something else and a sample', () => {
    for (const bad of ['', ' ', 'wikivigo', 'a@b', 'a b@c.org', 'Ana <a@c.org>', 'a@c.org?subject=x', 'contacto@example.org']) {
      expect([bad, contactProblem(bad)]).toEqual([bad, expect.any(String)])
    }
  })

  it('accepts an address', () => {
    expect(contactProblem('contacto@wikivigo.test')).toBeNull()
  })

  it('the build asks it', () => {
    const config = Object.values(CONFIG)[0]
    expect(config).toMatch(/contactProblem\(CONTACT_EMAIL\)/)
    expect(config).toMatch(/apply: 'build'/)
  })
})
