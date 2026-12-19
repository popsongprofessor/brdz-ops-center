import { recommend, type VaFleetVan, type VaHistory, type VaOverride, type VanType } from '../van-affinity/engine'
import { NREngine } from './roster-engine'

/* Step 1 of the Daily Dispatch Board: tomorrow's roster.
   Inputs: the RosterInputs row (Cortex schedule + work blocks, compiled each evening), the Van Affinity Fleet and VanHistory tabs,
   and lifetime route counts when they are loaded. Output: every scheduled driver with a route type and a van, the van shortage check,
   and the list to enter in Cortex (Edit Route Assignments). Nothing here writes anywhere. */

export interface RDriver {
  name: string
  tid?: string
  block: string
  shift?: string
  start?: string
  nursery?: { date: string; svc: string } | null
  last?: { date: string; group: string } | null
  co7?: { date: string; type: string }[]
  ncns7?: boolean
  pace?: { EDV?: { avg: number; n: number }; Gas?: { avg: number; n: number } }
  aff?: { EDV: number; Gas: number }
  edvOk?: boolean | null
}
export interface RosterInputs {
  station: string
  tomorrowDate: string
  compiledAt: number
  counts: Record<string, number>
  countsByType?: { EDV: number; XL: number; L: number; CDV: number; other?: number } | null
  drivers: RDriver[]
  notScheduled?: { callOut: string[]; vto: number; other: number }
  countsSource?: string
  /** Tomorrow's blocks from Cortex: [serviceType, role, startMinute, ?, ?, count]. */
  routes?: { set?: [string, string, number, number, number, number][] }
}

export type PickType = 'EDV' | 'XL' | 'L' | 'CDV' | 'BUD' | 'Not needed' | 'Sweeper'
export interface RosterPicks { type: Record<string, PickType>; van: Record<string, string> }

export type RouteKind = 'EDV' | 'XL' | 'L' | 'CDV' | 'Gas' | 'Nursery' | 'ORE Driver' | 'ORE Trainer' | 'LD' | 'C0' | 'BUD' | 'Not needed' | 'Unrostered' | 'Sweeper'
export interface RosterRow {
  name: string
  kind: RouteKind
  why: string
  newDriver: boolean
  lifetime: number | null
  nursery: boolean
  firstRoute?: boolean
  callOut7: number
  ncns7: boolean
  paceEdv: string
  paceGas: string
  vin4: string
  vanWhy: string
  vanFlag: string
  code: string
  picked: boolean
}
export interface Shortage { type: string; routes: number; vans: number; lastResort: number; short: number }
export interface NightRoster { rows: RosterRow[]; warn: string[]; shortages: Shortage[]; needByType: Record<string, number>; usableByType: Record<string, { ok: number; lastResort: number }>; overByType: Record<string, number>; lifetimeLoaded: boolean }

export const NO_VAN = 'NONE'
const GAS: ('XL' | 'L' | 'CDV')[] = ['XL', 'L', 'CDV']
const SVC: Record<string, string> = {
  EDV: 'Standard Parcel Electric - Rivian', XL: 'Standard Parcel Extra Large Van', L: 'Standard Parcel Large Van', CDV: 'Custom Delivery Van',
  Nursery: 'Nursery Route', 'ORE Driver': 'On-Road Experience',
}

export function nameKey(n: string): string { return NREngine.nameKey(n) as string }

function paceText(p?: { avg: number; n: number }) {
  if (!p || !p.n) return ''
  const v = Math.round(p.avg)
  return `${v === 0 ? 'on plan' : v > 0 ? `${v} min behind` : `${-v} min ahead`} (${p.n}d)`
}

