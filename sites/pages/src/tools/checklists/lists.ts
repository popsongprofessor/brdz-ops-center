/* Checklists (Clifford, 2026-12-21). Times mean "done by", in the checklist's own time zone.
   These are the starting lists. Anyone can change a list on its page (Edit list), which saves it for
   everyone; "Reset to starting list" brings these back. */

export type ListId = 'dispatcher' | 'ops-manager' | 'performance-coordinator' | 'hr-manager'

export interface ChecklistItem {
  id: string
  section: string
  text: string
  /** "HH:MM", 24-hour, in the checklist's time zone. Empty = any time today. */
  due?: string
  /** Site path of the tool for this task, e.g. /dispatch/board */
  link?: string
  /** Days it applies, 0 = Sunday ... 6 = Saturday. Empty = every day. Daily tasks only. */
  days?: number[]
  /** How often: every day (default), once a week (Sun-Sat), month, quarter, or as needed (no tick, a standing duty). */
  every?: Every
  /** How many times per period, e.g. 21 shoutouts a week. Default 1. */
  times?: number
  /** Monthly tasks: day of the month it's due (e.g. 15). Default: the last day of the month. */
  dueDay?: number
  /** Weekly tasks: weekday it's due (0 = Sunday ... 6 = Saturday; due holds the time). Default: Saturday. */
  dueDow?: number
  /** Weekend catch-up tasks: the id of the daily task it makes up for Friday and Saturday. */
  catchUpFor?: string
  /** One-time tasks: the day it's due (YYYY-MM-DD; due holds the time) and the day it was added. */
  dueDate?: string
  createdOn?: string
}

export type Every = 'once' | 'day' | 'week' | 'month' | 'quarter' | 'asneeded'
export const EVERY_LABEL: Record<Every, string> = { once: 'One time', day: 'Daily', week: 'Weekly', month: 'Monthly', quarter: 'Quarterly', asneeded: 'Ongoing' }

export interface Done {
  by: string
  at: number
  note?: string
}

export interface ChecklistDef {
  id: ListId
  name: string
  desc: string
  /** true = one list per station, picked with the site's DII4 / DII5 toggle (station-local times). */
  perStation: boolean
  /** false = tile shows "Soon" until its tasks are set. */
  live: boolean
  /** The one person who works this list: no name box, the page greets them and ticks are saved in their name. */
  person?: string
}

/* Checklists category (Clifford, 2026-12-21). One Dispatcher checklist, switched between DII4 and DII5
   with the station toggle. Ops Manager built first. Lists that cover both stations use Eastern time. */
export const CHECKLISTS: ChecklistDef[] = [
  { id: 'ops-manager', name: 'Ops Manager Checklist', desc: "Orlando's daily, weekly, monthly and quarterly tasks", perStation: false, live: true, person: 'Orlando' },
  { id: 'dispatcher', name: 'Dispatcher Checklist', desc: 'Daily dispatch tasks, from morning count to the Love Letter. DII4 / DII5 toggle', perStation: true, live: true },
  { id: 'performance-coordinator', name: 'Performance Coordinator Checklist', desc: 'Scorecard, coaching, safety and quality follow-ups', perStation: false, live: false },
  { id: 'hr-manager', name: 'HR Manager Checklist', desc: 'Swaps, write-ups, HR flags, onboarding and trainers', perStation: false, live: false },
]

export const LIST_IDS = CHECKLISTS.map((c) => c.id)
export const checklistDef = (id: string | undefined) => CHECKLISTS.find((c) => c.id === id)
export const SHARED_TZ = { tz: 'America/New_York', zone: 'ET' }

