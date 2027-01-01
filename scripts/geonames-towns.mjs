// Prints the SQL that fills public.route_reach_towns (specs/route-reach.md, #313) from GeoNames (https://www.geonames.org, CC BY 4.0).
// Run by hand: download into an empty folder, print, and put the output in a NEW migration.
//   for UY, AR, BR, PY and CL:
//     https://download.geonames.org/export/dump/<CC>.zip                  unpacked as <folder>/<CC>/<CC>.txt
//     https://download.geonames.org/export/dump/alternatenames/<CC>.zip   unpacked as <folder>/alt/<CC>/<CC>.txt
//   node scripts/geonames-towns.mjs <folder> <date of the files> > towns.sql          (the counts go to stderr)
//
// What is taken: in Uruguay every settlement, hamlets, neighbourhoods and hot springs included. Abroad, towns of 1,000 people or seats of
// a department within 900 km of the middle of Uruguay, and cities of 50,000 people further away.
import fs from 'node:fs'
import path from 'node:path'

const [, , folder, date] = process.argv
if (!folder || !/^\d{4}-\d\d-\d\d$/.test(date ?? '')) {
  console.error('usage: node scripts/geonames-towns.mjs <folder> <YYYY-MM-DD>')
  process.exit(2)
}

const NEAR_KM = 900
const MIDDLE = [-32.8, -56]
const COUNTRIES = { UY: 'Uruguay', AR: 'Argentina', BR: 'Brasil', PY: 'Paraguay', CL: 'Chile' }

// GeoNames' admin1 codes, in Spanish. A capital that is its own district has no region: its country tells it apart.
const table = (s) => Object.fromEntries(s.split('|').map((x) => x.split('=')))
const REGIONS = {
  UY: table(
    '01=Artigas|02=Canelones|03=Cerro Largo|04=Colonia|05=Durazno|06=Flores|07=Florida|08=Lavalleja|09=Maldonado|10=Montevideo|' +
      '11=Paysandú|12=Río Negro|13=Rivera|14=Rocha|15=Salto|16=San José|17=Soriano|18=Tacuarembó|19=Treinta y Tres'
  ),
  AR: table(
    '01=Buenos Aires|02=Catamarca|03=Chaco|04=Chubut|05=Córdoba|06=Corrientes|07=|08=Entre Ríos|09=Formosa|10=Jujuy|11=La Pampa|' +
      '12=La Rioja|13=Mendoza|14=Misiones|15=Neuquén|16=Río Negro|17=Salta|18=San Juan|19=San Luis|20=Santa Cruz|21=Santa Fe|' +
      '22=Santiago del Estero|23=Tierra del Fuego|24=Tucumán'
  ),
  BR: table(
    '01=Acre|02=Alagoas|03=Amapá|04=Amazonas|05=Bahía|06=Ceará|07=|08=Espírito Santo|11=Mato Grosso del Sur|13=Maranhão|' +
      '14=Mato Grosso|15=Minas Gerais|16=Pará|17=Paraíba|18=Paraná|20=Piauí|21=Río de Janeiro|22=Río Grande del Norte|' +
      '23=Río Grande del Sur|24=Rondonia|25=Roraima|26=Santa Catarina|27=San Pablo|28=Sergipe|29=Goiás|30=Pernambuco|31=Tocantins'
  ),
  PY: table(
    '01=Alto Paraná|02=Amambay|04=Caaguazú|05=Caazapá|06=Central|07=Concepción|08=Cordillera|10=Guairá|11=Itapúa|12=Misiones|' +
      '13=Ñeembucú|15=Paraguarí|16=Presidente Hayes|17=San Pedro|19=Canindeyú|22=|23=Alto Paraguay|24=Boquerón'
  ),
  CL: table(
    "01=Valparaíso|02=Aysén|03=Antofagasta|04=La Araucanía|05=Atacama|06=Biobío|07=Coquimbo|08=O'Higgins|10=Magallanes|11=Maule|" +
      '12=Región Metropolitana|14=Los Lagos|15=Tarapacá|16=Arica y Parinacota|17=Los Ríos|18=Ñuble'
  ),
}

// General Enrique Martínez (La Charqueada): GeoNames says Rocha, Wikidata (Q655264) Treinta y Tres.
const REGION_FIXES = { 3442528: 'Treinta y Tres' }

