/* Practice copy of Cortex Edit Route Assignments (Clifford, Dec 18 2026: "set me up with the simulation so I can test all four parts").
   The board writes the page data to localStorage and opens /practice-cortex.html (same site, behind the PIN). The BRDZ Roster
   bookmark runs on it exactly as on Cortex. Nothing reaches Amazon. */
import type { VaFleetVan } from '../van-affinity/engine'
import type { RosterInputs } from './roster'

export interface PracticeRow { code: string; svc: string; h: string; driver?: string }
export interface PracticeData {
  station: string
  date: string
  label: string
  waves: { time: string; rows: PracticeRow[] }[]
  da: { name: string; hours: string; group: string }[]
  vans: { displayName: string; badges: string[]; group: string }[]
}
export const PRACTICE_KEY = 'brdz-practice'

const clock = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const vanList = (fleet: VaFleetVan[]) => fleet.filter((v) => v.type && !v.grounded).map((v) => ({ displayName: `#${v.vanNo || '?'} ${v.name} - ${v.vin4} - M`, badges: v.lastResort ? ['Last Resort'] : [], group: 'Available' }))

/* Night roster: tomorrow's empty blocks (Cycle 0 included, as on Cortex) and every scheduled driver. */
export function nightPractice(inp: RosterInputs, fleet: VaFleetVan[]): PracticeData {
  const byStart = new Map<number, PracticeRow[]>()
  for (const [svc, , start, , , n] of inp.routes?.set ?? []) {
    const list = byStart.get(Number(start)) ?? []
    for (let i = 0; i < Number(n || 0); i++) list.push({ code: '', svc, h: '10h' })
    byStart.set(Number(start), list)
  }
  const waves = [...byStart.entries()].sort((a, b) => a[0] - b[0]).map(([m, rows]) => ({ time: clock(m), rows }))
  const da = inp.drivers.map((d) => ({ name: d.name, hours: '30h/60h', group: 'Available' }))
  return { station: inp.station, date: inp.tomorrowDate, label: 'night roster (Step 1)', waves, da, vans: vanList(fleet) }
}

/* Morning: today's routes with their drivers; drivers with a Driver shift but no route are "Available" (no block), as on Cortex. */
export function morningPractice(station: string, date: string, routes: { code: string; svc: string; driver: string }[], free: string[], fleet: VaFleetVan[]): PracticeData {
  const onRoute = routes.map((r) => r.driver).filter(Boolean)
  const da = [...free.map((name) => ({ name, hours: '30h/60h', group: 'Available' })), ...onRoute.map((name) => ({ name, hours: '40h/60h', group: 'Assigned to an overlapping block' }))]
  return { station, date, label: 'morning swaps (Step 3)', waves: [{ time: '10:05 AM', rows: routes.map((r) => ({ code: r.code, svc: r.svc, h: '10h', driver: r.driver })) }], da, vans: vanList(fleet) }
}

export function openPractice(data: PracticeData) {
  try { localStorage.setItem(PRACTICE_KEY, JSON.stringify(data)) } catch { /* blocked */ }
  window.open(`/practice-cortex.html?date=${encodeURIComponent(data.date)}`, '_blank')
}
