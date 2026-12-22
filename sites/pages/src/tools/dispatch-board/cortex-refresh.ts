import type { VaFleetVan, VaRow } from '../van-affinity/engine'

/* Step 4 failsafe (Clifford, Dec 22 2026): when the night roster wasn't saved into Cortex, refresh drivers and vans from Edit Route
   Assignments. The BRDZ Roster bookmark, pressed on Cortex Dispatch with no roster copied, reads the page (read only) and copies
   { app: 'brdz-cortex-read', station, date, rows: [{ code, drivers: [names], van: 'Cortex van label' }] }. A route with no van in
   Cortex keeps the van already on the board. */
export interface CortexReadRow { code: string; drivers: string[]; van: string }
export interface CortexRead { app: 'brdz-cortex-read'; station: string; date: string; at: number; rows: CortexReadRow[] }

export function parseCortexRead(text: string): CortexRead | null {
  try {
    const j = JSON.parse(String(text || '').trim()) as Partial<CortexRead>
    if (!j || j.app !== 'brdz-cortex-read' || !Array.isArray(j.rows)) return null
    return { app: 'brdz-cortex-read', station: String(j.station || ''), date: String(j.date || ''), at: Number(j.at) || 0,
      rows: j.rows.filter((r) => r && r.code).map((r) => ({ code: String(r.code).toUpperCase(), drivers: Array.isArray(r.drivers) ? r.drivers.map(String).filter(Boolean) : [], van: String(r.van || '') })) }
  } catch { return null }
}

const norm = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Cortex van label ("#9 ARROW - 0191 - EDV", "TITAN_0130_EDV", "#0007") -> the board's van: VIN last 4 first, then name, then number. */
export function matchVan(label: string, fleet: VaFleetVan[]): VaFleetVan | null {
  const l = String(label || '')
  if (!l.trim()) return null
  const byVin = fleet.filter((v) => v.vin4 && new RegExp(`(^|[^0-9])${v.vin4}([^0-9]|$)`).test(l))
  if (byVin.length === 1) return byVin[0]
  const nl = ` ${norm(l)} `
  const byName = fleet.filter((v) => { const n = norm(v.name); return n && !/^\d+$/.test(n) && nl.includes(` ${n} `) })
  if (byName.length === 1) return byName[0]
  if (/(^|[^0-9#])\d{4}([^0-9]|$)/.test(l)) return null   // it shows a VIN that isn't ours: another station's van, even if the number matches
  const num = /^\s*#\s*0*(\d{1,3})\b/.exec(l)?.[1]
  const byNo = num ? fleet.filter((v) => v.vanNo === num) : []
  return byNo.length === 1 ? byNo[0] : null
}

export interface RefreshPlan {
  drivers: Record<string, string>        // route -> driver name(s) from Cortex
  vans: Record<string, string>           // route -> vin4 (only routes where Cortex has a van we know)
  keptVan: string[]                      // routes with no van in Cortex: board van kept
  unknownVan: { code: string; van: string }[]   // Cortex van not in this station's van list
  notOnBoard: string[]                   // Cortex routes the board doesn't list
  noDriver: string[]                     // board routes with no driver in Cortex
}

export function planRefresh(read: CortexRead, rows: VaRow[], fleet: VaFleetVan[]): RefreshPlan {
  const plan: RefreshPlan = { drivers: {}, vans: {}, keptVan: [], unknownVan: [], notOnBoard: [], noDriver: [] }
  const byCode = new Map(read.rows.map((r) => [r.code, r]))
  const board = new Set(rows.map((r) => r.code.toUpperCase()))
  for (const r of read.rows) if (!board.has(r.code)) plan.notOnBoard.push(r.code)
  for (const row of rows) {
    const c = byCode.get(row.code.toUpperCase())
    if (!c) continue
    if (c.drivers.length) plan.drivers[row.code] = c.drivers.join(' + '); else plan.noDriver.push(row.code)
    if (!c.van.trim()) { plan.keptVan.push(row.code); continue }
    const v = matchVan(c.van, fleet)
    if (v) plan.vans[row.code] = v.vin4; else plan.unknownVan.push({ code: row.code, van: c.van })
  }
  return plan
}
