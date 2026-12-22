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

export interface Driver { id: string; name: string; station: StationId; firstRoute?: string }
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
const GRACE_DAYS = 21, ZERO_DAYS = 42, MINUS_DAYS = 84

export const hitPoints = (h: Hit) => h.points ?? HIT_TYPES[h.type].points

/**
 * ASSUMPTION: shifts follow the balance after the hit (1 = one, 2 = two, 3 or more = three); at 0 or below none are lost.
 * ASSUMPTION: a trainer's quarter point costs a shift only when it takes the balance to a new whole number.
 */
export function shiftsLost(before: number, after: number): number {
  const was = Math.max(0, Math.floor(before)), now = Math.floor(after)
  return now > was ? Math.min(MAX_SHIFTS, now) : 0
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

function replay(data: Data, driverId: string, until: string, include: (h: Hit) => boolean): State {
  const driver = data.drivers.find((d) => d.id === driverId)
  const set = data.sets.filter((x) => x.driverId === driverId).at(-1)
  const asOf = set && set.date > until ? set.date : until
  // ASSUMPTION: a new driver starts at -2 (the usual free point plus the extra one); the extra point ends after 3 weeks if unused.
  const s: State = set ? { bal: set.balance, lastHit: set.lastHit } : driver?.firstRoute ? { bal: -2, graceEnds: addDays(driver.firstRoute, GRACE_DAYS) } : { bal: 0 }
  const events: { at: string; date: string; add: number }[] = []
  for (const h of data.hits) {
    const p = hitPoints(h)
    if (!include(h) || p <= 0 || h.date > asOf || set?.covers.includes(h.id)) continue
    if (h.driverId === driverId) events.push({ at: key(h), date: h.date, add: p })
    else if (h.trainerId === driverId) events.push({ at: key(h), date: h.date, add: p * TRAINER_RATE })
  }
  events.sort((a, b) => (a.at < b.at ? -1 : 1))
  for (const e of events) {
    advance(s, set && set.date > e.date ? set.date : e.date)
    // ASSUMPTION: the 6 and 12 week clocks run from the day of the hit, and a trainer's share restarts the trainer's clock.
    s.bal += e.add
    if (!s.lastHit || e.date > s.lastHit) s.lastHit = e.date
  }
  advance(s, asOf)
  return s
}

/** Record a typed balance, leaving out nothing that is confirmed later. */
export function setBalance(data: Data, x: Omit<BalanceSet, 'covers'>): Data {
  const covers = data.hits.filter((h) => counted(h) && (h.driverId === x.driverId || h.trainerId === x.driverId)).map((h) => h.id)
  return { ...data, sets: [...data.sets, { ...x, covers }] }
}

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
  return { add, before, after: before + add, shifts: shiftsLost(before, before + add) }
}

/** What one message does: all of a driver's hits in it together. The count of days follows the final balance (Wesley's samples: 0 to 5 = three days). */
export function groupEffect(data: Data, hits: Hit[]): { add: number; before: number; after: number; shifts: number } {
  const ids = new Set(hits.map((h) => h.id)), id = hits[0].driverId
  const settled = (h: Hit) => counted(h) || (h.status === 'assign' && !ids.has(h.id))
  const asOf = data.hits.filter((h) => h.driverId === id && (ids.has(h.id) || settled(h))).reduce((d, h) => (h.date > d ? h.date : d), '')
  const before = replay(data, id, asOf, (h) => !ids.has(h.id) && settled(h)).bal
  const after = replay(data, id, asOf, (h) => ids.has(h.id) || settled(h)).bal
  return { add: hits.reduce((a, h) => a + hitPoints(h), 0), before, after, shifts: shiftsLost(before, after) }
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