/** Days in the 30 before `day` each driver drove each van type (from VanHistory). */
export function typeDays(history: VaHistory[], fleet: VaFleetVan[], day: string): Record<string, Record<string, number>> {
  const type: Record<string, string> = {}
  for (const v of fleet) type[v.vin4] = v.type
  const from = NREngine.addDays(day, -30) as string
  const seen: Record<string, Record<string, Record<string, 1>>> = {}
  for (const h of history) {
    if (h.date < from || h.date >= day) continue
    const t = type[h.vin4]
    if (!t) continue
    const k = nameKey(h.name)
    const x = (seen[k] ||= {})
    ;(x[t] ||= {})[h.date] = 1
  }
  const out: Record<string, Record<string, number>> = {}
  for (const k of Object.keys(seen)) { out[k] = {}; for (const t of Object.keys(seen[k])) out[k][t] = Object.keys(seen[k][t]).length }
  return out
}

/** Gas drivers -> XL / L / CDV within tomorrow's counts. Dispatch picks first, then whoever knows a type best gets it. */
/* Nursery drivers (nursery list) get Extra large or Large only, never CDV or EDV (Clifford Dec 17 2026); they are placed first. */
export function splitGas(names: string[], caps: Record<string, number>, days: Record<string, Record<string, number>>, fixed: Record<string, string>, nursery: string[] = []) {
  const left: Record<string, number> = { XL: caps.XL || 0, L: caps.L || 0, CDV: caps.CDV || 0 }
  const out: Record<string, { type: VanType; over: boolean; why: string }> = {}
  const free: string[] = []
  for (const n of names) {
    const f = fixed[n]
    if (f && (GAS as string[]).includes(f)) { out[n] = { type: f as VanType, over: left[f] <= 0, why: 'Set by dispatch' }; left[f]-- } else free.push(n)
  }
  const score = (n: string, t: string) => (days[nameKey(n)] || {})[t] || 0
  free.sort((a, b) => Number(nursery.includes(b)) - Number(nursery.includes(a)) || Math.max(...GAS.map((t) => score(b, t))) - Math.max(...GAS.map((t) => score(a, t))) || a.localeCompare(b))
  for (const n of free) {
    const order = (nursery.includes(n) ? GAS.filter((x) => x !== 'CDV') : GAS.slice()).sort((a, b) => score(n, b) - score(n, a) || left[b] - left[a])
    const t = order.find((x) => left[x] > 0)
    if (t) { left[t]--; out[n] = { type: t, over: false, why: score(n, t) ? `${score(n, t)} ${t} van day${score(n, t) === 1 ? '' : 's'} in 30` : `${t} routes had room` } }
    else { out[n] = { type: order[0], over: true, why: nursery.includes(n) ? 'Nursery driver: no Extra large or Large route left' : 'More gas drivers than gas routes' } }
  }
  return out
}

