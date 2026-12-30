// specs/jokes-list.md R2: the car app takes the file whole or not at all, so one bad entry stops every update
import { describe, expect, it } from 'vitest'
import raw from '../../public/data/jokes.json?raw'

type Joke = { id: number; setup: string; punchline: string }
const list = JSON.parse(raw) as { format: number; updated: string; jokes: Joke[] }
const PLAIN = /^[\p{L}\p{Nd} .,;:¿?¡!«»—-]+$/u

describe('public/data/jokes.json', () => {
  it('has the format, the day and a sane size', () => {
    expect(list.format).toBe(1)
    expect(list.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(new Date(`${list.updated}T00:00:00Z`).toISOString().slice(0, 10)).toBe(list.updated)
    expect(list.jokes.length).toBeGreaterThanOrEqual(20)
    expect(list.jokes.length).toBeLessThanOrEqual(1000)
    expect(new TextEncoder().encode(raw).length).toBeLessThan(64 * 1024)
  })

  it('every joke can be shown and read aloud', () => {
    for (const j of list.jokes) {
      const name = `joke ${j.id}`
      expect(Object.keys(j).sort(), name).toEqual(['id', 'punchline', 'setup'])
      expect(Number.isInteger(j.id) && j.id >= 1 && j.id <= 99999, name).toBe(true)
      for (const text of [j.setup, j.punchline]) {
        expect(text, name).toMatch(PLAIN)
        expect(text.trim(), name).toBe(text)
        expect(text.length, name).toBeLessThanOrEqual(300)
      }
      expect(`${j.setup} ${j.punchline}`.split(/\s+/).length, name).toBeLessThanOrEqual(45)
    }
  })

  it('no id and no joke is there twice', () => {
    expect(new Set(list.jokes.map((j) => j.id)).size).toBe(list.jokes.length)
    expect(new Set(list.jokes.map((j) => j.punchline.toLowerCase())).size).toBe(list.jokes.length)
  })
})
