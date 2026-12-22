/**
 * KEEPING IT SAFE policy as code (Policies Channel doc; Clifford, 2026-12-22). Pure functions, no storage.
 * Dates are station-local YYYY-MM-DD strings. Places where the policy is silent are marked ASSUMPTION.
 */
import type { StationId } from '../../config/stations'

export type HitType = 'speeding' | 'seatbelt' | 'rolling_stop' | 'distraction' | 'following' | 'stop_6plus' | 'phone' | 'yellow' | 'red' | 'other'

export const HIT_TYPES: Record<HitType, { label: string; points: number }> = {
  speeding: { label: 'Speeding', points: 1 },
  seatbelt: { label: 'Seatbelt', points: 1 },
  rolling_stop: { label: 'Rolling stop sign', points: 1 },
  distraction: { label: 'Distraction (not phone)', points: 1 },
  following: { label: 'Following distance', points: 1 },
  stop_6plus: { label: 'Through a stop at 6+ mph', points: 2 },
  phone: { label: 'Phone distraction', points: 2 },
  yellow: { label: 'Yellow light', points: 0 },
  red: { label: 'Red light', points: 3 },
  other: { label: 'Other (set points by hand)', points: 0 },
}

/** new = undetermined; todo = verified, message not sent; assign = message sent, points not confirmed yet. */
export type Status = 'new' | 'disputed' | 'todo' | 'assign' | 'archived'
/** dismissed = dispute won; excused = let go without a dispute. */
export type Outcome = 'points' | 'dismissed' | 'excused' | 'coached' | 'terminated'

export interface Driver { id: string; name: string; station: StationId; firstRoute?: string; active?: boolean }
export interface Hit {
  id: string
  station: StationId
  driverId: string
  /** Official trainer in the van, if any. */
  trainerId?: string
  type: HitType
  date: string
  time: string
  detail?: string
  link?: string
  manual?: boolean
  status: Status
  outcome?: Outcome
  /** Overrides the policy points. */
  points?: number
  /** Result of a formal review, when one is needed. */
  review?: 'points' | 'terminated'
  /** Why it was excused. */
  excuse?: string
  /** The message this hit went out in: hits of one driver sent together share it. */
  batchId?: string
  /** Dispute won and already told to the driver. */
  mentioned?: boolean
  sentOn?: string
  closedOn?: string
  /** Its points were already in a balance typed by hand, so confirming it adds nothing. */
  covered?: boolean
  /** What the driver was told, kept as it was when points were confirmed. */
  told?: { before: number; after: number; shifts: number }
}
/** One sent message. It can cover several hits. */
export interface Batch { id: string; driverId: string; sentOn: string; text: string; trainerTexts: string[]; deferred: boolean; shiftNote?: string }
/** Days off put off until after Peak, kept until someone marks them taken. */
export interface Owed { id: string; driverId: string; batchId: string; days: number; since: string; takenOn?: string }
/** Unsent work on a driver's message. An edit holds only while the text it was made from is still current. */
export interface Draft { defer?: boolean; shiftNote?: string; edits?: Record<string, { from: string; to: string }>; leaveOut?: string[] }
/** A balance typed in by hand (starting balances, corrections). Replaces the hits already counted then (covers);
 *  a hit confirmed later still adds to it, even if it happened before that day. */
export interface BalanceSet { id: string; driverId: string; date: string; balance: number; lastHit?: string; note?: string; covers: string[] }
export interface Data { drivers: Driver[]; hits: Hit[]; sets: BalanceSet[]; batches: Batch[]; owed: Owed[]; drafts: Record<string, Draft>; deferByDefault: boolean; sender: string }

const DAY = 86400000
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))
export const addDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10)
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY)

export const TRAINER_RATE = 0.25
export const MAX_SHIFTS = 3
/** A balance never goes above this (Clifford, 2026-12-22). */
export const MAX_BALANCE = 3
const capped = (n: number) => Math.min(MAX_BALANCE, n)
const GRACE_DAYS = 21, ZERO_DAYS = 42, MINUS_DAYS = 84

export const hitPoints = (h: Hit) => h.points ?? HIT_TYPES[h.type].points

/** Days one hit costs. Every hit costs its driver the balance it leads to: 1, 2, or 3 at most, and nothing at 0 or below (Clifford, 2026-12-22).
 *  ASSUMPTION: a trainer's quarter point costs a day only when it takes the balance to a new whole number. */
