import type { TripLog } from '../types'

function escapeCsvValue(value: string | number | null | undefined): string {
  let str = value == null ? '' : String(value)
  // Formula-injection guard: a cell starting with =, +, -, @, tab or CR runs
  // as a formula in Excel/Sheets, so prefix a quote to force literal text.
  // Only for values that were strings — a numeric -500 must stay -500.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) str = `'${str}`
  if (/["\n,]/.test(str)) return `"${str.replace(/"/g, '""')}"`
  return str
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(escapeCsvValue).join(','))
  return lines.join('\r\n')
}

/** The CSV's text as a file: the BOM first, so Excel reads it as UTF-8 (otherwise accented characters get mangled). */
export function csvFileText(csvContent: string): string {
  return '﻿' + csvContent
}

export function downloadCsv(filename: string, csvContent: string) {
  downloadBlob(filename, new Blob([csvFileText(csvContent)], { type: 'text/csv;charset=utf-8;' }))
}

/** Hands a file to the browser's download. The address is released a minute later: some browsers read it after the click returns. */
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** «viajes.csv»: the person's published trips, one builder for the dashboard's «Exportar viajes» and «Descargar mis datos». */
export function tripLogsCsv(trips: TripLog[]): string {
  const headers = [
    'Fecha',
    'Título',
    'Origen',
    'Destino',
    'Distancia (km)',
    'Modelo',
    'Batería al salir (%)',
    'Batería al llegar (%)',
    'Velocidad media (km/h)',
    'Consumo (kWh/100 km)',
    'Climatizador (% del tiempo)',
    'Temperatura afuera (°C)',
    'Calificación',
    'Paradas de carga',
    'Notas',
    'Público',
  ]
  const rows = trips.map((t) => [
    t.trip_date,
    t.title,
    t.origin,
    t.destination,
    t.distance_km,
    t.model,
    t.starting_charge_percentage,
    t.ending_charge_percentage,
    t.average_speed_kmh,
    t.consumption_kwh_100km ?? null,
    t.climate_pct ?? null,
    t.outside_temp_c ?? null,
    t.rating,
    JSON.stringify(t.charging_stops ?? []),
    t.notes,
    t.is_public ? 'Sí' : 'No',
  ])
  return toCsv(headers, rows)
}
