import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import PrepareCarPage, { INSTALLER_EXE_NAME } from './PrepareCarPage'
import { MemoryRouter } from 'react-router'
import type { CarBetaState } from '../lib/carBeta'

// «Qué agrega el instalador» links are gated (beta testers + moderators): the page tests run as a moderator unless they say otherwise.
const gate = vi.hoisted(() => ({
  auth: {},
  fetchCarBeta: vi.fn<() => Promise<CarBetaState | null>>(),
}))
vi.mock('../context/AuthContext', () => ({ useAuth: () => gate.auth }))
vi.mock('../lib/carBeta', () => ({ fetchCarBeta: gate.fetchCarBeta }))
const moderator = { user: { id: 'u1' }, profile: { id: 'u1', is_moderator: true }, status: 'signedIn' }
beforeEach(() => {
  gate.auth = moderator
  gate.fetchCarBeta.mockReset()
})

function renderPage() {
  return render(
    <MemoryRouter>
      <PrepareCarPage />
    </MemoryRouter>
  )
}

function accept() {
  fireEvent.click(screen.getByRole('checkbox', { name: /Leí todo esto/ }))
}

function typePdsn(value: string) {
  fireEvent.change(screen.getByLabelText('Número de serie PDSN'), { target: { value } })
}

describe('PrepareCarPage (specs/prepare-my-vigo.md)', () => {
  const fetchSpy = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('fetch', fetchSpy)
    localStorage.clear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fetchSpy.mockReset()
  })

  it('has the shared header: «‹ Pantalla y mejoras», one h1 «Preparar mi Vigo»', () => {
    renderPage()
    const back = screen.getByRole('link', { name: 'Pantalla y mejoras' })
    expect(back.getAttribute('href')).toBe('/mi-vigo/pantalla')
    expect(screen.getByRole('heading', { level: 1, name: 'Preparar mi Vigo' })).toBeTruthy()
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  })

  it('hides the steps and codes until the disclaimer is accepted', () => {
    renderPage()
    expect(screen.getByText('Antes de empezar: leé esto')).toBeTruthy()
    expect(screen.queryByLabelText('Número de serie PDSN')).toBeNull()
    expect(screen.queryByLabelText('Código maestro')).toBeNull()
    accept()
    expect(screen.getByLabelText('Número de serie PDSN')).toBeTruthy()
  })

  it('computes the Factory code in the browser and echoes the PDSN used', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    renderPage()
    accept()
    typePdsn(' TESTPDSN 0000000001 ')
    expect((await screen.findByLabelText('Código de fábrica')).textContent).toBe('DfCs250d52d0#!')
    expect(screen.getByText('TESTPDSN0000000001')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
    for (const call of setItem.mock.calls) expect(String(call[1])).not.toContain('TESTPDSN')
  })

  it('shows the fixed Master code and the tries warning', () => {
    renderPage()
    accept()
    expect(screen.getByLabelText('Código maestro').textContent).toBe('DfCs0715#!')
    expect(screen.getAllByText(/unos 5 intentos/).length).toBe(2)
  })

  it('shows no Factory code for an invalid PDSN', () => {
    renderPage()
    accept()
    typePdsn('AB-12')
    expect(screen.getByText(/solo letras y números/)).toBeTruthy()
    expect(screen.queryByLabelText('Código de fábrica')).toBeNull()
  })

  it('warns about lowercase letters', async () => {
    renderPage()
    accept()
    typePdsn('testpdsn0001')
    expect(await screen.findByText(/Escribiste letras minúsculas/)).toBeTruthy()
  })

  it('keeps the download disabled until the installer is hosted', () => {
    renderPage()
    accept()
    expect(screen.getByRole('button', { name: /Próximamente/ })).toHaveProperty('disabled', true)
  })

  it('links the Google files page and explains sign-in and the service buttons', () => {
    renderPage()
    accept()
    const links = screen.getAllByRole('link', { name: /cuáles bajar|Archivos de Google para el instalador/ })
    expect(links.length).toBe(2)
    for (const l of links) expect(l.getAttribute('href')).toBe('/mi-vigo/preparar/archivos-google')
    expect(screen.getByText(/Probar otra manera/)).toBeTruthy()
    expect(screen.getByText(/Ocultar también las apps/)).toBeTruthy()
    expect(screen.getAllByText(/Después del service/).length).toBeGreaterThan(0)
  })

  it('asks for the Play Store, Google Play services and the Services Framework, and says Waze is installed on the car (#36)', () => {
    const { container } = renderPage()
    accept()
    const text = container.textContent ?? ''
    expect(text).toMatch(/la Play Store, los servicios de Google Play y Google\s*Services Framework/)
    expect(text).not.toMatch(/\(Waze, servicios de Google Play/)
    expect(screen.getByRole('heading', { name: /Instalá Waze e iniciá sesión/ })).toBeTruthy()
    expect(screen.getByText(/Mi Vigo › Versiones › «Apps de Google» › «Waze» › «Instalar»/)).toBeTruthy()
    expect(screen.getAllByText(/Waze no se elige: lo instalás en el auto/).length).toBe(1)
  })
})

