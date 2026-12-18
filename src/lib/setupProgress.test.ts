import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  buildSetup,
  dayInWords,
  expiredText,
  fetchSetupServer,
  forgetSetupDone,
  isSetupRemembered,
  momentInWords,
  parseSetupServer,
  rememberSetupDone,
  SETUP_DONE_KEY,
  VIEW_ONLY_TEXT,
  type SetupInput,
  type SetupServer,
} from './setupProgress'
import type { CarRole } from './carRole'

// The client the fetchers use: rpc answers are set per test.
interface RpcMock {
  answers: Record<string, { data: unknown; error: unknown }>
  calls: string[]
}
const rpc = vi.hoisted((): RpcMock => ({ answers: {}, calls: [] }))
vi.mock('./supabaseClient', () => ({
  supabase: {
    rpc: (fn: string) => {
      rpc.calls.push(fn)
      return Promise.resolve(rpc.answers[fn] ?? { data: null, error: { message: 'x' } })
    },
  },
}))

const TZ = 'America/Montevideo'
const NOW = Date.parse('2026-12-17T12:00:00Z')
const LATER = '2026-12-18T17:30:00Z' // Friday 18, 14:30 in Montevideo
const EARLIER = '2026-12-16T17:30:00Z'

const server = (over: Partial<SetupServer> = {}): SetupServer => ({ installer: { allowed: true, cars: 0 }, consent: null, ...over })
const active = { revoked_at: null }
const revoked = { revoked_at: '2026-12-01T00:00:00Z' }

function input(over: Partial<SetupInput> = {}): SetupInput {
  return { displayName: 'Ana', server: server(), devices: [], keys: 0, role: 'owner', now: NOW, timeZone: TZ, ...over }
}
const done = (over: Partial<SetupInput> = {}) => Object.fromEntries(buildSetup(input(over)).steps.map((s) => [s.id, s.done]))

describe('buildSetup: each step from its own data', () => {
  it('a new account: nothing done but the name, the installer is next', () => {
    const v = buildSetup(input({ displayName: 'Miembro 1234' }))
    expect(v.doneCount).toBe(0)
    expect(v.steps.map((s) => s.done)).toEqual([false, false, false, false, false])
    expect(v.steps.find((s) => s.next)?.id).toBe('account')
    expect(v.complete).toBe(false)
  })

  it('every combination of the five sources ticks exactly its steps', () => {
    for (const name of ['Miembro 0001', 'Ana']) {
      for (const cars of [0, 2]) {
        for (const devices of [[], [revoked], [active]] as { revoked_at: string | null }[][]) {
          for (const used of [null, false, true]) {
            for (const keys of [0, 1]) {
              const consent = used === null ? null : { expiresAt: LATER, used }
              const d = done({ displayName: name, server: server({ installer: { allowed: true, cars }, consent }), devices, keys })
              const installed = devices.length > 0 || used === true
              expect(d).toEqual({
                account: name === 'Ana',
                installer: cars > 0 || installed,
                install: installed,
                connect: devices.includes(active),
                key: keys > 0,
              })
            }
          }
        }
      }
    }
  })

  it('all five done: complete, no next step', () => {
    const v = buildSetup(input({ server: server({ installer: { allowed: true, cars: 1 } }), devices: [active], keys: 2 }))
    expect(v.complete).toBe(true)
    expect(v.doneCount).toBe(5)
    expect(v.steps.some((s) => s.next || s.to)).toBe(false)
  })

  it('an empty name is not a name', () => {
    expect(done({ displayName: '  ' }).account).toBe(false)
    expect(done({ displayName: null }).account).toBe(false)
  })
})

