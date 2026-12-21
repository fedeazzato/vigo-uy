// specs/car-navigate-b2.md R6: the share target's capture (before the router) and the manifest that names the same params.
import { describe, it, expect, vi } from 'vitest'
import viteConfig from '../../vite.config.ts?raw'
import { SHARE_PARAMS, captureShare, clearShared, readShared } from './sharedPlace'

function memory(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  }
}

describe('captureShare', () => {
  it('stores the fields and moves to #/enviar, so the link leaves the address bar', () => {
    const storage = memory()
    const history = { replaceState: vi.fn() }
    const search = `?compartido_titulo=&compartido_texto=${encodeURIComponent('Plaza\nhttps://maps.app.goo.gl/AbC')}&compartido_url=`
    expect(captureShare({ search, pathname: '/vigo-uy/' }, history, storage)).toBe(true)
    expect(history.replaceState).toHaveBeenCalledWith(null, '', '/vigo-uy/#/enviar')
    expect(readShared(storage)).toEqual({ title: '', text: 'Plaza\nhttps://maps.app.goo.gl/AbC', url: '' })
    clearShared(storage)
    expect(readShared(storage)).toBeNull()
  })

  it('does nothing on an ordinary visit', () => {
    const storage = memory()
    const history = { replaceState: vi.fn() }
    expect(captureShare({ search: '?utm_source=x', pathname: '/vigo-uy/' }, history, storage)).toBe(false)
    expect(captureShare({ search: '', pathname: '/vigo-uy/' }, history, storage)).toBe(false)
    expect(history.replaceState).not.toHaveBeenCalled()
    expect(readShared(storage)).toBeNull()
  })

  it('still moves to the page when storage is blocked, and cuts long fields', () => {
    const blocked = { ...memory(), setItem: () => { throw new Error('blocked') } } as Storage
    const history = { replaceState: vi.fn() }
    expect(captureShare({ search: `?compartido_texto=${'a'.repeat(5000)}`, pathname: '/vigo-uy/' }, history, blocked)).toBe(true)
    expect(history.replaceState).toHaveBeenCalled()
    const storage = memory()
    captureShare({ search: `?compartido_texto=${'a'.repeat(5000)}`, pathname: '/vigo-uy/' }, history, storage)
    expect(readShared(storage)?.text).toHaveLength(2000)
  })

  it('reads nothing from a damaged entry', () => {
    const storage = memory()
    storage.setItem('vigo-shared-place', '{nope')
    expect(readShared(storage)).toBeNull()
  })
})

describe('the manifest share_target', () => {
  it('is GET to the base with the same param names', () => {
    const block = /share_target:\s*\{([\s\S]*?)\n\s{8}\},/.exec(viteConfig)?.[1] ?? ''
    expect(block).toMatch(/action:\s*'\.\/'/)
    expect(block).toMatch(/method:\s*'GET'/)
    for (const [field, name] of Object.entries(SHARE_PARAMS)) expect(block).toContain(`${field}: '${name}'`)
  })
})
