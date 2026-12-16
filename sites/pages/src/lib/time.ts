export function dayIn(ms: number, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
  } catch {
    const d = new Date(ms)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
}

export function todayIn(tz: string, now = Date.now()): string {
  return dayIn(now, tz)
}

export function clock(value: number | string | null | undefined, tz: string): string {
  if (value == null || value === '') return '—'
  const date = new Date(typeof value === 'number' ? value : Date.parse(value))
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(date)
}

export function nowClock(tz: string, withSeconds = false): string {
  const opts: Intl.DateTimeFormatOptions = { timeZone: tz, hour: 'numeric', minute: '2-digit' }
  if (withSeconds) opts.second = '2-digit'
  try {
    return new Intl.DateTimeFormat('en-US', opts).format(new Date())
  } catch {
    return new Date().toLocaleTimeString()
  }
}

export function longDate(iso: string): string {
  const p = iso.split('-')
  const date = new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12))
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(date)
}

export function dayLabel(iso: string): string {
  const p = iso.split('-')
  return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'numeric', day: 'numeric' })
    .format(new Date(Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12)))
    .replace(',', '')
}

export function shortDate(iso: string): string {
  const p = String(iso).split('-')
  return p.length === 3 ? `${Number(p[1])}/${Number(p[2])}` : iso
}

export function md(iso: string): string {
  return shortDate(iso)
}

export function timeIn(iso: string | undefined, tz: string): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(t))
}

export function seenIn(iso: string | undefined, tz: string): string {
  if (!iso) return 'unknown'
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return 'unknown'
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t))
}

export function localMinutes(t: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(t))
  let hour = 0
  let minute = 0
  for (const part of parts) {
    if (part.type === 'hour') hour = Number(part.value)
    if (part.type === 'minute') minute = Number(part.value)
  }
  return hour * 60 + minute
}

export function hm(mins: number | null | undefined): string {
  if (mins == null) return '—'
  const m = Math.round(mins)
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

/** "8:30", "08:30", "8:30 AM", "13:05" -> minutes since midnight. */
export function parseTime(value: unknown): number | null {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?$/)
  if (!match) return null
  let hour = Number(match[1])
  const minute = Number(match[2])
  const ap = match[3]?.toLowerCase()
  if (ap === 'pm' && hour < 12) hour += 12
  if (ap === 'am' && hour === 12) hour = 0
  return hour * 60 + minute
}

export function fmtTime(mins: number | null, raw: unknown): string {
  if (mins === null) return String(raw || '')
  const hour = Math.floor(mins / 60)
  const minute = mins % 60
  const ap = hour >= 12 ? 'PM' : 'AM'
  return `${(hour % 12) || 12}:${String(minute).padStart(2, '0')} ${ap}`
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => { setTimeout(resolve, ms) })
}
