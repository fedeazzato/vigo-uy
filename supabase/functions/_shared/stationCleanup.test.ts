// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { cleanStationName, labelsForOperator, operatorBase, operatorKey, townFor, withoutCounter } from './stationCleanup'
import { canonicalUyCity, UY_CITIES } from './uyCities'
import { NAME_PAIRS, UNTOUCHED } from './fixtures/nameCleanupPairs'
import { LIVE_NAMES } from './fixtures/liveOperatorNames'

// The operator title OCM carries for each network of the seed (specs/charging-stations-seed.md). `otro` rows had no operator.
const OPERATOR: Record<string, string | null> = {
  ute: 'UTE',
  eone: 'EONE',
  dmc: 'DMC',
  evergo: 'Evergo',
  'eve-move': 'Eve Move',
  nes: 'NES Charge',
  umt: 'UMT EV Charge',
  otro: null,
}
const clean = (name: string, operator: string | null) => cleanStationName(name, operator).name

describe('cleanStationName: the 59 name pairs reviewed in migration 0035', () => {
  it('has the 59 pairs and the 150 untouched seed rows (130 distinct)', () => {
    expect(NAME_PAIRS).toHaveLength(59)
    expect(UNTOUCHED).toHaveLength(130)
  })

  it.each(NAME_PAIRS.map((p) => [p.network, p.before, p.after]))('%s: "%s" -> "%s"', (network, before, after) => {
    expect(clean(before, OPERATOR[network])).toBe(after)
  })

  it('leaves every other seeded name exactly as it was', () => {
    for (const u of UNTOUCHED) expect(clean(u.name, OPERATOR[u.network]), `${u.network}: ${u.name}`).toBe(u.name)
  })

  it('does not depend on how the operator spells its title', () => {
    const spellings: Record<string, string[]> = {
      ute: ['UTE', 'UTE Uruguay', 'ute'],
      eone: ['EOne', 'EONE', 'eOne S.A.'],
      dmc: ['DMC', 'DMC S.A.'],
      evergo: ['Evergo', 'Evergo S.A.', 'EVERGO'],
      'eve-move': ['Eve Move', 'EVE Move', 'EVE Move S.R.L.'],
    }
    for (const p of NAME_PAIRS) {
      for (const title of spellings[p.network] ?? []) {
        expect(clean(p.before, title), `${title}: ${p.before}`).toBe(p.after)
      }
    }
  })
})

describe('cleanStationName: edge cases', () => {
  it('strips the longest label first, so "UTE Uruguay" leaves no dangling "Uruguay"', () => {
    expect(clean('UTE Uruguay Joanicó', 'UTE')).toBe('Joanicó')
    expect(clean('[UTE Uruguay] Ta-Ta Rocha', 'UTE')).toBe('Ta-Ta Rocha')
    expect(clean('ute uruguay Pinamar', 'UTE')).toBe('Pinamar')
  })

  it('treats [EOne], [EONE], EONE and eOne alike, brackets or not', () => {
    for (const before of ['[EOne] Axion Valdense', '[EONE] Axion Valdense', 'EONE Axion Valdense', 'eOne Axion Valdense']) {
      expect(clean(before, 'EONE')).toBe('Axion Valdense')
    }
  })

  it("never strips another operator's word: a name that starts with it stays", () => {
    expect(clean('EVE Zonamerica', 'Evergo')).toBe('EVE Zonamerica')
    expect(clean('UTE Joanicó', 'EONE')).toBe('UTE Joanicó')
    expect(clean('[DMC] Estación Mercedes', 'UTE')).toBe('[DMC] Estación Mercedes')
  })

  it('never strips without an operator', () => {
    expect(clean('UTE Joanicó', null)).toBe('UTE Joanicó')
    expect(clean('[Evergo] Shopping', null)).toBe('[Evergo] Shopping')
  })

  it('keeps brand and host names', () => {
    expect(clean('Ancap Rocha', 'UTE')).toBe('Ancap Rocha')
    expect(clean('TaTa Tacuarembó', 'UTE')).toBe('TaTa Tacuarembó')
    expect(clean('Estación Mercedes', 'DMC')).toBe('Estación Mercedes')
    expect(clean('Terminal Piriápolis', 'UTE')).toBe('Terminal Piriápolis')
  })

  it('only strips a whole word', () => {
    expect(clean('UTEX Foo', 'UTE')).toBe('UTEX Foo')
    expect(clean('Utensilios', 'UTE')).toBe('Utensilios')
  })

  it('collapses double spaces and trims, also when nothing is stripped', () => {
    expect(clean('UTE Terminal del Cerro  2', 'UTE')).toBe('Terminal del Cerro 2')
    expect(clean('Playa   Pascual ', 'Eve Move')).toBe('Playa Pascual')
  })

  it('never returns an empty name: a name that is only the label is kept', () => {
    expect(cleanStationName('UTE', 'UTE')).toEqual({ name: 'UTE', removed: null })
    expect(cleanStationName('[UTE]', 'UTE')).toEqual({ name: '[UTE]', removed: null })
  })

  it('strips one prefix only, and reports it', () => {
    expect(clean('[UTE] UTE Centro', 'UTE')).toBe('UTE Centro')
    expect(cleanStationName('[EOne] Axion Valdense', 'EONE').removed).toBe('[EOne]')
    expect(cleanStationName('UTE Joanicó', 'UTE').removed).toBe('UTE')
  })

  it('works for operators of any country: its own title, without its legal form', () => {
    expect(clean('YPF Punto Eléctrico Colón', 'YPF')).toBe('Punto Eléctrico Colón')
    expect(clean('[Shell Recharge] Porto Alegre Centro', 'Shell Recharge')).toBe('Porto Alegre Centro')
    expect(clean('Copel Curitiba', 'Copel S.A.')).toBe('Curitiba')
    expect(clean('Enel X Way Argentina Palermo', 'Enel X Way')).toBe('Palermo')
    // Another operator's name in the title is not this operator's tag.
    expect(clean('Shell Recharge Colón', 'YPF')).toBe('Shell Recharge Colón')
  })
})

