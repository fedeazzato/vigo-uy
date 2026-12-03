import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, waitFor } from '@testing-library/react'

type Options = Record<string, (...args: unknown[]) => unknown>

async function loadWidget() {
  vi.resetModules()
  vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'test-key')
  return (await import('./TurnstileWidget')).TurnstileWidget
}

describe('TurnstileWidget callbacks (#87 follow-up)', () => {
  let options: Options
  beforeEach(() => {
    options = {}
    window.turnstile = {
      render: vi.fn((_el: HTMLElement, o: Record<string, unknown>) => {
        options = o as Options
        return 'w1'
      }),
      reset: vi.fn(),
    }
  })
  afterEach(() => {
    delete window.turnstile
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('a token goes to onToken; expiry sends null and is not an error', async () => {
    const Widget = await loadWidget()
    const onToken = vi.fn()
    const onError = vi.fn()
    render(<Widget onToken={onToken} onError={onError} />)
    await waitFor(() => expect(window.turnstile!.render).toHaveBeenCalled())

    options.callback('tok-1')
    expect(onToken).toHaveBeenLastCalledWith('tok-1')
    options['expired-callback']()
    expect(onToken).toHaveBeenLastCalledWith(null)
    expect(onError).not.toHaveBeenCalled()
  })

  it.each(['error-callback', 'timeout-callback', 'unsupported-callback'])(
    '%s calls onError and does not touch onToken',
    async (name) => {
      const Widget = await loadWidget()
      const onToken = vi.fn()
      const onError = vi.fn()
      render(<Widget onToken={onToken} onError={onError} />)
      await waitFor(() => expect(window.turnstile!.render).toHaveBeenCalled())

      options[name]()
      expect(onError).toHaveBeenCalledTimes(1)
      expect(onToken).not.toHaveBeenCalled()
    }
  )

  it('works without onError', async () => {
    const Widget = await loadWidget()
    render(<Widget onToken={vi.fn()} />)
    await waitFor(() => expect(window.turnstile!.render).toHaveBeenCalled())
    expect(() => options['error-callback']()).not.toThrow()
  })

  it('the script failing to load calls onError, and a later mount tries the script again', async () => {
    delete window.turnstile
    const Widget = await loadWidget()
    const scripts: HTMLScriptElement[] = []
    vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
      scripts.push(node as HTMLScriptElement)
      return node
    })
    const onError = vi.fn()
    render(<Widget onToken={vi.fn()} onError={onError} />)
    expect(scripts).toHaveLength(1)
    scripts[0].onerror!(new Event('error'))
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1))

    render(<Widget onToken={vi.fn()} onError={onError} />)
    expect(scripts).toHaveLength(2)
  })
})
