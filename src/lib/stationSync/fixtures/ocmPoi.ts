// Builders for raw Open Charge Map /v3/poi documents (compact=false), for the re-sync's tests. Synthetic: none of this is a
// copy of a real listing. The shape is what OCM returns and what supabase/functions/_shared/ocmStations.ts normalises.

export type PlugName = 'ccs2' | 'type2' | 'type2_socket' | 'chademo' | 'ccs1' | 'type1' | 'gbt' | 'tesla'

const PLUGS: Record<PlugName, { id: number; title: string }> = {
  ccs2: { id: 33, title: 'CCS (Type 2)' },
  type2: { id: 1036, title: 'Type 2 (Tethered Connector)' },
  type2_socket: { id: 25, title: 'Type 2 (Socket Only)' },
  chademo: { id: 2, title: 'CHAdeMO' },
  ccs1: { id: 32, title: 'CCS (Type 1)' },
  type1: { id: 1, title: 'Type 1 (J1772)' },
  gbt: { id: 1038, title: 'GB/T AC (Chinese Standard)' },
  tesla: { id: 30, title: 'Tesla (Roadster)' },
}

export interface PlugSpec {
  plug: PlugName
  kw?: number
  /** OCM CurrentTypeID: 10 AC single phase, 20 AC three phase, 30 DC. Defaults by plug. */
  currentTypeId?: number
  status?: number
  quantity?: number
}

export interface PoiSpec {
  id: number
  title: string
  operator?: string | null
  town?: string | null
  lat: number
  lng: number
  address?: string | null
  /** OCM StatusTypeID: 50 operational (default), 200 removed (decommissioned), 150 planned... */
  status?: number
  usageTypeId?: number
  verified?: string
  plugs: PlugSpec[]
}

function defaultCurrent(plug: PlugName): number {
  return plug === 'ccs2' || plug === 'ccs1' || plug === 'chademo' || plug === 'tesla' ? 30 : 20
}

export function ocmPoi(spec: PoiSpec): Record<string, unknown> {
  return {
    ID: spec.id,
    StatusType: { ID: spec.status ?? 50 },
    UsageType: { ID: spec.usageTypeId ?? 4 },
    OperatorInfo: spec.operator ? { ID: 5000 + spec.id, Title: spec.operator } : { ID: 1, Title: '(Unknown Operator)' },
    DateLastVerified: spec.verified ?? '2026-06-01T12:00:00Z',
    AddressInfo: {
      Title: spec.title,
      AddressLine1: spec.address === undefined ? 'Ruta 1 Km 10' : spec.address,
      Town: spec.town === undefined ? 'Montevideo' : spec.town,
      Latitude: spec.lat,
      Longitude: spec.lng,
      Country: { ISOCode: 'UY' },
    },
    Connections: spec.plugs.map((p, i) => ({
      ID: spec.id * 10 + i,
      ConnectionTypeID: PLUGS[p.plug].id,
      ConnectionType: { ID: PLUGS[p.plug].id, Title: PLUGS[p.plug].title },
      CurrentTypeID: p.currentTypeId ?? defaultCurrent(p.plug),
      PowerKW: p.kw ?? 0,
      StatusTypeID: p.status ?? 50,
      Quantity: p.quantity ?? 1,
    })),
  }
}