describe('PrepareCarPage › pictures of the car (#148) and of the installer window (#165)', () => {
  const CAR_FILES = ['preparar-ivi-pdsn.jpg', 'preparar-ivi-version-row.jpg', 'preparar-ivi-version.jpg', 'preparar-menu-adb.jpg']
  const WINDOW_FILES = ['ventana-aviso.jpg', 'ventana-activar.jpg', 'ventana-descarga.jpg', 'ventana-instalando.jpg']
  const FILES = [...CAR_FILES, ...WINDOW_FILES]

  it('shows the pictures in step order, with Spanish alt texts, instead of placeholders', () => {
    const { container } = renderPage()
    expect(container.querySelectorAll('img')).toHaveLength(0)
    accept()
    const imgs = Array.from(container.querySelectorAll('img'))
    expect(imgs.map((i) => (i.getAttribute('src') ?? '').split('/').pop())).toEqual(FILES)
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toMatch(/^(La ventana|El cuadro|El menú|La primera pantalla|El instalador)/)
      expect(img.getAttribute('width')).toBe('1280')
      expect(img.getAttribute('height')).toBe('720')
    }
    expect(screen.queryByText(/Foto \(próximamente\)/)).toBeNull()
  })

  it('does not repeat the example serial or Bluetooth address in the text', () => {
    const { container } = renderPage()
    accept()
    const html = container.innerHTML
    expect(html).not.toMatch(/H03000482|A2:3C:5B/)
  })

  it('has every picture file in public/installer', () => {
    // keys only: the files are listed, not loaded
    const present = Object.keys(import.meta.glob(['../../public/installer/preparar-*.jpg', '../../public/installer/ventana-*.jpg'])).map((k) =>
      k.split('/').pop()
    )
    expect(present.sort()).toEqual([...FILES].sort())
  })

  it('captions match the pictures: the red outline marks the PDSN row, the version row and the ADB option', () => {
    const { container } = renderPage()
    accept()
    const text = container.textContent ?? ''
    expect(text).toMatch(/«Número de serie PDSN» está marcada en rojo/)
    expect(text).toMatch(/número de ejemplo: el de tu pantalla es otro/)
    expect(text).toMatch(/«Versión del software», marcada en rojo/)
    expect(text).toMatch(/La opción «ADB» de la primera fila, marcada en rojo/)
    expect(text).toMatch(/USB\/ADB切换/)
  })

  it('captions of the installer window pictures say what the red outline marks and that the numbers are examples', () => {
    const { container } = renderPage()
    accept()
    const text = container.textContent ?? ''
    expect(text).toMatch(/se lee hasta el final y se marca la casilla, marcada en rojo/)
    expect(text).toMatch(/Los tres pasos, marcados en rojo/)
    expect(text).toMatch(/El código de pedido de la foto es un ejemplo: el de tu auto es otro/)
    expect(text).toMatch(/Los números de la foto son de ejemplo/)
  })

  it('no longer names the adb开启 switch (the screen has a USB/ADB choice)', () => {
    const { container } = renderPage()
    accept()
    expect(container.textContent).not.toContain('adb开启')
  })

  it('opens a picture large over the page with a tap', () => {
    renderPage()
    accept()
    fireEvent.click(screen.getAllByRole('button', { name: /Número de serie PDSN/ })[0])
    expect(screen.getByRole('dialog')).toBeTruthy()
  })
})