export function shiftsLost(before: number, after: number, share = false): number {
  const now = Math.max(0, Math.floor(after))
  return share && now <= Math.max(0, Math.floor(before)) ? 0 : Math.min(MAX_SHIFTS, now)
}

export interface Balance { balance: number; lastHit?: string; next?: { date: string; to: number; why: string } }
interface State { bal: number; lastHit?: string; graceEnds?: string }

function advance(s: State, to: string) {
  if (s.graceEnds && to >= s.graceEnds) { if (s.bal < -1) s.bal = -1; s.graceEnds = undefined }
  if (!s.lastHit) return
  const d = daysBetween(s.lastHit, to)
  if (d >= MINUS_DAYS) { if (s.bal > -1) s.bal = -1 } else if (d >= ZERO_DAYS && s.bal > 0) s.bal = 0
}

const key = (h: Hit) => `${h.date} ${h.time} ${h.id}`

/** One hit's own effect inside a message. */
export interface Step { id: string; add: number; before: number; after: number; shifts: number }

/**
 * Runs a driver's hits in date order. Hits in `group` (one message) go after the others and smallest first, because each one
 * is its own downgrade at the balance it leads to. Only a 6 or 12 week reset, or the end of the new driver point, splits a group.
 */
function replay(data: Data, driverId: string, until: string, include: (h: Hit) => boolean, group?: Set<string>): State & { steps: Step[] } {
  const driver = data.drivers.find((d) => d.id === driverId)
  const set = data.sets.filter((x) => x.driverId === driverId).at(-1)
  const asOf = set && set.date > until ? set.date : until
  // A new driver starts at -2: the usual free point plus the extra one (Clifford, 2026-12-22). ASSUMPTION: the extra one ends after 3 weeks if unused.
  const s: State = set ? { bal: capped(set.balance), lastHit: set.lastHit } : driver?.firstRoute ? { bal: -2, graceEnds: addDays(driver.firstRoute, GRACE_DAYS) } : { bal: 0 }
  const events: { id: string; at: string; date: string; add: number; share: boolean }[] = []
  for (const h of data.hits) {
    const p = hitPoints(h)
    if (!include(h) || p <= 0 || h.date > asOf || set?.covers.includes(h.id)) continue
    if (h.driverId === driverId) events.push({ id: h.id, at: key(h), date: h.date, add: p, share: false })
    else if (h.trainerId === driverId) events.push({ id: h.id, at: key(h), date: h.date, add: p * TRAINER_RATE, share: true })
  }
  events.sort((a, b) => (a.at < b.at ? -1 : 1))
  // The 6 and 12 week clocks run from the day of the hit (Clifford, 2026-12-22). ASSUMPTION: a trainer's share restarts the trainer's clock.
  const when = (e: { date: string }) => (set && set.date > e.date ? set.date : e.date)
  const steps: Step[] = []
  for (let i = 0; i < events.length;) {
    advance(s, when(events[i]))
    const run = [events[i++]]
    let last = s.lastHit && s.lastHit > run[0].date ? s.lastHit : run[0].date
    while (i < events.length && daysBetween(last, when(events[i])) < ZERO_DAYS && !(s.graceEnds && when(events[i]) >= s.graceEnds)) {
      if (events[i].date > last) last = events[i].date
      run.push(events[i++])
    }
    if (group) run.sort((a, b) => Number(group.has(a.id)) - Number(group.has(b.id)) || (group.has(a.id) ? a.add - b.add : 0) || (a.at < b.at ? -1 : 1))
    for (const e of run) {
      const before = s.bal
      s.bal = capped(before + e.add)
      if (group?.has(e.id)) steps.push({ id: e.id, add: e.add, before, after: s.bal, shifts: shiftsLost(before, s.bal, e.share) })
    }
    s.lastHit = last
  }
  advance(s, asOf)
  return { ...s, steps }
}

/** Record a typed balance, leaving out nothing that is confirmed later. */
export function setBalance(data: Data, x: Omit<BalanceSet, 'covers'>): Data {
  const covers = data.hits.filter((h) => counted(h) && (h.driverId === x.driverId || h.trainerId === x.driverId)).map((h) => h.id)
  return { ...data, sets: [...data.sets, { ...x, balance: capped(x.balance), covers }] }
}

/** The balance typed for a hit's driver, if any. */
export const typedBalance = (data: Data, driverId: string) => data.sets.filter((x) => x.driverId === driverId).at(-1)
/** Worth asking whether a typed balance already includes this hit: it happened by the day the balance was typed. */
export const maybeCovered = (data: Data, h: Hit) => { const s = typedBalance(data, h.driverId); return !!s && h.date <= s.date && !s.covers.includes(h.id) }

