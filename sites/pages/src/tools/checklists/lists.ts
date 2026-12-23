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
  /** Marked "Not completed" (Clifford, 2026-12-21): permanent like a tick; note holds the reason. */
  missed?: boolean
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
  /** true = an end-of-day Submit button; the Mac mini then emails the day's report (Dispatcher). */
  submit?: boolean
}

/* Checklists category (Clifford, 2026-12-21). One Dispatcher checklist, switched between DII4 and DII5
   with the station toggle. Ops Manager built first. Lists that cover both stations use Eastern time. */
export const CHECKLISTS: ChecklistDef[] = [
  { id: 'ops-manager', name: 'Ops Manager Checklist', desc: "Orlando's daily, weekly, monthly and quarterly tasks", perStation: false, live: true, person: 'Orlando' },
  { id: 'dispatcher', name: 'Dispatcher Checklist', desc: 'Daily dispatch SOP, morning to close. Same tasks at DII4 and DII5 in local time', perStation: true, live: true, submit: true },
  { id: 'performance-coordinator', name: 'Performance Coordinator Checklist', desc: 'Scorecard, coaching, safety and quality follow-ups', perStation: false, live: false },
  { id: 'hr-manager', name: 'HR Manager Checklist', desc: 'Swaps, write-ups, HR flags, onboarding and trainers', perStation: false, live: false },
]

export const LIST_IDS = CHECKLISTS.map((c) => c.id)
export const checklistDef = (id: string | undefined) => CHECKLISTS.find((c) => c.id === id)
export const SHARED_TZ = { tz: 'America/New_York', zone: 'ET' }

