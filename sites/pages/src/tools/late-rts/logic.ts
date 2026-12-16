import type { StationId } from '../../config/stations'
import { STATIONS } from '../../config/stations'
import { dayIn } from '../../lib/time'
import { LR_TOWNS } from './towns'

export const WATCH_MARGIN_MIN = 20
export const HELPER_MARGIN_MIN = 60
export const RESCUE_OVERHEAD_MIN = 30
export const GROUP_MI = 8
export const HELP_MI = 10
export const STALE_MIN = 45
export const REFRESH_EXPIRE_MIN = 45
export const REFRESH_MIN_GAP_MIN = 10
export const ONROAD_WINDOW: Record<StationId, [number, number]> = {
  DII5: [12 * 60 + 15, 22 * 60 + 30],
  DII4: [12 * 60 + 15, 23 * 60],
}
export const LATE_CENTER: Record<StationId, [number, number]> = {
  DII5: [41.6, -86.3],
  DII4: [41.3, -87.4],
}

export const RISK_LABEL: Record<string, string> = { high: 'High', watch: 'Watch', ok: 'On track', done: 'Done', none: '—' }
export const CI_SRC: Record<string, string> = {
  standup: 'stand-up',
  'amazon-no-sheet': 'Amazon plan',
  'amazon-no-match': 'Amazon plan (not on sign-out sheet)',
  'amazon-bad-standup': "Amazon plan (sheet time doesn't fit)",
  'amazon-multi': 'Amazon plan (2+ drivers)',
  'amazon-unassigned': 'Amazon plan (no driver)',
  unknown: 'unknown',
}

const SPARE_STOPS: [number, [number, number, number]][] = [[90, [21, 128, 61]], [0, [132, 204, 22]]]
const OVER_STOPS: [number, [number, number, number]][] = [[0, [254, 240, 138]], [-30, [250, 204, 21]], [-60, [220, 38, 38]], [-90, [17, 17, 17]]]

function blend(stops: [number, [number, number, number]][], m: number): number[] {
  const first = stops[0]
  if (!first) return [0, 0, 0]
  if (m >= first[0]) return first[1]
  for (let i = 1; i < stops.length; i++) {
    const hi = stops[i - 1]
    const lo = stops[i]
    if (!hi || !lo) continue
    if (m >= lo[0]) {
      const f = (hi[0] - m) / (hi[0] - lo[0])
      return hi[1].map((c, k) => c + ((lo[1][k] ?? c) - c) * f)
    }
  }
  return stops[stops.length - 1]?.[1] ?? [0, 0, 0]
}