export function buildNightRoster(inp: RosterInputs, ctx: { fleet: VaFleetVan[]; history: VaHistory[]; lifetime: Record<string, number> | null; picks: RosterPicks }): NightRoster {
  const { fleet, history, lifetime, picks } = ctx
  const day = inp.tomorrowDate
  /* LifetimeRoutes comes from Cortex "Tenured Workforce DAs": a driver missing from it is treated as under 30 (count 0).
     Match on transporter ID first ('tid:' keys), then name. */
  const tidOf: Record<string, string> = Object.fromEntries(inp.drivers.filter((d) => d.tid).map((d) => [d.name, String(d.tid)]))
  const lt = (n: string) => (lifetime ? lifetime['tid:' + (tidOf[n] || '').toUpperCase()] ?? lifetime[nameKey(n)] ?? null : null)
  /* Sweeper (Clifford Dec 17 2026): picked by dispatch, never given a route or work block, but still gets a van. */
  const benched = inp.drivers.filter((d) => picks.type[d.name] === 'BUD' || picks.type[d.name] === 'Not needed' || picks.type[d.name] === 'Sweeper')
  /* Clifford Dec 18 2026: a driver's very first route becomes an On-Road Experience route at 7 PM, and their trainer (HR puts a "Training" shift on
     the trainer a day or more ahead) gets a Rider block on the same route. Before 7 PM a first-timer = 0 lifetime routes and no recent route.
     First-timers are handled like nursery drivers (gas first, Large / Extra large only); trainers get no route block of their own. */
  /* Clifford Dec 18 2026: at DII4 the Cycle 0 drivers carry a plain "Driver • 7:40 AM • 10h" shift (no "Cycle 0" name).
     Any Driver shift that starts before 9:00 AM is Cycle 0 and never gets a Cycle 1 block. */
  const isEarlyDriver = (d: RDriver) => { const m = startMinutes(d.start || d.shift || ''); return d.block === 'Driver' && m !== null && m < CYCLE0_BEFORE_MIN }
  const isTrainer = (d: RDriver) => d.block === 'ORE' && /^\s*training\b/i.test(d.shift || '')
  const firstRoute = (d: RDriver) => d.block === 'Driver' && !!lifetime && (lt(d.name) ?? 0) === 0 && !d.last && !d.nursery
  const drivers = inp.drivers.filter((d) => !benched.includes(d)).map((d) => ({
    ...d,
    block: isTrainer(d) ? 'TRAINER' : isEarlyDriver(d) ? 'C0' : d.block,
    nursery: d.nursery || (firstRoute(d) ? { date: '', svc: 'First route' } : d.nursery),
    firstRoute: firstRoute(d),
    newDriver: lifetime ? (lt(d.name) ?? 0) < 30 : false,
  }))
  const forced: Record<string, string> = {}
  for (const d of drivers) { const p = picks.type[d.name]; if (p === 'EDV') forced[d.name] = 'EDV'; else if (p && (GAS as string[]).includes(p)) forced[d.name] = 'Gas' }
  /* No Nursery blocks at night (Clifford Dec 17 2026): nursery drivers get a regular gas block and Cortex turns it into a Nursery route at 7:00 PM,
     so nursery drivers take EDV/gas route counts like everyone else. Sweepers are picked the morning of (Clifford), never at night. */
  /* Clifford Dec 17 2026: BUD / VTO are decided in the morning (Step 2), so at night every driver past the routes is just "Extra". */
  const counts: Record<string, number> = { ...inp.counts, nursery: 0, sweep: 0, bud: 0 }
  /* Clifford Dec 17 2026: Cycle 0 blocks (start before 9:00 AM) belong to the Cycle 0 drivers, never to the night roster.
     Grok's counts included them, so recount EDV / XL / L / CDV from tomorrow's block list when it is there. */
  const c1 = cycle1Counts(inp)
  if (c1) { counts.edv = c1.EDV; counts.gas = c1.XL + c1.L + c1.CDV }
  const typeCounts = c1 ?? inp.countsByType
  const built = NREngine.build({ drivers }, counts, { forced }, {}) as { rows: { name: string; role: string; why: string; d: RDriver & { newDriver: boolean; firstRoute: boolean } }[]; warn: string[] }
  const warn = built.warn.filter((w) => !/sweeper|ORE trainer/i.test(w))
  const nFirst = drivers.filter((d) => d.firstRoute).length, nTrainers = drivers.filter((d) => d.block === 'TRAINER').length
  if (nFirst > nTrainers) warn.push(`${nFirst} first-route driver${nFirst === 1 ? '' : 's'} (ORE after 7 PM) but ${nTrainers} trainer${nTrainers === 1 ? '' : 's'} with a Training shift: check with HR.`)
  const caps = { XL: typeCounts?.XL ?? 0, L: typeCounts?.L ?? 0, CDV: typeCounts?.CDV ?? 0 }
  const days = typeDays(history, fleet, day)
  const gasNames = built.rows.filter((r) => r.role === 'Gas').map((r) => r.name)
  const gas = typeCounts ? splitGas(gasNames, caps, days, picks.type, built.rows.filter((r) => r.d.nursery).map((r) => r.name)) : {}
  if (!typeCounts && gasNames.length) warn.push('Tomorrow\'s XL / Large / CDV split is not in the Cortex read: pick each gas driver\'s van type by hand.')
  for (const t of GAS) {
    const n = gasNames.filter((x) => gas[x]?.type === t).length
    if (typeCounts && n < caps[t]) warn.push(`${caps[t] - n} ${t} route${caps[t] - n === 1 ? '' : 's'} without a driver`)
  }
  const rows: RosterRow[] = built.rows.map((r) => {
    const g = gas[r.name]
    const kind = (r.role === 'Gas' ? (g ? g.type : 'Gas') : r.role) as RouteKind
    return {
      name: r.name, kind, why: (r.d.firstRoute ? 'First route: Cortex makes it an ORE route at 7 PM, trainer rides along · ' : '') + (g ? `${r.why} · ${g.why}` : r.why).replace(/Most recent route was First route/, 'First route'),
      newDriver: !!r.d.newDriver, lifetime: lt(r.name), nursery: !!r.d.nursery && !r.d.firstRoute, firstRoute: !!r.d.firstRoute,
      callOut7: (r.d.co7 || []).length, ncns7: !!r.d.ncns7, paceEdv: paceText(r.d.pace?.EDV), paceGas: paceText(r.d.pace?.Gas),
      vin4: '', vanWhy: '', vanFlag: '', code: '', picked: !!picks.type[r.name],
    }
  })
  for (const d of benched) rows.push({ name: d.name, kind: picks.type[d.name] as RouteKind, why: `Set by dispatch: ${picks.type[d.name]}`, newDriver: lifetime ? (lt(d.name) ?? 0) < 30 : false, lifetime: lt(d.name), nursery: !!d.nursery, callOut7: (d.co7 || []).length, ncns7: !!d.ncns7, paceEdv: paceText(d.pace?.EDV), paceGas: paceText(d.pace?.Gas), vin4: '', vanWhy: '', vanFlag: '', code: '', picked: true })

  // vans: every driver on a route gets their most-driven van of that route's type (Van Affinity rules), dispatch picks first
  const onRoute = rows.filter((r) => SVC[r.kind])
  onRoute.forEach((r, i) => { r.code = `R${String(i + 1).padStart(3, '0')}` })
  const overrides: VaOverride[] = onRoute.filter((r) => picks.van[r.name] && picks.van[r.name] !== NO_VAN).map((r) => ({ code: r.code, vin4: picks.van[r.name], at: 0 }))
  const va = recommend({ today: day, routes: onRoute.filter((r) => picks.van[r.name] !== NO_VAN).map((r) => ({ code: r.code, driver: r.name, tid: '', svc: SVC[r.kind], nurseryLevel: r.kind === 'Nursery' ? 1 : 0 })), fleet, history, overrides })
  for (const v of va.rows) {
    const r = onRoute.find((x) => x.code === v.code)
    if (r) { r.vin4 = v.vin4; r.vanWhy = v.why; r.vanFlag = v.flag }
  }

  /* "No van" (Clifford Dec 17 2026): dispatch leaves the van empty and sorts it out in Cortex. */
  for (const r of onRoute) if (picks.van[r.name] === NO_VAN) { r.vin4 = ''; r.vanWhy = 'No van: dispatch picks it in Cortex'; r.vanFlag = '' }

  // sweepers: no route, but a van from what is left after the routes (dispatch pick first, else their most-driven free van, Last Resort last)
  const taken = new Set(onRoute.map((r) => r.vin4).filter(Boolean))
  const usable = (v: VaFleetVan) => !!v.type && !v.grounded && !v.unavailable
  for (const r of rows.filter((x) => x.kind === 'Sweeper').sort((a, b) => a.name.localeCompare(b.name))) {
    const want = picks.van[r.name]
    const wantVan = want ? fleet.find((v) => v.vin4 === want) : undefined
    if (wantVan && usable(wantVan) && !taken.has(want)) { r.vin4 = want; r.vanWhy = 'Picked by dispatch'; taken.add(want); continue }
    const runs: Record<string, number> = {}
    for (const h of history) if (nameKey(h.name) === nameKey(r.name)) runs[h.vin4] = (runs[h.vin4] || 0) + 1
    const free = fleet.filter((v) => usable(v) && !taken.has(v.vin4))
      .sort((a, b) => Number(a.lastResort) - Number(b.lastResort) || (runs[b.vin4] || 0) - (runs[a.vin4] || 0) || a.vin4.localeCompare(b.vin4))
    const pick = free[0]
    if (want && !r.vin4) r.vanFlag = 'Your van pick is grounded, unavailable or already on a route'
    if (pick) { r.vin4 = pick.vin4; taken.add(pick.vin4); r.vanWhy = (runs[pick.vin4] ? `Sweeper: ${runs[pick.vin4]} run${runs[pick.vin4] === 1 ? '' : 's'} in this van` : 'Sweeper: free van') + (pick.lastResort ? ' · Last Resort' : '') }
    else { r.vanFlag = 'No free van left for this sweeper'; warn.push(`No free van left for sweeper ${r.name}`) }
  }

  // van shortage: tomorrow's routes of each type against usable vans of that type
  const usableByType: Record<string, { ok: number; lastResort: number }> = {}
  for (const t of ['EDV', 'XL', 'L', 'CDV']) usableByType[t] = { ok: 0, lastResort: 0 }
  for (const v of fleet) { if (!v.type || v.grounded || v.unavailable) continue; if (v.lastResort) usableByType[v.type].lastResort++; else usableByType[v.type].ok++ }
  const needByType: Record<string, number> = { EDV: typeCounts?.EDV ?? inp.counts.edv ?? 0, XL: caps.XL, L: caps.L, CDV: caps.CDV }
  const shortages: Shortage[] = []
  for (const t of ['EDV', 'XL', 'L', 'CDV']) {
    const u = usableByType[t]
    if (needByType[t] > u.ok) shortages.push({ type: t, routes: needByType[t], vans: u.ok, lastResort: u.lastResort, short: needByType[t] - u.ok - u.lastResort })
  }
  const nurseryNeed = inp.counts.ore || 0
  const xlLeft = usableByType.XL.ok + usableByType.XL.lastResort + usableByType.L.ok + usableByType.L.lastResort - caps.XL - caps.L
  if (nurseryNeed > 0 && xlLeft < nurseryNeed) shortages.push({ type: 'ORE (XL or Large)', routes: nurseryNeed, vans: Math.max(0, xlLeft), lastResort: 0, short: nurseryNeed - Math.max(0, xlLeft) })
  /* Clifford Dec 17 2026: never roster more drivers of a van type than that type has work blocks. */
  const overByType: Record<string, number> = {}
  for (const t of ['EDV', 'XL', 'L', 'CDV']) {
    const n = rows.filter((r) => r.kind === t).length
    if (typeCounts && n > needByType[t]) {
      overByType[t] = n - needByType[t]
      const names = rows.filter((r) => r.kind === t && (r.picked || r.why.includes('More gas drivers') || r.why.includes('no Extra large or Large'))).map((r) => r.name)
      warn.unshift(`Too many ${t} drivers: ${n} rostered for ${needByType[t]} ${t} work block${needByType[t] === 1 ? '' : 's'}. Move ${n - needByType[t]} to another type or to Extra${names.length ? ` (check ${names.join(', ')})` : ''}.`)
    }
  }
  if (!lifetime) warn.unshift('Lifetime route counts are not loaded yet, so drivers under 30 routes are not checked.')
  return { rows, warn, shortages, needByType, usableByType, overByType, lifetimeLoaded: !!lifetime }
}

