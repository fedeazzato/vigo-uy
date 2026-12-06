import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import InstallerFeaturesPage from './InstallerFeaturesPage'
import { installerFeatures } from '../lib/installerFeatures'
import type { CarBetaState } from '../lib/carBeta'

// The page is gated (beta testers + moderators): tests run as a moderator unless they set another user.
const mocks = vi.hoisted(() => ({
  auth: {},
  fetchCarBeta: vi.fn<() => Promise<CarBetaState | null>>(),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => mocks.auth }))
vi.mock('../lib/carBeta', () => ({ fetchCarBeta: mocks.fetchCarBeta }))

function signedIn(isModerator: boolean) {
  return { user: { id: 'user-1' }, profile: { id: 'user-1', is_moderator: isModerator }, status: 'signedIn' }
}

beforeEach(() => {
  mocks.auth = signedIn(true)
  mocks.fetchCarBeta.mockReset()
})

function renderPage() {
  return render(
    <MemoryRouter>
      <InstallerFeaturesPage />
    </MemoryRouter>
  )
}

describe('InstallerFeaturesPage (specs/installer-features-page.md)', () => {
  it('renders every group and one card per feature with where-to-find and its screenshots or a photo slot', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: /Qué agrega el instalador a tu Vigo/ })).toBeTruthy()
    for (const g of installerFeatures.groups) {
      const section = screen.getByRole('region', { name: g.title })
      for (const f of g.features) {
        const card = within(section).getByRole('heading', { level: 3, name: f.name })
          .parentElement as HTMLElement
        expect(within(card).getByText(f.benefit)).toBeTruthy()
        expect(within(card).getByText(/Dónde lo encontrás/)).toBeTruthy()
        if (f.shots) {
          for (const s of f.shots)
            expect(within(card).getByRole('img', { name: s.alt }).getAttribute('src')).toContain(s.src)
          expect(within(card).queryByText(/Foto \(próximamente\)/)).toBeNull()
        } else expect(within(card).getByText(`Foto (próximamente): ${f.photo}`)).toBeTruthy()
      }
    }
  })

  it('opens a screenshot large on this page (no new tab) and closes it again', () => {
    renderPage()
    expect(document.querySelector('a[target="_blank"] img')).toBeNull()
    const shot = installerFeatures.groups.flatMap((g) => g.features.flatMap((f) => f.shots ?? []))[0]
    const thumb = screen.getByRole('img', { name: shot.alt }).closest('button') as HTMLButtonElement
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(thumb)
    const dialog = screen.getByRole('dialog', { name: shot.alt })
    const zoom = within(dialog).getByRole('button', { name: 'Agrandar' })
    fireEvent.click(zoom)
    expect(zoom.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar imagen' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(thumb)
    expect(screen.getByRole('button', { name: 'Agrandar' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ships every screenshot it names', () => {
    const shots = installerFeatures.groups.flatMap((g) => g.features.flatMap((f) => f.shots ?? []))
    expect(shots.length).toBeGreaterThan(0)
    const files = Object.keys(import.meta.glob('../../public/installer/*.jpg'))
    for (const s of shots) expect(files, s.src).toContain(`../../public/${s.src}`)
  })

  it('names benefits, not internals: the merged and renamed cards are there, the removed ones are not', () => {
    const { container } = renderPage()
    const card = (n: string) =>
      screen.getByRole('heading', { level: 3, name: n }).parentElement as HTMLElement
    for (const n of [
      'Modo invitado',
      'Copiloto: le hablás en español',
      'Centro de Energía inteligente',
      'Android Auto sin cable',
      'Actualizaciones remotas',
      'Tus fotos, en el auto y de fondo',
    ])
      expect(card(n)).toBeTruthy()
    for (const n of [
      'Servicios de Google Play',
      'Voz en español',
      'Botón de voz del volante',
      'Carga, dentro de Energía',
      'Cargadores cercanos',
      'Avisos de software de Google',
      'Tus fotos de fondo',
      'Pantalla de inicio ordenada',
      'Enviar diagnóstico',
    ])
      expect(screen.queryByRole('heading', { name: n })).toBeNull()
    expect(container.textContent).not.toMatch(/Open Headunit|Wi-Fi Direct/)
    // The steering-wheel key survives only as a phrase inside Copiloto; Google sign-in inside Waze.
    expect(within(card('Copiloto: le hablás en español')).getByText(/botón de voz del volante/)).toBeTruthy()
    expect(within(card('Waze')).getAllByText(/cuenta de Google/).length).toBeGreaterThan(0)
  })

  it('says Waze is installed on the car from the Play Store, not from a file downloaded by the owner (#36)', () => {
    const { container } = renderPage()
    const waze = screen.getByRole('heading', { level: 3, name: 'Waze' }).parentElement as HTMLElement
    expect(within(waze).getByText(/lo instalás en el auto, desde la Play Store/)).toBeTruthy()
    expect(waze.textContent).not.toMatch(/APKMirror|archivos de Waze/)
    // The three Google files are named where the page lists what the owner needs.
    expect(container.textContent).toMatch(/la Play Store, los servicios de Google Play y Google\s+Services Framework/)
  })

  it('Modo invitado is the highlighted first card, with the PIN and WikiVigo on the phone', () => {
    renderPage()
    const first = screen.getAllByRole('heading', { level: 3 })[0]
    expect(first.textContent).toBe('Modo invitado')
    const card = first.parentElement as HTMLElement
    expect(card.className).toMatch(/highlight/)
    expect(within(card).getByText(/lavadero o en un estacionamiento/)).toBeTruthy()
    expect(within(card).getByText(/tu PIN/)).toBeTruthy()
    expect(within(card).getByText(/WikiVigo en tu celular/)).toBeTruthy()
    const all = installerFeatures.groups.flatMap((g) => g.features)
    expect(all.filter((f) => f.highlight).map((f) => f.id)).toEqual(['modo-invitado'])
  })

  it('badges only where meaningful: YouTube y Chrome optional, the rest none', () => {
    renderPage()
    const card = (n: string) =>
      screen.getByRole('heading', { level: 3, name: n }).parentElement as HTMLElement
    expect(within(card('YouTube y Chrome')).getByText('Opcional')).toBeTruthy()
    for (const n of [
      'Waze',
      'Spotify y TikTok',
      'Android Auto sin cable',
      'Modo invitado',
      'Centro de Energía inteligente',
    ])
      expect(within(card(n)).queryByText(/Opcional|Ya viene de fábrica/)).toBeNull()
    expect(screen.queryByText(/Se están probando/)).toBeNull()
    for (const g of installerFeatures.groups)
      for (const f of g.features) expect(['incluido', 'opcional', 'deFabrica']).toContain(f.status)
  })

  it('never lists the owner-only engine sound', () => {
    const { container } = renderPage()
    expect(container.textContent).not.toMatch(/AVAS|Mustang|V8/)
  })

  it('every feature has the fields the page shows, and unique ids', () => {
    const all = installerFeatures.groups.flatMap((g) => g.features)
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length)
    for (const f of all)
      for (const k of ['name', 'benefit', 'where', 'photo'] as const) expect(f[k].length).toBeGreaterThan(0)
  })

  it('explains what can be undone, what you need, and links Preparar mi Vigo', () => {
    renderPage()
    expect(screen.getByText(/Qué no cambia y qué podés deshacer/)).toBeTruthy()
    expect(screen.getByText(/«Quitar todo»/)).toBeTruthy()
    expect(screen.getByText('Unos 20 minutos.')).toBeTruthy()
    expect(screen.getByText(/Un cable USB-C a USB-C no sirve/)).toBeTruthy()
    expect(screen.getByText('USB-A a USB-C')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Preparar mi Vigo' }).getAttribute('href')).toBe(
      '/mi-vigo/preparar'
    )
  })
})

// #146: the incognito mode and the privacy key. The words follow the car-side terms (vigo-hack docs/PRIVACY_KEY_UX.md 4.3): one name
// for the key, «Bóveda» for the place, «llave» only for the Bóveda passkey. What the key does not cover is said, never hidden.
describe('InstallerFeaturesPage: incognito mode and the privacy key (#146)', () => {
  const card = (n: string) => screen.getByRole('heading', { level: 3, name: n }).parentElement as HTMLElement
  const features = installerFeatures.groups.flatMap((g) => g.features)
  const byId = (id: string) => features.find((f) => f.id === id)!
  const textOf = (f: { name: string; benefit: string; where: string; needs?: string }) =>
    [f.name, f.benefit, f.where, f.needs ?? ''].join(' ')

  it('«Modo incógnito» is the card right after «Modo invitado», included, not highlighted, with its screenshot (#167)', () => {
    renderPage()
    const names = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(names.slice(0, 2)).toEqual(['Modo invitado', 'Modo incógnito'])
    const f = byId('modo-incognito')
    expect(f.status).toBe('incluido')
    expect(f.highlight).toBeUndefined()
    expect(f.shots?.map((s) => s.src)).toEqual(['installer/modo-incognito.jpg'])
    expect(within(card('Modo incógnito')).queryByText(/Foto \(próximamente\)/)).toBeNull()
    expect(within(card('Modo incógnito')).getByRole('img', { name: /Modo incógnito/ })).toBeTruthy()
  })

  it('says what incognito mode does: the use case, the hours, the PIN only to start, the ways to end it, guest mode', () => {
    renderPage()
    const c = within(card('Modo incógnito'))
    expect(c.getByText(/sin dejar rastro.*sorpresa/)).toBeTruthy()
    expect(c.getByText(/Elegís 1, 2, 4 u 8 horas/)).toBeTruthy()
    expect(c.getByText(/Terminarlo nunca pide PIN/)).toBeTruthy()
    expect(c.getByText(/«Terminar ahora» en esa tarjeta, o el ícono de la cuenta/)).toBeTruthy()
    expect(c.getByText(/«activá el modo incógnito»: Copiloto abre la confirmación, nunca lo activa solo/)).toBeTruthy()
    expect(c.getByText(/«Extender 1 h» \(hasta 12 horas en total\)/)).toBeTruthy()
    expect(c.getByText(/El PIN del dueño, solo para activarlo/)).toBeTruthy()
    expect(c.getByText(/No se activa junto con el modo invitado: si prendés el modo invitado, el modo incógnito termina/)).toBeTruthy()
    const f = byId('modo-incognito')
    expect(f.benefit).toMatch(/WikiVigo lo ve sin conexión: sin ubicación, sin estado y sin viajes compartidos/)
    expect(f.benefit).toMatch(/no guarda tus viajes, recorridos ni cargas/)
    expect(f.benefit).toMatch(/La Dashcam sigue grabando, pero al terminar se borran sus videos de ese tiempo/)
  })

  it('says plainly what incognito mode does not hide', () => {
    const { benefit } = byId('modo-incognito')
    expect(benefit).toMatch(/Lo que no se esconde:/)
    expect(benefit).toMatch(/los videos protegidos de la Dashcam se quedan/)
    expect(benefit).toMatch(/Waze guarda su propio historial/)
    expect(benefit).toMatch(/un diagnóstico que mandes a propósito lo pueden ver las personas de tu auto/)
    // Not a promise of total secrecy.
    expect(benefit).not.toMatch(/nadie (puede )?(ver|sabe)|invisible|100 ?%|totalmente|sin ning[úu]n rastro/i)
  })

  it('the two modes are never placed in a tab: where they are turned on moves (lead, 2026-12-04), so the text names the control only', () => {
    for (const id of ['modo-invitado', 'modo-incognito']) expect(byId(id).where).not.toMatch(/Privacidad|Mi cuenta/)
    expect(byId('modo-incognito').where).toMatch(/Mi Vigo › Modo incógnito/)
    // Where the modes are named in another card, no tab goes with them either.
    expect(byId('mi-vigo').benefit).toMatch(/Desde Mi Vigo también activás el modo invitado y el modo incógnito/)
  })

  it('«Tu clave de privacidad» states what the key protects, where its 24 words live and what it does not cover', () => {
    renderPage()
    const f = byId('clave-privacidad')
    expect(f.status).toBe('incluido')
    expect(f.highlight).toBeUndefined()
    const c = within(card('Tu clave de privacidad'))
    expect(c.getByText(/Las grabaciones de la Dashcam y los recorridos de tus viajes \(los de la Dashcam y los de Carga\) se guardan cifrados con tu clave de privacidad/)).toBeTruthy()
    expect(f.benefit).toMatch(/La clave son 24 palabras, y las guardás solo en tu Bóveda —cifradas de punta a punta: WikiVigo no puede leerlas— y, si querés, en papel/)
    expect(f.benefit).toMatch(/si el auto vuelve a fábrica, sin ella las grabaciones anteriores ya no se abren/)
    expect(f.benefit).toMatch(/Lo que la clave no cubre: las copias que hacés a una memoria USB o a Google Drive salen sin cifrar/)
    expect(f.benefit).toMatch(/el estado del auto, su ubicación y los viajes que compartís\) no depende de ella/)
    expect(f.needs).toMatch(/anotás las 24 palabras en papel/)
  })

  it('the cards that touch private data point to the key and keep their limits (Dashcam, Energía, Dónde está tu auto, Mi Vigo, Actualizaciones)', () => {
    expect(byId('dashcam').benefit).toMatch(/se guardan cifradas con tu clave de privacidad: fuera del auto no se abren sin ella/)
    expect(byId('dashcam').benefit).toMatch(/Las copias que hacés a la memoria USB o a Google Drive salen sin cifrar/)
    expect(byId('dashcam').needs).toMatch(/guardar tu clave de privacidad en la Bóveda/)
    expect(byId('dashcam').needs).toMatch(/la grabación no se corta/)
    expect(byId('energia').benefit).toMatch(/el recorrido de cada uno cifrado con tu clave de privacidad/)
    expect(byId('energia').benefit).toMatch(/los que vos elegís compartir en WikiVigo sí llegan a tu cuenta/)
    expect(byId('ubicacion').benefit).toMatch(/«Apagada», «Última» \(dónde quedó\) o «Con paradas»/)
    expect(byId('ubicacion').benefit).toMatch(/aparte de tu clave de privacidad: lo que compartís acá, WikiVigo sí lo ve/)
    expect(byId('mi-vigo').benefit).toMatch(/ves si tu clave de privacidad está guardada en tu Bóveda/)
    expect(byId('actualizaciones').benefit).toMatch(/Con el modo invitado o el modo incógnito prendidos no se instala ninguna/)
  })

  it('does not overclaim: no «everything is protected», no encrypted copies off the car, no recovery promise', () => {
    const all = features.map(textOf).join('\n')
    expect(all).not.toMatch(/todo (queda|está|se guarda) (cifrado|protegido|asegurado)|todo.{0,30}con tu clave/i)
    expect(all).not.toMatch(/(copias?|exportaciones?).{0,60}(salen|quedan|van|están) cifrad/i)
    expect(all).not.toMatch(/Nada sale del auto/)
    // A reset: the key is needed to open the earlier recordings; nothing says it brings them back (retrieval is not built).
    expect(all).not.toMatch(/recuperás|vuelven a abrir|restaur/i)
    expect(all).not.toMatch(/Solo vos lo podés ver/)
  })

  it('uses the one name for the key: no «llave» (the Bóveda passkey\'s word) and none of the old names', () => {
    const all = features.map(textOf).join('\n')
    expect(all).not.toMatch(/llave/i)
    expect(all).not.toMatch(/clave de (las grabaciones|los videos|la dashcam)|frase de recuperación|perfil de WikiVigo/i)
    expect(all).toMatch(/clave de privacidad/)
  })

  it('every guide text is plain Spanish: no emoji, no double spaces, no English words of the car side', () => {
    const emoji = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/u
    for (const f of features) {
      const fields = [f.name, f.benefit, f.where, f.needs ?? '', f.photo, ...(f.shots ?? []).map((s) => s.alt)]
      for (const s of fields) {
        expect(emoji.test(s), `${f.id}: ${s.slice(0, 40)}`).toBe(false)
        expect(s, f.id).not.toMatch(/ {2}|^\s|\s$/)
        expect(s, f.id).not.toMatch(/\b(incognito mode|guest mode|vault|privacy key)\b/i)
      }
    }
  })
})