describe('labelsForOperator', () => {
  it('lists the title, its short forms and country variants, longest first', () => {
    const labels = labelsForOperator('UTE')
    expect(labels).toContain('UTE')
    expect(labels).toContain('UTE Uruguay')
    expect(labels.indexOf('UTE Uruguay')).toBeLessThan(labels.indexOf('UTE'))
    expect(labelsForOperator('Eve Move')).toEqual(expect.arrayContaining(['Eve Move', 'EVE']))
    expect(labelsForOperator(null)).toEqual([])
    expect(labelsForOperator('  ')).toEqual([])
  })
})

describe('withoutCounter', () => {
  it('drops a numbering of posts, never the whole name', () => {
    expect(withoutCounter('Car One 1/4')).toBe('Car One')
    expect(withoutCounter('Car One 2 de 4')).toBe('Car One')
    expect(withoutCounter('Car One (3/4)')).toBe('Car One')
    expect(withoutCounter('Car One - 4/4')).toBe('Car One')
    expect(withoutCounter('Car One 2')).toBe('Car One')
    expect(withoutCounter('Car One')).toBe('Car One')
    expect(withoutCounter('Parada 5')).toBe('Parada')
    expect(withoutCounter('7')).toBe('7')
  })
})

describe('townFor', () => {
  it('takes UY_CITIES casing for Uruguay, accent- and case-insensitively', () => {
    expect(townFor('PAYSANDU', 'UY')).toBe('Paysandú')
    expect(townFor(' punta del este ', 'UY')).toBe('Punta del Este')
  })

  it('passes a town that is not in the list through as OCM wrote it, and every other country as it is', () => {
    expect(townFor('Paso Carrasco', 'UY')).toBe('Paso Carrasco')
    expect(townFor('Colón', 'AR')).toBe('Colón')
    expect(townFor('PAYSANDU', 'AR')).toBe('PAYSANDU')
    expect(townFor(null, 'UY')).toBeNull()
    expect(townFor('   ', 'UY')).toBeNull()
  })

  it('canonicalUyCity knows the whole list', () => {
    for (const city of UY_CITIES) expect(canonicalUyCity(city)).toBe(city)
    expect(canonicalUyCity('Atlantis')).toBeNull()
  })
})

describe('real OCM operator titles (the live function, 2026-12-03)', () => {
  it('has names from every area and the titles that failed first', () => {
    expect(LIVE_NAMES.length).toBeGreaterThan(80)
    const titles = new Set(LIVE_NAMES.map((n) => n.operator))
    for (const t of ['DMC Mobility', 'eOne (UY)', 'UTE (Uruguay)', 'YPF (AR)', 'Chargebox (AR)', 'ETIA Charge (AR)', 'Shell Recharge (AR)', 'Zletric']) {
      expect(titles.has(t), t).toBe(true)
    }
    expect(new Set(LIVE_NAMES.map((n) => n.area)).size).toBeGreaterThanOrEqual(4)
  })

  it.each(LIVE_NAMES.map((n) => [n.operator ?? 'no operator', n.raw, n.expected]))('%s: "%s" -> "%s"', (operator, raw, expected) => {
    expect(clean(raw, operator === 'no operator' ? null : operator)).toBe(expected)
  })

  it('the cases that were missed live now work', () => {
    expect(clean('[DMC] Estación Camino Carrasco', 'DMC Mobility')).toBe('Estación Camino Carrasco')
    expect(clean('[eOne] Disa General Artigas', 'eOne (UY)')).toBe('Disa General Artigas')
    expect(clean('[eOne] Alberdi/Cooper', 'eOne (UY)')).toBe('Alberdi/Cooper')
    expect(clean('[eOne] Café Tenis San Nicolás', 'eOne (UY)')).toBe('Café Tenis San Nicolás')
    expect(clean('[UTE] Estación Valencia', 'UTE (Uruguay)')).toBe('Estación Valencia')
    expect(clean('[YPF] Autopista La Plata - Buenos Aires - Norte', 'YPF (AR)')).toBe('Autopista La Plata - Buenos Aires - Norte')
    expect(clean("[ChargeBox] McDonald's Berazategui", 'Chargebox (AR)')).toBe("McDonald's Berazategui")
    expect(clean('[ETIA] Parque Avellaneda Shopping', 'ETIA Charge (AR)')).toBe('Parque Avellaneda Shopping')
  })
})