export const KIND_LABEL: Record<string, string> = {
  EDV: 'EDV', XL: 'Extra large', L: 'Large', CDV: 'CDV', Gas: 'Gas (type not set)', Nursery: 'Nursery', 'ORE Driver': 'ORE driver', 'ORE Trainer': 'ORE trainer',
  LD: 'Lead DA', C0: 'Cycle 0', BUD: 'BUD', 'Not needed': 'Extra: no route tonight', Unrostered: 'Extra: recent call-out', Sweeper: 'Sweeper (van, no work block)',
}

/** Text for the dispatcher entering the roster in Cortex > Edit Route Assignments, grouped by route type. */
export function cortexList(r: NightRoster, vanLabel: (vin4: string) => string): string {
  const order = ['Nursery', 'ORE Driver', 'EDV', 'XL', 'L', 'CDV', 'Gas']
  const lines: string[] = []
  for (const k of order) {
    const list = r.rows.filter((x) => x.kind === k).sort((a, b) => a.name.localeCompare(b.name))
    if (!list.length) continue
    lines.push(`${KIND_LABEL[k]} (${list.length})`)
    for (const x of list) lines.push(`  ${x.name} · ${x.vin4 ? vanLabel(x.vin4) : 'NO VAN'}`)
  }
  const sw = r.rows.filter((x) => x.kind === 'Sweeper').sort((a, b) => a.name.localeCompare(b.name))
  if (sw.length) { lines.push(`Sweepers (${sw.length}): van only, no work block`); for (const x of sw) lines.push(`  ${x.name} · ${x.vin4 ? vanLabel(x.vin4) : 'NO VAN'}`) }
  const extra = extraDrivers(r).map((x) => x.name)
  if (extra.length) lines.push(`Extra drivers (${extra.length}): no route tonight, BUD / VTO decided in the morning: ${extra.join(', ')}`)
  return lines.join('\n')
}

