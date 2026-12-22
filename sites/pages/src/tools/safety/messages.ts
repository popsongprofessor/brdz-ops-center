/** Message texts, built from the samples Wesley sends (Clifford, 2026-12-22). Pure functions. */
import { daysText, effect, fmt, groupEffect, HIT_TYPES, hitPoints, MAX_BALANCE, pts, timeText, type Data, type Hit, type HitType, type Step } from './rules'

const NOUN: Record<HitType, [string, string]> = {
  speeding: ['speeding hit', 'speeding hits'], seatbelt: ['seatbelt hit', 'seatbelt hits'], rolling_stop: ['rolling stop', 'rolling stops'],
  distraction: ['distraction hit', 'distraction hits'], following: ['following distance hit', 'following distance hits'],
  stop_6plus: ['missed stop sign', 'missed stop signs'], phone: ['phone distraction hit', 'phone distraction hits'],
  yellow: ['yellow light', 'yellow lights'], red: ['red light hit', 'red light hits'], other: ['safety hit', 'safety hits'],
}
/** Speeding, phone and rolling stop are Wesley's words; the rest follow the same tone. */
const WHY: Partial<Record<HitType, string>> = {
  speeding: 'I understand speeding can be an easy mistake to make, especially on roads where the speed limit changes quickly or that seem like they should be faster.',
  phone: 'I understand it can be an easy mistake to make, especially if you’re just checking a notification for a second, but phone distractions are something we take very seriously.',
  rolling_stop: 'Rolling through a stop sign is something we have to make sure doesn’t happen again.',
  stop_6plus: 'Driving through a stop sign is something we take very seriously, and we have to make sure it doesn’t happen again.',
  seatbelt: 'I understand it’s easy to forget when you’re getting in and out all day, but the seatbelt has to be on anytime the van is moving.',
  distraction: 'I understand it only takes a second to look away, but we need your eyes on the road anytime the van is moving.',
  following: 'I understand traffic can close up quickly, but we need to leave enough room to stop safely.',
  red: 'Running a red light is one of the most dangerous things that can happen on the road, and we take it very seriously.',
}
const TIPS: Partial<Record<HitType, string[]>> = {
  speeding: ['Always watch out for and stay under posted speed limits.', 'Never go more than 39 on a country road until you see a speed limit sign.'],
  phone: ['Never touch the phone anytime the van is moving.'],
  rolling_stop: ['Watch out for and stop at every single stop sign.'],
  stop_6plus: ['Watch out for and stop at every single stop sign.'],
  seatbelt: ['Buckle up before the van moves, every single time.'],
  distraction: ['Keep your eyes on the road anytime the van is moving.'],
  following: ['Leave plenty of space between you and the vehicle ahead.'],
  red: ['Slow down early for lights, and stop on yellow whenever it is safe to.'],
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
const word = (n: number) => WORDS[n] || String(n)
const list = (a: string[]) => (a.length < 3 ? a.join(' and ') : `${a.slice(0, -1).join(', ')}, and ${a[a.length - 1]}`)
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
export function longDay(d: string, weekday = false): string {
  const at = new Date(`${d}T12:00:00Z`), n = at.getUTCDate()
  const end = n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'
  const month = at.toLocaleDateString('en-US', { month: 'long', timeZone: 'UTC' })
  return `${weekday ? `${at.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}, ` : ''}${month} ${n}${end}`
}
function byType(hits: Hit[]): [HitType, Hit[]][] {
  const m = new Map<HitType, Hit[]>()
  for (const h of hits) m.set(h.type, [...(m.get(h.type) || []), h])
  return [...m]
}
/** "two phone distraction hits from November 30th and December 4th, along with your rolling stop from December 15th" */
function describe(hits: Hit[], weekday: boolean): string {
  return list(byType(hits).map(([t, hs]) => `${hs.length > 1 ? `${word(hs.length)} ` : ''}${NOUN[t][hs.length > 1 ? 1 : 0]} from ${list([...new Set(hs.map((h) => h.date))].map((d) => longDay(d, weekday)))}`)
    .map((x, i) => (i ? `your ${x}` : x))).replace(/ and your /, hits.length > 1 && byType(hits).length === 2 ? ', along with your ' : ' and your ')
}
const first = (data: Data, id?: string) => (data.drivers.find((d) => d.id === id)?.name || 'there').split(' ')[0]
const sign = (data: Data) => `Thanks!${data.sender.trim() ? ` - ${data.sender.trim()}` : ''}`

const stepText = (h: Hit, s: Step) => `-${cap(NOUN[h.type][0])}, ${longDay(h.date)}: balance ${s.before === s.after ? 'stays at' : `${fmt(s.before)} to`} ${fmt(s.after)}, ${s.shifts ? daysText(s.shifts) : s.after <= 0 ? 'covered by a free point' : 'no days off'}`

/** One message for all of a driver's verified hits. won = disputes won that the driver has not heard about. */
export function driverMessage(data: Data, hits: Hit[], o: { won?: Hit[]; defer?: boolean; shiftNote?: string } = {}): string {
  const won = o.won || [], n = hits.length, one = n === 1, weekday = n + won.length < 3
  const driver = data.drivers.find((d) => d.id === hits[0].driverId), e = groupEffect(data, hits), out: string[] = []
  // Wesley works at DII5 and introduces himself to DII4 drivers; only the first time.
  const intro = driver?.station === 'DII4' && data.sender.trim() === 'Wes' && !data.batches.some((b) => b.driverId === driver.id) ? 'this is Wes, one of the dispatchers from our location over in Elkhart (DII5). ' : ''
  const hey = `Hey ${first(data, hits[0].driverId)}, ${intro}`
  if (won.length) {
    out.push(`${hey}I double-checked your ${describe([...won, ...hits].sort((a, b) => (a.date < b.date ? -1 : 1)), weekday)}.`)
    out.push(`The good news is that your ${describe(won, false)} ${won.length === 1 ? 'was successfully disputed and has fallen off, so that one' : 'were successfully disputed and have fallen off, so those'} will not count against you. Unfortunately, your ${describe(hits, false)} ${one ? 'is' : 'are'} legitimate.`)
  } else out.push(`${hey}I double-checked your ${describe(hits, weekday)}, and unfortunately, ${one ? 'it is' : n === 2 ? 'both are' : `all ${word(n)} are`} legitimate.`)
  const types = byType(hits)
  const why = types.map(([t]) => WHY[t]).filter(Boolean).join(' ')
  if (why) out[out.length - 1] += ` ${why}`

  const policy = types.every(([t, hs]) => t !== 'other' && hs.every((h) => hitPoints(h) === HIT_TYPES[t].points))
  const worth = policy ? `Under our Keeping It Safe Policy, ${list(types.map(([t, hs]) => (hs.length > 1 ? `${NOUN[t][1]} are worth ${pts(HIT_TYPES[t].points)} each` : `a ${NOUN[t][0]} is worth ${pts(HIT_TYPES[t].points)}`)))}.` : 'This falls under our Keeping It Safe Policy.'
  if (e.after <= 0) out.push(`${worth} Since you had a free point saved up, we will let ${one ? 'it' : 'these'} slide as a warning this time. Your balance is now ${fmt(e.after)}.`)
  else {
    const top = e.after === MAX_BALANCE ? ', which is the maximum' : ''
    const moved = one ? `This ${e.before === e.after ? `keeps your balance at ${fmt(e.after)}` : `takes your balance from ${fmt(e.before)} to ${fmt(e.after)}`}${top}.`
      : `Each incident counts on its own, starting with the smallest:\n${e.steps.map((s) => stepText(hits.find((h) => h.id === s.id)!, s)).join('\n')}\n\nYour balance is now ${fmt(e.after)}${top}.`
    const total = `${daysText(e.shifts)}${one ? '' : ' in total'}`
    let days = ' You are not losing any days this time.'
    if (e.shifts && o.defer) days = ` This would normally result in ${total}. Because we are all hands on deck for Peak, we will be deferring ${e.shifts === 1 ? 'this day' : 'these days'} off until after the holidays.`
    else if (e.shifts) days = ` This results in ${total}${o.shiftNote?.trim() ? `: ${o.shiftNote.trim()}` : ''}.`
    out.push(`${worth} ${moved}${days}`)
  }
  out.push('Our expectation with Netradyne is zero hits, and I know you can get back to that goal!')
  const tips = [...new Set(types.flatMap(([t]) => TIPS[t] || []))]
  if (tips.length) out.push(`Just remember:\n${tips.map((t) => `-${t}`).join('\n')}`)
  out.push(`Please reach out if you have any questions. ${sign(data)}`)
  return out.join('\n\n')
}

export function trainerMessage(data: Data, hit: Hit, defer = false): string {
  const e = effect(data, hit, hit.trainerId), who = first(data, hit.driverId)
  const days = !e.shifts ? 'You are not losing any days.' : defer ? `This would normally result in ${daysText(e.shifts)}. Because we are all hands on deck for Peak, we will be deferring that until after the holidays.` : `This results in ${daysText(e.shifts)}.`
  return `Hey ${first(data, hit.trainerId)}, ${who} had a legitimate ${NOUN[hit.type][0]} on ${longDay(hit.date, true)} while you were training them.\n\nUnder our Keeping It Safe Policy, 25% of the points count for the trainer. That adds ${pts(e.add)}, bringing your balance to ${fmt(e.after)}. ${days}\n\n${cap(`please reach out if you have any questions. ${sign(data)}`)}`
}

export const callNotes = (data: Data, hit: Hit) => `Call ${first(data, hit.driverId)} about ${longDay(hit.date, true)} at ${timeText(hit.time)}: the light turned red while they were in the intersection. No safety points this time. Ask them to slow down early and stop on yellow whenever it is safe to.`
