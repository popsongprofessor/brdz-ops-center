/* Step 3 of the Daily Dispatch Board: swaps after VTO / BUD awards (Clifford, Dec 18 2026).
   A driver awarded VTO or BUD comes off their route; a rostered driver with no route (an extra) takes it.
   Everyone who ends the morning without a route gets a BUD or VTO block in Cortex (Edit Route Assignments; blocks after 7 AM are never deleted).
   Dispatch can change every pick. Nothing here writes to Cortex. */
import { nameKey } from './roster'

export interface Award { name: string; tid?: string; code?: string; discord?: string; time?: string; manual?: boolean }
export interface Awards { at: number; vto: Award[]; bud: Award[] }
export interface SchedPerson { name: string; tid: string; label: string }
export interface RouteSeat { code: string; driver: string }

export interface SwapNeed { code: string; from: string; why: 'VTO' | 'BUD'; to: string; suggested: boolean }
export interface SwapPlan {
  needs: SwapNeed[]
  free: string[]          // rostered, no route, not awarded: can take a route
  leftover: string[]      // free drivers not used by a swap: sweepers or stand-up VTO
  blocks: { name: string; kind: 'VTO' | 'BUD'; note: string }[]
  scheduledBud: string[]  // already on a BUD shift in Cortex
}

export const awardsKey = (station: string, day: string) => `brdz-board:awards:${station}:${day}`
export const EMPTY_AWARDS: Awards = { at: 0, vto: [], bud: [] }

/* Today's Cortex schedule (collector ScheduleHistory tab) for one station. */
export function scheduleToday(rows: Record<string, string>[], station: string, day: string): SchedPerson[] {
  const seen = new Set<string>()
  const out: SchedPerson[] = []
  for (const r of rows) {
    if (String(r.station).toUpperCase() !== station || r.date !== day || !r.driver) continue
    if (String(r.status || 'ACTIVE').toUpperCase() !== 'ACTIVE') continue
    const k = nameKey(r.driver) + '|' + String(r.label || '').toUpperCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ name: r.driver, tid: r.tid || '', label: r.label || '' })
  }
  return out
}

const isLabel = (p: SchedPerson, l: string) => String(p.label).trim().toUpperCase() === l

/* Minutes after midnight of the first clock time in a shift name ("Driver - 10:05 AM" -> 605), or null. */
export function labelMinutes(label: string): number | null {
  const m = /(\d{1,2}):(\d{2})\s*([AP])\.?M/i.exec(label)
  if (!m) return null
  let h = Number(m[1]) % 12
  if (/p/i.test(m[3])) h += 12
  return h * 60 + Number(m[2])
}
const NOT_DRIVER = /manag|dispatch|assistant|cycle\s*0|\bc0\b|lead|training|trainer|on-?road|bud|vto|call\s*out|unavailable|maintenance|ride\s*along|office|admin|helper/i
/* A person counts as a route driver when one of today's shifts is the standard Driver shift (not before 9:00 AM) and none is another kind. */
export function isRouteDriver(labels: string[]): boolean {
  const named = labels.map((l) => String(l || '').trim()).filter(Boolean)
  if (named.some((l) => NOT_DRIVER.test(l))) return false
  return named.some((l) => /^driver\b/i.test(l) && !((labelMinutes(l) ?? 600) < 9 * 60))
}