describe('labels from the operator title as OCM carries it', () => {
  it('drops a trailing (UY) / (AR) / (Uruguay) and a legal form', () => {
    expect(operatorBase('eOne (UY)')).toBe('eOne')
    expect(operatorBase('UTE (Uruguay)')).toBe('UTE')
    expect(operatorBase('YPF (AR)')).toBe('YPF')
    expect(operatorBase('Evergo S.A. (UY)')).toBe('Evergo')
    expect(operatorBase(null)).toBe('')
    expect(operatorKey('YPF (AR)')).toBe(operatorKey('YPF'))
    expect(operatorKey('Chargebox (AR)')).toBe(operatorKey('ChargeBox'))
    expect(operatorKey('YPF')).not.toBe(operatorKey('Shell Recharge (AR)'))
    expect(operatorKey(null)).toBeNull()
  })

  it('adds the base title, the title without its generic trailing words, and a leading acronym', () => {
    expect(labelsForOperator('DMC Mobility')).toEqual(expect.arrayContaining(['DMC Mobility', 'DMC']))
    expect(labelsForOperator('ETIA Charge (AR)')).toEqual(expect.arrayContaining(['ETIA Charge', 'ETIA']))
    expect(labelsForOperator('UMT EV Charge')).toEqual(expect.arrayContaining(['UMT EV Charge', 'UMT EV', 'UMT']))
    expect(labelsForOperator('Shell Recharge (AR)')).toEqual(expect.arrayContaining(['Shell Recharge', 'Shell']))
    expect(labelsForOperator('Enel X Way Energía')).toEqual(expect.arrayContaining(['Enel X Way Energía', 'Enel X Way']))
    expect(labelsForOperator('DMC Mobility Uruguay')).toContain('DMC')
    expect(labelsForOperator('eOne (UY)')).toEqual(expect.arrayContaining(['eOne', 'eOne Uruguay']))
  })

  it('never makes a label of an ordinary leading word, nor one shorter than 2 characters', () => {
    expect(labelsForOperator('Zeta Uno (BR)')).not.toContain('Zeta')
    expect(labelsForOperator('Plug Verde')).not.toContain('Plug')
    expect(labelsForOperator('X Charge')).toEqual(expect.not.arrayContaining(['X']))
  })

  it('compares case-insensitively with accents folded', () => {
    expect(clean('[ENERGIA NORTE] Plaza', 'Energía Norte')).toBe('Plaza')
    expect(clean('[energía norte] Plaza', 'Energia Norte')).toBe('Plaza')
    expect(clean('ÉTIA Plaza', 'Etia Charge')).toBe('Plaza')
  })

  it('takes a separator after a plain label with it, and only a separator followed by a space', () => {
    expect(clean('YPF - Figueroa Alcorta', 'YPF (AR)')).toBe('Figueroa Alcorta')
    expect(clean('Shell Recharge | Shopping Recoleta', 'Shell Recharge (AR)')).toBe('Shopping Recoleta')
    expect(clean('YPF: Ruta 9', 'YPF')).toBe('Ruta 9')
    expect(clean('YPF-Ruta 9', 'YPF')).toBe('YPF-Ruta 9')
    expect(clean('YPF -', 'YPF')).toBe('YPF -')
    expect(clean('Zletric - Posto SIM Retro', 'Zletric')).toBe('Posto SIM Retro')
  })

  it("keeps every safety rule with real titles: only the POI's own operator, brands and hosts, no operator", () => {
    expect(clean('[YPF] Autopista Norte', 'ETIA Charge (AR)')).toBe('[YPF] Autopista Norte')
    expect(clean('Electrolinera UTE Plaza Jackson', 'UTE (Uruguay)')).toBe('Electrolinera UTE Plaza Jackson')
    for (const brand of ['Estación Mercedes', 'Terminal Piriápolis', 'Ancap Rocha', 'TaTa Tacuarembó', 'Ta-Ta Rocha']) {
      expect(clean(brand, 'DMC Mobility')).toBe(brand)
      expect(clean(brand, 'eOne (UY)')).toBe(brand)
      expect(clean(brand, 'UTE (Uruguay)')).toBe(brand)
    }
    expect(clean('[DMC] Estación Camino Carrasco', null)).toBe('[DMC] Estación Camino Carrasco')
    expect(clean('DMC Mobility', 'DMC Mobility')).toBe('DMC Mobility') // only the label: kept
    expect(clean('[DMC] Estación  Camino   Carrasco', 'DMC Mobility')).toBe('Estación Camino Carrasco')
  })
})