describe('InstallerFeaturesPage gate: beta testers and moderators only', () => {
  const comingSoon = () => screen.findByText('Muy pronto')

  it('shows the list to a signed-in user whose car is in beta', async () => {
    mocks.auth = signedIn(false)
    mocks.fetchCarBeta.mockResolvedValue({ allowed: true, beta: true, request: null })
    renderPage()
    expect(await screen.findByRole('region', { name: 'Al volante' })).toBeTruthy()
    expect(screen.queryByText('Muy pronto')).toBeNull()
  })

  it('shows the list to a moderator without asking for beta', () => {
    renderPage()
    expect(screen.getByRole('region', { name: 'Al volante' })).toBeTruthy()
    expect(mocks.fetchCarBeta).not.toHaveBeenCalled()
  })

  it('shows only «Muy pronto» to a signed-in user whose car is not in beta', async () => {
    mocks.auth = signedIn(false)
    mocks.fetchCarBeta.mockResolvedValue({ allowed: true, beta: false, request: null })
    renderPage()
    expect(await comingSoon()).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
    expect(screen.queryByText(/Waze/)).toBeNull()
  })

  it('shows only «Muy pronto» to a view-only member (allowed:false) or when the call fails', async () => {
    mocks.auth = signedIn(false)
    mocks.fetchCarBeta.mockResolvedValue({ allowed: false })
    const { unmount } = renderPage()
    expect(await comingSoon()).toBeTruthy()
    unmount()
    mocks.fetchCarBeta.mockResolvedValue(null)
    renderPage()
    expect(await comingSoon()).toBeTruthy()
  })

  it('shows only «Muy pronto» when signed out, without calling the database', async () => {
    mocks.auth = { user: null, profile: null, status: 'signedOut' }
    renderPage()
    expect(await comingSoon()).toBeTruthy()
    expect(screen.queryByRole('region')).toBeNull()
    expect(mocks.fetchCarBeta).not.toHaveBeenCalled()
  })
})

describe('InstallerFeaturesPage header (specs/my-vigo-ia.md W7)', () => {
  it('has the shared header: «‹ Pantalla y mejoras», one h1 «Qué agrega el instalador a tu Vigo»', () => {
    renderPage()
    const back = screen.getByRole('link', { name: 'Pantalla y mejoras' })
    expect(back.getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByRole('heading', { level: 1, name: 'Qué agrega el instalador a tu Vigo' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })
})
