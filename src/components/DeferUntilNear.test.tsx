// Issue #48: the cards far below the fold mount (and fetch) only when the page gets near them.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import DeferUntilNear from './DeferUntilNear'

type Callback = (entries: { isIntersecting: boolean }[]) => void

function stubObserver() {
  const instances: { cb: Callback; options: IntersectionObserverInit | undefined; observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = []
  class FakeObserver {
    observe = vi.fn()
    disconnect = vi.fn()
    constructor(cb: Callback, options?: IntersectionObserverInit) {
      instances.push({ cb, options, observe: this.observe, disconnect: this.disconnect })
    }
  }
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  return instances
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('DeferUntilNear', () => {
  it('without IntersectionObserver the children mount at once', () => {
    render(
      <DeferUntilNear>
        <p>card</p>
      </DeferUntilNear>
    )
    expect(screen.getByText('card')).toBeTruthy()
  })

  it('holds the place, and mounts the children when the place gets near the viewport', () => {
    vi.useFakeTimers()
    const observers = stubObserver()
    const { container } = render(
      <DeferUntilNear margin={250} placeholder={200} settleMs={0}>
        <p>card</p>
      </DeferUntilNear>
    )
    expect(screen.queryByText('card')).toBeNull()
    const holder = container.firstElementChild as HTMLElement
    expect(holder.style.minHeight).toBe('200px')
    expect(holder.getAttribute('aria-hidden')).toBe('true')
    act(() => {
      vi.advanceTimersByTime(0)
    })
    expect(observers).toHaveLength(1)
    expect(observers[0].options?.rootMargin).toBe('250px 0px')
    expect(observers[0].observe).toHaveBeenCalledWith(holder)

    act(() => observers[0].cb([{ isIntersecting: false }]))
    expect(screen.queryByText('card')).toBeNull()
    act(() => observers[0].cb([{ isIntersecting: true }]))
    expect(screen.getByText('card')).toBeTruthy()
    expect(observers[0].disconnect).toHaveBeenCalled()
  })

  it('judges «near» only after the page had time to lay itself out', () => {
    vi.useFakeTimers()
    const observers = stubObserver()
    render(
      <DeferUntilNear settleMs={1200}>
        <p>card</p>
      </DeferUntilNear>
    )
    act(() => {
      vi.advanceTimersByTime(1199)
    })
    expect(observers).toHaveLength(0)
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(observers).toHaveLength(1)
  })

  it('does not observe after unmounting', () => {
    vi.useFakeTimers()
    const observers = stubObserver()
    const { unmount } = render(
      <DeferUntilNear settleMs={0}>
        <p>card</p>
      </DeferUntilNear>
    )
    act(() => {
      vi.advanceTimersByTime(0)
    })
    unmount()
    expect(observers[0].disconnect).toHaveBeenCalled()
  })

  it('unmounting before the page settled observes nothing', () => {
    vi.useFakeTimers()
    const observers = stubObserver()
    const { unmount } = render(
      <DeferUntilNear settleMs={1200}>
        <p>card</p>
      </DeferUntilNear>
    )
    unmount()
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(observers).toHaveLength(0)
  })
})