describe('buildSetup: links and the next step', () => {
  it('links each open step where it is done; the next is the first one the caller can do', () => {
    const v = buildSetup(input())
    const to = Object.fromEntries(v.steps.map((s) => [s.id, s.to]))
    expect(to).toEqual({
      account: null,
      installer: '/mi-vigo/activar-instalador',
      install: '/mi-vigo/preparar',
      connect: '/mi-vigo/vincular',
      key: null, // before a screen: «Después de conectar la pantalla»
    })
    expect(v.steps.find((s) => s.next)?.id).toBe('installer')
    expect(v.steps[4].detail).toBe('Después de conectar la pantalla')
  })

  it('an account not on the allow list: «Preparar mi Vigo» and the guide', () => {
    const s = buildSetup(input({ server: server({ installer: { allowed: false, cars: 0 } }) })).steps[1]
    expect(s.title).toBe('Preparar mi Vigo')
    expect(s.to).toBe('/mi-vigo/preparar')
  })

  it('a screen that connected ticks «installed» and «installer» even without a code (installed by cable)', () => {
    const v = buildSetup(input({ server: server({ installer: { allowed: false, cars: 0 } }), devices: [active] }))
    expect(v.steps[1]).toMatchObject({ done: true, detail: 'Tu auto ya tiene las mejoras', title: 'Preparar mi Vigo' })
    expect(v.steps[2].done).toBe(true)
    expect(v.steps.find((s) => s.next)?.id).toBe('key')
    expect(v.steps[4].to).toBe('/mi-vigo/boveda')
  })

  it('says how many cars got a code', () => {
    expect(buildSetup(input({ server: server({ installer: { allowed: true, cars: 1 } }) })).steps[1].detail).toBe('Código pedido para 1 auto')
    expect(buildSetup(input({ server: server({ installer: { allowed: true, cars: 3 } }) })).steps[1].detail).toBe('Código pedido para 3 autos')
  })

  it('a view-only member: steps 2-4 are not actionable and say who does them', () => {
    for (const role of ['view'] as CarRole[]) {
      const v = buildSetup(input({ role, displayName: 'Miembro 0001' }))
      for (const s of v.steps.slice(1, 4)) {
        expect(s.detail).toBe(VIEW_ONLY_TEXT)
        expect(s.to).toBeNull()
      }
      expect(v.steps.find((s) => s.next)?.id).toBe('account')
    }
  })

  it('a member with control (or an unknown role) can do them', () => {
    for (const role of ['control', null] as (CarRole | null)[]) {
      expect(buildSetup(input({ role })).steps[1].to).toBe('/mi-vigo/activar-instalador')
    }
  })
})

describe('buildSetup: waiting and expired', () => {
  const consent = (expiresAt: string, used = false) => server({ installer: { allowed: true, cars: 1 }, consent: { expiresAt, used } })

  it('waiting: the consent is open and no screen yet; the step says until when; the install step stays the next one while open', () => {
    const v = buildSetup(input({ server: consent(LATER) }))
    expect(v.waitingUntil).toBe('viernes 18 a las 14:30')
    expect(v.expiredOn).toBeNull()
    const s = v.steps[3]
    expect(s.detail).toMatch(/^Esperando al auto, hasta el viernes 18 a las 14:30\. Prendé el auto con internet/)
    expect(s.to).toBeNull()
    expect(s.next).toBe(false) // step 3 (install) is still open and comes first
    const after = buildSetup(input({ server: consent(LATER), devices: [] }))
    expect(after.steps.find((x) => x.next)?.id).toBe('install')
  })

  it('expired: the window ended without a screen; the code path opens', () => {
    const v = buildSetup(input({ server: consent(EARLIER) }))
    expect(v.waitingUntil).toBeNull()
    expect(v.expiredOn).toBe('miércoles 16')
    expect(v.steps[3].to).toBe('/mi-vigo/vincular')
    expect(expiredText(v.expiredOn!)).toBe(
      'El permiso que diste al activar el instalador venció el miércoles 16. Conectala con el código que muestra el auto.'
    )
  })

  it('neither once the screen is connected, nor once the consent was used', () => {
    for (const v of [buildSetup(input({ server: consent(LATER), devices: [active] })), buildSetup(input({ server: consent(EARLIER, true) }))]) {
      expect(v.waitingUntil).toBeNull()
      expect(v.expiredOn).toBeNull()
    }
  })

  it('a view-only member is not told to wait', () => {
    const v = buildSetup(input({ server: consent(LATER), role: 'view' }))
    expect(v.steps[3].detail).toBe(VIEW_ONLY_TEXT)
    expect(v.steps.some((s) => s.id === 'connect' && s.next)).toBe(false)
  })
})

