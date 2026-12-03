import { describe, it, expect, afterEach } from 'vitest'
import { withLoginPasskeyName, loginPasskeyLabels } from './loginPasskeyName'

type CreateFn = (options?: CredentialCreationOptions) => Promise<Credential | null>

const savedDescriptor = Object.getOwnPropertyDescriptor(navigator, 'credentials')

function install(create: CreateFn | undefined) {
  Object.defineProperty(navigator, 'credentials', {
    value: create ? { create } : undefined,
    configurable: true,
  })
}

function currentCreate(): CreateFn {
  return (navigator.credentials as unknown as { create: CreateFn }).create
}

afterEach(() => {
  if (savedDescriptor) Object.defineProperty(navigator, 'credentials', savedDescriptor)
  else Reflect.deleteProperty(navigator, 'credentials')
})

describe('loginPasskeyLabels', () => {
  it('prefixes the account name with Login and keeps the e-mail', () => {
    expect(loginPasskeyLabels('ana@x.uy')).toEqual({
      name: 'Login · ana@x.uy',
      displayName: 'Entrar sin código WikiVigo (ana@x.uy)',
    })
  })
  it('falls back to the site name when the server sent none', () => {
    expect(loginPasskeyLabels('  ').name).toBe('Login · WikiVigo')
  })
})

describe('withLoginPasskeyName', () => {
  it('relabels only the user of the passkey being created and passes the rest through', async () => {
    const seen: CredentialCreationOptions[] = []
    const create: CreateFn = (options) => {
      if (options) seen.push(options)
      return Promise.resolve(null)
    }
    install(create)
    const challenge = new Uint8Array([1, 2, 3])
    await withLoginPasskeyName(async () => {
      await currentCreate()({
        publicKey: {
          rp: { id: 'x', name: 'WikiVigo' },
          user: { id: new Uint8Array([9]), name: 'ana@x.uy', displayName: 'Ana' },
          challenge,
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        },
      })
    })
    const sent = seen[0].publicKey
    expect(sent?.user.name).toBe('Login · ana@x.uy')
    expect(sent?.user.displayName).toBe('Entrar sin código WikiVigo (ana@x.uy)')
    expect(Array.from(sent?.user.id as Uint8Array)).toEqual([9])
    expect(sent?.challenge).toBe(challenge)
    expect(sent?.rp).toEqual({ id: 'x', name: 'WikiVigo' })
  })

  it('puts the browser function back after success and after an error', async () => {
    const create: CreateFn = () => Promise.resolve(null)
    install(create)
    await withLoginPasskeyName(() => Promise.resolve('ok'))
    expect(currentCreate()).toBe(create)
    await expect(withLoginPasskeyName(() => Promise.reject(new Error('boom')))).rejects.toThrow('boom')
    expect(currentCreate()).toBe(create)
  })

  it('leaves a create call without a publicKey untouched', async () => {
    const calls: Array<CredentialCreationOptions | undefined> = []
    install((options) => {
      calls.push(options)
      return Promise.resolve(null)
    })
    await withLoginPasskeyName(async () => {
      await currentCreate()({})
    })
    expect(calls).toEqual([{}])
  })

  it('just runs when the browser has no credentials API', async () => {
    install(undefined)
    await expect(withLoginPasskeyName(() => Promise.resolve(42))).resolves.toBe(42)
  })

  it('does not alter a call made after it finished', async () => {
    const calls: Array<CredentialCreationOptions | undefined> = []
    install((options) => {
      calls.push(options)
      return Promise.resolve(null)
    })
    await withLoginPasskeyName(() => Promise.resolve())
    const after: CredentialCreationOptions = {
      publicKey: {
        rp: { name: 'WikiVigo' },
        user: { id: new Uint8Array([1]), name: 'ana@x.uy', displayName: 'Ana' },
        challenge: new Uint8Array([1]),
        pubKeyCredParams: [],
      },
    }
    await currentCreate()(after)
    expect(calls[0]?.publicKey?.user.name).toBe('ana@x.uy')
  })
})
