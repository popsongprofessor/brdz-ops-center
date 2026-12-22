/** What the Mac mini may send for a hit. Used by functions/api/safety.js. */
const TYPES = new Set(['speeding', 'seatbelt', 'rolling_stop', 'distraction', 'following', 'stop_6plus', 'phone', 'yellow', 'red', 'other'])
const KEYS = new Set(['id', 'station', 'driverId', 'type', 'date', 'time', 'detail', 'link'])

export function hitProblem(h: Record<string, unknown> | null | undefined): string | null {
  if (!h || typeof h !== 'object') return 'not a record'
  const s = (k: string) => String(h[k] ?? '')
  for (const k of Object.keys(h)) if (!KEYS.has(k)) return `unknown field ${k}`
  if (!/^[\w-]{1,80}$/.test(s('id')) || !/^[\w-]{1,80}$/.test(s('driverId'))) return 'bad id'
  if (!/^DII[45]$/.test(s('station'))) return 'bad station'
  if (!TYPES.has(s('type'))) return 'bad type'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s('date')) || !/^\d{2}:\d{2}$/.test(s('time'))) return 'bad date or time'
  if (s('detail').length > 200) return 'detail too long'
  if (h.link !== undefined && (!/^https:\/\//.test(s('link')) || s('link').length > 2000)) return 'bad link'
  return null
}