export function rgbHex(channels: number[]): string {
  return `#${channels.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}

export function marginColor(m: number | null | undefined): string {
  if (m == null) return '#8a8a8a'
  return rgbHex(m >= 0 ? blend(SPARE_STOPS, m) : blend(OVER_STOPS, m))
}

export function marginTxt(m: number | null | undefined): string {
  if (m == null) return '—'
  return m >= 0 ? `${m} min to spare` : `${-m} min over`
}

export function escHtml(value: unknown): string {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
}

export interface LrPoint { lat: number; lng: number }
export interface LrRoute {
  code: string
  driver?: string
  addon?: boolean
  margin: number | null
  risk: string
  lat?: number | null
  lng?: number | null
  pos?: { lat?: number | null; lng?: number | null; src?: string } | null
  nurseryLevel?: number
  hist?: { effAdj?: number; status?: string; eff?: number | null; routeDays?: number } | null
  projOut?: number | null
  limit?: number | null
  marginBlock?: number | null
  blockEnd?: number | null
  blockHrs?: number | null
  reasons: string[]
  transporterIds?: string[]
  dep?: number | null
  blockKnown?: boolean
  clockIn?: number | null
  clockInSrc?: string
  clockInMatch?: string
  sheetStandup?: string
  svc?: string
  routedMin?: number | null
  live?: { done: number; total: number; ratio?: number | null; todayRatio?: number | null; lastAt?: number | string | null; behindMin?: number | null } | null
  paceAdjMin?: number
  projBasis?: string
}
export interface LrHelper { code: string; driver?: string; margin: number | null; mi: number; done: boolean }
export interface LrZone {
  center: LrPoint
  radiusMi: number
  area: string
  sev: number
  routes: string[]
  deficitMin: number
  helpers: LrHelper[]
  helperCount: number
  score: number
  n?: number
}
export interface LrArea {
  n: number
  zone?: number
  area: string
  routes: string[]
  high: number
  watch: number
  worstMargin: number | null
  minutesNeeded: number
  helperCount: number
  why: string
}
export interface LrSwap {
  swap: [string, string]
  drivers: [string | undefined, string | undefined]
  before: Record<string, number | null>
  after: Record<string, number | null>
  text: string
  why: string
  driverNotes: string[]
}
export interface LrMove { driver: string; from: string; to: string; marginBefore: number; marginAfter: number }
export interface PaceSwaps {
  overlay?: Record<string, { driver: string; margin: number; projOut: number }>
  moves?: LrMove[]
  lateBefore?: number
  lateAfter?: number
  overMinBefore?: number
  overMinAfter?: number
  locked?: string[]
}
export interface LrSummary {
  cxRoutes: number
  addons?: number
  avgPace?: number | null
  paceRoutes?: number
  avgRoutedMin?: number | null
  high: number
  watch: number
}
export interface LrSnap {
  status: string
  reason?: string
  station: string
  date: string
  mode?: string
  pulledAt?: number | string
  routes: LrRoute[]
  zones?: LrZone[]
  covered?: { area: string; routes: string[]; helperCount: number }[]
  summary: LrSummary
  sources?: {
    standupNote?: string
    sheetNotes?: string[]
    clockIn?: { standup: number; amazonNoSheet: number; amazonNoMatch: number; amazonBadStandup?: number }
    history?: string
    historyMatched?: number
  }
  recs: {
    areas?: LrArea[]
    swaps?: LrSwap[]
    rescues?: { route: string; driver?: string; shortMin: number; area: string; text: string; helper?: boolean }[]
    paceSwaps?: PaceSwaps
  }
  alerts?: { route: string; driver?: string; risk: string; reasons: string[] }[]
  missingDetails?: string[]
  lastFailure?: { at: number | string; reason: string } | null
  swapMoves?: LrMove[]
  swapTotals?: PaceSwaps
  plannedTime?: boolean
}

function copy<T extends object>(source: T): T {
  const out = {} as T
  for (const key of Object.keys(source) as (keyof T)[]) out[key] = source[key]
  return out
}

export function lrMiles(a?: { lat?: number | null; lng?: number | null } | null, b?: { lat?: number | null; lng?: number | null } | null): number | null {
  if (!a || !b || a.lat == null || b.lat == null || a.lng == null || b.lng == null) return null
  const R = 3958.8
  const r = Math.PI / 180
  const dl = (b.lat - a.lat) * r
  const dg = (b.lng - a.lng) * r
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(x))
}

function lrAvg(values: number[]): number | null {
  return values.length ? values.reduce((s, x) => s + x, 0) / values.length : null
}

export function lrAreaName(c: LrPoint): string {
  let best: { name: string; lat: number; lng: number; d: number } | null = null
  for (const town of LR_TOWNS) {
    const d = lrMiles(c, { lat: town[1], lng: town[2] })
    if (d == null) continue
    if (!best || d < best.d) best = { name: town[0], lat: town[1], lng: town[2], d }
  }
  if (!best) return 'Unnamed area'
  if (best.d <= 3) return best.name
  const dy = c.lat - best.lat
  const dx = (c.lng - best.lng) * Math.cos(best.lat * Math.PI / 180)
  const angle = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360
  const dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(angle / 45) % 8]
  return `~${Math.round(best.d)} mi ${dir} of ${best.name}`
}

export function lrZones(routes: LrRoute[]): { circled: LrZone[]; covered: { area: string; routes: string[]; helperCount: number }[] } {
  const scored = routes.filter((o) => !o.addon && o.margin != null && o.risk !== 'done')
  const flagged = scored.filter((o) => o.risk === 'high' || o.risk === 'watch')
  const helpers = routes.filter((o) => !o.addon && o.margin != null && (o.risk === 'done' || o.margin >= HELPER_MARGIN_MIN))
  const groups: LrRoute[][] = []
  flagged.slice().sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0)).forEach((o) => {
    const group = groups.find((g) => g.some((x) => (lrMiles(x, o) ?? Infinity) <= GROUP_MI))
    if (group) group.push(o)
    else groups.push([o])
  })
  const out: LrZone[] = groups.map((g) => {
    const lat = lrAvg(g.map((x) => x.lat ?? 0)) ?? 0
    const lng = lrAvg(g.map((x) => x.lng ?? 0)) ?? 0
    const c = { lat, lng }
    const rad = Math.max(...g.map((x) => lrMiles(c, x) ?? 0)) + 1.8
    const hs = helpers
      .filter((h) => (lrMiles(c, h) ?? Infinity) <= rad + HELP_MI)
      .map((h) => ({ code: h.code, driver: h.driver, margin: h.margin, mi: Math.round((lrMiles(c, h) ?? 0) * 10) / 10, done: h.risk === 'done' }))
      .sort((a, b) => a.mi - b.mi)
    const deficit = g.reduce((s, x) => s + Math.max(0, -(x.margin ?? 0)), 0)
    const sev = (hs.length <= 1 || (g.length >= 2 && hs.length <= 1)) ? 2 : hs.length <= 3 ? 1 : 0
    return {
      center: c, radiusMi: Math.round(rad * 10) / 10, area: lrAreaName(c), sev, routes: g.map((x) => x.code),
      deficitMin: deficit, helpers: hs.slice(0, 5), helperCount: hs.length, score: sev * 10000 + deficit + g.length * 10,
    }
  }).sort((a, b) => b.score - a.score)
  const circled = out.filter((z) => z.sev > 0).slice(0, 6)
  circled.forEach((z, i) => { z.n = i + 1 })
  return { circled, covered: out.filter((z) => z.sev === 0).map((z) => ({ area: z.area, routes: z.routes, helperCount: z.helperCount })) }
}

export function lrSweeperAreas(zones: { circled: LrZone[] }, routes: LrRoute[]): LrArea[] {
  const by: Record<string, LrRoute> = {}
  for (const route of routes) by[route.code] = route
  return zones.circled.map((z, i) => {
    const rs = z.routes.map((c) => by[c]).filter((r): r is LrRoute => !!r)
    const high = rs.filter((o) => o.risk === 'high').length
    const watch = rs.filter((o) => o.risk === 'watch').length
    const worst = rs.reduce((m, o) => (o.margin != null && o.margin < m ? o.margin : m), 999)
    const cluster: string[] = []
    if (high) cluster.push(`${high} High`)
    if (watch) cluster.push(`${watch} Watch`)
    const parts = [`${cluster.join(' and ')} route${rs.length === 1 ? '' : 's'} clustered here.`]
    if (worst < 999) parts.push(worst < 0 ? `Worst projected clock-out is ${-worst} min past the 10-hour limit.` : `Worst projected clock-out is within ${worst} min of the 10-hour limit.`)
    parts.push(z.helperCount === 0 ? 'No route nearby is projected to finish early.' : `Only ${z.helperCount} route${z.helperCount === 1 ? '' : 's'} nearby projected to finish early.`)
    return {
      n: i + 1, zone: z.n, area: z.area, routes: z.routes, high, watch, worstMargin: worst === 999 ? null : worst,
      minutesNeeded: z.deficitMin + RESCUE_OVERHEAD_MIN * z.routes.length, helperCount: z.helperCount, why: parts.join(' '),
    }
  })
}

export function lrSwaps(routes: LrRoute[]): LrSwap[] {
  const pool = routes.filter((o) => !o.addon && !o.nurseryLevel && o.margin != null && (o.transporterIds ?? []).length === 1 && o.dep && o.blockKnown && o.clockIn)
  const used: Record<string, boolean> = {}
  const recs: LrSwap[] = []
  pool.filter((o) => (o.margin ?? 0) < WATCH_MARGIN_MIN).sort((a, b) => (a.margin ?? 0) - (b.margin ?? 0)).forEach((a) => {
    if (used[a.code]) return
    let best: { b: LrRoute; newA: number; newB: number; oldMin: number; newMin: number; score: number } | null = null
    for (const b of pool) {
      if (b === a || used[b.code]) continue
      if (Math.abs((b.dep ?? 0) - (a.dep ?? 0)) > 5 * 60000 || b.blockHrs !== a.blockHrs || b.svc !== a.svc) continue
      const newA = Math.round(((a.limit ?? 0) - ((a.clockIn ?? 0) + ((b.routedMin ?? 0) + 60) * 60000)) / 60000)
      const newB = Math.round(((b.limit ?? 0) - ((b.clockIn ?? 0) + ((a.routedMin ?? 0) + 60) * 60000)) / 60000)
      const oldMin = Math.min(a.margin ?? 0, b.margin ?? 0)
      const newMin = Math.min(newA, newB)
      const gain = newMin - oldMin
      if (newMin < 0 && oldMin >= 0) continue
      if (gain < 10) continue
      if (!best || gain > best.score) best = { b, newA, newB, oldMin, newMin, score: gain }
    }
    if (!best) return
    used[a.code] = used[best.b.code] = true
    const b = best.b
    recs.push({
      swap: [a.code, b.code],
      drivers: [a.driver, b.driver],
      before: { [a.code]: a.margin, [b.code]: b.margin },
      after: { [b.code]: best.newA, [a.code]: best.newB },
      text: `${a.driver} → ${b.code} and ${b.driver} → ${a.code}`,
      why: `Worst projected margin goes from ${best.oldMin} to ${best.newMin} min before the 10-hour limit (planned route time).`,
      driverNotes: [],
    })
  })
  return recs.slice(0, 8)
}

export function swapView(S: LrSnap): LrSnap {
  const P = S.recs?.paceSwaps
  if (!P?.overlay) return S
  const V = copy(S)
  V.routes = S.routes.map((o) => {
    const c = copy(o)
    const ov = P.overlay?.[o.code]
    if (!ov) return c
    c.driver = ov.driver
    c.margin = ov.margin
    c.projOut = ov.projOut
    c.risk = c.margin < 0 ? 'high' : c.margin < WATCH_MARGIN_MIN ? 'watch' : 'ok'
    c.reasons = c.margin < 0 ? [`Projected ${-c.margin} min past the 10-hour limit (after swaps)`] : []
    return c
  })
  const scored = V.routes.filter((o) => !o.addon && o.margin != null)
  V.summary = copy(S.summary)
  V.summary.high = scored.filter((o) => o.risk === 'high').length
  V.summary.watch = scored.filter((o) => o.risk === 'watch').length
  V.swapMoves = P.moves ?? []
  V.swapTotals = P
  return V
}

const planCache = new WeakMap<LrSnap, LrSnap>()

export function plannedView(S: LrSnap): LrSnap {
  const cached = planCache.get(S)
  if (cached) return cached
  const V = copy(S)
  V.routes = S.routes.map((o) => {
    const c = copy(o)
    if (o.addon || o.margin == null || o.projOut == null || o.limit == null) return c
    const e = o.hist?.effAdj ? o.hist.effAdj : 0
    c.paceAdjMin = Math.round(e)
    c.projOut = o.projOut - e * 60000
    c.margin = Math.round((o.limit - c.projOut) / 60000) + 0
    if (o.marginBlock != null && o.blockEnd != null) c.marginBlock = Math.round((o.blockEnd - c.projOut) / 60000) + 0
    c.risk = (c.margin ?? 0) < 0 ? 'high' : (c.margin ?? 0) < WATCH_MARGIN_MIN ? 'watch' : 'ok'
    if (c.marginBlock != null && c.marginBlock < 0 && c.risk === 'ok') c.risk = 'watch'
    c.reasons = []
    if ((c.margin ?? 0) < 0) c.reasons.push(`Projected ${-(c.margin ?? 0)} min past the 10-hour limit`)
    else if ((c.margin ?? 0) < WATCH_MARGIN_MIN) c.reasons.push(`Projected within ${c.margin} min of the 10-hour limit`)
    if (c.marginBlock != null && c.marginBlock < 0) c.reasons.push(`Projected ${-c.marginBlock} min over its ${o.blockHrs}-hour block`)
    c.projBasis = 'plan'
    return c
  })
  const scored = V.routes.filter((o) => !o.addon && o.margin != null)
  V.summary = copy(S.summary)
  V.summary.high = scored.filter((o) => o.risk === 'high').length
  V.summary.watch = scored.filter((o) => o.risk === 'watch').length
  const Z = lrZones(V.routes)
  V.zones = Z.circled
  V.covered = Z.covered
  V.recs = { areas: lrSweeperAreas(Z, V.routes), swaps: lrSwaps(V.routes) }
  V.plannedTime = true
  planCache.set(S, V)
  return V
}

export function dotLegend(S: LrSnap, mode: string): string {
  if (mode !== 'live') return "Dots at each route's center."
  const n = (S.routes || []).length
  const placed = (S.routes || []).filter((o) => o.pos && (o.pos.src === 'gps' || o.pos.src === 'last stop')).length
  if (n && placed === n) return "Dots at the driver's last known position (the van's GPS spot or last completed stop)."
  if (placed) return "Dots at the driver's last known position (GPS or last completed stop) where available, otherwise at the route's center."
  return "Dots at each route's center (no stop positions available)."
}

export function unpackSnap(row: Record<string, string> | undefined, station: string, date: string, mode: string): LrSnap | null {
  if (!row) return null
  const parts = Number(row.parts) || 1
  const chunks: string[] = []
  for (let i = 1; i <= parts; i++) chunks.push(row[`json${i}`] || '')
  try { return JSON.parse(chunks.join('')) as LrSnap }
  catch { return { status: 'failed', reason: 'stored data unreadable', station, date, mode, routes: [], summary: { cxRoutes: 0, high: 0, watch: 0 }, recs: {} } }
}

export function reqMs(row: Record<string, string>): number {
  const client = Number(row.client_epoch)
  if (Number.isFinite(client) && client > 1e11) return client
  const t = Date.parse(row.timestamp || '')
  return Number.isFinite(t) ? t : Number.NaN
}

export interface RefreshRequest { id: string; requestedAtMs: number; status: string; detail: string }

export function refreshRequests(reqRows: Record<string, string>[], statRows: Record<string, string>[], station: StationId, date: string, now = Date.now()): RefreshRequest[] {
  const by: Record<string, Record<string, string>> = {}
  for (const s of statRows) if (s.request_id) by[s.request_id] = s
  const out: RefreshRequest[] = []
  for (const row of reqRows) {
    if (String(row.type).toLowerCase() !== 'refresh' || String(row.station).toUpperCase() !== station || String(row.mode).toLowerCase() !== 'live') continue
    const ms = reqMs(row)
    if (!Number.isFinite(ms) || dayIn(ms, STATIONS[station].tz) !== date) continue
    const statusRow = by[row.request_id ?? '']
    let status = statusRow ? String(statusRow.status) : 'queued'
    if ((status === 'queued' || status === 'running') && now - ms > REFRESH_EXPIRE_MIN * 60000) status = 'expired'
    out.push({ id: row.request_id ?? '', requestedAtMs: ms, status, detail: statusRow ? String(statusRow.detail || '') : '' })
  }
  return out.sort((a, b) => a.requestedAtMs - b.requestedAtMs)
}

export function latestFromTabs(snapRows: Record<string, string>[], reqRows: Record<string, string>[] | null, statRows: Record<string, string>[] | null, station: StationId, requestsOk: boolean, now = Date.now()) {
  const date = dayIn(now, STATIONS[station].tz)
  const preRow = snapRows.filter((r) => r.station === station && r.date === date && r.mode === 'pre').pop()
  const liveRow = snapRows.filter((r) => r.station === station && r.date === date && r.mode === 'live').pop()
  const reqs = requestsOk ? refreshRequests(reqRows ?? [], statRows ?? [], station, date, now) : []
  const open = reqs.filter((x) => x.status === 'queued' || x.status === 'running').pop() ?? null
  return {
    station, date, requestsOk, requests: reqs, refresh: open,
    pre: unpackSnap(preRow, station, date, 'pre'),
    live: unpackSnap(liveRow, station, date, 'live'),
  }
}

export type LateLoad = ReturnType<typeof latestFromTabs>

export function refreshBlock(station: StationId, now: number, pulledAt: number, open: RefreshRequest | null, localMin: number, tz: string): string | null {
  const window = ONROAD_WINDOW[station]
  if (localMin < window[0] || localMin > window[1]) {
    return `Refresh works during on-road hours only (12:15 PM to ${station === 'DII5' ? '10:30 PM ET' : '11:00 PM CT'}).`
  }
  if (pulledAt && now - pulledAt < REFRESH_MIN_GAP_MIN * 60000) {
    const mins = Math.max(0, Math.round((now - pulledAt) / 60000))
    const ready = new Date(pulledAt + REFRESH_MIN_GAP_MIN * 60000)
    const readyTxt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(ready)
    const pulledTxt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(pulledAt))
    return `Updated ${mins} min ago (${pulledTxt} ${STATIONS[station].zone}). Refresh is available from ${readyTxt} ${STATIONS[station].zone}.`
  }
  if (open) {
    const at = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(open.requestedAtMs))
    return `Refresh already requested at ${at} ${STATIONS[station].zone}.`
  }
  return null
}
