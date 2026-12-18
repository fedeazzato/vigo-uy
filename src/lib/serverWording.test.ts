// The server's own sentences (`raise exception` in the migrations) are shown to the person as they are, except what errors.ts rewords.
// «vehículo» is not a word the site shows (site UX audit SW-11): every migration sentence that says it must come out of
// toFriendlyError without it. Reading the migrations makes a NEW sentence with the old word fail here.
import { describe, it, expect } from 'vitest'
import { toFriendlyError } from './errors'

const MIGRATIONS = import.meta.glob<string>('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
})

// raise exception '...' (a quote inside is written '')
const RAISE = /raise exception\s+'((?:[^']|'')*)'/g

function vehicleSentences(): string[] {
  const found = new Set<string>()
  for (const sql of Object.values(MIGRATIONS)) {
    for (const m of sql.matchAll(RAISE)) {
      const text = m[1].replace(/''/g, "'")
      if (/vehículo/i.test(text)) found.add(text)
    }
  }
  return [...found]
}

describe('server sentences that said «vehículo» (SW-11)', () => {
  it('reads the migrations and finds them', () => {
    expect(Object.keys(MIGRATIONS).length).toBeGreaterThan(50)
    expect(vehicleSentences().length).toBeGreaterThan(5)
  })

  it('shows none of them with the old word', () => {
    const offenders = vehicleSentences()
      // «%» is a number filled in by the server (the device cap): it has its own rule, tested below
      .map((text) => text.replace(/%/g, '3'))
      .map((text) => ({ text, shown: toFriendlyError({ code: 'P0001', message: text }) }))
      .filter(({ shown }) => /vehículo/i.test(shown))
    expect(offenders).toEqual([])
  })

  it('says «la familia» for the group and «Vigo» for the car', () => {
    const shown = (message: string) => toFriendlyError({ code: 'P0001', message })
    expect(shown('Solo quien creó el vehículo puede quitar integrantes.')).toBe(
      'Solo quien administra la familia puede quitar integrantes.'
    )
    expect(shown('Quien creó el vehículo siempre tiene control.')).toBe('Quien administra la familia siempre tiene control.')
    expect(shown('Ese usuario no es integrante de tu vehículo.')).toBe('Ese usuario no es integrante de tu familia.')
    expect(shown('Tu permiso en este vehículo es solo ver. Pedile a quien creó el vehículo que te dé control.')).toBe(
      'Tu permiso en esta familia es solo ver. Pedile a quien administra la familia que te dé control.'
    )
    expect(shown('Para salir del vehículo usá "Volver a mi propio vehículo".')).toBe(
      'Para salir de la familia usá "Volver a mi propio Vigo".'
    )
    expect(shown('Primero creá tu vehículo o unite a uno en Mi Vigo.')).toBe(
      'Primero creá tu Vigo o unite a una familia en Mi Vigo.'
    )
  })
})