const DISPATCHER: ChecklistItem[] = [
  { id: 'd-count', section: 'Morning', due: '07:45', text: "Check today's route count and who is rostered", link: '/dispatch/board' },
  { id: 'd-vto-post', section: 'Morning', due: '08:45', text: 'Work out VTO and BUD and post the offer in #VTO', link: '/dispatch/board' },
  { id: 'd-vto-award', section: 'Morning', due: '09:00', text: 'Award VTO and BUD by reply order and set the shift blocks in Cortex', link: '/dispatch/board' },
  { id: 'd-swaps', section: 'Morning', due: '09:15', text: 'Finish swaps and van assignments', link: '/dispatch/board' },
  { id: 'd-stamp', section: 'Morning', due: '09:30', text: 'Stamp and print the route sheets', link: '/dispatch/board' },
  { id: 'd-standup', section: 'Morning', due: '09:30', text: 'Post stand-up times to #VTO', link: '/dispatch/board' },
  { id: 'd-edv', section: 'Morning', due: '10:30', text: 'Check the EDV Mileage Map and van charge on long EDV routes', link: '/dispatch/edv-map' },
  { id: 'd-reminders', section: 'Morning', due: '11:00', text: 'Send Driver Reminder texts (pickups, hub, high-risk CDF stops)', link: '/dispatch/reminders' },
  { id: 'd-sweepers', section: 'Launch', due: '11:30', text: 'Pick sweepers and rescue drivers' },
  { id: 'd-dvic', section: 'Launch', due: '14:00', text: 'Run the DVIC checks (11:30 to 2:00) and text drivers under 90 seconds', link: '/dispatch/dvic' },
  { id: 'd-pace', section: 'On the road', due: '15:00', text: 'Send Pace Check texts to High and Watch routes on the Late RTS map', link: '/dispatch/late-rts' },
  { id: 'd-rescues', section: 'On the road', due: '17:00', text: 'Send rescues where the Late RTS map shows risk', link: '/dispatch/late-rts' },
  { id: 'd-roster', section: 'Evening', due: '18:30', text: "Build tomorrow's roster once the route count lands", link: '/dispatch/board' },
  { id: 'd-roster-cortex', section: 'Evening', due: '19:00', text: 'Enter the roster in Cortex (Edit Route Assignments)', link: '/dispatch/board' },
  { id: 'd-ore', section: 'Evening', due: '19:30', text: "Put first-route drivers on an ORE route and add the trainer's Rider block" },
  { id: 'd-love-letter', section: 'Evening', due: '21:00', text: 'Check and post the Love Letter in Discord', link: '/dispatch/love-letter' },
]