/** Archive a hit whose points are already in the typed balance (Clifford, 2026-12-22: balances were typed before old hits were loaded). */
export function coverHit(data: Data, id: string, today: string): Data {
  const h = data.hits.find((x) => x.id === id), last = h && typedBalance(data, h.driverId)
  if (!h || !last) return data
  return { ...data, hits: data.hits.map((x) => (x.id === id ? { ...x, status: 'archived', outcome: 'points', covered: true, closedOn: today } : x)),
    sets: data.sets.map((s) => (s === last ? { ...s, covers: [...s.covers, id], lastHit: !s.lastHit || h.date > s.lastHit ? h.date : s.lastHit } : s)) }
}
/** Undo of coverHit: back to undetermined. The last hit date stays. */
export const uncoverHit = (data: Data, id: string): Data => ({ ...data,
  hits: data.hits.map((x) => (x.id === id ? { ...x, status: 'new', outcome: undefined, covered: undefined, closedOn: undefined } : x)),
  sets: data.sets.map((s) => (s.covers.includes(id) ? { ...s, covers: s.covers.filter((c) => c !== id) } : s)) })

const counted = (h: Hit) => h.status === 'archived' && h.outcome === 'points'

/** Balance from confirmed points only. */
export function balanceOf(data: Data, driverId: string, asOf: string): Balance {
  const s = replay(data, driverId, asOf, counted)
  let next: Balance['next']
  if (s.graceEnds && s.bal < -1) next = { date: s.graceEnds, to: -1, why: 'new driver point ends' }
  else if (s.lastHit && s.bal > 0) next = { date: addDays(s.lastHit, ZERO_DAYS), to: 0, why: '6 weeks with no hits' }
  else if (s.lastHit && s.bal > -1) next = { date: addDays(s.lastHit, MINUS_DAYS), to: -1, why: '12 weeks with no hits' }
  return { balance: s.bal, lastHit: s.lastHit, next }
}

/** Balance just before and after this hit, counting earlier verified hits whose points are still waiting. */
export function effect(data: Data, hit: Hit, driverId = hit.driverId): { add: number; before: number; after: number; shifts: number } {
  const mine = key(hit)
  const before = replay(data, driverId, hit.date, (h) => h.id !== hit.id && key(h) < mine && (counted(h) || h.status === 'todo' || h.status === 'assign')).bal
  const add = hitPoints(hit) * (driverId === hit.driverId ? 1 : TRAINER_RATE)
  const after = capped(before + add)
  return { add, before, after, shifts: shiftsLost(before, after, driverId !== hit.driverId) }
}

/** What one message does: each of its hits is its own downgrade, and the days add up (1 + speeding + two phone hits = 2 + 3 + 3). */
export function groupEffect(data: Data, hits: Hit[]): { add: number; before: number; after: number; shifts: number; steps: Step[] } {
  const ids = new Set(hits.map((h) => h.id)), id = hits[0].driverId
  const inPlay = (h: Hit) => ids.has(h.id) || counted(h) || h.status === 'assign'
  const asOf = data.hits.filter((h) => h.driverId === id && inPlay(h)).reduce((d, h) => (h.date > d ? h.date : d), '')
  const { steps, bal } = replay(data, id, asOf, inPlay, ids)
  return { add: hits.reduce((a, h) => a + hitPoints(h), 0), before: steps[0]?.before ?? bal, after: steps.at(-1)?.after ?? bal, shifts: steps.reduce((a, x) => a + x.shifts, 0), steps }
}

/** Why this hit needs a formal review, or null. */
export function reviewReason(data: Data, hit: Hit): string | null {
  if (hit.type === 'red') return 'Red light'
  const p = hitPoints(hit)
  if (p <= 0) return null
  const day = data.hits.filter((h) => h.driverId === hit.driverId && h.date === hit.date && h.id !== hit.id && key(h) < key(hit)
    && (h.status === 'todo' || h.status === 'assign' || counted(h))).reduce((a, h) => a + hitPoints(h), 0)
  return day + p >= 3 ? `${fmt(day + p)} points in one day` : null
}

export const fmt = (n: number) => String(Math.round(n * 100) / 100).replace('-', '−')
export const pts = (n: number) => `${fmt(n)} ${Math.abs(n) === 1 ? 'point' : 'points'}`
export const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'} off`
export function dayText(d: string) {
  return new Date(utc(d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}
export function timeText(t: string) {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
