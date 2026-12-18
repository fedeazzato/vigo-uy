import { describe, it, expect, vi } from 'vitest'
import {
  accountState,
  buildTodo,
  controlsState,
  draftsText,
  familyState,
  fetchPendingDraftCount,
  fetchVaultKeyCount,
  fetchMemberCount,
  screenState,
  vaultState,
} from './hubSummary'

vi.mock('./supabaseClient', () => ({ supabase: null }))

const none = { drafts: null, service: null, vaultKeys: null, placeholderName: false }

describe('buildTodo: only what the data supports', () => {
  it('is empty when nothing is known or nothing is pending', () => {
    expect(buildTodo(none)).toEqual([])
    expect(buildTodo({ drafts: 0, service: 'ok', vaultKeys: 2, placeholderName: false })).toEqual([])
  })

  it('lists drafts, a service that is due or near, the default name and the vault, in that order', () => {
    const items = buildTodo({ drafts: 3, service: 'due', vaultKeys: 0, placeholderName: true })
    expect(items.map((i) => i.id)).toEqual(['drafts', 'service', 'name', 'vault'])
    expect(items[0]).toMatchObject({ text: 'Hay 3 borradores del auto esperando tu revisión.', to: '/mi-vigo/borradores' })
    expect(items[1]).toMatchObject({ text: 'Te toca el próximo service.', to: '/mi-vigo/datos' })
    expect(items[2]).toMatchObject({ to: '/mi-vigo/cuenta' })
    expect(items[3]).toMatchObject({ to: '/mi-vigo/boveda' })
  })

  it('drops the default name and «Activá la Bóveda» while «Empezar con tu Vigo» shows (its steps 1 and 5); keeps the rest', () => {
    const items = buildTodo({ drafts: 3, service: 'due', vaultKeys: 0, placeholderName: true, setupShown: true })
    expect(items.map((i) => i.id)).toEqual(['drafts', 'service'])
    expect(buildTodo({ ...none, vaultKeys: 1, setupShown: true }).map((i) => i.id)).toEqual(['vault-one'])
  })

  it('says «se acerca» for a service that is soon, and asks for a second vault key only with exactly one', () => {
    expect(buildTodo({ ...none, service: 'soon' })[0].text).toBe('Se acerca el próximo service.')
    expect(buildTodo({ ...none, vaultKeys: 1 })[0].id).toBe('vault-one')
    expect(buildTodo({ ...none, vaultKeys: 2 })).toEqual([])
  })

  it('words one draft in the singular', () => {
    expect(draftsText(1)).toBe('Hay 1 borrador del auto esperando tu revisión.')
  })
})

describe('the one-line states', () => {
  it('Controles', () => {
    expect(controlsState({ hasCar: false, role: null, remoteOn: null })).toMatch(/Primero conectá/)
    expect(controlsState({ hasCar: true, role: 'view', remoteOn: true })).toMatch(/Solo podés mirar/)
    expect(controlsState({ hasCar: true, role: 'owner', remoteOn: true })).toBe('Comandos remotos activados')
    expect(controlsState({ hasCar: true, role: 'owner', remoteOn: false })).toBe('Comandos remotos apagados en el auto')
    expect(controlsState({ hasCar: null, role: null, remoteOn: null })).toMatch(/Ventanas/)
  })

  it('Pantalla y mejoras, Familia, Bóveda and Cuenta', () => {
    expect(screenState(false, 'Pantalla 1.4')).toBe('Sin pantalla conectada')
    expect(screenState(true, 'Pantalla 1.4')).toBe('Pantalla 1.4')
    expect(screenState(true, null)).toBe('Pantalla, mejoras y service')
    expect(familyState('owner')).toMatch(/administrás la familia/)
    expect(familyState('control')).toMatch(/controlar/)
    expect(familyState('view')).toMatch(/Solo podés ver/)
    expect(familyState(null)).toMatch(/Integrantes/)
    expect(familyState('owner', 2)).toBe('2 integrantes · vos: administrás la familia')
    expect(familyState('control', 3)).toBe('3 integrantes · vos: con control')
    expect(familyState('view', 1)).toBe('1 integrante · vos: solo ver')
    // Without a count, or without a role, the wording stays the old one.
    expect(familyState('owner', null)).toMatch(/administrás la familia/)
    expect(familyState(null, 2)).toMatch(/Integrantes/)
    expect(vaultState(0)).toBe('Sin activar')
    expect(vaultState(1)).toBe('Activada · 1 llave')
    expect(vaultState(3)).toBe('Activada · 3 llaves')
    expect(vaultState(null)).toMatch(/privacidad/)
    expect(accountState('Ana', 'Salto')).toBe('Ana · Salto')
    expect(accountState('Ana', null)).toBe('Ana')
    expect(accountState(null, null)).toMatch(/Perfil/)
  })
})

describe('the counts without a backend', () => {
  it('are unknown, never zero', async () => {
    expect(await fetchPendingDraftCount()).toBeNull()
    expect(await fetchVaultKeyCount()).toBeNull()
    expect(await fetchMemberCount()).toBeNull()
  })
})
