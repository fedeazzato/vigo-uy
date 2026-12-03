import { describe, it, expect } from 'vitest'
import { errorCode, isAlreadyRegistered } from './errorCode'

describe('errorCode', () => {
  it('prefers the error code, then the name, else "desconocido"', () => {
    expect(errorCode(Object.assign(new Error('x'), { code: 'passkey_disabled' }))).toBe('passkey_disabled')
    expect(errorCode(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toBe('NotAllowedError')
    expect(errorCode(new Error('x'))).toBe('desconocido')
  })
})

describe('isAlreadyRegistered', () => {
  it('recognizes the browser refusing a second passkey', () => {
    expect(isAlreadyRegistered(Object.assign(new Error('x'), { code: 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' }))).toBe(true)
    expect(isAlreadyRegistered(Object.assign(new Error('x'), { name: 'InvalidStateError' }))).toBe(true)
    expect(isAlreadyRegistered(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toBe(false)
  })
})