export function planSwaps(routes: RouteSeat[], sched: SchedPerson[], awards: Awards, picks: Record<string, string>, sweepers: string[] = []): SwapPlan {
  const why = new Map<string, 'VTO' | 'BUD'>()
  for (const a of awards.bud) why.set(nameKey(a.name), 'BUD')
  for (const a of awards.vto) why.set(nameKey(a.name), 'VTO')
  const sweep = new Set(sweepers.map(nameKey))
  const onRoute = new Set(routes.map((r) => nameKey(r.driver)).filter(Boolean))
  const scheduledBud = sched.filter((p) => isLabel(p, 'BUD')).map((p) => p.name)
  /* Clifford Dec 18 2026: ORE trainers ("Training" shift, Rider block) ride with a first-route driver, so they never cover another route. */
  const ore = (p: SchedPerson) => /^\s*training\b|on-?road experience/i.test(p.label)
  const already = new Set(sched.filter((p) => isLabel(p, 'BUD') || isLabel(p, 'VTO') || ore(p)).map((p) => nameKey(p.name)))

  /* Clifford Dec 18 2026: "drivers without a route" = only people whose shift today is the standard Driver shift (Cycle 1, e.g. 10:05 AM).
     Anyone with another shift (Management, Dispatch, Assistant Dispatcher, Cycle 0, Lead DA, Training, ...) is left out. */
  const labels = new Map<string, string[]>()
  for (const p of sched) { const k = nameKey(p.name); labels.set(k, (labels.get(k) || []).concat(p.label)) }
  const free: string[] = []
  const seen = new Set<string>()
  for (const p of sched) {
    const k = nameKey(p.name)
    if (seen.has(k) || onRoute.has(k) || why.has(k) || already.has(k) || sweep.has(k)) continue
    if (!isRouteDriver(labels.get(k) || [])) continue
    seen.add(k)
    free.push(p.name)
  }
  free.sort((a, b) => a.localeCompare(b))

  const needs: SwapNeed[] = routes.filter((r) => r.driver && why.has(nameKey(r.driver)))
    .map((r) => ({ code: r.code, from: r.driver, why: why.get(nameKey(r.driver))!, to: picks[r.code] ?? '', suggested: false }))
  const taken = new Set(needs.map((n) => nameKey(n.to)).filter(Boolean))
  // Also count hand-made driver changes on other routes as taken.
  for (const [code, name] of Object.entries(picks)) if (!needs.some((n) => n.code === code) && name) taken.add(nameKey(name))
  const pool = free.filter((n) => !taken.has(nameKey(n)))
  for (const n of needs) {
    if (n.to) continue
    const next = pool.shift()
    if (next) { n.to = next; n.suggested = true; taken.add(nameKey(next)) }
  }
  const leftover = free.filter((n) => !taken.has(nameKey(n)))

  const blocks: SwapPlan['blocks'] = []
  for (const a of awards.vto) blocks.push({ name: a.name, kind: 'VTO', note: routeNote(a.name, needs) })
  for (const a of awards.bud) if (why.get(nameKey(a.name)) === 'BUD') blocks.push({ name: a.name, kind: 'BUD', note: routeNote(a.name, needs) })
  blocks.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
  return { needs: needs.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true })), free, leftover, blocks, scheduledBud }
}

function routeNote(name: string, needs: SwapNeed[]) {
  const n = needs.find((x) => nameKey(x.from) === nameKey(name))
  return n ? `off ${n.code}${n.to ? `, ${n.to} takes it` : ', route still needs a driver'}` : 'had no route'
}

export function cortexTodo(plan: SwapPlan): string {
  const lines: string[] = []
  const swaps = plan.needs.filter((n) => n.to)
  if (swaps.length) { lines.push('Route swaps:'); for (const n of swaps) lines.push(`  ${n.code}: ${n.from} -> ${n.to}`) }
  const open = plan.needs.filter((n) => !n.to)
  if (open.length) { lines.push('Routes still needing a driver:'); for (const n of open) lines.push(`  ${n.code} (was ${n.from}, ${n.why})`) }
  if (plan.blocks.length) { lines.push('Shifts on the Schedule page (after the swaps are saved): delete the Driver shift, then add'); for (const b of plan.blocks) lines.push(`  ${b.kind}: ${b.name}`) }
  if (plan.leftover.length) { lines.push('No route yet (sweeper or stand-up VTO):'); for (const n of plan.leftover) lines.push(`  ${n}`) }
  return lines.join('\n')
}

export interface SwapPayload { app: 'brdz-swaps'; v: 1; station: string; date: string; approvedAt: string; rows: { route: string; from: string; to: string }[] }
export function swapPayload(plan: SwapPlan, station: string, date: string, now = new Date()): SwapPayload {
  return { app: 'brdz-swaps', v: 1, station, date, approvedAt: now.toISOString(), rows: plan.needs.filter((n) => n.to).map((n) => ({ route: n.code, from: n.from, to: n.to })) }
}

/* Step 3 VTO / BUD shifts (Clifford Dec 18 2026): on Cortex > Scheduling, delete the Driver shift, then apply VTO or BUD. */
export interface ShiftPayload { app: 'brdz-shifts'; v: 1; station: string; date: string; approvedAt: string; rows: { name: string; kind: 'VTO' | 'BUD' }[] }
export function shiftPayload(plan: SwapPlan, station: string, date: string, now = new Date()): ShiftPayload {
  return { app: 'brdz-shifts', v: 1, station, date, approvedAt: now.toISOString(), rows: plan.blocks.map((b) => ({ name: b.name, kind: b.kind })) }
}