// Clifford's Ops Manager responsibilities (Google Doc "Operations Manager"), with his edits of 2026-12-21
// (4 PM and 4:10 PM ET). Times are Eastern. Daily tasks run Sunday to Thursday; each also gets a Sunday 3 PM
// "Catch-up for Friday and Saturday" task (withCatchUps). Weekly tasks are due Saturday, monthly on the last day
// (or dueDay), quarterly on the quarter's last day. Meetings, then Ongoing, sit at the bottom.
const SUN_THU = [0, 1, 2, 3, 4]
const OPS_MANAGER: ChecklistItem[] = [
  { id: 'm-dcdpmo', section: 'Day of Ops', due: '17:00', days: SUN_THU, text: 'Ensure projected DC DPMO is under 2,000' },
  { id: 'm-dsb', section: 'Day of Ops', due: '17:00', days: SUN_THU, text: 'Ensure S-ND-NR is 0' },
  { id: 'm-safety', section: 'Day of Ops', due: '17:00', days: SUN_THU, text: 'Ensure Safety will be in the top 25% of Fantastic' },
  { id: 'm-dvic', section: 'Day of Ops', due: '17:00', days: SUN_THU, text: 'Ensure DVIC compliance is 100%', link: '/dispatch/dvic' },
  { id: 'm-otd', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Ensure OTD is 95%+' },
  { id: 'm-coaching', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Coaching queue is empty for drivers working today' },
  { id: 'm-fantastic', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Take action if not on track for Fantastic+ this week (Safety, Quality, Service Reliability)' },
  { id: 'm-weekend-dispatch', section: 'Day of Ops', due: '22:00', days: [4], text: 'Give support and expectations to Friday/Saturday Dispatchers' },
  { id: 'm-efficiency', section: 'Day of Ops', every: 'week', dueDow: 3, due: '22:00', text: 'Give report for why routes averaged over or under 9.7 man-hours' },
  { id: 'm-amazon-l6', section: 'Day of Ops', every: 'week', text: 'Check in with the Amazon OTR L6 on performance from their side' },
  { id: 'm-amazon-l5', section: 'Day of Ops', every: 'week', times: 4, text: 'Check in with an Amazon OTR L5 on performance from their side' },

  { id: 'm-vorr', section: 'Fleet', due: '08:00', days: [1], text: 'VORR is 95%+ at 8 AM Monday' },
  { id: 'm-van-returns', section: 'Fleet', every: 'week', text: 'All vans picked up or returned as scheduled' },
  { id: 'm-supplies', section: 'Fleet', every: 'week', text: 'All fleet tools, supplies and parts ordered as needed' },
  { id: 'm-fleet-exec', section: 'Fleet', every: 'week', times: 4, text: 'Check the Fleet Execution score' },
  { id: 'm-repairs', section: 'Fleet', every: 'week', text: 'Van repairs done on time, with multiple quotes for expensive repairs', link: '/fleet/vehicle-flags' },
  { id: 'm-dispatch-kit', section: 'Fleet', every: 'week', text: 'Dispatch has working vans, in-van supplies and support tools for load out for next week' },
  { id: 'm-van-docs', section: 'Fleet', every: 'week', text: 'Every van has its insurance card, registration, license plate and working Netradyne' },
  { id: 'm-vsa', section: 'Fleet', every: 'week', text: 'Zero VSAs this week' },
  { id: 'm-vsa-train', section: 'Fleet', every: 'month', text: 'DAs, Dispatchers and Lead Drivers trained to avoid VSAs' },
  { id: 'm-fca', section: 'Fleet', every: 'quarter', text: 'FCA compliance met on time' },

  { id: 'm-pes', section: 'Team Development', every: 'week', text: 'Took steps to ensure a 98%+ Positive Environment Score' },
  { id: 'm-shoutouts', section: 'Team Development', every: 'week', times: 21, text: 'Send a shoutout' },
  { id: 'm-dsp-schedule', section: 'Team Development', every: 'month', dueDay: 15, text: 'Dispatcher schedule set' },

  { id: 'm-dsp-dii4', section: 'Meetings', due: '22:00', days: SUN_THU, text: 'Daily check-in with the DII4 Dispatcher: task log and checklist review' },
  { id: 'm-dsp-dii5', section: 'Meetings', due: '22:00', days: SUN_THU, text: 'Daily check-in with the DII5 Dispatcher: task log and checklist review' },
  { id: 'm-standup-dii4', section: 'Meetings', every: 'week', times: 2, text: 'Be at Stand Up and Load Out at DII4' },
  { id: 'm-standup-dii5', section: 'Meetings', every: 'week', times: 3, text: 'Be at Stand Up and Load Out at DII5' },
  { id: 'm-staff', section: 'Meetings', every: 'week', text: 'Be at the weekly staff meeting' },
  { id: 'm-owner', section: 'Meetings', every: 'week', text: 'Weekly 1-on-1 with the Owner' },
  { id: 'm-afm', section: 'Meetings', every: 'week', text: 'Face-to-face check-in with the Assistant Fleet Manager: debrief, accountability and task log' },
  { id: 'm-phones', section: 'Meetings', every: 'week', text: 'Face-to-face with the Phone Manager (need 120 active lines at DII5 and 40 at DII4)' },
  { id: 'm-asst-dsp', section: 'Meetings', every: 'week', text: 'Check in with each Assistant Dispatcher for 5+ minutes' },
  { id: 'm-train-dispatch', section: 'Meetings', every: 'quarter', text: 'Run the 1-2 hour training meeting with all Dispatchers' },
  { id: 'm-train-leads', section: 'Meetings', every: 'quarter', text: 'Run the 1-2 hour training meeting with all Lead Drivers' },

  // Ticked once a day to show the Ongoing list was looked over (shown in the Ongoing box, not as a task row).
  { id: 'm-ongoing-review', section: 'Ongoing', due: '22:00', days: SUN_THU, text: 'Looked over the Ongoing list today' },
  { id: 'm-uniform', section: 'Ongoing', every: 'asneeded', text: 'Uniform compliance is 95%+' },
  { id: 'm-capacity', section: 'Ongoing', every: 'asneeded', text: 'Take as many routes as possible (Capacity/Reliability at least double the station average)' },
  { id: 'm-clean', section: 'Ongoing', every: 'asneeded', text: 'Vans acceptably clean' },
  { id: 'm-drivers', section: 'Ongoing', every: 'asneeded', text: 'Spend a few minutes talking with drivers to build relationships (20+ drivers a week)' },
  { id: 'm-train-reach', section: 'Ongoing', every: 'asneeded', text: 'Proactive training reach-outs to Dispatchers and Assistant Dispatchers' },
  { id: 'm-support', section: 'Ongoing', every: 'asneeded', text: 'Support Dispatchers through the day: check in with them or take their calls' },
  { id: 'm-adhoc-repairs', section: 'Ongoing', every: 'asneeded', text: 'Coordinate ad-hoc vehicle repairs' },
  { id: 'm-discipline', section: 'Ongoing', every: 'asneeded', text: 'Take disciplinary action with Dispatchers when needed' },
  { id: 'm-incident', section: 'Ongoing', every: 'asneeded', text: 'Respond to property and vehicle incidents right away, going on site if needed, and follow the response policy' },
  { id: 'm-payments', section: 'Ongoing', every: 'asneeded', text: 'Manage incident payments' },
  { id: 'm-phone', section: 'Ongoing', every: 'asneeded', text: 'Be reachable by phone for the Owner, HR Manager, CoS, your team and Dispatchers during operating hours (about 8:30 AM to 11:30 PM ET)' },
]

/** Sunday 3 PM catch-up for each Sunday-to-Thursday daily task, covering Friday and Saturday. Listed first on Sundays. */
function withCatchUps(list: ChecklistItem[]): ChecklistItem[] {
  const catchUps = list
    .filter((it) => (it.every || 'day') === 'day' && it.section !== 'Ongoing' && it.days?.includes(0) && !it.days.includes(5))
    .map((it): ChecklistItem => ({ id: `${it.id}-cu`, section: 'Weekend Catch-up', due: '15:00', days: [0], catchUpFor: it.id, text: `Catch-up for Friday and Saturday: ${it.text}`, ...(it.link ? { link: it.link } : {}) }))
  return [...catchUps, ...list]
}

export const DEFAULT_LISTS: Record<ListId, ChecklistItem[]> = {
  dispatcher: DISPATCHER,
  'ops-manager': withCatchUps(OPS_MANAGER),
  'performance-coordinator': [
    { id: 'p-performance', section: 'Daily', due: '10:00', text: 'Work the high-urgency drivers on Driver Performance', link: '/planning/drivers' },
    { id: 'p-cdf', section: 'Daily', due: '12:00', text: "Review yesterday's customer feedback (CDFs) and DSBs and note who needs coaching" },
    { id: 'p-safety', section: 'Daily', due: '14:00', text: 'Review new safety hits and decide shift downgrades' },
    { id: 'p-coaching', section: 'Daily', due: '17:00', text: "Log today's coaching conversations in 9mo" },
    { id: 'p-scorecard', section: 'Weekly', due: '12:00', days: [3], text: 'Review the new weekly scorecard and pick this week\'s focus drivers', link: '/planning/drivers' },
    { id: 'p-dvic-week', section: 'Weekly', due: '15:00', days: [5], text: 'Review DVIC compliance for the week and follow up with repeat misses', link: '/dispatch/dvic' },
  ],
  'hr-manager': [
    { id: 'h-flags', section: 'Daily', due: '09:00', text: 'Review HR Flags from Discord', link: '/hr/discord-flags' },
    { id: 'h-swaps', section: 'Daily', due: '10:00', text: 'Approve or deny shift swaps', link: '/hr/swaps' },
    { id: 'h-callouts', section: 'Daily', due: '12:00', text: "Review yesterday's call-outs and no-shows" },
    { id: 'h-onboarding', section: 'Daily', due: '14:00', text: 'Move new hires along the onboarding pipeline', link: '/onboarding/board' },
    { id: 'h-trainer', section: 'Daily', due: '16:00', text: "Pick trainers for tomorrow's first-route drivers and note it on the trainer's Training shift" },
    { id: 'h-uniforms', section: 'Daily', due: '17:00', text: 'Handle uniform requests' },
    { id: 'h-writeups', section: 'Weekly', due: '12:00', days: [2], text: 'Approve attendance write-ups', link: '/hr/writeups' },
  ],
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekday(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12)).getUTCDay()
}

export const everyOf = (item: ChecklistItem): Every => item.every || 'day'
export const timesOf = (item: ChecklistItem): number => Math.max(1, Math.min(100, Math.floor(item.times || 1)))

/** Tasks for a day: daily ones on their weekdays, every weekly/monthly/quarterly one, no as-needed ones. */
export function itemsFor(list: ChecklistItem[], iso: string): ChecklistItem[] {
  const day = weekday(iso)
  return list.filter((item) => {
    const every = everyOf(item)
    if (every === 'asneeded') return false
    // One-time tasks show from the day they were added; the page hides them after the day they were done.
    if (every === 'once') return !!item.dueDate && (!item.createdOn || item.createdOn <= iso)
    if (every !== 'day') return true
    return !item.days?.length || item.days.includes(day)
  })
}

export const standing = (list: ChecklistItem[]) => list.filter((item) => everyOf(item) === 'asneeded')

function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n, 12)).toISOString().slice(0, 10)
}