// Not in GeoNames. Position from Wikidata (CC0), Q1800382. A negative id is ours.
const EXTRA = [[-1, 'Lago Merín', 'Cerro Largo', 'Uruguay', '-32.7432', '-53.2615', 0, 'laguna merin']]

// As foldPlace in supabase/functions/_shared/reachPlaces.ts; the numbers as its ALIASES write them.
const NUMBERS = [
  ['dieciocho de ', '18 de '],
  ['diecinueve de ', '19 de '],
  ['veinticinco de ', '25 de '],
]
const fold = (text) => {
  const t = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  const number = NUMBERS.find(([word]) => t.startsWith(word))
  return number ? number[1] + t.slice(number[0].length) : t
}

const RAD = Math.PI / 180
function km([lat1, lng1], [lat2, lng2]) {
  const a =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lng2 - lng1) * RAD) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(a))
}

function wanted(cc, kind, code, name, people, at) {
  // Of the resorts only the hot springs: the others are hotels and beaches.
  if (kind === 'S') return cc === 'UY' && code === 'RSRT' && name.startsWith('Termas ')
  // Abandoned, destroyed or historical places.
  if (kind !== 'P' || ['PPLH', 'PPLQ', 'PPLW', 'PPLCH'].includes(code)) return false
  if (cc === 'UY') return true
  if (code === 'PPLX') return false
  if (km(MIDDLE, at) > NEAR_KM) return people >= 50_000
  return people >= 1000 || code === 'PPLC' || code.startsWith('PPLA')
}

const rows = (...file) =>
  fs
    .readFileSync(path.join(folder, ...file), 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.split('\t'))

const towns = [...EXTRA]
for (const cc of Object.keys(COUNTRIES)) {
  const names = new Map()
  for (const [, id, lang, name, , , , historic] of rows('alt', cc, `${cc}.txt`))
    if (historic !== '1' && ['', 'es', 'pt'].includes(lang))
      names.set(id, [...(names.get(id) ?? []), { lang, text: fold(name) }])
  const before = towns.length
  for (const r of rows(cc, `${cc}.txt`)) {
    const [id, name] = r
    const at = [Number(r[4]), Number(r[5])]
    const people = Number(r[14])
    if (!wanted(cc, r[6], r[7], name, people, at)) continue
    const region = REGION_FIXES[id] ?? REGIONS[cc][r[10]]
    if (region === undefined) {
      console.error(`left out, no region: ${id} ${name} ${cc}.${r[10]}`)
      continue
    }
    const own = fold(name)
    // Far away only the Spanish ones: the rest are old or local names that here mean another place.
    const far = km(MIDDLE, at) > NEAR_KM
    const said = (names.get(id) ?? []).filter((x) => !far || x.lang === 'es').map((x) => x.text)
    const others = [...new Set(said)].filter((x) => x !== own && x.length >= 3 && x.length <= 60)
    towns.push([Number(id), name, region, COUNTRIES[cc], at[0].toFixed(4), at[1].toFixed(4), people, others.sort().join(',')])
  }
  console.error(`${cc}: ${towns.length - before}`)
}
console.error(`total: ${towns.length}`)

const lines = towns
  .sort((a, b) => a[0] - b[0])
  .map(([id, name, ...rest]) => {
    const line = [id, name, fold(name), ...rest].join('\t')
    if (/[$\\]/.test(line)) throw new Error(`cannot be quoted: ${line}`)
    return line
  })

process.stdout.write(`-- ${lines.length} towns, printed by scripts/geonames-towns.mjs from GeoNames (https://www.geonames.org), files of ${date}, CC BY 4.0
-- (https://creativecommons.org/licenses/by/4.0/). Changes: a selection, the regions' names in Spanish, one town added and one region corrected from Wikidata (CC0).
-- Tabs between: id, name, folded, region, country, lat, lng, people (0 = not known), other names.
truncate public.route_reach_towns;
insert into public.route_reach_towns (id, name, folded, region, country, lat, lng, people, others)
select f[1]::integer, f[2], f[3], nullif(f[4], ''), f[5], f[6]::double precision, f[7]::double precision, f[8]::integer,
  case when f[9] = '' then '{}'::text[] else string_to_array(f[9], ',') end
from regexp_split_to_table($towns$${lines.join('\n')}$towns$, E'\\r?\\n') as l, string_to_array(l, E'\\t') as f;
`)