/** Hand-off for the Cortex helper (Chrome bookmarklet on Edit Route Assignments). One row per driver who needs a work block,
 *  with the Cortex service type to match and the van to pick. Sweepers have no row: no work block (Clifford Dec 17 2026). */
export interface CortexPayloadRow { driver: string; kind: string; nursery: boolean; service: string; van: string; vanNo: string; vin4: string }
export interface CortexPayload { app: 'brdz-roster'; v: 1; station: string; date: string; approvedAt: string; rows: CortexPayloadRow[] }
export function cortexPayload(r: NightRoster, station: string, date: string, van: (vin4: string) => { name: string; vanNo?: string } | undefined, now = new Date()): CortexPayload {
  const order = ['Nursery', 'ORE Driver', 'EDV', 'XL', 'L', 'CDV', 'Gas']
  const rows = r.rows
    .filter((x) => order.includes(x.kind))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.name.localeCompare(b.name))
    .map((x) => { const v = x.vin4 ? van(x.vin4) : undefined; return { driver: x.name, kind: x.kind, nursery: !!x.nursery, service: SVC[x.kind] || '', van: v?.name || '', vanNo: v?.vanNo || '', vin4: x.vin4 || '' } })
  return { app: 'brdz-roster', v: 1, station, date, approvedAt: now.toISOString(), rows }
}