/** The date a task's ticks are saved under for a viewed day: a one-time task's due date, else periodStart. */
export function periodOf(item: ChecklistItem, iso: string): string {
  return everyOf(item) === 'once' ? item.dueDate || iso : periodStart(iso, everyOf(item))
}

/** First day of the period a task's ticks are saved under: the day, its Sunday, the 1st of the month, or of the quarter. */
export function periodStart(iso: string, every: Every): string {
  if (every === 'week') return addDaysIso(iso, -weekday(iso)) // Sunday: BRDZ and Amazon scorecard weeks run Sun-Sat
  if (every === 'month') return `${iso.slice(0, 7)}-01`
  if (every === 'quarter') {
    const m = Number(iso.slice(5, 7))
    return `${iso.slice(0, 4)}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`
  }
  return iso
}

/** Last day of that period. */
export function periodEnd(iso: string, every: Every): string {
  const start = periodStart(iso, every)
  if (every === 'week') return addDaysIso(start, 6)
  if (every === 'month' || every === 'quarter') {
    const [y, m] = start.split('-').map(Number)
    const months = every === 'month' ? 1 : 3
    return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + months, 0, 12)).toISOString().slice(0, 10)
  }
  return iso
}

const dowOf = (item: ChecklistItem): number | null =>
  Number.isInteger(item.dueDow) && item.dueDow! >= 0 && item.dueDow! <= 6 ? item.dueDow! : null

