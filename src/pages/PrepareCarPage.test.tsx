import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import PrepareCarPage, { COMPONENTS_SIZE, INSTALLER_FILE_NAME } from './PrepareCarPage'
import activationSource from './ActivateInstallerPage.tsx?raw'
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

  it('step 1 names the menu as it reads before and after the install (#287)', () => {
    renderPage()
    accept()
    const step = screen.getByText(/^En la pantalla del auto:/).textContent
    expect(step).toContain('Ajustes › Información del vehículo (')
    expect(step).toContain('solo «Información»')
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
    expect(screen.getByText(/Mi Vigo › Versiones › «Apps de Play Store» › «Waze» › «Instalar»/)).toBeTruthy()
    expect(screen.getAllByText(/Waze no se elige: lo instalás en el auto/).length).toBe(1)
  })
})

describe('PrepareCarPage › pictures of the car (#148)', () => {
  const FILES = ['preparar-ivi-pdsn.jpg', 'preparar-ivi-version-row.jpg', 'preparar-ivi-version.jpg', 'preparar-menu-adb.jpg']

  it('shows the four pictures in step order, with Spanish alt texts, instead of placeholders', () => {
    const { container } = renderPage()
    expect(container.querySelectorAll('img')).toHaveLength(0)
    accept()
    // the car's pictures come first (steps 1 to 3); the installer window's follow (#165, below)
    const imgs = Array.from(container.querySelectorAll('img')).slice(0, FILES.length)
    expect(imgs.map((i) => (i.getAttribute('src') ?? '').split('/').pop())).toEqual(FILES)
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toMatch(/^(La ventana|El cuadro|El menú)/)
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
    const present = Object.keys(import.meta.glob('../../public/installer/preparar-*.jpg')).map((k) => k.split('/').pop())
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

  it('the last installer step says how to restart the screen by hand (#173)', () => {
    const { container } = renderPage()
    accept()
    const text = (container.textContent ?? '').split(/\s+/).join(' ')
    expect(text).toContain(
      'Al terminar, tocá «Reiniciar la pantalla». Si la pantalla no se reinicia sola, mantené apretado unos 6 segundos el botón «Mode» del lado derecho del volante.'
    )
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

describe('PrepareCarPage › the one-exe installer (#165, D12)', () => {
  const WINDOW = ['instalador-cuenta.jpg', 'instalador-preparar.jpg', 'instalador-activar.jpg', 'instalador-componentes.jpg', 'instalador-informe.jpg']

  function pageText() {
    const { container } = renderPage()
    accept()
    return { container, text: (container.textContent ?? '').split(/\s+/).join(' ') }
  }

  it('describes one exe file, with no zip and no Iniciar.cmd', () => {
    const { text } = pageText()
    expect(text).toContain('un solo archivo')
    expect(text).toContain(`empieza con ${INSTALLER_FILE_NAME} y termina en .exe`)
    expect(text).toContain('No hay nada que descomprimir')
    expect(text).not.toMatch(/Iniciar\.cmd|descomprimilo|\.zip/)
  })

  it('names the file in one constant and keeps the download «Próximamente»', () => {
    expect(INSTALLER_FILE_NAME).toBe('VigoInstaller')
    const { container } = pageText()
    expect(container.innerHTML.split(INSTALLER_FILE_NAME).length - 1).toBe(1)
    expect(screen.getByRole('button', { name: /Próximamente/ })).toHaveProperty('disabled', true)
  })

  it('says the components come down once, with internet, and their size', () => {
    const { text } = pageText()
    expect(text.split(COMPONENTS_SIZE).length - 1).toBe(2)
    expect(text).toContain('La primera vez el instalador baja sus componentes')
    expect(text).toContain('Lo que bajó queda guardado y no se vuelve a bajar')
    expect(text).toMatch(/Una computadora con Windows 10 u 11, con internet/)
  })

  it("describes Windows' warning without telling the owner to turn a protection off", () => {
    const { text } = pageText()
    expect(text).toContain('«editor desconocido»')
    expect(text).toContain('«Control inteligente de aplicaciones»')
    expect(text).toContain('no apagues esa protección')
    expect(text).not.toMatch(/(desactivá|apagá|deshabilitá)[^.]*(SmartScreen|Control inteligente|antivirus|Defender)/i)
  })

  it("walks the installer's screens in order: account, prepare, activation, components, install, PIN, done", () => {
    const { text } = pageText()
    const order = ['Conectar mi cuenta', 'Primera vez', 'Falta activar el instalador', 'Revisar mi auto', 'Elegirlos a mano', 'Instalar', 'Elegí tu PIN en el auto', 'Ya podés desenchufar el cable']
    let at = 0
    for (const words of order) {
      const i = text.indexOf(words, at)
      expect(i, words).toBeGreaterThanOrEqual(0)
      at = i
    }
  })

  it("uses the activation page's own words and links it", () => {
    const { text } = pageText()
    for (const words of ['«Código de pedido»', '«Copiar»', '«Abrir WikiVigo»', '«Pedir código»', '«Código de instalación»', '«Activar»']) expect(text).toContain(words)
    // the same labels on «Activar el instalador»
    for (const label of ['Código de pedido', 'Pedir código', 'Copiar', 'Activar el instalador']) expect(activationSource).toContain(label)
    expect(screen.getByRole('link', { name: 'Activar el instalador' }).getAttribute('href')).toBe('/mi-vigo/activar-instalador')
  })

  it('explains «Enviar informe»: what it carries, that it goes only when tapped, and where the reports are', () => {
    const { text } = pageText()
    expect(text).toContain('tocá «Enviar informe»')
    expect(text).toContain('Se manda solo cuando tocás «Enviar informe»')
    expect(text).toContain('La copia de tus ajustes no se manda nunca')
    expect(screen.getByRole('link', { name: 'Informes del instalador' }).getAttribute('href')).toBe('/mi-vigo/instalador')
  })

  it('shows the five pictures of the installer window, 1280 wide, with Spanish alt texts and a caption on the red outline', () => {
    const { container } = pageText()
    const imgs = Array.from(container.querySelectorAll('img')).filter((i) => /instalador-/.test(i.getAttribute('src') ?? ''))
    expect(imgs.map((i) => (i.getAttribute('src') ?? '').split('/').pop())).toEqual(WINDOW)
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toMatch(/^La (ventana|pantalla «Ayuda») del instalador/)
      expect(img.getAttribute('alt')).toContain('recuadro rojo')
      expect(img.getAttribute('width')).toBe('1280')
    }
    // every window picture's caption says what the red outline marks
    for (const img of imgs) expect(img.closest('figure')?.querySelector('figcaption')?.textContent).toMatch(/marcad[oa]s? en rojo/)
    expect(container.textContent).toContain('El código de la foto es de ejemplo')
  })

  it('has every installer picture file in public/installer', () => {
    const present = Object.keys(import.meta.glob('../../public/installer/instalador-*.jpg')).map((k) => k.split('/').pop())
    expect(present.sort()).toEqual([...WINDOW].sort())
  })
})