/** Drivers with no route tonight (Extra, recent call-out, or an old BUD pick). BUD / VTO is decided in the morning. */
export function extraDrivers(r: NightRoster) { return r.rows.filter((x) => x.kind === 'Not needed' || x.kind === 'Unrostered' || x.kind === 'BUD').sort((a, b) => a.name.localeCompare(b.name)) }

export const CYCLE0_BEFORE_MIN = 9 * 60
/** "7:40 AM" (or a shift name holding it) -> minutes after midnight, else null. */
export function startMinutes(text: string): number | null {
  const m = /(\d{1,2}):(\d{2})\s*([AP])\.?M/i.exec(text)
  if (!m) return null
  return (Number(m[1]) % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + Number(m[2])
}
/** EDV / XL / L / CDV block counts for Cycle 1 only (blocks starting at 9:00 AM or later). Null when the block list is missing. */
export function cycle1Counts(inp: RosterInputs): Record<'EDV' | 'XL' | 'L' | 'CDV', number> | null {
  const set = inp.routes?.set
  if (!Array.isArray(set) || !set.length) return null
  const c = { EDV: 0, XL: 0, L: 0, CDV: 0 }
  for (const [svc, , start, , , n] of set) {
    if (!(Number(start) >= CYCLE0_BEFORE_MIN)) continue
    const s = String(svc)
    if (/nursery|on-?road experience|dsp initiated|cycle ?0/i.test(s)) continue
    const k = /electric|rivian|\bedv\b/i.test(s) ? 'EDV' : /extra large|\bxl\b/i.test(s) ? 'XL' : /custom delivery|\bcdv\b/i.test(s) ? 'CDV' : /large/i.test(s) ? 'L' : ''
    if (k) c[k] += Number(n) || 0
  }
  return c
}