/** The day a weekly / monthly / quarterly task is due: Saturday, the month's last day (or its dueDay), the quarter's last day. */
export function dueDate(item: ChecklistItem, iso: string): string {
  const every = everyOf(item)
  if (every === 'once') return item.dueDate || iso
  if (every === 'week' && dowOf(item) != null) return addDaysIso(periodStart(iso, 'week'), dowOf(item)!)
  if (every === 'month' && item.dueDay) {
    const end = periodEnd(iso, 'month')
    const day = Math.min(Math.max(1, Math.floor(item.dueDay)), Number(end.slice(8, 10)))
    return `${iso.slice(0, 7)}-${String(day).padStart(2, '0')}`
  }
  return periodEnd(iso, every)
}

export const PERIOD_WORD: Record<Every, string> = { once: '', day: 'today', week: 'this week', month: 'this month', quarter: 'this quarter', asneeded: '' }

/** Tick keys for a task: "id" for the first, "id.2", "id.3" ... for counted tasks. */
export const tickKey = (id: string, n: number) => (n <= 1 ? id : `${id}.${n}`)
export function ticksOf(item: ChecklistItem, done: Record<string, Done>): Done[] {
  const out: Done[] = []
  for (let n = 1; n <= timesOf(item); n++) { const d = done[tickKey(item.id, n)]; if (d) out.push(d) }
  return out
}

export function dueMinutes(due: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(due || '').trim())
  if (!m) return null
  const mins = Number(m[1]) * 60 + Number(m[2])
  return mins >= 0 && mins < 24 * 60 ? mins : null
}

export function dueLabel(due: string | undefined): string {
  const mins = dueMinutes(due)
  if (mins == null) return 'Any time'
  const h = Math.floor(mins / 60)
  const mm = String(mins % 60).padStart(2, '0')
  return `${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`
}

export type ItemState = 'done' | 'late' | 'soon' | 'open'

/** done = the ticks saved for this task's period. nowDay/nowMinutes are local date and minute of the day. */
export function itemState(item: ChecklistItem, done: Record<string, Done>, iso: string, nowDay: string, nowMinutes: number): ItemState {
  if (ticksOf(item, done).length >= timesOf(item)) return 'done'
  const every = everyOf(item)
  if (every === 'once') {
    const due = dueDate(item, iso)
    if (due < nowDay) return 'late'
    if (due > nowDay) return 'open'
    const mins = dueMinutes(item.due)
    if (mins != null && nowMinutes > mins) return 'late'
    return 'soon'
  }
  if (every !== 'day') {
    const due = dueDate(item, iso)
    if (due < nowDay) return 'late'
    if (due > nowDay) return 'open'
    const mins = every === 'week' ? dueMinutes(item.due) : null
    return mins != null && nowMinutes > mins ? 'late' : 'soon'
  }
  if (iso < nowDay) return 'late'
  if (iso > nowDay) return 'open'
  const mins = dueMinutes(item.due)
  if (mins == null) return 'open'
  if (nowMinutes > mins) return 'late'
  if (mins - nowMinutes <= 30) return 'soon'
  return 'open'
}

