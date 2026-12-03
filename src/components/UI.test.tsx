import { useState } from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import {
  Skeleton,
  Segmented,
  Switch,
  Badge,
  CardTitle,
  SectionDivider,
  SectionGroup,
  HeadingLevel,
  SourceChip,
  FactRow,
  FactList,
  AreaRow,
  PageTabs,
  PageHeader,
} from './UI'

describe('Switch', () => {
  it('is a native checkbox exposed as a switch, named by its label', () => {
    render(
      <Switch checked={false} onChange={() => {}}>
        Compartir con la comunidad
      </Switch>
    )
    const sw = screen.getByRole<HTMLInputElement>('switch', { name: 'Compartir con la comunidad' })
    expect(sw.type).toBe('checkbox') // Space toggles it natively
    expect(sw.checked).toBe(false)
  })

  it('reports the checked state and toggles through onChange', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <Switch checked={false} onChange={onChange}>
        Granizo
      </Switch>
    )
    fireEvent.click(screen.getByRole('switch'))
    expect(onChange).toHaveBeenCalledWith(true)

    rerender(
      <Switch checked onChange={onChange}>
        Granizo
      </Switch>
    )
    expect(screen.getByRole('switch', { checked: true })).toBeTruthy()
    fireEvent.click(screen.getByText('Granizo')) // the whole row is the target
    expect(onChange).toHaveBeenLastCalledWith(false)
  })

  it('does not change when disabled', () => {
    const onChange = vi.fn()
    render(
      <Switch checked={false} onChange={onChange} disabled hint="Solo con sesión iniciada">
        Compartir
      </Switch>
    )
    const sw = screen.getByRole<HTMLInputElement>('switch')
    expect(sw.disabled).toBe(true)
    fireEvent.click(sw)
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText('Solo con sesión iniciada')).toBeTruthy()
  })
})

const MODELS = [
  { value: 'E2', label: 'E2' },
  { value: 'E2+', label: 'E2+' },
  { value: 'E3', label: 'E3' },
] as const
type ModelValue = (typeof MODELS)[number]['value']

function Harness({ initial = null }: { initial?: ModelValue | null }) {
  const [value, setValue] = useState<ModelValue | null>(initial)
  return <Segmented label="Modelo" options={MODELS} value={value} onChange={setValue} />
}

