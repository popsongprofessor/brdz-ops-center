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
export type Outcome = 'points' | 'dismissed' | 'coached' | 'terminated'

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
  /** Which shifts are being taken, in words ("Sat, Dec 26"). */
  shiftNote?: string
  /** Edited message texts; missing = the generated text. */
  message?: string
  trainerMessage?: string
  sentOn?: string
  closedOn?: string
  /** What the driver was told, kept as it was when points were confirmed. */
  told?: { before: number; after: number; shifts: number }
}
/** A balance typed in by hand (starting balances, corrections). Replaces everything before it. */
export interface BalanceSet { id: string; driverId: string; date: string; balance: number; lastHit?: string; note?: string }
export interface Data { drivers: Driver[]; hits: Hit[]; sets: BalanceSet[] }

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
type Event = { at: string; date: string; add?: number; set?: BalanceSet }

function replay(data: Data, driverId: string, asOf: string, include: (h: Hit) => boolean): State {
  const driver = data.drivers.find((d) => d.id === driverId)
  // ASSUMPTION: a new driver starts at -2 (the usual free point plus the extra one); the extra point ends after 3 weeks if unused.
  const s: State = driver?.firstRoute ? { bal: -2, graceEnds: addDays(driver.firstRoute, GRACE_DAYS) } : { bal: 0 }
  const events: Event[] = data.sets.filter((x) => x.driverId === driverId).map((x) => ({ at: `${x.date} 00:00 ${x.id}`, date: x.date, set: x }))
  for (const h of data.hits) {
    if (!include(h)) continue
    const p = hitPoints(h)
    if (p <= 0) continue
    if (h.driverId === driverId) events.push({ at: key(h), date: h.date, add: p })
    else if (h.trainerId === driverId) events.push({ at: key(h), date: h.date, add: p * TRAINER_RATE })
  }
  events.sort((a, b) => (a.at < b.at ? -1 : 1))
  for (const e of events) {
    if (e.date > asOf) break
    advance(s, e.date)
    if (e.set) { s.bal = e.set.balance; s.lastHit = e.set.lastHit; s.graceEnds = undefined }
    // ASSUMPTION: the 6 and 12 week clocks run from the day of the hit, and a trainer's share restarts the trainer's clock.
    else { s.bal += e.add || 0; s.lastHit = e.date }
  }
  advance(s, asOf)
  return s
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
export const shiftsText = (n: number) => `${n} ${n === 1 ? 'shift' : 'shifts'}`
export function dayText(d: string) {
  return new Date(utc(d)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}
export function timeText(t: string) {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

const SAID: Record<HitType, string> = {
  speeding: 'speeding', seatbelt: 'driving without a seatbelt', rolling_stop: 'a rolling stop at a stop sign', distraction: 'distracted driving',
  following: 'following too closely', stop_6plus: 'driving through a stop at 6 mph or more', phone: 'using a phone while driving',
  yellow: 'a light that turned red while you were in the intersection', red: 'driving through a red light', other: 'a safety violation',
}

/** PLACEHOLDER wording until Wesley's samples arrive. */
export function driverMessage(data: Data, hit: Hit): string {
  const first = (data.drivers.find((d) => d.id === hit.driverId)?.name || 'there').split(' ')[0]
  const when = `${dayText(hit.date)} at ${timeText(hit.time)}`
  if (hit.type === 'yellow') return `Call ${first} about ${when}: the light turned red while they were in the intersection. No safety points this time. Ask them to slow down early and stop on yellow whenever it is safe to.`
  const e = effect(data, hit)
  const taken = hit.shiftNote?.trim()
  const shifts = e.shifts
    ? `Because of that, you are losing ${shiftsText(e.shifts)}${taken ? `: ${taken}` : ''}.`
    : e.after <= 0 ? 'You are not losing a shift this time because you had a free point to use.' : 'You are not losing a shift this time.'
  const reset = e.after > 0 ? ' If you go 6 weeks with no safety hits, your balance goes back to 0.' : ''
  return `Hi ${first}, Netradyne recorded ${SAID[hit.type]} on ${when}. We reviewed it and it counts as ${pts(e.add)} under our Keeping It Safe policy, which puts your balance at ${fmt(e.after)}. ${shifts}${reset} Please reach out if you have questions.`
}

export function trainerMessage(data: Data, hit: Hit): string {
  const name = (id?: string) => (data.drivers.find((d) => d.id === id)?.name || 'your trainee').split(' ')[0]
  const e = effect(data, hit, hit.trainerId)
  return `Hi ${name(hit.trainerId)}, ${name(hit.driverId)} had a safety hit (${HIT_TYPES[hit.type].label.toLowerCase()}) on ${dayText(hit.date)} while you were training them. Trainers carry 25% of the points, so ${fmt(e.add)} was added and your balance is ${fmt(e.after)}. ${e.shifts ? `That costs you ${shiftsText(e.shifts)}.` : 'You are not losing a shift.'}`
}
