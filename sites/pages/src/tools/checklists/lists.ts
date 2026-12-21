/* Daily Dispatcher and Manager checklists (Clifford, 2026-12-21).
   Each station keeps its own list. Times are station-local (DII4 CT, DII5 ET) and mean "done by".
   These are the starting lists. A manager can change them on the page (Edit list), which saves
   the station's list for everyone; "Reset to starting list" brings these back. */

export type ListId = 'dispatcher' | 'manager'

export interface ChecklistItem {
  id: string
  section: string
  text: string
  /** "HH:MM", 24-hour, station-local. Empty = any time today. */
  due?: string
  /** Site path of the tool for this task, e.g. /dispatch/board */
  link?: string
  /** Days it applies, 0 = Sunday ... 6 = Saturday. Empty = every day. */
  days?: number[]
}

export interface Done {
  by: string
  at: number
  note?: string
}

export const LIST_NAMES: Record<ListId, string> = { dispatcher: 'Dispatcher', manager: 'Manager' }

export const DEFAULT_LISTS: Record<ListId, ChecklistItem[]> = {
  dispatcher: [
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
  ],
  manager: [
    { id: 'm-hr-flags', section: 'Daily', due: '09:00', text: 'Review HR Flags from Discord', link: '/hr/discord-flags' },
    { id: 'm-vehicle-flags', section: 'Daily', due: '09:00', text: 'Review Vehicle Flags from Discord', link: '/fleet/vehicle-flags' },
    { id: 'm-morning', section: 'Daily', due: '09:45', text: "Check the dispatcher's morning items are done" },
    { id: 'm-swaps', section: 'Daily', due: '10:00', text: 'Approve or deny shift swaps', link: '/hr/swaps' },
    { id: 'm-dvic', section: 'Daily', due: '14:30', text: 'Check DVIC compliance for the day', link: '/dispatch/dvic' },
    { id: 'm-late', section: 'Daily', due: '17:30', text: 'Check late routes and rescues were handled', link: '/dispatch/late-rts' },
    { id: 'm-roster', section: 'Daily', due: '19:15', text: "Check tomorrow's roster is in Cortex" },
    { id: 'm-love-letter', section: 'Daily', due: '21:30', text: 'Read the Love Letter', link: '/dispatch/love-letter' },
    { id: 'm-offers', section: 'Weekly', due: '12:00', days: [1], text: 'Review the Offer Forecast and set job offers', link: '/planning/offers' },
    { id: 'm-pave', section: 'Weekly', due: '15:00', days: [1], text: 'Review PAVE damage and repair plans', link: '/fleet/pave' },
    { id: 'm-writeups', section: 'Weekly', due: '12:00', days: [2], text: 'Approve attendance write-ups', link: '/hr/writeups' },
    { id: 'm-performance', section: 'Weekly', due: '17:00', days: [3], text: 'Review the new scorecard and driver follow-ups', link: '/planning/drivers' },
  ],
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekday(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12)).getUTCDay()
}

export function itemsFor(list: ChecklistItem[], iso: string): ChecklistItem[] {
  const day = weekday(iso)
  return list.filter((item) => !item.days?.length || item.days.includes(day))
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

/** nowDay/nowMinutes are the station's local date and minute of the day. */
export function itemState(item: ChecklistItem, done: Done | undefined, iso: string, nowDay: string, nowMinutes: number): ItemState {
  if (done) return 'done'
  if (iso < nowDay) return 'late'
  if (iso > nowDay) return 'open'
  const mins = dueMinutes(item.due)
  if (mins == null) return 'open'
  if (nowMinutes > mins) return 'late'
  if (mins - nowMinutes <= 30) return 'soon'
  return 'open'
}

export function summary(items: ChecklistItem[], done: Record<string, Done>, iso: string, nowDay: string, nowMinutes: number) {
  let complete = 0
  let late = 0
  for (const item of items) {
    const s = itemState(item, done[item.id], iso, nowDay, nowMinutes)
    if (s === 'done') complete++
    else if (s === 'late') late++
  }
  return { total: items.length, complete, late }
}

export function sections(items: ChecklistItem[]): { name: string; items: ChecklistItem[] }[] {
  const out: { name: string; items: ChecklistItem[] }[] = []
  for (const item of items) {
    const name = item.section.trim() || 'Other'
    let group = out.find((g) => g.name === name)
    if (!group) { group = { name, items: [] }; out.push(group) }
    group.items.push(item)
  }
  for (const g of out) g.items.sort((a, b) => (dueMinutes(a.due) ?? 9999) - (dueMinutes(b.due) ?? 9999))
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
    const days = (raw.days || []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
    out.push({
      id,
      section: String(raw.section || '').trim().slice(0, 40) || 'Other',
      text,
      ...(due ? { due } : {}),
      ...(link.startsWith('/') ? { link: link.slice(0, 120) } : {}),
      ...(days.length && days.length < 7 ? { days: [...new Set(days)].sort() } : {}),
    })
  }
  return out
}