describe('PrepareCarPage › Qué agrega el instalador', () => {
  it('links the features page before the disclaimer and again at the install step', () => {
    renderPage()
    const top = screen.getByRole('link', { name: 'Qué agrega el instalador a tu Vigo' })
    expect(top.getAttribute('href')).toBe('/mi-vigo/preparar/que-agrega')
    const disclaimer = screen.getByText('Antes de empezar: leé esto')
    expect(top.compareDocumentPosition(disclaimer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    accept()
    expect(screen.getByRole('link', { name: 'qué agrega el instalador' }).getAttribute('href')).toBe('/mi-vigo/preparar/que-agrega')
  })
})

describe('PrepareCarPage › Qué agrega el instalador gate', () => {
  it('shows the links to a beta tester', async () => {
    gate.auth = { user: { id: 'u2' }, profile: { id: 'u2', is_moderator: false }, status: 'signedIn' }
    gate.fetchCarBeta.mockResolvedValue({ allowed: true, beta: true, request: null })
    renderPage()
    expect(await screen.findByRole('link', { name: 'Qué agrega el instalador a tu Vigo' })).toBeTruthy()
  })

  it('renders no link for a user whose car is not in beta', async () => {
    gate.auth = { user: { id: 'u2' }, profile: { id: 'u2', is_moderator: false }, status: 'signedIn' }
    gate.fetchCarBeta.mockResolvedValue({ allowed: true, beta: false, request: null })
    renderPage()
    await waitFor(() => expect(gate.fetchCarBeta).toHaveBeenCalled())
    accept()
    expect(screen.queryByRole('link', { name: /qué agrega el instalador/i })).toBeNull()
  })

  it('renders no link when signed out', () => {
    gate.auth = { user: null, profile: null, status: 'signedOut' }
    renderPage()
    accept()
    expect(screen.queryByRole('link', { name: /qué agrega el instalador/i })).toBeNull()
  })
})

describe('PrepareCarPage › the one-exe installer flow (#165)', () => {
  function pageText() {
    const { container } = renderPage()
    accept()
    return (container.textContent ?? '').replace(/\s+/g, ' ')
  }

  it('names the exe from one constant and no longer talks about a zip or Iniciar.cmd', () => {
    const text = pageText()
    expect(INSTALLER_EXE_NAME.length).toBeGreaterThan(4)
    expect(text).toContain(INSTALLER_EXE_NAME)
    expect(text.split(INSTALLER_EXE_NAME).length - 1).toBe(1)
    expect(text).not.toMatch(/Iniciar\.cmd|descomprimilo|archivo comprimido|\.zip/)
    expect(text).not.toMatch(/Buscar el auto/)
  })

  it('says it is one file of about 6 MB that unpacks next to itself, and the download stays «Próximamente»', () => {
    const text = pageText()
    expect(text).toMatch(/un solo archivo de unos 6 MB/)
    expect(text).toMatch(/se descomprime solo, en una carpeta con el mismo nombre al lado del archivo/)
    expect(screen.getByRole('button', { name: /Próximamente/ })).toHaveProperty('disabled', true)
  })

  it('says plainly what Windows may ask, because the installer is not signed yet', () => {
    const text = pageText()
    expect(text).toMatch(/todavía no está firmado digitalmente/)
    expect(text).toMatch(/«Windows protegió tu PC»/)
    expect(text).toMatch(/editor desconocido/)
    expect(text).toMatch(/«Más información» y después «Ejecutar de todas formas»/)
  })

  it('explains Smart App Control honestly and never tells the owner to turn a Windows protection off', () => {
    const text = pageText()
    expect(text).toMatch(/«Control inteligente de aplicaciones»/)
    expect(text).toMatch(/Smart App Control/)
    expect(text).toMatch(/otra computadora con Windows que no tenga esa protección/)
    expect(text).toMatch(/no cambies la seguridad de Windows por tu cuenta/)
    expect(text).not.toMatch(/desactiv|desactivá|apag(á|a) (la|el)|deshabilit/i)
  })

  it('walks the activation with the installer\'s own words and links the activation page', () => {
    const text = pageText()
    for (const word of ['Falta activar el instalador', '«Código de pedido»', '«Copiar»', '«Abrir WikiVigo»', '«Pedir código»', 'código de instalación', '«Activar»']) {
      expect(text).toContain(word)
    }
    expect(text).toMatch(/cinco grupos de cuatro letras y números/)
    expect(text).toMatch(/una sola vez por auto/)
    expect(text).toMatch(/un solo auto/)
    expect(text).toMatch(/cantidad limitada de autos distintos/)
    expect(text).toMatch(/no lo contiene/)
    const links = screen.getAllByRole('link', { name: 'Activar el instalador' })
    expect(links.length).toBeGreaterThan(0)
    for (const l of links) expect(l.getAttribute('href')).toBe('/mi-vigo/activar-instalador')
  })

  it('says the components (about 200 MB) come from the public base release after the activation, checked, kept, with internet needed', () => {
    const text = pageText()
    expect(text).toMatch(/baja sus componentes \(unos 200 MB\)/)
    expect(text).toMatch(/Hace falta internet en la computadora, y recién empieza cuando el instalador ya está activado/)
    expect(text).toMatch(/Revisa la firma y el hash de cada archivo/)
    expect(text).toMatch(/no se vuelven a bajar/)
    const repo = screen.getByRole('link', { name: 'github.com/fedeazzato/vigo-releases' })
    expect(repo.getAttribute('href')).toBe('https://github.com/fedeazzato/vigo-releases')
    expect(text).toMatch(/Una computadora con Windows 10 o 11, con internet/)
  })

  it('keeps the Google files step, Waze and the restart as before', () => {
    const text = pageText()
    expect(text).toMatch(/elegí juntos los 3 que bajaste/)
    expect(text).toMatch(/Elegirlos a mano/)
    expect(text).toMatch(/tocá «Reiniciar la pantalla»/)
    expect(screen.getByRole('heading', { name: /Instalá Waze e iniciá sesión/ })).toBeTruthy()
  })

  it('numbers the steps 1 to 7 in order', () => {
    const { container } = renderPage()
    accept()
    const titles = Array.from(container.querySelectorAll('h2')).map((h) => (h.textContent ?? '').replace(/\s+/g, ' '))
    const order = ['Buscá el número de serie', 'Entrá al modo de ingeniería', 'Abrí la conexión', 'Bajá el instalador y abrilo', 'Activá el instalador', 'Instalá las mejoras', 'Instalá Waze']
    const at = order.map((t) => titles.findIndex((x) => x.includes(t)))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})