// From the "DII5 DAILY DISPATCH" Asana project (Clifford, 2026-12-21). The same list runs at both stations,
// with the same clock times in each station's own time zone (DII5 Eastern, DII4 Central). Every day.
const DISPATCHER: ChecklistItem[] = [
  { id: 'd-edv-charge', section: 'Morning (8:30 to stand-up)', due: '08:45', text: 'Check EDV charge and swap vans if needed', link: '/dispatch/edv-map' },
  { id: 'd-vto-offer', section: 'Morning (8:30 to stand-up)', due: '09:00', text: 'VTO offered and assigned', link: '/dispatch/board' },
  { id: 'd-wave-times', section: 'Morning (8:30 to stand-up)', due: '09:30', text: 'Post wave times and stand-up times', link: '/dispatch/board' },
  { id: 'd-bags', section: 'Morning (8:30 to stand-up)', due: '10:10', text: 'Create bags' },
  { id: 'd-sweeper-plan', section: 'Morning (8:30 to stand-up)', due: '10:10', text: 'Create sweeper plan' },

  { id: 'd-standup', section: 'Loadout (stand-up to 1:00)', due: '12:00', text: 'Stand-up: check uniforms, PAGE+' },
  { id: 'd-loadout', section: 'Loadout (stand-up to 1:00)', due: '13:00', text: 'Successful loadout with 95%+ OTD, or give the reason why not' },
  { id: 'd-vto-channel', section: 'Loadout (stand-up to 1:00)', due: '12:05', text: 'Delete the VTO channel so drivers see the rules and the tenured drivers list' },
  { id: 'd-love-letter-1', section: 'Loadout (stand-up to 1:00)', due: '12:30', text: 'Post the FIRST Love Letter right after loadout', link: '/dispatch/love-letter' },
  { id: 'd-buds', section: 'Loadout (stand-up to 1:00)', due: '12:30', text: 'Release BUDs (or keep them for extra tasks)' },
  { id: 'd-day-plan', section: 'Loadout (stand-up to 1:00)', due: '12:30', text: 'Build the plan for the day with the Assistant Dispatcher, so it is clear who is in charge of which tasks' },
  { id: 'd-scheduling', section: 'Loadout (stand-up to 1:00)', due: '13:00', text: 'Update Scheduling for call-outs and VTO (it locks after 1:00)' },

  { id: 'd-netradyne', section: 'On the Road (1:00 to 6:00)', due: '14:00', text: 'Check Netradynes are active and make a list for later repairs' },
  { id: 'd-desk', section: 'On the Road (1:00 to 6:00)', due: '17:30', text: 'Organize the desk and prep the cart to go outside' },
  { id: 'd-roster', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'When routes drop: roster tomorrow, do the sign-out sheet and notify ride-alongs; put new drivers in last wave', link: '/dispatch/board' },
  { id: 'd-pre-vto', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'Decide whether PRE VTO is needed' },
  { id: 'd-pace', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'Monitor safety and send pace updates', link: '/dispatch/late-rts' },
  { id: 'd-rts-coaching-plan', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'Plan RTS in-person coaching: who, and on what (Netradyne events, quality, DVIC, pace)' },
  { id: 'd-cart', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'AD or Dispatch goes outside with the cart while the other finishes computer work' },
  { id: 'd-ecoaching', section: 'On the Road (1:00 to 6:00)', due: '18:00', text: 'Send electronic coaching (9mo app)' },

  { id: 'd-rescues', section: 'RTS & Close (6:00 to 10:00)', due: '18:00', text: 'Send rescues as drivers finish', link: '/dispatch/late-rts' },
  { id: 'd-ld-rts', section: 'RTS & Close (6:00 to 10:00)', due: '20:00', text: 'LD is brought back to RTS: check bags, clean vans as they arrive, greet drivers' },
  { id: 'd-ld-inside', section: 'RTS & Close (6:00 to 10:00)', due: '21:00', text: 'LD goes inside: put up bags, charge phones, check EDV charging' },
  { id: 'd-ld-leaves', section: 'RTS & Close (6:00 to 10:00)', due: '21:15', text: 'LD leaves NO LATER than 9:15 PM' },
  { id: 'd-pre-vto-open', section: 'RTS & Close (6:00 to 10:00)', due: '21:15', text: 'Open PRE VTO after the last driver is back, or by 9:15 PM' },
  { id: 'd-close-out', section: 'RTS & Close (6:00 to 10:00)', due: '21:30', text: 'Close out: final EDV charging check, count and check bags, charge phones' },
  { id: 'd-netradyne-fixed', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'All broken Netradynes repaired or logged with Fleet', link: '/fleet/vehicle-flags' },
  { id: 'd-rts-coaching', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'All in-person coaching complete' },
  { id: 'd-vans-clean', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'All vans clean' },
  { id: 'd-clock-out', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'Clock drivers out by their projected RTS time' },
  { id: 'd-signout-upload', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'Upload the sign-out sheet to the timecard channels' },
  { id: 'd-love-letter', section: 'RTS & Close (6:00 to 10:00)', due: '22:00', text: 'Post the Love Letter within 15 minutes of the last driver signing out', link: '/dispatch/love-letter' },

  // Standing rules: apply all day, every day. Ticked once a day to show they were looked over.
  { id: 'd-ongoing-review', section: 'Ongoing', due: '10:00', text: 'Looked over the standing rules today' },
  { id: 'd-discord', section: 'Ongoing', every: 'asneeded', text: 'Answer Discord messages within 3 minutes' },
  { id: 'd-netradyne-call', section: 'Ongoing', every: 'asneeded', text: 'Call about Netradyne alerts within 30 seconds of the alert' },
  { id: 'd-pace-updates', section: 'Ongoing', every: 'asneeded', text: 'Give drivers pace updates', link: '/dispatch/late-rts' },
  { id: 'd-downgrades', section: 'Ongoing', every: 'asneeded', text: 'Recommend driver downgrades as needed' },
  { id: 'd-greet', section: 'Ongoing', every: 'asneeded', text: 'Greet drivers' },
  { id: 'd-fleet', section: 'Ongoing', every: 'asneeded', text: 'Report every fleet issue to Daily Fleet (message Jared or Orlando right away)', link: '/fleet/vehicle-flags' },
  { id: 'd-policies', section: 'Ongoing', every: 'asneeded', text: 'Stay current on policies: injury, attendance, bonuses, overtime' },
  { id: 'd-rescue-rule', section: 'Ongoing', every: 'asneeded', text: 'Rescues only for drivers with 25+ stops left OR real issues (no splitting 10 to 20 stops)' },
  { id: 'd-uniforms', section: 'Ongoing', every: 'asneeded', text: 'Check uniforms at every stand-up; escalate to Orlando, then Cliff' },
  { id: 'd-ld-rule', section: 'Ongoing', every: 'asneeded', text: 'The LD is the last "driver" to clock out or helps dispatch at RTS, and is clocked out by 9:15 PM' },
]