describe('Segmented', () => {
  it('is a labeled radio group with the checked option marked', () => {
    render(<Harness initial="E2+" />)
    expect(screen.getByRole('radiogroup', { name: 'Modelo' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'E2+' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'E2' }).getAttribute('aria-checked')).toBe('false')
  })

  it('has a single tab stop: the checked option, or the first one when none is', () => {
    const { unmount } = render(<Harness initial="E2+" />)
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([-1, 0, -1])
    unmount()

    render(<Harness />)
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([0, -1, -1])
  })

  it('selects on click', () => {
    const onChange = vi.fn()
    render(<Segmented label="Vista" options={MODELS} value="E2" onChange={onChange} />)
    fireEvent.click(screen.getByRole('radio', { name: 'E3' }))
    expect(onChange).toHaveBeenCalledWith('E3')
  })

  it('moves and selects with the arrow keys, wrapping, plus Home/End', () => {
    render(<Harness initial="E2" />)
    const radio = (name: string) => screen.getByRole('radio', { name })

    fireEvent.keyDown(radio('E2'), { key: 'ArrowRight' })
    expect(radio('E2+').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(radio('E2+'))

    fireEvent.keyDown(radio('E2+'), { key: 'ArrowDown' })
    fireEvent.keyDown(radio('E3'), { key: 'ArrowRight' })
    expect(radio('E2').getAttribute('aria-checked')).toBe('true') // wrapped

    fireEvent.keyDown(radio('E2'), { key: 'ArrowLeft' })
    expect(radio('E3').getAttribute('aria-checked')).toBe('true') // wrapped back

    fireEvent.keyDown(radio('E3'), { key: 'Home' })
    expect(radio('E2').getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(radio('E2'), { key: 'End' })
    expect(radio('E3').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(radio('E3'))
  })

  it('ignores other keys', () => {
    const onChange = vi.fn()
    render(<Segmented label="Vista" options={MODELS} value="E2" onChange={onChange} />)
    fireEvent.keyDown(screen.getByRole('radio', { name: 'E2' }), { key: 'a' })
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('Badge', () => {
  it('keeps curated and community badges on different styles', () => {
    render(
      <>
        <Badge color="blue">Oficial</Badge>
        <Badge color="community">Comunidad</Badge>
      </>
    )
    expect(screen.getByText('Oficial').className).not.toBe(screen.getByText('Comunidad').className)
  })
})

describe('headings (UX audit F-12)', () => {
  it('a card title is an h2 by default and an h3 under a section header', () => {
    render(
      <>
        <CardTitle icon="📍">Solo</CardTitle>
        <HeadingLevel level={3}>
          <CardTitle>Dentro</CardTitle>
        </HeadingLevel>
      </>
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Solo' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: 'Dentro' })).toBeTruthy()
  })

  it('a section header is an h2', () => {
    render(<SectionDivider label="Tu cuenta" />)
    expect(screen.getByRole('heading', { level: 2, name: 'Tu cuenta' })).toBeTruthy()
  })
})

describe('SectionGroup', () => {
  function Late({ show }: { show: boolean }) {
    return show ? <p>contenido</p> : null
  }

  it('keeps the header and the hint out while nothing is under it, and shows them when something arrives', async () => {
    const { rerender } = render(
      <SectionGroup label="Datos" hint="Una frase.">
        <Late show={false} />
      </SectionGroup>
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByText('Una frase.')).toBeNull()
    rerender(
      <SectionGroup label="Datos" hint="Una frase.">
        <Late show />
      </SectionGroup>
    )
    expect(await screen.findByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
    expect(screen.getByText('Una frase.')).toBeTruthy()
  })

  it('hides the header again when the content goes away, and puts the cards one level down', async () => {
    const { rerender } = render(
      <SectionGroup label="Datos">
        <CardTitle>Tarjeta</CardTitle>
      </SectionGroup>
    )
    expect(await screen.findByRole('heading', { level: 3, name: 'Tarjeta' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Datos' })).toBeTruthy()
    rerender(
      <SectionGroup label="Datos">
        <Late show={false} />
      </SectionGroup>
    )
    await act(async () => {})
    expect(screen.queryByRole('heading')).toBeNull()
  })
})

describe('SourceChip (specs/my-vigo-ia.md 3.1)', () => {
  it('says the source in words, so color and shape are never the only cue', () => {
    const { container } = render(
      <>
        <SourceChip source="user" />
        <SourceChip source="car" />
        <SourceChip source="estimate" />
      </>
    )
    expect(screen.getByText('Lo cargaste vos')).toBeTruthy()
    expect(screen.getByText('Lo informa tu auto')).toBeTruthy()
    expect(screen.getByText('Estimado')).toBeTruthy()
    // the car glyph is decorative (the words carry the meaning) and only the car chip has it
    const svgs = container.querySelectorAll('svg')
    expect(svgs).toHaveLength(1)
    expect(svgs[0].getAttribute('aria-hidden')).toBe('true')
  })

  it('adds when the car said it, for the car chip only', () => {
    render(
      <>
        <SourceChip source="car" when="hace 5 min" />
        <SourceChip source="user" when="hace 5 min" />
      </>
    )
    expect(screen.getByText('Lo informa tu auto · hace 5 min')).toBeTruthy()
    expect(screen.getByText('Lo cargaste vos')).toBeTruthy()
  })
})

describe('FactRow', () => {
  it('is a term and its description in a list, with the value, one chip and the note', () => {
    render(
      <FactList>
        <FactRow
          label="Odómetro"
          value="18.420 km"
          source="car"
          when="hace 1 min"
          note="Lo que marca el tablero."
        />
        <FactRow label="Batería útil" value="≈ 51,1 kWh" source="estimate" />
      </FactList>
    )
    const terms = screen.getAllByRole('term')
    expect(terms.map((t) => t.textContent)).toEqual(['Odómetro', 'Batería útil'])
    const defs = screen.getAllByRole('definition')
    expect(defs[0].textContent).toContain('18.420 km')
    expect(defs[0].textContent).toContain('Lo informa tu auto · hace 1 min')
    expect(defs[0].textContent).toContain('Lo que marca el tablero.')
    expect(defs[1].textContent).toContain('Estimado')
    // exactly one chip per fact
    expect(defs[0].querySelectorAll('[class*="sourceChip"]')).toHaveLength(1)
    expect(defs[1].querySelectorAll('[class*="sourceChip"]')).toHaveLength(1)
  })

  it('shows the control it is given (e.g. «Usar el del auto») and no note when there is none', () => {
    const onClick = vi.fn()
    render(
      <FactList>
        <FactRow
          label="Modelo"
          value="E2"
          source="user"
          action={
            <button type="button" onClick={onClick}>
              Usar el del auto
            </button>
          }
        />
      </FactList>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Usar el del auto' }))
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(document.querySelector('[class*="factNote"]')).toBeNull()
  })
})

describe('AreaRow (Mi Vigo hub)', () => {
  it('is a link to the area with its name and its state in one line', () => {
    render(
      <MemoryRouter>
        <AreaRow icon="chart" title="Datos" state="Kilómetros y batería" to="/mi-vigo/datos" />
      </MemoryRouter>
    )
    const link = screen.getByRole('link', { name: /Datos/ })
    expect(link.getAttribute('href')).toBe('/mi-vigo/datos')
    expect(link.textContent).toMatch(/Kilómetros y batería/)
  })
})

describe('PageTabs with its own match', () => {
  it('marks the tab that decides for itself current on the pages below it, and the other one not', () => {
    const tabs = [
      { to: '/mi-vigo', label: 'Mi auto', end: true, active: (p: string) => !p.startsWith('/mi-vigo/registros') },
      { to: '/mi-vigo/registros', label: 'Mis registros' },
    ]
    const { unmount } = render(
      <MemoryRouter initialEntries={['/mi-vigo/controles']}>
        <PageTabs label="Secciones" tabs={tabs} />
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Mis registros' }).getAttribute('aria-current')).toBeNull()
    unmount()
    render(
      <MemoryRouter initialEntries={['/mi-vigo/registros']}>
        <PageTabs label="Secciones" tabs={tabs} />
      </MemoryRouter>
    )
    expect(screen.getByRole('link', { name: 'Mi auto' }).getAttribute('aria-current')).toBeNull()
    expect(screen.getByRole('link', { name: 'Mis registros' }).getAttribute('aria-current')).toBe('page')
  })
})

describe('line glyphs in the title components (Mi Vigo, W6 #54)', () => {
  it('CardTitle draws a glyph for an icon name, hidden from screen readers, and the text is the heading name', () => {
    render(<CardTitle icon="chart">Datos del auto</CardTitle>)
    const h = screen.getByRole('heading', { name: 'Datos del auto' })
    expect(h.querySelector('svg[data-icon="chart"]')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('CardTitle still prints a plain emoji for the pages outside Mi Vigo', () => {
    render(<CardTitle icon="📍">Solo</CardTitle>)
    const h = screen.getByRole('heading', { name: 'Solo' })
    expect(h.querySelector('svg')).toBeNull()
    expect(h.textContent).toContain('📍')
  })

  it('CardTitle shows a step number in a ring instead of a glyph', () => {
    render(<CardTitle step={2}>Entrá al modo de ingeniería</CardTitle>)
    const h = screen.getByRole('heading', { name: 'Entrá al modo de ingeniería' })
    expect(h.querySelector('svg')).toBeNull()
    expect(h.querySelector('[aria-hidden="true"]')?.textContent).toBe('2')
  })

  it('PageHeader and SectionDivider take a glyph too', () => {
    render(
      <>
        <PageHeader icon="car" title="Mi Vigo" />
        <SectionDivider icon="undo" label="Qué podés deshacer" />
      </>
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Mi Vigo' }).querySelector('svg[data-icon="car"]')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Qué podés deshacer' }).querySelector('svg[data-icon="undo"]')).toBeTruthy()
  })

  it('PageHeader hideTitle keeps the heading in the outline but takes it off the screen', () => {
    render(<PageHeader as="h2" hideTitle title="Mantenimiento" subtitle="Service oficial" />)
    const h = screen.getByRole('heading', { level: 2, name: 'Mantenimiento' })
    expect(h.className).toContain('visuallyHidden')
    expect(screen.getByText('Service oficial')).toBeTruthy()
    render(<PageHeader title="Otra" />)
    expect(screen.getByRole('heading', { level: 1, name: 'Otra' }).className).not.toContain('visuallyHidden')
  })

  it('AreaRow draws its glyph and a chevron, both hidden, and no text arrow', () => {
    render(
      <MemoryRouter>
        <AreaRow icon="lock" title="Bóveda" state="Todo guardado" to="/mi-vigo/boveda" />
      </MemoryRouter>
    )
    const link = screen.getByRole('link', { name: /Bóveda/ })
    expect(link.querySelector('svg[data-icon="lock"]')).toBeTruthy()
    expect(link.querySelector('svg[data-icon="chevron"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(link.textContent).not.toContain('›')
  })
})

describe('Skeleton (site UX audit SF-13)', () => {
  it('says «Cargando…» in words, as a status, so it is read and announced', () => {
    render(<Skeleton lines={2} />)
    expect(screen.getByRole('status').textContent).toBe('Cargando…')
  })

  it('takes a more specific label', () => {
    render(<Skeleton label="Cargando las novedades…" />)
    expect(screen.getByRole('status').textContent).toBe('Cargando las novedades…')
  })
})