/** doneByPeriod: ticks keyed by period start date (see periodStart). */
export function doneFor(item: ChecklistItem, iso: string, doneByPeriod: Record<string, Record<string, Done>>): Record<string, Done> {
  return doneByPeriod[periodOf(item, iso)] || {}
}

export function summary(items: ChecklistItem[], doneByPeriod: Record<string, Record<string, Done>>, iso: string, nowDay: string, nowMinutes: number) {
  let complete = 0
  let late = 0
  for (const item of items) {
    const s = itemState(item, doneFor(item, iso, doneByPeriod), iso, nowDay, nowMinutes)
    if (s === 'done') complete++
    else if (s === 'late') late++
  }
  return { total: items.length, complete, late }
}

const EVERY_ORDER: Record<Every, number> = { once: -1, day: 0, week: 1, month: 2, quarter: 3, asneeded: 4 }

export function sections(items: ChecklistItem[]): { name: string; items: ChecklistItem[] }[] {
  const out: { name: string; items: ChecklistItem[] }[] = []
  for (const item of items) {
    const name = item.section.trim() || 'Other'
    let group = out.find((g) => g.name === name)
    if (!group) { group = { name, items: [] }; out.push(group) }
    group.items.push(item)
  }
  for (const g of out) g.items.sort((a, b) => EVERY_ORDER[everyOf(a)] - EVERY_ORDER[everyOf(b)] || (dueMinutes(a.due) ?? 9999) - (dueMinutes(b.due) ?? 9999))
  return out
}

/** Clean a list typed on the page before it is saved. */
export function cleanList(list: ChecklistItem[]): ChecklistItem[] {
  const seen = new Set<string>()
  const out: ChecklistItem[] = []
  for (const raw of list) {
    const text = String(raw.text || '').trim().slice(0, 200)
    if (!text) continue
    let id = String(raw.id || '').replace(/[^\w-]/g, '').slice(0, 40) || `i-${Math.random().toString(36).slice(2, 8)}`
    while (seen.has(id)) id = `${id}-x`
    seen.add(id)
    const due = dueMinutes(raw.due) == null ? '' : String(raw.due).trim().padStart(5, '0')
    const link = String(raw.link || '').trim()
    const every: Every = raw.every && raw.every in EVERY_LABEL ? raw.every : 'day'
    const dueDate = every === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.dueDate || '')) ? String(raw.dueDate) : ''
    const createdOn = every === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(String(raw.createdOn || '')) ? String(raw.createdOn) : ''
    if (every === 'once' && !dueDate) continue
    const days = every === 'day' ? (raw.days || []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : []
    const times = every === 'asneeded' || every === 'once' ? 1 : Math.max(1, Math.min(100, Math.floor(Number(raw.times) || 1)))
    const dueDay = every === 'month' ? Math.max(0, Math.min(31, Math.floor(Number(raw.dueDay) || 0))) : 0
    const dueDow = every === 'week' && raw.dueDow != null && Number.isInteger(Number(raw.dueDow)) && Number(raw.dueDow) >= 0 && Number(raw.dueDow) <= 6 ? Number(raw.dueDow) : null
    out.push({
      id,
      section: String(raw.section || '').trim().slice(0, 40) || 'Other',
      text,
      ...(due && (every === 'day' || every === 'once' || (every === 'week' && dueDow != null)) ? { due } : {}),
      ...(link.startsWith('/') ? { link: link.slice(0, 120) } : {}),
      ...(days.length && days.length < 7 ? { days: [...new Set(days)].sort() } : {}),
      ...(every !== 'day' ? { every } : {}),
      ...(times > 1 ? { times } : {}),
      ...(dueDay ? { dueDay } : {}),
      ...(dueDow != null ? { dueDow } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(createdOn ? { createdOn } : {}),
      ...(raw.catchUpFor && every === 'day' ? { catchUpFor: String(raw.catchUpFor).replace(/[^\w-]/g, '').slice(0, 40) } : {}),
    })
  }
  return out
}