describe('dates in words', () => {
  it('says the weekday, the day and the 24-hour time in the given zone', () => {
    expect(dayInWords(LATER, TZ)).toBe('viernes 18')
    expect(momentInWords(LATER, TZ)).toBe('viernes 18 a las 14:30')
    expect(momentInWords('2026-12-18T11:05:00Z', TZ)).toBe('viernes 18 a las 08:05')
  })
})

describe('parseSetupServer', () => {
  it('reads the answer of my_setup_progress', () => {
    expect(parseSetupServer({ installer: { allowed: true, cars: 2 }, consent: null })).toEqual({
      installer: { allowed: true, cars: 2 },
      consent: null,
    })
    expect(parseSetupServer({ installer: { allowed: false, cars: 0 }, consent: { expires_at: LATER, used: false } })).toEqual({
      installer: { allowed: false, cars: 0 },
      consent: { expiresAt: LATER, used: false },
    })
  })

  it('refuses anything else (the card then shows its error, not a guess)', () => {
    for (const bad of [null, 1, [], {}, { installer: { allowed: 'yes', cars: 0 } }, { installer: { allowed: true, cars: -1 } },
      { installer: { allowed: true, cars: 1.5 } }, { installer: { allowed: true, cars: 0 }, consent: { expires_at: 'mañana', used: false } },
      { installer: { allowed: true, cars: 0 }, consent: { expires_at: LATER } }]) {
      expect(parseSetupServer(bad)).toBeNull()
    }
  })
})

describe('fetchSetupServer', () => {
  beforeEach(() => {
    rpc.answers = {}
    rpc.calls = []
  })

  it('one request when 0140 is applied', async () => {
    rpc.answers.my_setup_progress = { data: { installer: { allowed: true, cars: 1 }, consent: null }, error: null }
    expect(await fetchSetupServer()).toEqual({ installer: { allowed: true, cars: 1 }, consent: null })
    expect(rpc.calls).toEqual(['my_setup_progress'])
  })

  it('before 0140 (PGRST202): the installer status from my_installer_activation, no consent', async () => {
    rpc.answers.my_setup_progress = { data: null, error: { code: 'PGRST202', message: 'not found' } }
    rpc.answers.my_installer_activation = {
      data: { allowed: true, revoked: false, max_cars: 3, cars_used: 2, validity_days: 14 },
      error: null,
    }
    expect(await fetchSetupServer()).toEqual({ installer: { allowed: true, cars: 2 }, consent: null })
    rpc.answers.my_installer_activation = { data: { allowed: true, revoked: true, max_cars: 3, cars_used: 1, validity_days: 14 }, error: null }
    expect(await fetchSetupServer()).toEqual({ installer: { allowed: false, cars: 1 }, consent: null })
    rpc.answers.my_installer_activation = { data: { allowed: false }, error: null }
    expect(await fetchSetupServer()).toEqual({ installer: { allowed: false, cars: 0 }, consent: null })
  })

  it('any other failure is null', async () => {
    rpc.answers.my_setup_progress = { data: null, error: { code: '500', message: 'boom' } }
    expect(await fetchSetupServer()).toBeNull()
    expect(rpc.calls).toEqual(['my_setup_progress'])
    rpc.answers.my_setup_progress = { data: null, error: { code: 'PGRST202', message: 'not found' } }
    expect(await fetchSetupServer()).toBeNull() // and the fallback failed too
  })
})

describe('the «done» memory of the hub', () => {
  beforeEach(() => localStorage.clear())

  it('remembers per account and forgets', () => {
    expect(isSetupRemembered('u1')).toBe(false)
    rememberSetupDone('u1')
    rememberSetupDone('u1')
    rememberSetupDone('u2')
    expect(JSON.parse(localStorage.getItem(SETUP_DONE_KEY)!)).toEqual(['u1', 'u2'])
    expect(isSetupRemembered('u2')).toBe(true)
    forgetSetupDone('u1')
    expect(isSetupRemembered('u1')).toBe(false)
    forgetSetupDone('u2')
    expect(localStorage.getItem(SETUP_DONE_KEY)).toBeNull()
  })

  it('a damaged value is «not remembered»', () => {
    localStorage.setItem(SETUP_DONE_KEY, '{nope')
    expect(isSetupRemembered('u1')).toBe(false)
    localStorage.setItem(SETUP_DONE_KEY, '{"u1":true}')
    expect(isSetupRemembered('u1')).toBe(false)
  })
})
