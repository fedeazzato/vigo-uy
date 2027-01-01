// specs/licences-and-sources.md
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LicencesPage from './LicencesPage'
import rawData from '../data/licences.json'
import lock from '../../package-lock.json'
import type { LicencesData } from '../types'

const data = rawData as LicencesData
const all = data.groups.flatMap((g) => g.components)

describe('LicencesPage', () => {
  it('every component has a version, a license, https links and a changes note', () => {
    expect(all.length).toBeGreaterThan(10)
    for (const c of all) {
      expect(c.version, c.name).not.toBe('')
      expect(c.licence, c.name).not.toBe('')
      expect(c.changes, c.name).not.toBe('')
      expect(c.licenceUrl, c.name).toMatch(/^https:\/\//)
      expect(c.sourceUrl, c.name).toMatch(/^https:\/\//)
    }
  })

  it('lists what ships today and not what was only built or studied (#306)', () => {
    const exact: [string, string][] = [
      ['Vosk para Android', '0.3.70'], ['JNA', '5.13.0'], ['Modelo de español de Vosk', 'small-es-0.42'], ['Open Headunit', '4.0.0'],
      ['FFmpeg', '9.0.2'], ['libusb', '1.0.27'], ['Conscrypt', '2.5.3'], ['Roboto (letra de las ventanas)', '2.138'],
    ]
    for (const [name, version] of exact) expect(all.find((c) => c.name.startsWith(name))?.version, name).toContain(version)
    for (const name of ['Servicios de Google Play', 'YouTube Music', 'Chrome', 'VRadio', 'Voz y dictado de Google', 'WebView', 'OpenFreeMap', 'Nominatim']) {
      expect(all.some((c) => c.name.includes(name)), name).toBe(true)
    }
    expect(JSON.stringify(data)).not.toMatch(/En estudio|todavía no se instalan|Piper|Coqui|Supertonic 3|0\.3\.47/)
  })

  it('names the site libraries at the installed version', () => {
    for (const [name, pkg] of [['Leaflet', 'leaflet'], ['React Leaflet', 'react-leaflet'], ['MapLibre GL JS', 'maplibre-gl'], ['Roboto (letra del sitio)', '@fontsource/roboto']]) {
      const installed = lock.packages[`node_modules/${pkg}` as keyof typeof lock.packages] as { version: string }
      expect(all.find((c) => c.name === name)!.version, name).toContain(installed.version)
    }
  })

  it('says that «Voz en español» no longer ships, and keeps its source links', () => {
    const voz = data.groups.find((g) => g.id === 'voz')!
    expect(voz.title).toContain('ya no se entrega')
    expect(voz.components.some((c) => c.gpl)).toBe(true)
  })

  it('covers the GPL and Open RAIL-M parts the distribution plan requires', () => {
    expect(all.some((c) => c.gpl && c.name.includes('eSpeak NG'))).toBe(true)
    expect(all.some((c) => c.sourceUrl.includes('sherpa-onnx/tree/v1.13.8'))).toBe(true)
    expect(all.some((c) => c.restrictions && c.name.includes('Supertonic 2'))).toBe(true)
    for (const name of ['Vosk', 'JNA', 'Open Headunit', 'FFmpeg', 'libusb', 'Conscrypt', 'Open Charge Map', 'OpenStreetMap', 'Platform-Tools', 'Waze']) {
      expect(all.some((c) => c.name.includes(name)), name).toBe(true)
    }
  })

  it('names the exact eSpeak NG source and the Open Headunit AGPL source (base release, #163)', () => {
    const espeak = all.find((c) => c.name.startsWith('eSpeak NG (enlazado'))!
    expect(espeak.version).toContain('ed530aa113046142eb5115cf2fc9157854d0ffe1')
    expect(espeak.sourceUrl).toContain('csukuangfj/espeak-ng/tree/ed530aa113046142eb5115cf2fc9157854d0ffe1')
    const ohu = all.find((c) => c.name === 'Open Headunit')!
    expect(ohu.gpl).toBe(true)
    expect(ohu.licence).toContain('AGPL-3.0')
    expect(ohu.sourceUrl).toContain('open-headunit/tree/v.4.0.0')
    expect(ohu.changes).toContain('https://github.com/andreknieriem/open-headunit/archive/refs/tags/v.4.0.0.tar.gz')
    expect(JSON.stringify(all)).not.toContain('fuentes')          // the base releases from k2 on carry no source files: the sources are linked (vigo-hack #1182)
    expect(all.find((c) => c.name.includes('FFmpeg'))!.sourceUrl).toBe('https://ffmpeg.org/releases/ffmpeg-9.0.2.tar.xz')
    expect(all.find((c) => c.name.includes('libusb'))!.sourceUrl).toBe('https://github.com/libusb/libusb/releases/tag/v1.0.27')
    for (const name of ['FFmpeg', 'libusb']) {
      expect(all.find((c) => c.name.includes(name))!.licence, name).toContain('LGPL-2.1')
    }
  })

  it('renders the source statements, the use restrictions and the MIT own-code license', () => {
    render(
      <MemoryRouter>
        <LicencesPage />
      </MemoryRouter>,
    )
    expect(screen.getByText(/Código fuente \(GPL\)/)).toBeTruthy()
    expect(screen.getByText(/restricciones de uso \(Open RAIL-M\)/)).toBeTruthy()
    expect(screen.getByText('Dónde está el código fuente')).toBeTruthy()
    expect(screen.getByText(/Código fuente \(AGPL y LGPL\)/)).toBeTruthy()
    expect(screen.getByText(/El código de Mi Vigo, Carga, Cargadores, Copiloto y del instalador también tiene licencia MIT/)).toBeTruthy()
    expect(screen.getByText(/desde la actualización r27 tiene todos los derechos reservados/)).toBeTruthy()
    expect(screen.getByText(/YouTube Music, Chrome, Waze, Google Play, Android Auto y Speech Recognition & Synthesis son marcas de Google LLC\. VRadio es de su autor/)).toBeTruthy()
    expect(screen.getAllByText('texto de la licencia')).toHaveLength(all.length)
    // a closed program or a service has no «Código fuente»
    const closed = data.groups.filter((g) => g.linkLabel).flatMap((g) => g.components).length
    expect(screen.getAllByText('Página oficial', { selector: 'dt' })).toHaveLength(closed)
    expect(screen.getAllByText('Código fuente', { selector: 'dt' })).toHaveLength(all.length - closed)
  })
})
