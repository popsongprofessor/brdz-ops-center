import { SHEETS } from '../../config/endpoints'
import type { StationId } from '../../config/stations'
import { FETCH_TIMEOUT_MS } from '../../config/timing'
import { SheetError, fetchSheetObjects } from '../../lib/gviz'
import { fleetFromRows, recommend, routesFromSnapshot, type VaOverride, type VaResult } from './engine'

export interface VanModel {
  result: VaResult
  snapAt: number
  snapMode: string
  fleetAt: string
  cortexAt: string
  histDays: number
  builtAt: number
}

export async function loadVanAffinity(station: StationId, today: string, overrides: VaOverride[]): Promise<VanModel> {
  let snaps: Record<string, string>[]
  let fleetRows: Record<string, string>[]
  let historyRows: Record<string, string>[]
  try {
    ;[snaps, fleetRows, historyRows] = await Promise.all([
      fetchSheetObjects(SHEETS.lateRts, 'Snapshots', { timeoutMs: FETCH_TIMEOUT_MS.vanAffinity, mustHave: 'station' }),
      fetchSheetObjects(SHEETS.vanAffinity, 'Fleet', { timeoutMs: FETCH_TIMEOUT_MS.vanAffinity, mustHave: 'vin4' }),
      fetchSheetObjects(SHEETS.vanAffinity, 'VanHistory', { timeoutMs: FETCH_TIMEOUT_MS.vanAffinity, mustHave: 'vin4' }),
    ])
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (err instanceof SheetError && /not csv|HTTP|missing/.test(message)) throw new Error(/missing/.test(message) ? message : 'not shared')
    throw err instanceof Error ? err : new Error(message)
  }
  const candidates = snaps.filter((row) => String(row.station).toUpperCase() === station && row.date === today && String(row.status).toLowerCase() === 'ok')
    .sort((a, b) => (Number(b.pulledat) || 0) - (Number(a.pulledat) || 0))
  let snap: { routes?: { code?: string; driver?: string; transporterIds?: string[]; svc?: string; serviceTypeName?: string; nurseryLevel?: number }[]; pulledAt?: number; mode?: string } | null = null
  let snapRow: Record<string, string> | null = null
  for (const row of candidates) {
    const parts = Number(row.parts) || 1
    const chunks: string[] = []
    for (let i = 1; i <= parts; i++) chunks.push(row[`json${i}`] || '')
    try {
      const parsed = JSON.parse(chunks.join('')) as { routes?: { code?: string }[]; pulledAt?: number; mode?: string }
      if (parsed.routes?.length) { snap = parsed; snapRow = row; break }
    } catch { /* keep looking */ }
  }
  if (!snap || !snapRow) throw new Error('NO_ROUTES')
  const fleet = fleetFromRows(fleetRows, station)
  if (!fleet.length) throw new Error('NO_FLEET')
  const history = historyRows.filter((row) => String(row.station).toUpperCase() === station).map((row) => ({ date: row.date ?? '', tid: row.transporter_id ?? '', name: row.driver_name ?? '', vin4: row.vin4 ?? '' }))
  const result = recommend({ today, routes: routesFromSnapshot(snap), fleet, history, overrides })
  const stationFleet = fleetRows.filter((row) => String(row.station).toUpperCase() === station)
  const fleetAt = stationFleet.reduce((max, row) => (row.updated_at && row.updated_at > max ? row.updated_at : max), '')
  const cortexAt = stationFleet.reduce((max, row) => (row.cortex_read_at && row.cortex_read_at > max ? row.cortex_read_at : max), '')
  const histDays = Object.keys(history.reduce<Record<string, 1>>((map, row) => { if (row.date >= result.window.from && row.date < today) map[row.date] = 1; return map }, {})).length
  return { result, snapAt: Number(snap.pulledAt) || Number(snapRow.pulledat) || 0, snapMode: snap.mode || snapRow.mode || '', fleetAt, cortexAt, histDays, builtAt: Date.now() }
}
