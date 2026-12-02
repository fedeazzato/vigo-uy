import { describe, it, expect } from 'vitest'
import { errorCode } from './errorCode'

describe('errorCode', () => {
  it('prefers the error code, then the name, else "desconocido"', () => {
    expect(errorCode(Object.assign(new Error('x'), { code: 'passkey_disabled' }))).toBe('passkey_disabled')
    expect(errorCode(Object.assign(new Error('x'), { name: 'NotAllowedError' }))).toBe('NotAllowedError')
    expect(errorCode(new Error('x'))).toBe('desconocido')
  })
})