// Clifford's Ops Manager responsibilities (Google Doc "Operations Manager"), with his edits of 2026-12-21
// (4 PM and 4:10 PM ET). Times are Eastern. Daily tasks run Sunday to Thursday; each also gets a Sunday 3 PM
// "Catch-up for Friday and Saturday" task (withCatchUps). Weekly tasks are due Saturday, monthly on the last day
// (or dueDay), quarterly on the quarter's last day. Meetings, then Ongoing, sit at the bottom.
const SUN_THU = [0, 1, 2, 3, 4]
const OPS_MANAGER: ChecklistItem[] = [
  { id: 'm-dcdpmo', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Ensure projected DC DPMO is under 2,000' },
  { id: 'm-dsb', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Ensure S-ND-NR is 0' },
  { id: 'm-safety', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Ensure Safety will be in the top 25% of Fantastic' },
  { id: 'm-dvic', section: 'Day of Ops', due: '17:00', days: SUN_THU, text: 'Ensure DVIC compliance is 100%', link: '/dispatch/dvic' },
  { id: 'm-otd', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Ensure OTD is 95%+' },
  { id: 'm-coaching', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Coaching queue is empty for drivers working today' },
  { id: 'm-fantastic', section: 'Day of Ops', due: '22:00', days: SUN_THU, text: 'Take action if not on track for Fantastic+ this week (Safety, Quality, Service Reliability)' },
  { id: 'm-weekend-dispatch', section: 'Day of Ops', due: '22:00', days: [4], text: 'Give support and expectations to Friday/Saturday Dispatchers' },
  { id: 'm-efficiency', section: 'Day of Ops', every: 'week', dueDow: 3, due: '22:00', text: 'Give report for why routes averaged over or under 9.7 man-hours' },
  { id: 'm-capacity-future', section: 'Day of Ops', every: 'week', dueDow: 0, due: '17:00', text: 'Update DSP Capacity for all future weeks' },
  { id: 'm-capacity-7day', section: 'Day of Ops', due: '17:00', days: [2, 4], text: 'Reassess DSP Capacity for the next 7 days' },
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
// Clifford 2026-12-21: no weekend catch-up for the daily dispatcher check-ins.
const NO_CATCH_UP = new Set(['m-dsp-dii4', 'm-dsp-dii5'])

function withCatchUps(list: ChecklistItem[]): ChecklistItem[] {
  const catchUps = list
    .filter((it) => !NO_CATCH_UP.has(it.id) && (it.every || 'day') === 'day' && it.section !== 'Ongoing' && it.days?.includes(0) && !it.days.includes(5))
    .map((it): ChecklistItem => ({ id: `${it.id}-cu`, section: 'Weekend Catch-up', due: '15:00', days: [0], catchUpFor: it.id, text: `Catch-up for Friday and Saturday: ${it.text}`, ...(it.link ? { link: it.link } : {}) }))
  return [...catchUps, ...list]
}

/** The starting lists in code, before generated tasks (weekend catch-ups) are added. */
export const CODE_LISTS: Record<ListId, ChecklistItem[]> = {
  dispatcher: DISPATCHER,
  'ops-manager': OPS_MANAGER,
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

/* DII4 runs later than DII5 (Clifford, 2026-12-21): same tasks, these due times in Central. LD tasks are
   30 minutes later; the close and the "looked over" tick are due by 10:30 PM. */
const DISPATCHER_DII4_DUE: Record<string, string> = {
  'd-edv-charge': '09:30', 'd-wave-times': '10:00', 'd-bags': '10:45', 'd-sweeper-plan': '10:45',
  'd-standup': '12:30', 'd-vto-channel': '13:00', 'd-love-letter-1': '13:00', 'd-buds': '13:15', 'd-day-plan': '13:15',
  'd-cart': '19:00', 'd-rescues': '20:00',
  'd-ld-rts': '20:30', 'd-ld-inside': '21:30', 'd-ld-leaves': '21:45',
  'd-rts-coaching': '22:30', 'd-close-out': '22:30', 'd-vans-clean': '22:30', 'd-clock-out': '22:30', 'd-love-letter': '22:30',
  'd-ongoing-review': '22:30', 'd-netradyne-fixed': '22:30', 'd-signout-upload': '22:30',
}

/** The starting list in code for a station (station matters only for the Dispatcher list). */
export function codeList(list: ListId, station?: string): ChecklistItem[] {
  const items = CODE_LISTS[list]
  if (list !== 'dispatcher' || station !== 'DII4') return items
  return items.map((it) => (DISPATCHER_DII4_DUE[it.id] ? { ...it, due: DISPATCHER_DII4_DUE[it.id] } : it))
}

/** Tasks made from other tasks: the Ops Manager's Sunday catch-ups. Never stored; rebuilt after owner edits. */
function withGenerated(list: ListId, items: ChecklistItem[]): ChecklistItem[] {
  return list === 'ops-manager' ? withCatchUps(items) : items
}

export const DEFAULT_LISTS = Object.fromEntries(
  (Object.keys(CODE_LISTS) as ListId[]).map((l) => [l, withGenerated(l, CODE_LISTS[l])]),
) as Record<ListId, ChecklistItem[]>

/** The starting list (with generated tasks) for a station. */
export const defaultList = (list: ListId, station?: string): ChecklistItem[] =>
  list === 'dispatcher' && station === 'DII4' ? withGenerated(list, codeList(list, station)) : DEFAULT_LISTS[list]

/* Owner edits are stored as changes against the list in code (Clifford, 2026-12-21: a saved full copy hid
   later changes in code). changed: only the fields he changed (null = field cleared). removed: code tasks he
   deleted. extra: tasks he added in Edit list. order: his order, by id. New tasks in code still show, and
   code changes to fields he didn't touch still apply. */
export interface ListPatch {
  v: 2
  changed: Record<string, Record<string, unknown>>
  removed: string[]
  extra: ChecklistItem[]
  order: string[]
}
const FIELDS = ['section', 'text', 'due', 'link', 'days', 'every', 'times', 'dueDay', 'dueDow', 'catchUpFor', 'dueDate', 'createdOn'] as const
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** The patch that turns the code list into items (a list typed in Edit list). Generated tasks are dropped. */
export function makePatch(list: ListId, items: ChecklistItem[], station?: string): ListPatch {
  const own = cleanList(items.filter((it) => !it.catchUpFor))
  const code = new Map(cleanList(codeList(list, station)).map((it) => [it.id, it]))
  const patch: ListPatch = { v: 2, changed: {}, removed: [], extra: [], order: own.map((it) => it.id) }
  for (const it of own) {
    const was = code.get(it.id)
    if (!was) { patch.extra.push(it); continue }
    const diff: Record<string, unknown> = {}
    for (const k of FIELDS) if (!same(it[k], was[k])) diff[k] = it[k] ?? null
    if (Object.keys(diff).length) patch.changed[it.id] = diff
  }
  const kept = new Set(own.map((it) => it.id))
  for (const id of code.keys()) if (!kept.has(id)) patch.removed.push(id)
  return patch
}

/** An old saved list (a full copy, before patches): keep only its wording and tool-link edits and its own tasks. */
function legacyPatch(list: ListId, items: ChecklistItem[], station?: string): ListPatch {
  const code = new Map(codeList(list, station).map((it) => [it.id, it]))
  const patch: ListPatch = { v: 2, changed: {}, removed: [], extra: [], order: [] }
  for (const it of cleanList(items.filter((x) => !x.catchUpFor))) {
    const was = code.get(it.id)
    if (!was) { patch.extra.push(it); continue }
    const diff: Record<string, unknown> = {}
    if (it.text !== was.text) diff.text = it.text
    if (!same(it.link, was.link)) diff.link = it.link ?? null
    if (Object.keys(diff).length) patch.changed[it.id] = diff
  }
  return patch
}

/** The list to show: the code list with the owner's stored edits (a patch, or an old full copy) laid over it. */
export function resolveList(list: ListId, stored: unknown, station?: string): ChecklistItem[] {
  if (!stored || (Array.isArray(stored) && !stored.length)) return defaultList(list, station)
  const patch: ListPatch = Array.isArray(stored) ? legacyPatch(list, stored as ChecklistItem[], station) : (stored as ListPatch)
  const removed = new Set(patch.removed || [])
  const code = codeList(list, station).filter((it) => !removed.has(it.id)).map((it) => {
    const diff = patch.changed?.[it.id]
    if (!diff) return it
    const next: Record<string, unknown> = { ...it, ...diff }
    for (const k of Object.keys(next)) if (next[k] == null) delete next[k]
    return next as unknown as ChecklistItem
  })
  const byId = new Map([...code, ...(patch.extra || [])].map((it) => [it.id, it]))
  const out: ChecklistItem[] = []
  for (const id of patch.order || []) { const it = byId.get(id); if (it) { out.push(it); byId.delete(id) } }
  // Tasks not in the saved order (new in code, or an old saved list): place each after the task before it in code.
  for (const it of [...code, ...(patch.extra || [])]) {
    if (!byId.has(it.id)) continue
    byId.delete(it.id)
    const k = code.indexOf(it)
    let at = -1
    for (let i = k - 1; i >= 0 && at < 0; i--) at = out.findIndex((x) => x.id === code[i]!.id)
    if (at < 0 && k >= 0) { const sec = out.findIndex((x) => x.section === it.section); at = sec >= 0 ? sec - 1 : out.length - 1 }
    out.splice(k >= 0 ? at + 1 : out.length, 0, it)
  }
  return withGenerated(list, out)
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

export function addDaysIso(iso: string, n: number): string {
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

export type ItemState = 'done' | 'missed' | 'late' | 'soon' | 'open'

/** done = the ticks saved for this task's period. nowDay/nowMinutes are local date and minute of the day. */
export function itemState(item: ChecklistItem, done: Record<string, Done>, iso: string, nowDay: string, nowMinutes: number): ItemState {
  const ticks = ticksOf(item, done)
  if (ticks.length >= timesOf(item)) return ticks.some((t) => t.missed) ? 'missed' : 'done'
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
  let missed = 0
  for (const item of items) {
    const s = itemState(item, doneFor(item, iso, doneByPeriod), iso, nowDay, nowMinutes)
    if (s === 'done') complete++
    else if (s === 'missed') missed++
    else if (s === 'late') late++
  }
  return { total: items.length, complete, late, missed }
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

/* Check-offs are permanent (Clifford, 2026-12-21): the time is when it was ticked, never typed in, and only
   the write-up can change. A tick can only be made for today (the station's own day), or for yesterday until
   4 AM so a late close-out still counts on its own day. */
export const GRACE_HOURS = 4
export function localDayHour(ms: number, tz: string): { day: string; hour: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) }
}
/** The days whose page may still take new ticks right now. */
export function tickableDays(nowMs: number, tz: string): string[] {
  const { day, hour } = localDayHour(nowMs, tz)
  return hour < GRACE_HOURS ? [day, addDaysIso(day, -1)] : [day]
}
/** The periods a new tick of this task may be filed under right now. */
export function tickablePeriods(item: ChecklistItem, nowMs: number, tz: string): string[] {
  return [...new Set(tickableDays(nowMs, tz).map((d) => periodOf(item, d)))]
}
export const tzFor = (station: string): string => (station === 'DII4' ? 'America/Chicago' : 'America/New_York')
