import { useCallback, useEffect, useState, type FormEvent } from 'react'

// Field-level form errors (site UX audit SF-12, SW-10): the entry forms keep their one `FormError` banner (role="alert", it is read
// out) and now also mark the field that failed: `aria-invalid`, `aria-describedby` to a message next to it (`FieldMessage` in UI.tsx)
// and focus on the first invalid field. One field is marked at a time: the validators stop at the first problem, as they always did.

/** The field that failed (its element id) and what is wrong with it. */
export interface FieldInvalid {
  id: string
  message: string
}

/** Id of the message element that `aria-describedby` of the field points at. */
export function fieldErrorId(id: string): string {
  return `${id}-error`
}

/**
 * Moves focus to the field with this id. A group of buttons (the `Segmented` radiogroup) is not focusable itself: its current
 * (or first) button takes the focus. Returns whether something was focused.
 */
export function focusField(id: string): boolean {
  const el = document.getElementById(id)
  if (!el) return false
  const target =
    el.getAttribute('role') === 'radiogroup'
      ? (el.querySelector<HTMLElement>('[tabindex="0"]') ?? el.querySelector<HTMLElement>('button'))
      : el
  if (!target) return false
  // preventScroll + our own centering: the plain focus() scroll leaves the field under the site's fixed header on a phone
  target.focus({ preventScroll: true })
  target.scrollIntoView({ behavior: 'smooth', block: 'center' })
  return true
}

/**
 * Field errors for a form that already keeps its banner message in `setError` (`useEntrySubmit`).
 *
 * - `fail(id, message)`: shows the banner message, marks the field and, once the form has rendered (the field may belong to a step
 *   or a section that opens with the failure), focuses it.
 * - `clear()`: call at the start of a submit.
 * - `attrs(id)`: spread on the control (`aria-invalid`, `aria-describedby`); nothing while the field is fine.
 * - `onFormChange`: for the `<form onChange>`: editing the invalid field clears its mark.
 */
export function useFieldErrors(setError: (message: string | null) => void) {
  const [invalid, setInvalid] = useState<FieldInvalid | null>(null)

  // After the render, so a field that appears together with the failure exists by then. A new object each time: failing the same
  // field twice focuses it twice.
  useEffect(() => {
    if (invalid) focusField(invalid.id)
  }, [invalid])

  const fail = useCallback(
    (id: string, message: string) => {
      setInvalid({ id, message })
      setError(message)
    },
    [setError]
  )
  const clear = useCallback(() => setInvalid(null), [])

  function attrs(id: string): { 'aria-invalid'?: true; 'aria-describedby'?: string } {
    return invalid?.id === id ? { 'aria-invalid': true, 'aria-describedby': fieldErrorId(id) } : {}
  }

  function onFormChange(e: FormEvent<HTMLFormElement>) {
    if (invalid && (e.target as HTMLElement).id === invalid.id) setInvalid(null)
  }

  return { invalid, fail, clear, attrs, onFormChange }
}

/** What `useFieldErrors` returns, for a child component that renders fields of the form. */
export type FieldErrors = ReturnType<typeof useFieldErrors>
